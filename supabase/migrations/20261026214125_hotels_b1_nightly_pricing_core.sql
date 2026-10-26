-- Hotels B1: per-night prices frozen on bookings, pricing engine, allotment helpers.
--
-- Booking storage: every stay keeps exact totals (sum of each night's price) instead of unit × nights.
--   reservation_stay_rooms.sell_total / nightly_sell   (sell_unit stays as the average night, for display)
--   reservation_stays.child_sell_total / free_sell_total
--   reservation_stay_costs.room_cost_totals {code: total} / child_cost_total / free_cost_total / nightly_cost
-- Allotment is held by every live stay line (drafts included, so two drafts cannot both take the last room).

ALTER TABLE public.reservation_stay_rooms
  ADD COLUMN sell_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (sell_total >= 0),
  ADD COLUMN nightly_sell jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(nightly_sell) = 'array');
COMMENT ON COLUMN public.reservation_stay_rooms.sell_unit IS 'متوسط سعر الليلة للغرفة (للعرض). الإجمالي الفعلي في sell_total.';
COMMENT ON COLUMN public.reservation_stay_rooms.sell_total IS 'إجمالي البيع لهذا النوع = عدد الغرف × مجموع أسعار الليالي (مجمد وقت الحجز).';
COMMENT ON COLUMN public.reservation_stay_rooms.nightly_sell IS 'سعر كل ليلة لغرفة واحدة بالترتيب [{date, price}].';

ALTER TABLE public.reservation_stays
  ADD COLUMN child_sell_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (child_sell_total >= 0),
  ADD COLUMN free_sell_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (free_sell_total >= 0);

ALTER TABLE public.reservation_stay_costs
  ADD COLUMN room_cost_totals jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(room_cost_totals) = 'object'),
  ADD COLUMN child_cost_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (child_cost_total >= 0),
  ADD COLUMN free_cost_total numeric(14,2) NOT NULL DEFAULT 0 CHECK (free_cost_total >= 0),
  ADD COLUMN nightly_cost jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(nightly_cost) = 'object');

