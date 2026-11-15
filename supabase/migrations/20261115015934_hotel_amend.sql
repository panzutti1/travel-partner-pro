-- Changing a booked hotel from the same card as «إنشاء حجز» (owner, 2026-11-15):
--   * nights that stay (same room type, same meal plan) keep the price agreed for them; new nights,
--     new room types or a new meal plan are priced at today's list (sell and cost alike)
--   * a confirmed booking whose dates / rooms / meal / children change goes back to «مستني المورد»
--     (its voucher gets a «pending» version until the hotel confirms again)
--   * another hotel = the old one is cancelled with no fees and the new one is booked in the same
--     booking; what the customer paid moves to the new hotel
--   * money above the new price goes back to the customer's balance (and above the new cost, the
--     supplier owes it back), like a cancellation

-- ---------------------------------------------------------------------------------------------
-- prices per room type for a changed stay (no permission check: callers check)
CREATE OR REPLACE FUNCTION ops_private.hb_amend_plan(_reservation uuid, _p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; r public.reservations; c public.reservation_stay_costs;
        ci date; co date; meal text; n int; sp jsonb; cp jsonb; item jsonb; rt public.room_types; rm public.reservation_stay_rooms;
        q int; d date; keep boolean; same_meal boolean; on_n int; s numeric; mn numeric; k numeric; kept int;
        tot numeric; mtot numeric; ktot numeric; s_ok boolean; k_ok boolean; nights jsonb; out jsonb := '{}'; av jsonb;
        old_s numeric; old_m numeric; old_k numeric;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  IF st.id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  ci := coalesce(nullif(_p->>'check_in', '')::date, st.check_in);
  co := coalesce(nullif(_p->>'check_out', '')::date, st.check_out);
  meal := coalesce(_p->>'meal_plan', st.meal_plan);
  n := co - ci;
  IF n < 1 OR n > 60 THEN RAISE EXCEPTION 'عدد الليالي لازم يكون من 1 لـ 60' USING ERRCODE = '22023'; END IF;
  same_meal := meal IS NOT DISTINCT FROM st.meal_plan;
  on_n := st.check_out - st.check_in;
  sp := ops_private.price_summary('sell', st.accommodation_id, NULL, r.customer_party_id, meal, st.currency, ci, co);
  cp := ops_private.price_summary('cost', st.accommodation_id, st.supplier_party_id, NULL, meal, st.currency, ci, co);

  FOR item IN SELECT value FROM jsonb_array_elements(coalesce(_p->'rooms', '[]'::jsonb)) LOOP
    q := coalesce((item->>'qty')::int, 0);
    CONTINUE WHEN q <= 0;
    SELECT * INTO rt FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    IF rt.id IS NULL THEN RAISE EXCEPTION 'نوع غرفة غير معروف' USING ERRCODE = '23503'; END IF;
    SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = rt.id;
    IF rm.id IS NOT NULL THEN
      old_s := round(rm.sell_total / rm.qty / on_n, 2);
      old_m := round(coalesce(rm.min_total, rm.sell_total) / rm.qty / on_n, 2);
      old_k := coalesce((c.room_costs->>rm.room_type_code)::numeric,
                        round((c.room_cost_totals->>rm.room_type_code)::numeric / rm.qty / on_n, 2));
    END IF;
    tot := 0; mtot := 0; ktot := 0; s_ok := true; k_ok := true; kept := 0; nights := '[]';
    FOR d IN SELECT g::date FROM generate_series(ci, co - 1, interval '1 day') g LOOP
      keep := same_meal AND rm.id IS NOT NULL AND d >= st.check_in AND d < st.check_out;
      IF keep THEN
        -- the agreed price of that night (per night when known, else the stay's average)
        s := coalesce((SELECT (x->>'price')::numeric FROM jsonb_array_elements(coalesce(rm.nightly_sell, '[]')) x
                        WHERE x->>'date' = d::text LIMIT 1), old_s);
        mn := least(old_m, s);
        k := coalesce((SELECT (x->>'price')::numeric FROM jsonb_array_elements(coalesce(c.nightly_cost->rm.room_type_code, '[]')) x
                        WHERE x->>'date' = d::text LIMIT 1), old_k);
        kept := kept + 1;
      ELSE
        SELECT (x->>'price')::numeric, coalesce((x->>'min')::numeric, (x->>'price')::numeric) INTO s, mn
          FROM jsonb_array_elements(coalesce(sp->rt.code->'nights', '[]')) x WHERE x->>'date' = d::text LIMIT 1;
        SELECT (x->>'price')::numeric INTO k
          FROM jsonb_array_elements(coalesce(cp->rt.code->'nights', '[]')) x WHERE x->>'date' = d::text LIMIT 1;
      END IF;
      IF s IS NULL THEN s_ok := false; ELSE tot := tot + s; mtot := mtot + coalesce(mn, s); END IF;
      IF k IS NULL THEN k_ok := false; ELSE ktot := ktot + k; END IF;
      nights := nights || jsonb_build_object('date', d, 'price', s, 'cost', k, 'kept', keep);
      s := NULL; mn := NULL; k := NULL;
    END LOOP;
    out := out || jsonb_build_object(rt.code, jsonb_build_object('room_type_id', rt.id, 'code', rt.code, 'name', rt.name_ar,
      'qty', q, 'complete', s_ok, 'cost_complete', k_ok,
      'total', CASE WHEN s_ok THEN round(tot, 2) END, 'min_total', CASE WHEN s_ok THEN round(mtot, 2) END,
      'cost_total', CASE WHEN k_ok THEN round(ktot, 2) END, 'kept_nights', kept, 'nights', nights));
    rm := NULL; old_s := NULL; old_m := NULL; old_k := NULL;
  END LOOP;
  RETURN jsonb_build_object('check_in', ci, 'check_out', co, 'nights', n, 'meal_plan', meal, 'currency', st.currency, 'rooms', out);
END $$;

-- what the card shows while editing (selling side only)
CREATE OR REPLACE FUNCTION ops_private.hb_amend_quote(_reservation uuid, _p jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pl jsonb; out jsonb := '{}'; k text; v jsonb;
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  pl := ops_private.hb_amend_plan(_reservation, _p);
  FOR k, v IN SELECT key, value FROM jsonb_each(pl->'rooms') LOOP
    out := out || jsonb_build_object(k, jsonb_build_object('complete', v->'complete', 'total', v->'total',
      'min_total', v->'min_total', 'kept_nights', v->'kept_nights',
      'nights', (SELECT jsonb_agg(x - 'cost') FROM jsonb_array_elements(v->'nights') x)));
  END LOOP;
  RETURN pl - 'rooms' || jsonb_build_object('rooms', out);
END $$;

-- ---------------------------------------------------------------------------------------------
-- after a price goes down: what the customer paid above it goes back to its balance, and what we
-- paid the supplier above the new cost becomes due back from the supplier
CREATE OR REPLACE FUNCTION ops_private.hb_release_over(_reservation uuid, _why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; cur text; sell numeric; cost numeric; keep numeric; al public.fin_allocations; d public.fin_documents;
        back_c numeric := 0; back_s numeric := 0;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT t.currency, t.sell_total, t.cost_total INTO cur, sell, cost
    FROM public.reservation_line_totals t WHERE t.reservation_id = _reservation AND t.line_id = coalesce(b.stay_id, b.extra_id);
  PERFORM set_config('vx.sys_alloc', 'on', true);
  IF (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
       WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = cur) > coalesce(sell, 0) THEN
    keep := coalesce(sell, 0);
    FOR al IN SELECT * FROM public.fin_allocations
               WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = cur
               ORDER BY created_at FOR UPDATE LOOP
      IF keep >= al.amount THEN keep := keep - al.amount; CONTINUE; END IF;
      UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
             release_reason = 'تعديل الحجز: ' || _why WHERE id = al.id;
      back_c := back_c + al.amount - keep;
      IF keep > 0 THEN
        SELECT * INTO d FROM public.fin_documents WHERE id = al.document_id;
        PERFORM fin_private.alloc(d, _reservation, keep, 'بعد تعديل الحجز');
        keep := 0;
      END IF;
    END LOOP;
  END IF;
  IF cost IS NOT NULL AND (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
       WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur) > cost THEN
    keep := cost;
    FOR al IN SELECT * FROM public.fin_allocations
               WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur
               ORDER BY created_at FOR UPDATE LOOP
      IF keep >= al.amount THEN keep := keep - al.amount; CONTINUE; END IF;
      UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
             release_reason = 'تعديل الحجز: ' || _why WHERE id = al.id;
      back_s := back_s + al.amount - keep;
      IF keep > 0 THEN
        SELECT * INTO d FROM public.fin_documents WHERE id = al.document_id;
        PERFORM fin_private.alloc(d, _reservation, keep, 'بعد تعديل الحجز');
        keep := 0;
      END IF;
    END LOOP;
  END IF;
  PERFORM set_config('vx.sys_alloc', '', true);
  RETURN jsonb_build_object('back_to_customer', back_c, 'due_from_supplier', back_s, 'currency', cur);
END $$;

-- ---------------------------------------------------------------------------------------------
-- contracted hotel: dates, meal plan, rooms (+ names, children), agreed price, extras / discounts
CREATE OR REPLACE FUNCTION ops_private.hb_amend(_reservation uuid, _p jsonb, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; r public.reservations; c public.reservation_stay_costs;
        ci date; co date; meal text; n int; pl jsonb; item jsonb; v jsonb; rt public.room_types; rm public.reservation_stay_rooms;
        q int; names text[]; want uuid[] := '{}'; all_rooms jsonb := '{}'; rc jsonb := '{}'; rct jsonb := '{}'; nc jsonb := '{}';
        before jsonb; after jsonb; kids_before jsonb; m_before numeric; m_after numeric; alloc jsonb; why text := btrim(coalesce(_reason, ''));
        hotel_changed boolean; money_changed boolean; t record; xa jsonb; rel jsonb; stage_to text;
        sold numeric := nullif(_p->>'sell_total', '')::numeric;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  IF b.kind <> 'hotel' OR b.stay_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id FOR UPDATE;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id FOR UPDATE;
  IF jsonb_typeof(_p->'rooms') <> 'array' OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_p->'rooms') x WHERE coalesce((x->>'qty')::int, 0) > 0) THEN
    RAISE EXCEPTION 'الحجز يحتاج غرفة واحدة على الأقل؛ لإلغاء الحجز استخدم الإلغاء' USING ERRCODE = '23514';
  END IF;
  ci := coalesce(nullif(_p->>'check_in', '')::date, st.check_in);
  co := coalesce(nullif(_p->>'check_out', '')::date, st.check_out);
  meal := coalesce(_p->>'meal_plan', st.meal_plan);
  n := co - ci;
  IF n < 1 OR n > 60 THEN RAISE EXCEPTION 'عدد الليالي لازم يكون من 1 لـ 60' USING ERRCODE = '22023'; END IF;
  IF ci <> st.check_in AND ci < ops_private.hb_today() THEN
    RAISE EXCEPTION 'تاريخ الوصول الجديد فات' USING ERRCODE = '22023';
  END IF;

  SELECT jsonb_build_object('check_in', st.check_in, 'check_out', st.check_out, 'meal_plan', st.meal_plan,
           'rooms', coalesce((SELECT jsonb_object_agg(room_type_code, qty) FROM public.reservation_stay_rooms WHERE stay_id = st.id), '{}'))
    INTO before;
  kids_before := ops_private.hb_kids_sig(st.id);
  m_before := (ops_private.hb_money(_reservation)).due;

  pl := ops_private.hb_amend_plan(_reservation, jsonb_build_object('check_in', ci, 'check_out', co, 'meal_plan', meal, 'rooms', _p->'rooms'));
  FOR v IN SELECT value FROM jsonb_each(pl->'rooms') LOOP
    IF NOT (v->>'complete')::boolean THEN
      RAISE EXCEPTION 'لا يوجد سعر بيع للغرفة % لكل ليالي الإقامة', v->>'name' USING ERRCODE = '23514';
    END IF;
    IF NOT (v->>'cost_complete')::boolean THEN
      RAISE EXCEPTION 'لا يوجد سعر تكلفة للغرفة % لكل ليالي الإقامة؛ تواصل مع التعاقدات', v->>'name' USING ERRCODE = '23514';
    END IF;
  END LOOP;

  UPDATE public.reservation_stays SET check_in = ci, check_out = co, meal_plan = meal WHERE id = st.id;

  -- rooms: what was sent is the whole list
  FOR item IN SELECT value FROM jsonb_array_elements(_p->'rooms') LOOP
    q := coalesce((item->>'qty')::int, 0);
    CONTINUE WHEN q <= 0;
    IF q > 500 THEN RAISE EXCEPTION 'عدد الغرف غير صالح' USING ERRCODE = '22023'; END IF;
    SELECT * INTO rt FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    IF rt.id = ANY (want) THEN RAISE EXCEPTION 'نوع الغرفة % مكرر', rt.name_ar USING ERRCODE = '23505'; END IF;
    want := want || rt.id;
    v := pl->'rooms'->rt.code;
    SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = rt.id FOR UPDATE;
    names := CASE WHEN item ? 'guest_names' THEN ops_private.hb_names(item->'guest_names', q)
                  WHEN rm.id IS NOT NULL THEN ops_private.hb_names(to_jsonb(rm.guest_names), q)
                  ELSE ops_private.hb_names('[]'::jsonb, q) END;
    IF rm.id IS NOT NULL THEN
      UPDATE public.reservation_stay_rooms SET qty = q, guest_names = names,
             sell_total = (v->>'total')::numeric * q, sell_unit = round((v->>'total')::numeric / n, 2),
             nightly_sell = (SELECT coalesce(jsonb_agg(jsonb_build_object('date', x->>'date', 'price', (x->>'price')::numeric)), '[]')
                               FROM jsonb_array_elements(v->'nights') x),
             min_total = (v->>'min_total')::numeric * q
       WHERE id = rm.id;
    ELSE
      INSERT INTO public.reservation_stay_rooms(stay_id, room_type_id, room_type_code, qty, sell_unit, sell_total, nightly_sell, min_total, guest_names)
      VALUES (st.id, rt.id, rt.code, q, round((v->>'total')::numeric / n, 2), (v->>'total')::numeric * q,
              (SELECT coalesce(jsonb_agg(jsonb_build_object('date', x->>'date', 'price', (x->>'price')::numeric)), '[]')
                 FROM jsonb_array_elements(v->'nights') x),
              (v->>'min_total')::numeric * q, names);
    END IF;
    rc := rc || jsonb_build_object(rt.code, round((v->>'cost_total')::numeric / n, 2));
    rct := rct || jsonb_build_object(rt.code, (v->>'cost_total')::numeric * q);
    nc := nc || jsonb_build_object(rt.code, (SELECT coalesce(jsonb_agg(jsonb_build_object('date', x->>'date', 'price', (x->>'cost')::numeric, 'min', (x->>'cost')::numeric)), '[]')
                                              FROM jsonb_array_elements(v->'nights') x));
    all_rooms := all_rooms || jsonb_build_object(rt.id::text, q);
    rm := NULL;
  END LOOP;
  DELETE FROM public.reservation_stay_rooms WHERE stay_id = st.id AND NOT (room_type_id = ANY (want));
  UPDATE public.reservation_stay_costs SET room_costs = rc, room_cost_totals = rct, nightly_cost = nc WHERE stay_id = st.id;

  -- children (ages per room) and their price for the new dates
  UPDATE public.reservation_stay_rooms x SET child_ages = ops_private.hb_child_ages(x.child_ages, x.qty, x.room_type_id) WHERE x.stay_id = st.id;
  FOR item IN SELECT value FROM jsonb_array_elements(_p->'rooms') LOOP
    CONTINUE WHEN NOT (item ? 'children') OR coalesce((item->>'qty')::int, 0) <= 0;
    UPDATE public.reservation_stay_rooms x SET child_ages = ops_private.hb_child_ages(item->'children', x.qty, x.room_type_id)
     WHERE x.stay_id = st.id AND x.room_type_id = (item->>'room_type_id')::uuid;
  END LOOP;
  IF ops_private.hb_kids_sig(st.id) IS DISTINCT FROM kids_before OR ci <> st.check_in OR co <> st.check_out
     OR meal IS DISTINCT FROM st.meal_plan THEN
    PERFORM ops_private.hb_children_price(st.id);
  END IF;

  alloc := ops_private.take_allotment(st.accommodation_id, all_rooms, ci, co, st.id);
  IF jsonb_array_length(alloc->'overbooked') > 0 AND NOT public.access_can('reservations.approve') THEN
    RAISE EXCEPTION 'لا توجد غرف متاحة كافية: % ليلة % (المتاح %، المطلوب %)',
      alloc->'overbooked'->0->>'code', alloc->'overbooked'->0->>'date', alloc->'overbooked'->0->>'available', alloc->'overbooked'->0->>'requested'
      USING ERRCODE = '23514';
  END IF;

  -- extras and discounts (what was sent replaces what was there)
  IF _p ? 'addons' THEN
    xa := ops_private.ub_addons(_p->'addons');
    IF (xa->>'any')::boolean THEN
      PERFORM ops_private.hb_set_addons(st.id, _p->'addons');
    ELSE
      UPDATE public.reservation_stays SET addons = '{}', addons_sell = 0 WHERE id = st.id;
      UPDATE public.reservation_stay_costs SET addons = '{}', addons_cost = 0 WHERE stay_id = st.id;
    END IF;
  END IF;
  IF sold IS NOT NULL THEN
    PERFORM ops_private.hb_apply_total(_reservation, sold);
  ELSE
    UPDATE public.reservation_stays SET price_note = '' WHERE id = st.id AND price_note = 'سعر البيع المتفق مع العميل'
       AND (before->'rooms') IS DISTINCT FROM (SELECT jsonb_object_agg(room_type_code, qty) FROM public.reservation_stay_rooms WHERE stay_id = st.id);
  END IF;
  SELECT sell_total, cost_total INTO t FROM public.reservation_line_totals WHERE line_id = st.id;
  IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع بعد التعديل (% %) أقل من التكلفة (%)؛ محتاج موافقة على الخصم', t.sell_total, st.currency, t.cost_total
      USING ERRCODE = '23514';
  END IF;

  UPDATE public.reservations SET adults = (SELECT coalesce(sum(x.qty * coalesce(rt2.base_occupancy, 2)), 0)
                                            FROM public.reservation_stay_rooms x JOIN public.room_types rt2 ON rt2.id = x.room_type_id
                                           WHERE x.stay_id = st.id)
   WHERE id = _reservation;

  SELECT jsonb_build_object('check_in', ci, 'check_out', co, 'meal_plan', meal,
           'rooms', coalesce((SELECT jsonb_object_agg(room_type_code, qty) FROM public.reservation_stay_rooms WHERE stay_id = st.id), '{}'))
    INTO after;
  m_after := (ops_private.hb_money(_reservation)).due;
  hotel_changed := before IS DISTINCT FROM after OR ops_private.hb_kids_sig(st.id) IS DISTINCT FROM kids_before;
  money_changed := m_before IS DISTINCT FROM m_after;
  IF NOT hotel_changed AND NOT money_changed THEN
    PERFORM ops_private.res_event(_reservation, 'guest_names_saved', 'stay', st.id, '', '{}');
    RETURN jsonb_build_object('changed', false, 'due', m_after, 'stage', b.stage);
  END IF;
  IF why = '' AND b.stage <> 'awaiting' THEN RAISE EXCEPTION 'اكتب سبب التعديل' USING ERRCODE = '23514'; END IF;

  rel := ops_private.hb_release_over(_reservation, why);
  stage_to := b.stage;
  IF hotel_changed AND b.stage = 'confirmed' THEN
    stage_to := 'hotel_confirmation';
    UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', hotel_confirmed_at = NULL, hotel_confirmed_by = NULL
     WHERE reservation_id = _reservation;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'hotel_amended', 'stay', st.id, why,
    jsonb_build_object('before', before, 'after', after, 'due_before', m_before, 'due_after', m_after,
                       'stage', b.stage, 'stage_after', stage_to, 'back_to_customer', rel->'back_to_customer',
                       'due_from_supplier', rel->'due_from_supplier'));
  RETURN jsonb_build_object('changed', true, 'due', m_after, 'stage', stage_to,
                            'back_to_customer', rel->'back_to_customer', 'currency', rel->'currency');
END $$;

-- ---------------------------------------------------------------------------------------------
-- outside hotel: same hotel and channel; dates, meal plan, rooms with their night prices, extras
CREATE OR REPLACE FUNCTION ops_private.hb_amend_external(_reservation uuid, _ln jsonb, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; r public.reservations; ci date; co date; xr jsonb; xa jsonb;
        cost numeric; sell numeric; det jsonb; before jsonb; after jsonb; m_before numeric; m_after numeric; rel jsonb;
        why text := btrim(coalesce(_reason, '')); stage_to text; hotel_changed boolean; old_cost numeric; old_sell numeric;
        old_n int; room_s numeric; room_k numeric;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  IF e.id IS NULL OR e.service_kind <> 'hotel' THEN RAISE EXCEPTION 'الحجز ده مش فندق خارجي' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  ci := (_ln->>'check_in')::date; co := (_ln->>'check_out')::date;
  IF ci IS NULL OR co IS NULL OR co <= ci THEN RAISE EXCEPTION 'حدد تاريخ الدخول والخروج للفندق الخارجي' USING ERRCODE = '22023'; END IF;
  IF ci <> e.service_date AND ci < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الوصول الجديد فات' USING ERRCODE = '22023'; END IF;
  before := jsonb_build_object('check_in', e.details->>'check_in', 'check_out', e.details->>'check_out',
                               'meal_plan', e.details->>'meal_plan', 'rooms', e.details->'room_lines');
  m_before := (ops_private.hb_money(_reservation)).due;
  old_sell := e.sell_unit * e.qty;
  SELECT cost_unit INTO old_cost FROM public.reservation_extra_costs WHERE extra_id = e.id;

  xr := ops_private.ext_hotel_rooms(_ln->'room_lines', co - ci);
  cost := (xr->>'cost')::numeric; sell := (xr->>'sell')::numeric;
  det := (e.details - 'addons' - 'addons_cost') || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights',
           'check_in', ci, 'check_out', co, 'meal_plan', coalesce(_ln->>'meal_plan', e.details->>'meal_plan', ''),
           'rooms', xr->>'text');
  IF jsonb_typeof(_ln->'addons') = 'object' THEN
    xa := ops_private.ub_addons(_ln->'addons');
    IF (xa->>'any')::boolean THEN
      cost := cost + (xa->>'cost_delta')::numeric;
      sell := sell + (xa->>'sell_delta')::numeric;
      IF sell <= 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الفندق' USING ERRCODE = '23514'; END IF;
      IF cost < 0 THEN RAISE EXCEPTION 'خصم الفندق أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
      det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
    END IF;
  ELSIF e.details ? 'addons' OR e.details ? 'addons_cost' THEN
    -- extras not sent: keep them (their effect = the old price minus the old rooms)
    old_n := greatest(coalesce((e.details->>'nights')::int,
               (ops_private.voucher_date(e.details->>'check_out') - ops_private.voucher_date(e.details->>'check_in'))), 1);
    SELECT coalesce(sum((x->>'sell_night')::numeric * (x->>'qty')::int), 0) * old_n,
           coalesce(sum((x->>'cost_night')::numeric * (x->>'qty')::int), 0) * old_n
      INTO room_s, room_k FROM jsonb_array_elements(coalesce(e.details->'room_lines', '[]')) x;
    sell := sell + (old_sell - room_s);
    cost := cost + (coalesce(old_cost, 0) - room_k);
    det := det || jsonb_build_object('addons', e.details->'addons', 'addons_cost', e.details->'addons_cost');
  END IF;
  IF sell < cost AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع (%) أقل من التكلفة (%)؛ محتاج موافقة على الخصم', sell, cost USING ERRCODE = '23514';
  END IF;

  after := jsonb_build_object('check_in', ci::text, 'check_out', co::text, 'meal_plan', det->>'meal_plan', 'rooms', xr->'lines');
  hotel_changed := before->>'check_in' IS DISTINCT FROM after->>'check_in' OR before->>'check_out' IS DISTINCT FROM after->>'check_out'
                   OR coalesce(before->>'meal_plan', '') IS DISTINCT FROM coalesce(after->>'meal_plan', '')
                   OR (SELECT coalesce(jsonb_agg(jsonb_build_object('room', x->>'room', 'qty', (x->>'qty')::int)), '[]') FROM jsonb_array_elements(coalesce(before->'rooms', '[]')) x)
                      IS DISTINCT FROM (SELECT coalesce(jsonb_agg(jsonb_build_object('room', x->>'room', 'qty', (x->>'qty')::int)), '[]') FROM jsonb_array_elements(after->'rooms') x);
  IF NOT hotel_changed AND round(sell, 2) = round(old_sell, 2) AND round(cost, 2) = round(coalesce(old_cost, 0), 2) THEN
    RETURN jsonb_build_object('changed', false, 'due', m_before, 'stage', b.stage);
  END IF;
  IF why = '' AND b.stage <> 'awaiting' THEN RAISE EXCEPTION 'اكتب سبب التعديل' USING ERRCODE = '23514'; END IF;

  UPDATE public.reservation_extras SET service_date = ci, details = det, qty = 1, sell_unit = round(sell, 2) WHERE id = e.id;
  UPDATE public.reservation_extra_costs SET cost_unit = round(cost, 2) WHERE extra_id = e.id;
  IF NOT FOUND THEN INSERT INTO public.reservation_extra_costs(extra_id, cost_unit) VALUES (e.id, round(cost, 2)); END IF;

  m_after := (ops_private.hb_money(_reservation)).due;
  rel := ops_private.hb_release_over(_reservation, why);
  stage_to := b.stage;
  IF hotel_changed AND b.stage = 'confirmed' THEN
    stage_to := 'hotel_confirmation';
    UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', hotel_confirmed_at = NULL, hotel_confirmed_by = NULL
     WHERE reservation_id = _reservation;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'hotel_amended', 'extra', e.id, why,
    jsonb_build_object('before', before, 'after', after, 'due_before', m_before, 'due_after', m_after,
                       'stage', b.stage, 'stage_after', stage_to, 'back_to_customer', rel->'back_to_customer'));
  RETURN jsonb_build_object('changed', true, 'due', m_after, 'stage', stage_to,
                            'back_to_customer', rel->'back_to_customer', 'currency', rel->'currency');
END $$;

-- ---------------------------------------------------------------------------------------------
-- another hotel: cancel this one with no fees, book the new line (built like «إنشاء حجز») in the same
-- booking, and pay it from what came back to the customer
CREATE OR REPLACE FUNCTION ops_private.hb_switch(_reservation uuid, _reason text, _payload jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; why text := btrim(coalesce(_reason, '')); res jsonb; back numeric;
        cur text; p jsonb; ub jsonb; have numeric; out jsonb;
BEGIN
  PERFORM ops_private.hb_require();
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب تغيير الفندق' USING ERRCODE = '23514'; END IF;
  IF jsonb_typeof(_payload->'lines') <> 'array' OR jsonb_array_length(_payload->'lines') <> 1 THEN
    RAISE EXCEPTION 'اختار الفندق الجديد' USING ERRCODE = '22023';
  END IF;
  IF _payload->'lines'->0->>'type' NOT IN ('hotel', 'external_hotel') THEN
    RAISE EXCEPTION 'الخدمة الجديدة لازم تكون فندق' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  -- a replay of the same request returns what was made the first time
  IF EXISTS (SELECT 1 FROM public.booking_group_adds WHERE idem_key = (_payload->>'idem_key')::uuid) THEN
    RETURN ops_private.ub_create(_payload || jsonb_build_object('into', _reservation));
  END IF;
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  IF b.kind = 'service' AND (SELECT service_kind FROM public.reservation_extras WHERE id = b.extra_id) <> 'hotel' THEN
    RAISE EXCEPTION 'الحجز ده مش فندق' USING ERRCODE = '22023';
  END IF;
  res := ops_private.hb_cancel_settle(_reservation, 'تغيير الفندق: ' || why, 0, 0);
  back := coalesce((res->>'back_to_customer')::numeric, 0);
  cur := res->>'currency';
  p := _payload || jsonb_build_object('into', _reservation);
  IF back > 0 THEN
    have := least(back, coalesce(fin_private.confirmed_credit(r.customer_party_id, cur), 0));
    IF have > 0 THEN
      ub := coalesce(p->'payment'->'use_balance', '{}'::jsonb);
      ub := ub || jsonb_build_object(cur, coalesce((ub->>cur)::numeric, 0) + have);
      p := jsonb_set(p, '{payment}', coalesce(p->'payment', '{}'::jsonb) || jsonb_build_object('use_balance', ub));
    END IF;
  END IF;
  out := ops_private.ub_create(p);
  PERFORM ops_private.res_event(_reservation, 'hotel_switched', NULL, NULL, why,
    jsonb_build_object('to', out->'bookings', 'moved', back, 'currency', cur));
  RETURN out || jsonb_build_object('cancelled', _reservation, 'moved', back, 'currency', cur);
END $$;

-- ---------------------------------------------------------------------------------------------
-- vouchers follow: back to «مستني المورد» → a pending version; confirmed again → «معدّل»
CREATE OR REPLACE FUNCTION ops_private.voucher_on_stage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur public.vouchers;
BEGIN
  IF NEW.stage = OLD.stage THEN RETURN NEW; END IF;
  BEGIN
    IF NEW.stage = 'confirmed' AND OLD.stage NOT IN ('confirmed','checked_in') THEN
      SELECT * INTO cur FROM public.vouchers WHERE reservation_id = NEW.reservation_id AND is_current;
      IF cur.id IS NULL OR cur.status = 'pending' THEN
        PERFORM ops_private.voucher_make(NEW.reservation_id, NULL, cur.kind, cur.lang, cur.extras, NULL, true);
      END IF;
    ELSIF NEW.stage = 'hotel_confirmation' AND OLD.stage = 'confirmed' THEN
      SELECT * INTO cur FROM public.vouchers WHERE reservation_id = NEW.reservation_id AND is_current AND status <> 'cancelled';
      IF cur.id IS NOT NULL THEN
        PERFORM ops_private.voucher_make(NEW.reservation_id, NULL, cur.kind, cur.lang, cur.extras, NULL, true);
      END IF;
    ELSIF NEW.stage = 'cancelled' THEN
      FOR cur IN SELECT * FROM public.vouchers WHERE reservation_id = NEW.reservation_id AND is_current AND status <> 'cancelled' LOOP
        UPDATE public.vouchers SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = 'الحجز اتلغى'
         WHERE id = cur.id;
        INSERT INTO public.voucher_events (voucher_id, event, note) VALUES (cur.id, 'cancelled', 'الحجز اتلغى');
      END LOOP;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'voucher_on_stage: %', SQLERRM;
  END;
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.hotel_booking_amend_quote(_reservation uuid, _p jsonb) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hb_amend_quote(_reservation, _p) $$;
CREATE OR REPLACE FUNCTION public.hotel_booking_amend(_reservation uuid, _p jsonb, _reason text DEFAULT '') RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hb_amend(_reservation, _p, _reason) $$;
CREATE OR REPLACE FUNCTION public.hotel_booking_amend_external(_reservation uuid, _line jsonb, _reason text DEFAULT '') RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hb_amend_external(_reservation, _line, _reason) $$;
CREATE OR REPLACE FUNCTION public.hotel_booking_switch(_reservation uuid, _reason text, _payload jsonb) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hb_switch(_reservation, _reason, _payload) $$;

REVOKE ALL ON FUNCTION ops_private.hb_amend_plan(uuid, jsonb), ops_private.hb_release_over(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.hb_amend_quote(uuid, jsonb), ops_private.hb_amend(uuid, jsonb, text),
  ops_private.hb_amend_external(uuid, jsonb, text), ops_private.hb_switch(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_amend_quote(uuid, jsonb), ops_private.hb_amend(uuid, jsonb, text),
  ops_private.hb_amend_external(uuid, jsonb, text), ops_private.hb_switch(uuid, text, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.hotel_booking_amend_quote(uuid, jsonb), public.hotel_booking_amend(uuid, jsonb, text),
  public.hotel_booking_amend_external(uuid, jsonb, text), public.hotel_booking_switch(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_amend_quote(uuid, jsonb), public.hotel_booking_amend(uuid, jsonb, text),
  public.hotel_booking_amend_external(uuid, jsonb, text), public.hotel_booking_switch(uuid, text, jsonb) TO authenticated;
