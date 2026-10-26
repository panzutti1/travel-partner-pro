-- Hotels B2: quote and add-stay on the nightly rate calendar, with allotment checks.

CREATE OR REPLACE FUNCTION ops_private.quote_stay(_accommodation uuid, _supplier uuid, _customer uuid, _check_in date, _check_out date,
                                                  _meal_plan text, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  n int; sell jsonb; cost jsonb; av jsonb; issues text[] := '{}'; can_cost boolean := public.access_can('supplier_costs.view');
  cost_complete jsonb := '{}'; k text;
BEGIN
  IF NOT (public.access_can('rates.view') OR public.access_can('reservations.create') OR public.access_can('reservations.edit')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الأسعار' USING ERRCODE = '42501';
  END IF;
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in THEN
    RAISE EXCEPTION 'تاريخ المغادرة يجب أن يكون بعد تاريخ الوصول' USING ERRCODE = '22023';
  END IF;
  n := _check_out - _check_in;
  IF n > 60 THEN RAISE EXCEPTION 'مدة الإقامة لا تتجاوز 60 ليلة' USING ERRCODE = '22023'; END IF;

  sell := ops_private.price_summary('sell', _accommodation, NULL, _customer, _meal_plan, _currency, _check_in, _check_out);
  IF _supplier IS NOT NULL THEN
    cost := ops_private.price_summary('cost', _accommodation, _supplier, NULL, _meal_plan, _currency, _check_in, _check_out);
    FOR k IN SELECT key FROM jsonb_each(cost) WHERE key NOT LIKE '\_%' LOOP
      cost_complete := cost_complete || jsonb_build_object(k, coalesce((cost->k->>'complete')::boolean, false));
    END LOOP;
  END IF;
  SELECT coalesce(jsonb_object_agg(a.room_code, jsonb_build_object('tracked', a.tracked_nights = n, 'tracked_nights', a.tracked_nights,
           'available', a.min_available, 'stop_sale', a.stop_sale)), '{}'::jsonb)
    INTO av FROM ops_private.availability(_accommodation, _check_in, _check_out) a;

  IF (sell->>'_uncovered')::int = n THEN
    issues := array_append(issues, 'لا يوجد سعر بيع لهذا الفندق في هذه الفترة بنظام الوجبات والعملة المختارين؛ أرسل طلب تسعير لفريق التعاقدات.'::text);
  ELSIF (sell->>'_uncovered')::int > 0 THEN
    issues := array_append(issues, format('%s ليلة بدون سعر بيع؛ أكمل الأسعار أو أدخل السعر يدويًا.', sell->>'_uncovered'));
  END IF;
  IF _supplier IS NOT NULL AND (cost->>'_uncovered')::int > 0 THEN
    issues := array_append(issues, 'لا يوجد سعر تكلفة من هذا المورد لكل الليالي.'::text);
  END IF;

  RETURN jsonb_build_object(
    'nights', n,
    'sell', sell,
    'cost', CASE WHEN can_cost THEN cost END,
    'cost_found', _supplier IS NOT NULL AND (cost->>'_uncovered')::int = 0,
    'cost_complete', cost_complete,
    'availability', av,
    'issues', to_jsonb(issues));
END $$;

-- _rooms: [{"room_type_id": uuid, "qty": int, "sell_unit": number|null}]  (sell_unit = manual price per night, same every night)
-- _child_sell_unit: manual child price per night. _manual_costs (supplier_costs.view only): {"rooms": {"DBL": per-night}, "child": per-night}
CREATE OR REPLACE FUNCTION ops_private.reservation_add_stay(
  _reservation uuid, _accommodation uuid, _supplier uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
  _rooms jsonb, _children int, _child_sell_unit numeric, _free_rooms numeric, _sell_adjustment numeric, _adjustment_reason text,
  _price_note text, _manual_costs jsonb, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.reservations := ops_private.res_lock(_reservation);
  n int; sp jsonb; cp jsonb; item jsonb; rt public.room_types; q int; sid uuid;
  rate_one numeric; manual_unit numeric; sell_tot numeric; nightly jsonb; cost_one numeric;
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
      IF rate_one IS NULL THEN manual := true; ELSIF manual_unit * n < rate_one THEN below := true; END IF;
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
      INSERT INTO public.reservation_stay_rooms(stay_id, room_type_id, room_type_code, qty, sell_unit, sell_total, nightly_sell)
      VALUES (sid, rt.id, rt.code, q, round(sell_tot / q / n, 2), sell_tot, nightly);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'نوع الغرفة % مكرر في نفس البند', rt.code USING ERRCODE = '23505';
    END;
    rooms_qty := rooms_qty || jsonb_build_object(rt.id::text, q);
  END LOOP;

  -- children (price per child per night)
  IF kids > 0 THEN
    child_rate := CASE WHEN coalesce((sp->'_child'->>'complete')::boolean, false) THEN (sp->'_child'->>'total')::numeric END;
    IF _child_sell_unit IS NOT NULL THEN
      child_sell := round(_child_sell_unit * n, 2) * kids;
      IF child_rate IS NULL THEN manual := true; ELSIF _child_sell_unit * n < child_rate THEN below := true; END IF;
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
    RAISE EXCEPTION 'السعر أقل من السعر المعتمد أو من التكلفة أو يدوي بدون سعر معتمد؛ يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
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
    price_source = CASE WHEN manual THEN 'manual' ELSE 'rate' END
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
