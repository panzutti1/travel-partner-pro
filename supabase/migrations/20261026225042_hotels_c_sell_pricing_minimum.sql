-- Hotels C: sell pricing by finance with a minimum selling price.
-- Contracting enters COST seasons on the hotel page; finance prices each cost season for selling
-- (sell + minimum per room type, weekday/weekend, child, special days). Sales may sell anywhere
-- between the minimum and the sell price; below the minimum (or below cost) needs GM approval.

-- ---------------------------------------------------------------- columns
ALTER TABLE public.stay_rate_rooms
  ADD COLUMN min_weekday_price numeric(12,2) CHECK (min_weekday_price IS NULL OR (min_weekday_price > 0 AND min_weekday_price <= weekday_price)),
  ADD COLUMN min_weekend_price numeric(12,2) CHECK (min_weekend_price IS NULL OR (min_weekend_price > 0 AND min_weekend_price <= coalesce(weekend_price, weekday_price)));
ALTER TABLE public.stay_rate_dates
  ADD COLUMN min_price numeric(12,2) CHECK (min_price IS NULL OR (min_price > 0 AND min_price <= price));
ALTER TABLE public.stay_rates
  ADD COLUMN child_min_price numeric(12,2) CHECK (child_min_price IS NULL OR (child_min_price >= 0 AND child_min_price <= coalesce(child_price, child_min_price))),
  ADD COLUMN child_min_weekend_price numeric(12,2) CHECK (child_min_weekend_price IS NULL OR (child_min_weekend_price >= 0 AND child_min_weekend_price <= coalesce(child_weekend_price, child_price, child_min_weekend_price))),
  ADD COLUMN cost_rate_id uuid REFERENCES public.stay_rates(id),
  ADD CONSTRAINT stay_rates_cost_link_sell_only CHECK (cost_rate_id IS NULL OR kind = 'sell');
CREATE INDEX stay_rates_cost_rate_idx ON public.stay_rates(cost_rate_id) WHERE cost_rate_id IS NOT NULL;
-- frozen on each booking line: the minimum allowed total at booking time (NULL = manual price, no rate)
ALTER TABLE public.reservation_stay_rooms ADD COLUMN min_total numeric(14,2);
ALTER TABLE public.reservation_stays ADD COLUMN child_min_total numeric(14,2);

-- ---------------------------------------------------------------- permissions
-- New: sell_prices.manage (finance, general manager, administrator). Contracting keeps rates.manage
-- for cost seasons only.
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','sell_prices.manage'), ('general_manager','sell_prices.manage'), ('system_administrator','sell_prices.manage')
ON CONFLICT DO NOTHING;

CREATE FUNCTION ops_private.can_write_rate(_kind text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _kind = 'sell' THEN public.access_can('sell_prices.manage')
              ELSE public.access_can('rates.manage') AND public.access_can('supplier_costs.view') END $$;
REVOKE ALL ON FUNCTION ops_private.can_write_rate(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.can_write_rate(text) TO authenticated, service_role;

ALTER POLICY ops_insert ON public.stay_rates WITH CHECK (ops_private.can_write_rate(kind));
ALTER POLICY ops_update ON public.stay_rates USING (ops_private.can_write_rate(kind)) WITH CHECK (ops_private.can_write_rate(kind));
ALTER POLICY ops_write ON public.stay_rate_rooms
  USING (EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND ops_private.can_write_rate(r.kind)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND ops_private.can_write_rate(r.kind)));
ALTER POLICY ops_write ON public.stay_rate_dates
  USING (EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND ops_private.can_write_rate(r.kind)))
  WITH CHECK (EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND ops_private.can_write_rate(r.kind)));

-- A sell season linked to a cost season must be for the same hotel.
CREATE FUNCTION ops_private.stay_rate_cost_link() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.cost_rate_id IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.stay_rates c WHERE c.id = NEW.cost_rate_id AND c.kind = 'cost' AND c.accommodation_id = NEW.accommodation_id) THEN
    RAISE EXCEPTION 'سعر البيع يجب أن يُربط بسعر تكلفة لنفس الفندق' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stay_rate_cost_link BEFORE INSERT OR UPDATE OF cost_rate_id, accommodation_id ON public.stay_rates
  FOR EACH ROW EXECUTE FUNCTION ops_private.stay_rate_cost_link();