CREATE OR REPLACE VIEW public.reservation_line_totals WITH (security_invoker = true) AS
SELECT 'stay'::text AS line_kind, s.id AS line_id, s.reservation_id, s.currency, s.status,
  round(CASE WHEN s.status = 'cancelled' THEN s.cancel_fee ELSE
    coalesce((SELECT sum(rm.sell_total) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.child_sell_total - s.free_sell_total + s.sell_adjustment END, 2) AS sell_total,
  round(CASE WHEN c.stay_id IS NULL THEN NULL WHEN s.status = 'cancelled' THEN c.cancel_fee_cost ELSE
    coalesce((SELECT sum(coalesce((c.room_cost_totals->>rm.room_type_code)::numeric, 0)) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + c.child_cost_total - c.free_cost_total + c.cost_adjustment END, 2) AS cost_total,
  s.supplier_party_id
FROM public.reservation_stays s LEFT JOIN public.reservation_stay_costs c ON c.stay_id = s.id
UNION ALL
SELECT 'transfer', t.id, t.reservation_id, t.currency, t.status,
  round(CASE WHEN t.status = 'cancelled' THEN t.cancel_fee ELSE t.seats * t.sell_per_seat + t.sell_adjustment END, 2),
  round(CASE WHEN c.transfer_id IS NULL THEN NULL WHEN t.status = 'cancelled' THEN c.cancel_fee_cost ELSE t.seats * c.cost_per_seat + c.cost_adjustment END, 2),
  t.supplier_party_id
FROM public.reservation_transfers t LEFT JOIN public.reservation_transfer_costs c ON c.transfer_id = t.id
UNION ALL
SELECT 'extra', e.id, e.reservation_id, e.currency, e.status,
  CASE WHEN e.status = 'cancelled' THEN e.cancel_fee ELSE round(e.qty * e.sell_unit, 2) END,
  CASE WHEN c.extra_id IS NULL THEN NULL WHEN e.status = 'cancelled' THEN c.cancel_fee_cost ELSE round(e.qty * c.cost_unit, 2) END,
  e.supplier_party_id
FROM public.reservation_extras e LEFT JOIN public.reservation_extra_costs c ON c.extra_id = e.id;

-- ---------------------------------------------------------------- pricing engine
-- One row per night × active room type. rate_id NULL = no season covers that night for this scope;
-- price NULL = the season has no price for that room type.
CREATE FUNCTION ops_private.price_nights(_kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
                                         _check_in date, _check_out date)
RETURNS TABLE (night date, weekend boolean, rate_id uuid, scope text, room_type_id uuid, room_code text, price numeric, child numeric, date_price boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH h AS (SELECT a.weekend_days FROM public.accommodations a WHERE a.id = _hotel),
       cat AS (SELECT p.category_id FROM public.parties p WHERE p.id = _customer),
       n AS (SELECT g::date AS night, extract(isodow FROM g)::smallint = ANY (coalesce((SELECT weekend_days FROM h), '{}'::smallint[])) AS weekend
             FROM generate_series(_check_in, _check_out - 1, interval '1 day') g),
       s AS (
         SELECT n.night, n.weekend, r.id AS rate_id, r.child_price, r.child_weekend_price,
                CASE WHEN r.id IS NULL THEN NULL WHEN r.kind = 'cost' THEN 'supplier' WHEN r.customer_party_id IS NOT NULL THEN 'customer'
                     WHEN r.category_id IS NOT NULL THEN 'category' ELSE 'general' END AS scope
         FROM n LEFT JOIN LATERAL (
           SELECT x.* FROM public.stay_rates x
           WHERE x.kind = _kind AND x.status = 'active' AND x.accommodation_id = _hotel AND x.meal_plan = coalesce(_meal,'')
             AND x.currency = _currency AND n.night BETWEEN x.valid_from AND x.valid_to
             AND CASE WHEN _kind = 'cost' THEN x.supplier_party_id = _supplier
                      ELSE (x.customer_party_id = _customer OR (x.customer_party_id IS NULL AND (x.category_id = (SELECT category_id FROM cat) OR x.category_id IS NULL))) END
           ORDER BY (x.customer_party_id IS NULL), (x.category_id IS NULL), x.created_at DESC
           LIMIT 1) r ON true)
  SELECT s.night, s.weekend, s.rate_id, s.scope, rt.id, rt.code,
         coalesce(d.price, CASE WHEN s.weekend AND rr.weekend_price IS NOT NULL THEN rr.weekend_price ELSE rr.weekday_price END),
         CASE WHEN s.rate_id IS NULL THEN NULL WHEN s.weekend AND s.child_weekend_price IS NOT NULL THEN s.child_weekend_price ELSE s.child_price END,
         d.price IS NOT NULL
  FROM s CROSS JOIN public.room_types rt
  LEFT JOIN public.stay_rate_rooms rr ON rr.rate_id = s.rate_id AND rr.room_type_id = rt.id
  LEFT JOIN public.stay_rate_dates d ON d.rate_id = s.rate_id AND d.room_type_id = rt.id AND d.rate_date = s.night
  WHERE rt.is_active
$$;
REVOKE ALL ON FUNCTION ops_private.price_nights(text,uuid,uuid,uuid,text,text,date,date) FROM PUBLIC, anon, authenticated;

-- Summary per room type: {"DBL": {"total": n|null, "avg": n, "nights": [{"date","price","weekend","special"}], "complete": bool}}
-- plus "_child": {"total": n|null, "complete": bool}, "_seasons": [ids], "_scopes": [..]
CREATE FUNCTION ops_private.price_summary(_kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
                                          _check_in date, _check_out date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH p AS (SELECT * FROM ops_private.price_nights(_kind, _hotel, _supplier, _customer, _meal, _currency, _check_in, _check_out)),
       n AS (SELECT (_check_out - _check_in) AS nights),
       rooms AS (
         SELECT p.room_code, count(p.price) = (SELECT nights FROM n) AS complete, sum(p.price) AS total,
                jsonb_agg(jsonb_build_object('date', p.night, 'price', p.price, 'weekend', p.weekend, 'special', p.date_price) ORDER BY p.night) AS nights
         FROM p GROUP BY p.room_code),
       child AS (SELECT DISTINCT ON (p.night) p.night, p.child FROM p ORDER BY p.night)
  SELECT coalesce((SELECT jsonb_object_agg(r.room_code, jsonb_build_object(
            'total', CASE WHEN r.complete THEN round(r.total, 2) END,
            'avg', CASE WHEN r.complete THEN round(r.total / (SELECT nights FROM n), 2) END,
            'complete', r.complete, 'nights', r.nights)) FROM rooms r WHERE r.total IS NOT NULL), '{}'::jsonb)
    || jsonb_build_object(
         '_child', jsonb_build_object('complete', (SELECT count(child) FROM child) = (SELECT nights FROM n),
                                      'total', CASE WHEN (SELECT count(child) FROM child) = (SELECT nights FROM n) THEN (SELECT round(sum(child), 2) FROM child) END),
         '_seasons', coalesce((SELECT jsonb_agg(DISTINCT p.rate_id) FROM p WHERE p.rate_id IS NOT NULL), '[]'::jsonb),
         '_scopes', coalesce((SELECT jsonb_agg(DISTINCT p.scope) FROM p WHERE p.scope IS NOT NULL), '[]'::jsonb),
         '_uncovered', (SELECT count(DISTINCT p.night) FROM p WHERE p.rate_id IS NULL))
$$;
REVOKE ALL ON FUNCTION ops_private.price_summary(text,uuid,uuid,uuid,text,text,date,date) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- allotment
CREATE FUNCTION ops_private.booked_rooms(_hotel uuid, _room_type uuid, _night date, _exclude_stay uuid)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(rm.qty), 0)::int
  FROM public.reservation_stay_rooms rm
  JOIN public.reservation_stays s ON s.id = rm.stay_id
  JOIN public.reservations r ON r.id = s.reservation_id
  WHERE s.accommodation_id = _hotel AND rm.room_type_id = _room_type
    AND _night >= s.check_in AND _night < s.check_out
    AND s.status IN ('requested','confirmed','completed') AND r.status <> 'cancelled'
    AND (_exclude_stay IS NULL OR s.id <> _exclude_stay)
$$;
REVOKE ALL ON FUNCTION ops_private.booked_rooms(uuid,uuid,date,uuid) FROM PUBLIC, anon, authenticated;

-- Per room type: tracked nights, minimum available, stop-sale. Read-only (quotes, search).
-- _rooms: {"<room_type_id>": qty}
CREATE FUNCTION ops_private.availability(_hotel uuid, _check_in date, _check_out date)
RETURNS TABLE (room_type_id uuid, room_code text, tracked_nights int, min_available int, stop_sale boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT rt.id, rt.code, count(a.allot_date)::int,
         min(a.rooms - ops_private.booked_rooms(_hotel, rt.id, a.allot_date, NULL))::int,
         coalesce(bool_or(a.stop_sale), false)
  FROM public.room_types rt
  LEFT JOIN public.room_allotments a ON a.accommodation_id = _hotel AND a.room_type_id = rt.id
       AND a.allot_date >= _check_in AND a.allot_date < _check_out
  WHERE rt.is_active
  GROUP BY rt.id, rt.code
$$;
REVOKE ALL ON FUNCTION ops_private.availability(uuid,date,date) FROM PUBLIC, anon, authenticated;

-- Called while adding a stay: locks the allotment rows (stable order) and checks every tracked night.
-- Returns {"untracked_nights": n, "overbooked": [{"code","date","available","requested"}]}; raises on stop sale.
CREATE FUNCTION ops_private.take_allotment(_hotel uuid, _rooms jsonb, _check_in date, _check_out date, _exclude_stay uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.room_allotments; untracked int := 0; over jsonb := '[]'; want int; free int; n date; k text;
BEGIN
  PERFORM 1 FROM public.room_allotments ra
   WHERE ra.accommodation_id = _hotel AND ra.room_type_id IN (SELECT key::uuid FROM jsonb_each_text(_rooms))
     AND ra.allot_date >= _check_in AND ra.allot_date < _check_out
   ORDER BY ra.room_type_id, ra.allot_date FOR UPDATE;
  FOR k, want IN SELECT key, value::int FROM jsonb_each_text(_rooms) LOOP
    FOR n IN SELECT g::date FROM generate_series(_check_in, _check_out - 1, interval '1 day') g LOOP
      SELECT * INTO a FROM public.room_allotments ra WHERE ra.accommodation_id = _hotel AND ra.room_type_id = k::uuid AND ra.allot_date = n;
      IF NOT FOUND THEN untracked := untracked + 1; CONTINUE; END IF;
      IF a.stop_sale THEN
        RAISE EXCEPTION 'البيع متوقف لنوع الغرفة % ليلة %', (SELECT code FROM public.room_types WHERE id = k::uuid), n USING ERRCODE = '23514';
      END IF;
      free := a.rooms - ops_private.booked_rooms(_hotel, k::uuid, n, _exclude_stay);
      IF free < want THEN
        over := over || jsonb_build_object('code', (SELECT code FROM public.room_types WHERE id = k::uuid), 'date', n, 'available', greatest(free, 0), 'requested', want);
      END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('untracked_nights', untracked, 'overbooked', over);
END $$;
REVOKE ALL ON FUNCTION ops_private.take_allotment(uuid,jsonb,date,date,uuid) FROM PUBLIC, anon, authenticated;

-- Bulk set allotment / stop-sale over a date range (optionally only some weekdays). NULL keeps the current value.
CREATE FUNCTION ops_private.set_allotment(_hotel uuid, _room_type uuid, _from date, _to date, _rooms int, _stop_sale boolean,
                                          _weekdays smallint[], _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE n int; over int;
BEGIN
  IF NOT (public.access_can('rates.manage') OR public.access_can('hotels.manage')) THEN
    RAISE EXCEPTION 'تعديل الغرف المتاحة يحتاج صلاحية الأسعار أو إدارة الفنادق' USING ERRCODE = '42501';
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'الفترة غير صالحة' USING ERRCODE = '22023'; END IF;
  IF _to - _from > 400 THEN RAISE EXCEPTION 'الفترة لا تتجاوز 400 يوم في المرة' USING ERRCODE = '22023'; END IF;
  IF _rooms IS NOT NULL AND (_rooms < 0 OR _rooms > 5000) THEN RAISE EXCEPTION 'عدد الغرف غير صالح' USING ERRCODE = '22023'; END IF;
  IF _rooms IS NULL AND _stop_sale IS NULL THEN RAISE EXCEPTION 'حدد عدد الغرف أو إيقاف/فتح البيع' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) OR NOT EXISTS (SELECT 1 FROM public.room_types WHERE id = _room_type) THEN
    RAISE EXCEPTION 'الفندق أو نوع الغرفة غير موجود' USING ERRCODE = '23503';
  END IF;
  INSERT INTO public.room_allotments(accommodation_id, room_type_id, allot_date, rooms, stop_sale, note)
  SELECT _hotel, _room_type, g::date, coalesce(_rooms, 0), coalesce(_stop_sale, false), coalesce(_note,'')
  FROM generate_series(_from, _to, interval '1 day') g
  WHERE _weekdays IS NULL OR cardinality(_weekdays) = 0 OR extract(isodow FROM g)::smallint = ANY (_weekdays)
  ON CONFLICT (accommodation_id, room_type_id, allot_date) DO UPDATE SET
    rooms = coalesce(_rooms, room_allotments.rooms),
    stop_sale = coalesce(_stop_sale, room_allotments.stop_sale),
    note = CASE WHEN coalesce(_note,'') = '' THEN room_allotments.note ELSE _note END;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT count(*) INTO over FROM public.room_allotments a
   WHERE a.accommodation_id = _hotel AND a.room_type_id = _room_type AND a.allot_date BETWEEN _from AND _to
     AND a.rooms < ops_private.booked_rooms(_hotel, _room_type, a.allot_date, NULL);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'allotment_set', 'room_allotments', _hotel,
          jsonb_build_object('room_type_id', _room_type, 'from', _from, 'to', _to, 'rooms', _rooms, 'stop_sale', _stop_sale,
                             'weekdays', _weekdays, 'days', n, 'note', coalesce(_note,'')));
  RETURN jsonb_build_object('days', n, 'overbooked_days', over);
END $$;

-- Calendar grid for one hotel: price (sell, and cost when allowed) and availability per room type per night.
CREATE FUNCTION ops_private.hotel_calendar(_hotel uuid, _from date, _to date, _meal text, _currency text, _customer uuid, _supplier uuid)
RETURNS TABLE (night date, weekend boolean, room_type_id uuid, room_code text, sell_price numeric, sell_special boolean, sell_scope text,
               cost_price numeric, allotment int, booked int, available int, stop_sale boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE can_cost boolean := public.access_can('supplier_costs.view'); sup uuid;
BEGIN
  IF NOT (public.access_can('rates.view') OR public.access_can('reservations.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الأسعار' USING ERRCODE = '42501';
  END IF;
  IF _to < _from OR _to - _from > 62 THEN RAISE EXCEPTION 'اعرض 62 يومًا على الأكثر' USING ERRCODE = '22023'; END IF;
  sup := coalesce(_supplier, (SELECT supplier_party_id FROM public.accommodations WHERE id = _hotel));
  RETURN QUERY
  WITH sp AS (SELECT * FROM ops_private.price_nights('sell', _hotel, NULL, _customer, _meal, _currency, _from, _to + 1)),
       cp AS (SELECT * FROM ops_private.price_nights('cost', _hotel, sup, NULL, _meal, _currency, _from, _to + 1) WHERE can_cost AND sup IS NOT NULL)
  SELECT sp.night, sp.weekend, sp.room_type_id, sp.room_code, sp.price, sp.date_price, sp.scope,
         cp.price, a.rooms, ops_private.booked_rooms(_hotel, sp.room_type_id, sp.night, NULL),
         CASE WHEN a.rooms IS NULL THEN NULL ELSE a.rooms - ops_private.booked_rooms(_hotel, sp.room_type_id, sp.night, NULL) END,
         coalesce(a.stop_sale, false)
  FROM sp
  LEFT JOIN cp ON cp.night = sp.night AND cp.room_type_id = sp.room_type_id
  LEFT JOIN public.room_allotments a ON a.accommodation_id = _hotel AND a.room_type_id = sp.room_type_id AND a.allot_date = sp.night
  ORDER BY sp.room_code, sp.night;
END $$;

DO $$
BEGIN
  REVOKE ALL ON FUNCTION ops_private.set_allotment(uuid,uuid,date,date,int,boolean,smallint[],text) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION ops_private.set_allotment(uuid,uuid,date,date,int,boolean,smallint[],text) TO authenticated, service_role;
  REVOKE ALL ON FUNCTION ops_private.hotel_calendar(uuid,date,date,text,text,uuid,uuid) FROM PUBLIC, anon;
  GRANT EXECUTE ON FUNCTION ops_private.hotel_calendar(uuid,date,date,text,text,uuid,uuid) TO authenticated, service_role;
END $$;

CREATE FUNCTION public.set_allotment(_hotel uuid, _room_type uuid, _from date, _to date, _rooms int DEFAULT NULL, _stop_sale boolean DEFAULT NULL,
                                     _weekdays smallint[] DEFAULT NULL, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.set_allotment(_hotel, _room_type, _from, _to, _rooms, _stop_sale, _weekdays, _note) $$;
CREATE FUNCTION public.hotel_calendar(_hotel uuid, _from date, _to date, _meal text DEFAULT '', _currency text DEFAULT 'EGP',
                                      _customer uuid DEFAULT NULL, _supplier uuid DEFAULT NULL)
RETURNS TABLE (night date, weekend boolean, room_type_id uuid, room_code text, sell_price numeric, sell_special boolean, sell_scope text,
               cost_price numeric, allotment int, booked int, available int, stop_sale boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT * FROM ops_private.hotel_calendar(_hotel, _from, _to, _meal, _currency, _customer, _supplier) $$;
REVOKE ALL ON FUNCTION public.set_allotment(uuid,uuid,date,date,int,boolean,smallint[],text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.set_allotment(uuid,uuid,date,date,int,boolean,smallint[],text) TO authenticated, service_role;
REVOKE ALL ON FUNCTION public.hotel_calendar(uuid,date,date,text,text,uuid,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_calendar(uuid,date,date,text,text,uuid,uuid) TO authenticated, service_role;
