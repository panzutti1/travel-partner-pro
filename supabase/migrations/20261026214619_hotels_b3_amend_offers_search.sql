-- Hotels B3: amendments on nightly totals, pricing-request offers with room prices, hotel search.

-- Sell amendments. A stay room price entered here is a new price per night applied to every night
-- (total = price × nights × rooms); the nightly breakdown is replaced.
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
      IF new_total < rm.sell_total THEN lowered := true; END IF;
      UPDATE public.reservation_stay_rooms SET sell_unit = v, sell_total = new_total, nightly_sell = '[]' WHERE id = rm.id;
    END LOOP;
    IF _values ? 'child_sell_unit' THEN
      v := (_values->>'child_sell_unit')::numeric;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      new_total := round(v * n, 2) * st.children;
      IF new_total < st.child_sell_total THEN lowered := true; END IF;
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
    RAISE EXCEPTION 'تخفيض السعر يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
  END IF;
  PERFORM ops_private.res_event(rid, 'sell_amended', _kind, _line, _reason, jsonb_build_object('before', before, 'after', after));
END $$;

-- Cost recording. A stay room cost entered here is a cost per night applied to every night.
CREATE OR REPLACE FUNCTION ops_private.reservation_set_cost(_kind text, _line uuid, _values jsonb, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.reservations; k text; v numeric; st public.reservation_stays; n int; q int;
BEGIN
  IF NOT (public.access_can('supplier_costs.view') AND (public.access_can('rates.manage') OR public.access_can('reservations.edit'))) THEN
    RAISE EXCEPTION 'تسجيل التكلفة متاح لمن لديه صلاحية التكاليف' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب تسجيل أو تعديل التكلفة' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN SELECT reservation_id INTO rid FROM public.reservation_stays WHERE id = _line;
  ELSIF _kind = 'transfer' THEN SELECT reservation_id INTO rid FROM public.reservation_transfers WHERE id = _line;
  ELSIF _kind = 'extra' THEN SELECT reservation_id INTO rid FROM public.reservation_extras WHERE id = _line;
  END IF;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  IF r.status = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغى' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN
    SELECT * INTO st FROM public.reservation_stays WHERE id = _line;
    n := st.check_out - st.check_in;
    FOR k IN SELECT jsonb_object_keys(coalesce(_values->'rooms','{}')) LOOP
      SELECT qty INTO q FROM public.reservation_stay_rooms WHERE stay_id = _line AND room_type_code = k;
      IF q IS NULL THEN RAISE EXCEPTION 'نوع الغرفة % غير موجود في البند', k USING ERRCODE = '23503'; END IF;
      IF jsonb_typeof(_values->'rooms'->k) <> 'number' OR (_values->'rooms'->>k)::numeric < 0 THEN RAISE EXCEPTION 'تكلفة غير صالحة' USING ERRCODE = '22023'; END IF;
      v := (_values->'rooms'->>k)::numeric;
      UPDATE public.reservation_stay_costs SET
        room_costs = room_costs || jsonb_build_object(k, v),
        room_cost_totals = room_cost_totals || jsonb_build_object(k, round(v * n, 2) * q),
        nightly_cost = nightly_cost - k
      WHERE stay_id = _line;
    END LOOP;
    IF _values ? 'child_cost_unit' THEN
      v := (_values->>'child_cost_unit')::numeric;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'تكلفة غير صالحة' USING ERRCODE = '22023'; END IF;
      UPDATE public.reservation_stay_costs SET child_cost_unit = v, child_cost_total = round(v * n, 2) * st.children WHERE stay_id = _line;
    END IF;
    UPDATE public.reservation_stay_costs SET
      cost_adjustment = coalesce((_values->>'cost_adjustment')::numeric, cost_adjustment),
      cost_source = 'manual', cost_note = _reason
    WHERE stay_id = _line;
  ELSIF _kind = 'transfer' THEN
    INSERT INTO public.reservation_transfer_costs(transfer_id, cost_source, cost_per_seat, cost_adjustment, cost_note)
    VALUES (_line, 'manual', coalesce((_values->>'cost_per_seat')::numeric, 0), coalesce((_values->>'cost_adjustment')::numeric, 0), _reason)
    ON CONFLICT (transfer_id) DO UPDATE SET cost_source = 'manual',
      cost_per_seat = coalesce((_values->>'cost_per_seat')::numeric, reservation_transfer_costs.cost_per_seat),
      cost_adjustment = coalesce((_values->>'cost_adjustment')::numeric, reservation_transfer_costs.cost_adjustment),
      cost_note = _reason;
  ELSE
    INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cost_note)
    VALUES (_line, coalesce((_values->>'cost_unit')::numeric, 0), _reason)
    ON CONFLICT (extra_id) DO UPDATE SET cost_unit = coalesce((_values->>'cost_unit')::numeric, reservation_extra_costs.cost_unit), cost_note = _reason;
  END IF;
  PERFORM ops_private.res_event(rid, 'cost_recorded', _kind, _line, _reason, '{}');