-- ---------------------------------------------------------------- pricing engine with minimum
-- Same selection as price_nights, plus the minimum per night (NULL min = the sell price itself).
CREATE FUNCTION ops_private.price_nights_full(_kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
                                              _check_in date, _check_out date)
RETURNS TABLE (night date, weekend boolean, rate_id uuid, scope text, room_type_id uuid, room_code text, price numeric, child numeric,
               date_price boolean, min_price numeric, child_min numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH h AS (SELECT a.weekend_days FROM public.accommodations a WHERE a.id = _hotel),
       cat AS (SELECT p.category_id FROM public.parties p WHERE p.id = _customer),
       n AS (SELECT g::date AS night, extract(isodow FROM g)::smallint = ANY (coalesce((SELECT weekend_days FROM h), '{}'::smallint[])) AS weekend
             FROM generate_series(_check_in, _check_out - 1, interval '1 day') g),
       s AS (
         SELECT n.night, n.weekend, r.id AS rate_id, r.child_price, r.child_weekend_price, r.child_min_price, r.child_min_weekend_price,
                CASE WHEN r.id IS NULL THEN NULL WHEN r.kind = 'cost' THEN 'supplier' WHEN r.customer_party_id IS NOT NULL THEN 'customer'
                     WHEN r.category_id IS NOT NULL THEN 'category' ELSE 'general' END AS scope
         FROM n LEFT JOIN LATERAL (
           SELECT x.* FROM public.stay_rates x
           WHERE x.kind = _kind AND x.status = 'active' AND x.accommodation_id = _hotel AND x.meal_plan = coalesce(_meal,'')
             AND x.currency = _currency AND n.night BETWEEN x.valid_from AND x.valid_to
             AND CASE WHEN _kind = 'cost' THEN x.supplier_party_id = _supplier
                      ELSE (x.customer_party_id = _customer OR (x.customer_party_id IS NULL AND (x.category_id = (SELECT category_id FROM cat) OR x.category_id IS NULL))) END
           ORDER BY (x.customer_party_id IS NULL), (x.category_id IS NULL), x.created_at DESC
           LIMIT 1) r ON true),
       p AS (
         SELECT s.night, s.weekend, s.rate_id, s.scope, rt.id AS room_type_id, rt.code AS room_code,
                coalesce(d.price, CASE WHEN s.weekend AND rr.weekend_price IS NOT NULL THEN rr.weekend_price ELSE rr.weekday_price END) AS price,
                CASE WHEN s.rate_id IS NULL THEN NULL WHEN s.weekend AND s.child_weekend_price IS NOT NULL THEN s.child_weekend_price ELSE s.child_price END AS child,
                d.price IS NOT NULL AS date_price,
                CASE WHEN d.price IS NOT NULL THEN d.min_price
                     WHEN s.weekend AND rr.weekend_price IS NOT NULL THEN rr.min_weekend_price
                     WHEN s.weekend THEN coalesce(rr.min_weekend_price, rr.min_weekday_price)
                     ELSE rr.min_weekday_price END AS min_raw,
                CASE WHEN s.rate_id IS NULL THEN NULL
                     WHEN s.weekend AND s.child_weekend_price IS NOT NULL THEN s.child_min_weekend_price
                     WHEN s.weekend THEN coalesce(s.child_min_weekend_price, s.child_min_price)
                     ELSE s.child_min_price END AS child_min_raw
         FROM s CROSS JOIN public.room_types rt
         LEFT JOIN public.stay_rate_rooms rr ON rr.rate_id = s.rate_id AND rr.room_type_id = rt.id
         LEFT JOIN public.stay_rate_dates d ON d.rate_id = s.rate_id AND d.room_type_id = rt.id AND d.rate_date = s.night
         WHERE rt.is_active)
  SELECT p.night, p.weekend, p.rate_id, p.scope, p.room_type_id, p.room_code, p.price, p.child, p.date_price,
         CASE WHEN p.price IS NULL THEN NULL ELSE least(coalesce(p.min_raw, p.price), p.price) END,
         CASE WHEN p.child IS NULL THEN NULL ELSE least(coalesce(p.child_min_raw, p.child), p.child) END
  FROM p
$$;
REVOKE ALL ON FUNCTION ops_private.price_nights_full(text,uuid,uuid,uuid,text,text,date,date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.price_nights(_kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
                                                    _check_in date, _check_out date)
RETURNS TABLE (night date, weekend boolean, rate_id uuid, scope text, room_type_id uuid, room_code text, price numeric, child numeric, date_price boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.night, f.weekend, f.rate_id, f.scope, f.room_type_id, f.room_code, f.price, f.child, f.date_price
  FROM ops_private.price_nights_full(_kind, _hotel, _supplier, _customer, _meal, _currency, _check_in, _check_out) f
$$;

-- Summary now also carries min_total per room type and _child.min_total.
CREATE OR REPLACE FUNCTION ops_private.price_summary(_kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
                                                     _check_in date, _check_out date)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH p AS (SELECT * FROM ops_private.price_nights_full(_kind, _hotel, _supplier, _customer, _meal, _currency, _check_in, _check_out)),
       n AS (SELECT (_check_out - _check_in) AS nights),
       rooms AS (
         SELECT p.room_code, count(p.price) = (SELECT nights FROM n) AS complete, sum(p.price) AS total, sum(p.min_price) AS min_total,
                jsonb_agg(jsonb_build_object('date', p.night, 'price', p.price, 'min', p.min_price, 'weekend', p.weekend, 'special', p.date_price) ORDER BY p.night) AS nights
         FROM p GROUP BY p.room_code),
       child AS (SELECT DISTINCT ON (p.night) p.night, p.child, p.child_min FROM p ORDER BY p.night)
  SELECT coalesce((SELECT jsonb_object_agg(r.room_code, jsonb_build_object(
            'total', CASE WHEN r.complete THEN round(r.total, 2) END,
            'avg', CASE WHEN r.complete THEN round(r.total / (SELECT nights FROM n), 2) END,
            'min_total', CASE WHEN r.complete THEN round(r.min_total, 2) END,
            'min_avg', CASE WHEN r.complete THEN round(r.min_total / (SELECT nights FROM n), 2) END,
            'complete', r.complete, 'nights', r.nights)) FROM rooms r WHERE r.total IS NOT NULL), '{}'::jsonb)
    || jsonb_build_object(
         '_child', jsonb_build_object('complete', (SELECT count(child) FROM child) = (SELECT nights FROM n),
                                      'total', CASE WHEN (SELECT count(child) FROM child) = (SELECT nights FROM n) THEN (SELECT round(sum(child), 2) FROM child) END,
                                      'min_total', CASE WHEN (SELECT count(child) FROM child) = (SELECT nights FROM n) THEN (SELECT round(sum(child_min), 2) FROM child) END),
         '_seasons', coalesce((SELECT jsonb_agg(DISTINCT p.rate_id) FROM p WHERE p.rate_id IS NOT NULL), '[]'::jsonb),
         '_scopes', coalesce((SELECT jsonb_agg(DISTINCT p.scope) FROM p WHERE p.scope IS NOT NULL), '[]'::jsonb),
         '_uncovered', (SELECT count(DISTINCT p.night) FROM p WHERE p.rate_id IS NULL))
$$;

-- ---------------------------------------------------------------- bookings: minimum rule
CREATE OR REPLACE FUNCTION ops_private.reservation_add_stay(
  _reservation uuid, _accommodation uuid, _supplier uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
  _rooms jsonb, _children int, _child_sell_unit numeric, _free_rooms numeric, _sell_adjustment numeric, _adjustment_reason text,
  _price_note text, _manual_costs jsonb, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.reservations := ops_private.res_lock(_reservation);
  n int; sp jsonb; cp jsonb; item jsonb; rt public.room_types; q int; sid uuid;
  rate_one numeric; min_one numeric; manual_unit numeric; child_min numeric; child_min_total numeric; sell_tot numeric; nightly jsonb; cost_one numeric;
  room_costs jsonb := '{}'; room_cost_totals jsonb := '{}'; nightly_cost jsonb := '{}'; rooms_qty jsonb := '{}';
  below boolean := false; manual boolean := false; cost_manual boolean := false; can_cost boolean := public.access_can('supplier_costs.view');
  kids int := coalesce(_children, 0); child_rate numeric; child_sell numeric := 0; child_cost numeric := 0;
  free numeric := coalesce(_free_rooms, 0); free_sell numeric := 0; free_cost numeric := 0; alloc jsonb;
BEGIN
  PERFORM ops_private.res_require_modify(r);
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in THEN
    RAISE EXCEPTION 'تاريخ المغادرة يجب أن يكون بعد تاريخ الوصول' USING ERRCODE = '22023';
  END IF;
  n := _check_out - _check_in;
  IF n > 60 THEN RAISE EXCEPTION 'مدة الإقامة في البند الواحد لا تتجاوز 60 ليلة' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = _accommodation AND a.status = 'active') THEN
    RAISE EXCEPTION 'الفندق غير موجود أو غير نشط' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _supplier AND p.is_supplier AND p.status = 'active' AND p.supplier_types && ARRAY['hotel','agency']) THEN
    RAISE EXCEPTION 'اختر المورد الذي نشتري منه (الفندق أو وكالة)' USING ERRCODE = '23514';
  END IF;
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' OR jsonb_array_length(_rooms) = 0 THEN
    RAISE EXCEPTION 'أضف نوع غرفة واحد على الأقل' USING ERRCODE = '22023';
  END IF;
  IF kids < 0 OR free < 0 THEN RAISE EXCEPTION 'قيم غير صالحة' USING ERRCODE = '22023'; END IF;
  IF _manual_costs IS NOT NULL AND NOT can_cost THEN _manual_costs := NULL; END IF;

  sp := ops_private.price_summary('sell', _accommodation, NULL, r.customer_party_id, _meal_plan, _currency, _check_in, _check_out);
  cp := ops_private.price_summary('cost', _accommodation, _supplier, NULL, _meal_plan, _currency, _check_in, _check_out);

  INSERT INTO public.reservation_stays(reservation_id, accommodation_id, supplier_party_id, check_in, check_out, meal_plan, currency,
                                       children, free_rooms, sell_adjustment, adjustment_reason, price_note, notes, sell_rate_id)
  VALUES (_reservation, _accommodation, _supplier, _check_in, _check_out, coalesce(_meal_plan,''), _currency,
          kids, free, coalesce(_sell_adjustment,0), coalesce(_adjustment_reason,''), coalesce(_price_note,''), coalesce(_notes,''),
          nullif(sp->'_seasons'->>0, '')::uuid)
  RETURNING id INTO sid;

  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    SELECT * INTO rt FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    IF rt.id IS NULL THEN RAISE EXCEPTION 'نوع غرفة غير معروف' USING ERRCODE = '23503'; END IF;
    q := (item->>'qty')::int;
    IF q IS NULL OR q < 1 THEN RAISE EXCEPTION 'عدد الغرف يجب أن يكون 1 أو أكثر' USING ERRCODE = '22023'; END IF;
    rate_one := CASE WHEN coalesce((sp->rt.code->>'complete')::boolean, false) THEN (sp->rt.code->>'total')::numeric END;
    min_one := CASE WHEN rate_one IS NOT NULL THEN coalesce((sp->rt.code->>'min_total')::numeric, rate_one) END;
    manual_unit := CASE WHEN jsonb_typeof(item->'sell_unit') = 'number' THEN (item->>'sell_unit')::numeric END;
    IF manual_unit IS NULL THEN
      IF rate_one IS NULL THEN
        RAISE EXCEPTION 'لا يوجد سعر بيع معتمد للغرفة % لكل ليالي الإقامة؛ أدخل السعر يدويًا أو أرسل طلب تسعير', rt.code USING ERRCODE = '23514';
      END IF;
      sell_tot := rate_one * q;
      nightly := (SELECT coalesce(jsonb_agg(jsonb_build_object('date', x->>'date', 'price', (x->>'price')::numeric)), '[]') FROM jsonb_array_elements(sp->rt.code->'nights') x);
    ELSE
      IF manual_unit < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      sell_tot := round(manual_unit * n, 2) * q;
      nightly := '[]';
      IF rate_one IS NULL THEN manual := true; ELSIF round(manual_unit * n, 2) < min_one THEN below := true; END IF;
    END IF;

    IF coalesce((cp->rt.code->>'complete')::boolean, false) THEN
      cost_one := (cp->rt.code->>'total')::numeric;
      nightly_cost := nightly_cost || jsonb_build_object(rt.code, cp->rt.code->'nights');
    ELSIF jsonb_typeof(_manual_costs->'rooms'->rt.code) = 'number' AND (_manual_costs->'rooms'->>rt.code)::numeric >= 0 THEN
      cost_one := round((_manual_costs->'rooms'->>rt.code)::numeric * n, 2);
      cost_manual := true;
    ELSE
      RAISE EXCEPTION 'لا يوجد سعر تكلفة لنوع الغرفة % من هذا المورد لكل الليالي؛ أضف السعر أو أرسل طلب تسعير', rt.code USING ERRCODE = '23514';
    END IF;
    IF sell_tot < cost_one * q THEN below := true; END IF;
    room_costs := room_costs || jsonb_build_object(rt.code, round(cost_one / n, 2));
    room_cost_totals := room_cost_totals || jsonb_build_object(rt.code, cost_one * q);
    BEGIN
      INSERT INTO public.reservation_stay_rooms(stay_id, room_type_id, room_type_code, qty, sell_unit, sell_total, nightly_sell, min_total)
      VALUES (sid, rt.id, rt.code, q, round(sell_tot / q / n, 2), sell_tot, nightly, min_one * q);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'نوع الغرفة % مكرر في نفس البند', rt.code USING ERRCODE = '23505';
    END;
    rooms_qty := rooms_qty || jsonb_build_object(rt.id::text, q);
  END LOOP;

  -- children (price per child per night)
  IF kids > 0 THEN
    child_rate := CASE WHEN coalesce((sp->'_child'->>'complete')::boolean, false) THEN (sp->'_child'->>'total')::numeric END;
    child_min := CASE WHEN child_rate IS NOT NULL THEN coalesce((sp->'_child'->>'min_total')::numeric, child_rate) END;
    child_min_total := child_min * kids;
    IF _child_sell_unit IS NOT NULL THEN
      child_sell := round(_child_sell_unit * n, 2) * kids;
      IF child_rate IS NULL THEN manual := true; ELSIF round(_child_sell_unit * n, 2) < child_min THEN below := true; END IF;
    ELSIF child_rate IS NOT NULL THEN child_sell := child_rate * kids;
    ELSE RAISE EXCEPTION 'لا يوجد سعر طفل في أسعار البيع؛ أدخل سعر بيع الطفل' USING ERRCODE = '23514';
    END IF;
    IF coalesce((cp->'_child'->>'complete')::boolean, false) THEN child_cost := (cp->'_child'->>'total')::numeric * kids;
    ELSIF jsonb_typeof(_manual_costs->'child') = 'number' THEN child_cost := round((_manual_costs->>'child')::numeric * n, 2) * kids; cost_manual := true;
    ELSE child_cost := 0;
    END IF;
    IF child_sell < child_cost THEN below := true; END IF;
  END IF;

  -- free rooms (FOC) deducted at the double room price of each night
  IF free > 0 THEN
    IF NOT coalesce((sp->'DBL'->>'complete')::boolean, false) OR NOT coalesce((cp->'DBL'->>'complete')::boolean, false) THEN
      RAISE EXCEPTION 'الغرف المجانية تُخصم بسعر الدبل وتحتاج سعر بيع وتكلفة للدبل لكل الليالي' USING ERRCODE = '23514';
    END IF;
    free_sell := round(free * (sp->'DBL'->>'total')::numeric, 2);
    free_cost := round(free * (cp->'DBL'->>'total')::numeric, 2);
  END IF;

  IF coalesce(_sell_adjustment,0) <> 0 AND btrim(coalesce(_adjustment_reason,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب التسوية على السعر' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_sell_adjustment,0) < 0 THEN below := true; END IF;
  IF (manual OR below) AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'السعر أقل من الحد الأدنى للبيع أو من التكلفة أو يدوي بدون سعر معتمد؛ يحتاج موافقة المدير' USING ERRCODE = '42501';
  END IF;
  IF (manual OR below OR cost_manual) AND btrim(coalesce(_price_note,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب السعر المختلف عن السعر المعتمد' USING ERRCODE = '23514';
  END IF;

  -- allotment: lock the nights, then check (this stay excluded from "already booked")
  alloc := ops_private.take_allotment(_accommodation, rooms_qty, _check_in, _check_out, sid);
  IF jsonb_array_length(alloc->'overbooked') > 0 AND NOT public.access_can('reservations.approve') THEN
    RAISE EXCEPTION 'لا توجد غرف متاحة كافية: % ليلة % (المتاح %، المطلوب %)',
      alloc->'overbooked'->0->>'code', alloc->'overbooked'->0->>'date', alloc->'overbooked'->0->>'available', alloc->'overbooked'->0->>'requested'
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.reservation_stays SET
    child_sell_unit = CASE WHEN kids > 0 THEN round(child_sell / kids / n, 2) ELSE 0 END, child_sell_total = child_sell,
    free_sell_unit = CASE WHEN free > 0 THEN round(free_sell / free / n, 2) ELSE 0 END, free_sell_total = free_sell,
    price_source = CASE WHEN manual THEN 'manual' ELSE 'rate' END,
    child_min_total = CASE WHEN kids > 0 THEN child_min_total END
  WHERE id = sid;
  INSERT INTO public.reservation_stay_costs(stay_id, cost_rate_id, cost_source, room_costs, room_cost_totals, nightly_cost,
                                            child_cost_unit, child_cost_total, free_cost_unit, free_cost_total, cost_note)
  VALUES (sid, nullif(cp->'_seasons'->>0, '')::uuid, CASE WHEN cost_manual THEN 'manual' ELSE 'rate' END, room_costs, room_cost_totals, nightly_cost,
          CASE WHEN kids > 0 THEN round(child_cost / kids / n, 2) ELSE 0 END, child_cost,
          CASE WHEN free > 0 THEN round(free_cost / free / n, 2) ELSE 0 END, free_cost,
          CASE WHEN cost_manual THEN coalesce(_price_note,'') ELSE '' END);

  PERFORM ops_private.res_event(_reservation, 'stay_added', 'stay', sid, coalesce(_price_note,''),
    jsonb_build_object('accommodation_id', _accommodation, 'check_in', _check_in, 'check_out', _check_out,
                       'price_source', CASE WHEN manual THEN 'manual' ELSE 'rate' END, 'below_rate_or_cost', below,
                       'untracked_nights', alloc->'untracked_nights', 'overbooked', alloc->'overbooked'));
  PERFORM ops_private.res_refresh(_reservation);
  RETURN sid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.reservation_amend_sell(_kind text, _line uuid, _values jsonb, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.reservations; before jsonb; after jsonb; lowered boolean := false; k text; v numeric;
        rm public.reservation_stay_rooms; st public.reservation_stays; n int; new_total numeric;
BEGIN
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب تعديل السعر' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN SELECT reservation_id INTO rid FROM public.reservation_stays WHERE id = _line AND status <> 'cancelled';
  ELSIF _kind = 'transfer' THEN SELECT reservation_id INTO rid FROM public.reservation_transfers WHERE id = _line AND status <> 'cancelled';
  ELSIF _kind = 'extra' THEN SELECT reservation_id INTO rid FROM public.reservation_extras WHERE id = _line AND status <> 'cancelled';
  END IF;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود أو ملغى' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  PERFORM ops_private.res_require_modify(r);

  IF _kind = 'stay' THEN
    SELECT * INTO st FROM public.reservation_stays WHERE id = _line;
    n := st.check_out - st.check_in;
    SELECT jsonb_build_object('rooms', (SELECT jsonb_object_agg(room_type_code, jsonb_build_object('avg', sell_unit, 'total', sell_total)) FROM public.reservation_stay_rooms WHERE stay_id = _line),
                              'child_total', st.child_sell_total, 'sell_adjustment', st.sell_adjustment) INTO before;
    FOR k IN SELECT jsonb_object_keys(coalesce(_values->'rooms','{}')) LOOP
      v := (_values->'rooms'->>k)::numeric;
      SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = _line AND room_type_code = k;
      IF rm.id IS NULL THEN RAISE EXCEPTION 'نوع الغرفة % غير موجود في البند', k USING ERRCODE = '23503'; END IF;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      new_total := round(v * n, 2) * rm.qty;
      -- between the minimum and the current price is allowed; below the minimum needs approval
      IF new_total < coalesce(rm.min_total, rm.sell_total) THEN lowered := true; END IF;
      UPDATE public.reservation_stay_rooms SET sell_unit = v, sell_total = new_total, nightly_sell = '[]' WHERE id = rm.id;
    END LOOP;
    IF _values ? 'child_sell_unit' THEN
      v := (_values->>'child_sell_unit')::numeric;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      new_total := round(v * n, 2) * st.children;
      IF new_total < coalesce(st.child_min_total, st.child_sell_total) THEN lowered := true; END IF;
      UPDATE public.reservation_stays SET child_sell_unit = v, child_sell_total = new_total WHERE id = _line;
    END IF;
    IF _values ? 'sell_adjustment' THEN
      v := (_values->>'sell_adjustment')::numeric;
      IF v < st.sell_adjustment THEN lowered := true; END IF;
      UPDATE public.reservation_stays SET sell_adjustment = v, adjustment_reason = coalesce(_values->>'adjustment_reason', _reason) WHERE id = _line;
    END IF;
    UPDATE public.reservation_stays SET price_note = _reason, price_source = 'manual' WHERE id = _line;
    SELECT jsonb_build_object('rooms', (SELECT jsonb_object_agg(room_type_code, jsonb_build_object('avg', sell_unit, 'total', sell_total)) FROM public.reservation_stay_rooms WHERE stay_id = _line),
                              'child_total', s.child_sell_total, 'sell_adjustment', s.sell_adjustment)
      INTO after FROM public.reservation_stays s WHERE s.id = _line;
  ELSIF _kind = 'transfer' THEN
    SELECT jsonb_build_object('sell_per_seat', sell_per_seat, 'sell_adjustment', sell_adjustment) INTO before FROM public.reservation_transfers WHERE id = _line;
    IF _values ? 'sell_per_seat' THEN
      v := (_values->>'sell_per_seat')::numeric;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      IF v < (before->>'sell_per_seat')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_transfers SET sell_per_seat = v WHERE id = _line;
    END IF;
    IF _values ? 'sell_adjustment' THEN
      v := (_values->>'sell_adjustment')::numeric;
      IF v < (before->>'sell_adjustment')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_transfers SET sell_adjustment = v, adjustment_reason = coalesce(_values->>'adjustment_reason', _reason) WHERE id = _line;
    END IF;
    UPDATE public.reservation_transfers SET price_note = _reason WHERE id = _line;
    SELECT jsonb_build_object('sell_per_seat', sell_per_seat, 'sell_adjustment', sell_adjustment) INTO after FROM public.reservation_transfers WHERE id = _line;
  ELSE
    SELECT jsonb_build_object('sell_unit', sell_unit) INTO before FROM public.reservation_extras WHERE id = _line;
    v := (_values->>'sell_unit')::numeric;
    IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
    IF v < (before->>'sell_unit')::numeric THEN lowered := true; END IF;
    UPDATE public.reservation_extras SET sell_unit = v WHERE id = _line;
    after := jsonb_build_object('sell_unit', v);
  END IF;
  IF lowered AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'السعر أقل من الحد الأدنى للبيع؛ يحتاج موافقة المدير' USING ERRCODE = '42501';
  END IF;
  PERFORM ops_private.res_event(rid, 'sell_amended', _kind, _line, _reason, jsonb_build_object('before', before, 'after', after));
END $$;