END $$;

-- ---------------------------------------------------------------- pricing-request offers (room prices)
-- _cost_rooms / _sell_rooms: {"DBL": {"weekday": n, "weekend": n|null}, ...} (a plain number means weekday only)
CREATE FUNCTION ops_private.save_rate_rooms(_rate uuid, _rooms jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text; v jsonb; rt uuid; wd numeric; we numeric;
BEGIN
  FOR k, v IN SELECT key, value FROM jsonb_each(_rooms) LOOP
    SELECT id INTO rt FROM public.room_types WHERE code = k;
    IF rt IS NULL THEN RAISE EXCEPTION 'نوع غرفة غير معروف: %', k USING ERRCODE = '23503'; END IF;
    wd := CASE WHEN jsonb_typeof(v) = 'number' THEN v::text::numeric ELSE (v->>'weekday')::numeric END;
    we := CASE WHEN jsonb_typeof(v) = 'object' THEN (v->>'weekend')::numeric END;
    INSERT INTO public.stay_rate_rooms(rate_id, room_type_id, weekday_price, weekend_price) VALUES (_rate, rt, wd, we);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION ops_private.save_rate_rooms(uuid,jsonb) FROM PUBLIC, anon, authenticated;

CREATE FUNCTION ops_private.pricing_request_add_offer(
  _request uuid, _accommodation uuid, _supplier uuid, _currency text, _meal_plan text,
  _valid_from date, _valid_to date, _offer_valid_until date,
  _cost_rooms jsonb, _cost_child numeric, _sell_rooms jsonb, _sell_child numeric, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.pricing_requests; cost_id uuid; sell_id uuid; opt uuid; k text; cw numeric; ce numeric; sw numeric; se numeric;
BEGIN
  IF NOT (public.access_can('pricing_requests.respond') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'الرد على طلبات التسعير متاح لفريق التعاقدات فقط' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.pricing_requests WHERE id = _request FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'طلب التسعير غير موجود' USING ERRCODE = '23503'; END IF;
  IF r.status NOT IN ('new','in_progress','priced') THEN RAISE EXCEPTION 'لا يمكن إضافة عرض لطلب حالته %', r.status USING ERRCODE = '23514'; END IF;
  IF _valid_from > r.check_in OR _valid_to < r.check_out - 1 THEN
    RAISE EXCEPTION 'فترة السعر يجب أن تغطي ليالي الطلب كاملة' USING ERRCODE = '23514';
  END IF;
  IF _offer_valid_until < current_date THEN RAISE EXCEPTION 'تاريخ صلاحية العرض في الماضي' USING ERRCODE = '23514'; END IF;
  IF _cost_rooms IS NULL OR jsonb_typeof(_cost_rooms) <> 'object' OR _cost_rooms = '{}'::jsonb
     OR _sell_rooms IS NULL OR jsonb_typeof(_sell_rooms) <> 'object' THEN
    RAISE EXCEPTION 'أدخل أسعار الغرف (تكلفة وبيع)' USING ERRCODE = '22023';
  END IF;
  IF (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(_cost_rooms) x) IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM jsonb_object_keys(_sell_rooms) x) THEN
    RAISE EXCEPTION 'أنواع الغرف في التكلفة والبيع يجب أن تكون نفسها' USING ERRCODE = '23514';
  END IF;
  FOR k IN SELECT jsonb_object_keys(_cost_rooms) LOOP
    cw := CASE WHEN jsonb_typeof(_cost_rooms->k) = 'number' THEN (_cost_rooms->>k)::numeric ELSE (_cost_rooms->k->>'weekday')::numeric END;
    sw := CASE WHEN jsonb_typeof(_sell_rooms->k) = 'number' THEN (_sell_rooms->>k)::numeric ELSE (_sell_rooms->k->>'weekday')::numeric END;
    ce := coalesce(CASE WHEN jsonb_typeof(_cost_rooms->k) = 'object' THEN (_cost_rooms->k->>'weekend')::numeric END, cw);
    se := coalesce(CASE WHEN jsonb_typeof(_sell_rooms->k) = 'object' THEN (_sell_rooms->k->>'weekend')::numeric END, sw);
    IF sw < cw OR se < ce THEN RAISE EXCEPTION 'سعر البيع المقترح للغرفة % أقل من التكلفة', k USING ERRCODE = '23514'; END IF;
  END LOOP;
  IF coalesce(_sell_child, 0) < coalesce(_cost_child, 0) THEN RAISE EXCEPTION 'سعر بيع الطفل أقل من التكلفة' USING ERRCODE = '23514'; END IF;

  INSERT INTO public.stay_rates(kind, accommodation_id, supplier_party_id, currency, valid_from, valid_to, meal_plan, child_price,
                                source, source_request_id, notes)
  VALUES ('cost', _accommodation, _supplier, _currency, _valid_from, _valid_to, coalesce(_meal_plan,''), _cost_child,
          'pricing_request', r.id, 'طلب تسعير ' || r.ref)
  RETURNING id INTO cost_id;
  PERFORM ops_private.save_rate_rooms(cost_id, _cost_rooms);
  INSERT INTO public.stay_rates(kind, accommodation_id, customer_party_id, currency, valid_from, valid_to, meal_plan, child_price,
                                source, source_request_id, notes)
  VALUES ('sell', _accommodation, r.customer_party_id, _currency, _valid_from, _valid_to, coalesce(_meal_plan,''), _sell_child,
          'pricing_request', r.id, 'طلب تسعير ' || r.ref)
  RETURNING id INTO sell_id;
  PERFORM ops_private.save_rate_rooms(sell_id, _sell_rooms);
  INSERT INTO public.pricing_request_options(request_id, sell_rate_id, cost_rate_id, offer_valid_until, notes)
  VALUES (r.id, sell_id, cost_id, _offer_valid_until, coalesce(_notes,''))
  RETURNING id INTO opt;
  UPDATE public.pricing_requests SET status = 'priced', responded_at = now(), assigned_to = coalesce(assigned_to, auth.uid()) WHERE id = r.id;
  RETURN opt;
END $$;
REVOKE ALL ON FUNCTION ops_private.pricing_request_add_offer(uuid,uuid,uuid,text,text,date,date,date,jsonb,numeric,jsonb,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.pricing_request_add_offer(uuid,uuid,uuid,text,text,date,date,date,jsonb,numeric,jsonb,numeric,text) TO authenticated, service_role;
CREATE FUNCTION public.pricing_request_add_offer(
  _request uuid, _accommodation uuid, _supplier uuid, _currency text, _meal_plan text,
  _valid_from date, _valid_to date, _offer_valid_until date,
  _cost_rooms jsonb, _cost_child numeric, _sell_rooms jsonb, _sell_child numeric, _notes text DEFAULT '')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.pricing_request_add_offer(_request, _accommodation, _supplier, _currency, _meal_plan, _valid_from, _valid_to, _offer_valid_until,
    _cost_rooms, _cost_child, _sell_rooms, _sell_child, _notes) $$;
REVOKE ALL ON FUNCTION public.pricing_request_add_offer(uuid,uuid,uuid,text,text,date,date,date,jsonb,numeric,jsonb,numeric,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_request_add_offer(uuid,uuid,uuid,text,text,date,date,date,jsonb,numeric,jsonb,numeric,text) TO authenticated, service_role;

-- The DBL-rule version can no longer work (its columns are gone); make it uncallable.
REVOKE ALL ON FUNCTION public.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) FROM authenticated;
REVOKE ALL ON FUNCTION ops_private.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) FROM authenticated;

-- ---------------------------------------------------------------- hotel search for the booking team
CREATE FUNCTION ops_private.search_hotel_offers(_check_in date, _check_out date, _governorate uuid, _destination uuid, _q text, _stars int,
  _meal_plan text, _currency text, _customer uuid, _rooms int, _max_avg numeric, _only_available boolean)
RETURNS TABLE (accommodation_id uuid, hotel_name text, stars smallint, destination text, governorate text, contract_mode text,
               supplier_party_id uuid, meal_plan text, room_type_id uuid, room_code text, room_name text, nights int,
               total numeric, avg_per_night numeric, complete boolean, tracked boolean, available int, stop_sale boolean, priced boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(public.md_name_key(coalesce(_q,''))); n int;
BEGIN
  IF NOT (public.access_can('rates.view') OR public.access_can('reservations.create')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية البحث في الأسعار' USING ERRCODE = '42501';
  END IF;
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in THEN
    RAISE EXCEPTION 'تاريخ المغادرة يجب أن يكون بعد تاريخ الوصول' USING ERRCODE = '22023';
  END IF;
  n := _check_out - _check_in;
  IF n > 60 THEN RAISE EXCEPTION 'مدة الإقامة لا تتجاوز 60 ليلة' USING ERRCODE = '22023'; END IF;
  RETURN QUERY
  WITH h AS (
    SELECT a.id, a.name, a.stars, a.contract_mode, a.supplier_party_id, d.name AS dest, g.name AS gov
    FROM public.accommodations a
    LEFT JOIN public.destinations d ON d.id = a.destination_id
    LEFT JOIN public.governorates g ON g.id = d.governorate_id
    WHERE a.status = 'active'
      AND (_destination IS NULL OR a.destination_id = _destination)
      AND (_governorate IS NULL OR d.governorate_id = _governorate)
      AND (_stars IS NULL OR a.stars >= _stars)
      AND (nq = '' OR a.name_key LIKE '%' || nq || '%')
  ), meals AS (
    SELECT DISTINCT h.id AS hid, r.meal_plan AS mp
    FROM h JOIN public.stay_rates r ON r.accommodation_id = h.id AND r.kind = 'sell' AND r.status = 'active' AND r.currency = _currency
      AND daterange(r.valid_from, r.valid_to, '[]') && daterange(_check_in, _check_out, '[)')
      AND (_meal_plan IS NULL OR r.meal_plan = _meal_plan)
  ), priced AS (
    SELECT m.hid, m.mp, ops_private.price_summary('sell', m.hid, NULL, _customer, m.mp, _currency, _check_in, _check_out) AS s FROM meals m
  ), rws AS (
    SELECT p.hid, p.mp, e.key AS code, e.value AS v FROM priced p, jsonb_each(p.s) e WHERE e.key NOT LIKE '\_%'
  ), av AS (
    SELECT h.id AS hid, x.room_type_id AS rtid, x.tracked_nights, x.min_available, x.stop_sale AS ss
    FROM h CROSS JOIN LATERAL ops_private.availability(h.id, _check_in, _check_out) x
  ), offers AS (
    SELECT h.id, h.name, h.stars AS st, h.dest, h.gov, h.contract_mode AS cm, h.supplier_party_id AS sup, rw.mp, rt.id AS rtid, rt.code, rt.name_ar,
           (rw.v->>'total')::numeric AS tot, (rw.v->>'avg')::numeric AS av_night, coalesce((rw.v->>'complete')::boolean, false) AS ok,
           coalesce(av.tracked_nights = n, false) AS trk, av.min_available AS avail, coalesce(av.ss, false) AS ss
    FROM rws rw JOIN h ON h.id = rw.hid
    JOIN public.room_types rt ON rt.code = rw.code
    LEFT JOIN av ON av.hid = rw.hid AND av.rtid = rt.id
  )
  SELECT o.id, o.name, o.st, o.dest, o.gov, o.cm, o.sup, o.mp, o.rtid, o.code, o.name_ar, n,
         o.tot, o.av_night, o.ok, o.trk, o.avail, o.ss, true
  FROM offers o
  WHERE (_max_avg IS NULL OR o.av_night IS NULL OR o.av_night <= _max_avg)
    AND (NOT coalesce(_only_available, false) OR (o.ok AND NOT o.ss AND (NOT o.trk OR o.avail >= coalesce(_rooms, 1))))
  UNION ALL
  SELECT h.id, h.name, h.stars, h.dest, h.gov, h.contract_mode, h.supplier_party_id, NULL, NULL, NULL, NULL, n,
         NULL, NULL, false, false, NULL, false, false
  FROM h WHERE NOT coalesce(_only_available, false) AND NOT EXISTS (SELECT 1 FROM meals m WHERE m.hid = h.id)
  ORDER BY 19 DESC, 15 DESC, 13 NULLS LAST, 2
  LIMIT 300;
END $$;
REVOKE ALL ON FUNCTION ops_private.search_hotel_offers(date,date,uuid,uuid,text,int,text,text,uuid,int,numeric,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.search_hotel_offers(date,date,uuid,uuid,text,int,text,text,uuid,int,numeric,boolean) TO authenticated, service_role;
CREATE FUNCTION public.search_hotel_offers(_check_in date, _check_out date, _governorate uuid DEFAULT NULL, _destination uuid DEFAULT NULL,
  _q text DEFAULT '', _stars int DEFAULT NULL, _meal_plan text DEFAULT NULL, _currency text DEFAULT 'EGP', _customer uuid DEFAULT NULL,
  _rooms int DEFAULT 1, _max_avg numeric DEFAULT NULL, _only_available boolean DEFAULT false)
RETURNS TABLE (accommodation_id uuid, hotel_name text, stars smallint, destination text, governorate text, contract_mode text,
               supplier_party_id uuid, meal_plan text, room_type_id uuid, room_code text, room_name text, nights int,
               total numeric, avg_per_night numeric, complete boolean, tracked boolean, available int, stop_sale boolean, priced boolean)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT * FROM ops_private.search_hotel_offers(_check_in, _check_out, _governorate, _destination, _q, _stars, _meal_plan, _currency, _customer,
    _rooms, _max_avg, _only_available) $$;
REVOKE ALL ON FUNCTION public.search_hotel_offers(date,date,uuid,uuid,text,int,text,text,uuid,int,numeric,boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_hotel_offers(date,date,uuid,uuid,text,int,text,text,uuid,int,numeric,boolean) TO authenticated, service_role;
