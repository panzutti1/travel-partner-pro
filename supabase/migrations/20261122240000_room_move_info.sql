-- التسكين الفعلي: رقم الغرفة واسم النزيل وتليفونه، وتغيير تاريخ غرفة واحدة (من غير موافقة المدير العام).
CREATE TABLE IF NOT EXISTS public.hotel_room_info (
  reservation_id uuid NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  unit_idx int NOT NULL CHECK (unit_idx >= 0),
  room_no text NOT NULL DEFAULT '' CHECK (length(room_no) <= 20),
  PRIMARY KEY (reservation_id, room_type_id, unit_idx)
);
ALTER TABLE public.hotel_room_info ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION ops_private.hb_room_info(_reservation uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('room_type_id', i.room_type_id, 'unit_idx', i.unit_idx, 'room_no', i.room_no,
            'phone', coalesce(rm.guest_phones[i.unit_idx + 1], '')))
     FROM public.hotel_room_info i
     LEFT JOIN public.hotel_bookings b ON b.reservation_id = i.reservation_id
     LEFT JOIN public.reservation_stay_rooms rm ON rm.stay_id = b.stay_id AND rm.room_type_id = i.room_type_id
    WHERE i.reservation_id = _reservation), '[]'::jsonb);
END $$;

-- name / phone / room number of one room (no price, no stage change)
CREATE OR REPLACE FUNCTION ops_private.hb_room_info_set(_reservation uuid, _room_type uuid, _unit int, _guest text, _phone text, _room_no text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE b public.hotel_bookings; rm public.reservation_stay_rooms; names text[]; phones text[]; i int;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting', 'hotel_confirmation', 'confirmed']);
  SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id AND room_type_id = _room_type FOR UPDATE;
  IF rm.id IS NULL OR _unit < 0 OR _unit >= rm.qty THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  names := coalesce(rm.guest_names, '{}'); phones := coalesce(rm.guest_phones, '{}');
  FOR i IN 1 .. rm.qty LOOP
    IF coalesce(array_length(names, 1), 0) < i THEN names := names || ''::text; END IF;
    IF coalesce(array_length(phones, 1), 0) < i THEN phones := phones || ''::text; END IF;
  END LOOP;
  names[_unit + 1] := left(btrim(coalesce(_guest, '')), 120);
  phones[_unit + 1] := left(btrim(coalesce(_phone, '')), 30);
  UPDATE public.reservation_stay_rooms SET guest_names = names, guest_phones = phones WHERE id = rm.id;
  INSERT INTO public.hotel_room_info(reservation_id, room_type_id, unit_idx, room_no)
  VALUES (_reservation, _room_type, _unit, left(btrim(coalesce(_room_no, '')), 20))
  ON CONFLICT (reservation_id, room_type_id, unit_idx) DO UPDATE SET room_no = excluded.room_no;
  PERFORM ops_private.res_event(_reservation, 'room_info_saved', 'stay', b.stay_id, '', jsonb_build_object('room_type', _room_type, 'unit', _unit));
END $$;

-- what moving one room to other dates will cost: the room's price now, the list price for the new dates, its minimum
CREATE OR REPLACE FUNCTION ops_private.hb_room_move_quote(_reservation uuid, _room_type uuid, _unit int, _in date, _out date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; r public.reservations; rm public.reservation_stay_rooms; rt public.room_types;
        sp jsonb; s numeric := 0; mn numeric := 0; ok boolean := true; x jsonb; d date; n int;
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  IF st.id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = _room_type;
  SELECT * INTO rt FROM public.room_types WHERE id = _room_type;
  IF rm.id IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  n := _out - _in;
  IF n < 1 OR n > 60 THEN RAISE EXCEPTION 'عدد الليالي لازم يكون من 1 لـ 60' USING ERRCODE = '22023'; END IF;
  sp := ops_private.price_summary('sell', st.accommodation_id, NULL, r.customer_party_id, st.meal_plan, st.currency, _in, _out);
  FOR d IN SELECT g::date FROM generate_series(_in, _out - 1, interval '1 day') g LOOP
    SELECT x2 INTO x FROM jsonb_array_elements(coalesce(sp->rt.code->'nights', '[]')) x2 WHERE x2->>'date' = d::text LIMIT 1;
    IF x IS NULL OR (x->>'price') IS NULL THEN ok := false;
    ELSE s := s + (x->>'price')::numeric; mn := mn + coalesce((x->>'min')::numeric, (x->>'price')::numeric); END IF;
    x := NULL;
  END LOOP;
  RETURN jsonb_build_object('currency', st.currency, 'nights', n, 'old_sell', round(rm.sell_total / rm.qty, 2),
           'old_nights', st.check_out - st.check_in, 'list_sell', CASE WHEN ok THEN round(s, 2) END, 'min_sell', CASE WHEN ok THEN round(mn, 2) END,
           'priced', ok);
END $$;

-- move ONE room to other dates (owner 2026-11-22): the rest of the booking stays, the room becomes a new booking of the
-- same group at the new dates and price. No manager approval; the customer's and the hotel's fees are recorded.
CREATE OR REPLACE FUNCTION ops_private.hb_room_move(_reservation uuid, _room_type uuid, _unit int, _in date, _out date, _sell numeric,
        _customer_fee numeric, _hotel_fee numeric, _reason text, _pay_way text, _pay_date date) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r public.reservations; b public.hotel_bookings; st public.reservation_stays; rm public.reservation_stay_rooms; q jsonb; why text := btrim(coalesce(_reason, ''));
        cf numeric := round(coalesce(_customer_fee, 0), 2); hf numeric := round(coalesce(_hotel_fee, 0), 2); cur text; kept jsonb := '[]'; kept_n int := 0;
        names text[]; phones text[]; notes text[]; kids jsonb; i int; cnt int; r2 record; res jsonb; back_c numeric := 0; have numeric; p jsonb; out jsonb;
        new_id uuid; new_ref text; new_sell numeric; owes numeric := 0; guest text; gphone text; gnote text; gkids jsonb; room_total int; stage_before text;
        hb_old public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  IF cf < 0 OR hf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF _in IS NULL OR _out IS NULL OR _out <= _in THEN RAISE EXCEPTION 'حدد تاريخ الدخول والخروج الجديد' USING ERRCODE = '22023'; END IF;
  IF _in < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الدخول الجديد فات' USING ERRCODE = '22023'; END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب سبب التغيير' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['hotel_confirmation', 'confirmed']);
  stage_before := b.stage;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id FOR UPDATE;
  SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = _room_type;
  IF rm.id IS NULL OR _unit < 0 OR _unit >= rm.qty THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  IF EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in') THEN
    RAISE EXCEPTION 'الغرفة دي اتسكنت — مينفعش تغيّر تاريخها' USING ERRCODE = '23514';
  END IF;
  IF _in = st.check_in AND _out = st.check_out THEN RAISE EXCEPTION 'نفس تاريخ الحجز — مفيش تغيير' USING ERRCODE = '22023'; END IF;
  cur := st.currency;
  SELECT coalesce(sum(qty), 0) INTO room_total FROM public.reservation_stay_rooms WHERE stay_id = st.id;
  q := ops_private.hb_room_move_quote(_reservation, _room_type, _unit, _in, _out);
  IF _sell IS NULL AND NOT (q->>'priced')::boolean THEN
    RAISE EXCEPTION 'مفيش سعر للفندق في التواريخ دي — اكتب سعر البيع بنفسك' USING ERRCODE = '23514';
  END IF;
  new_sell := coalesce(round(_sell, 2), (q->>'list_sell')::numeric);
  IF (q->>'priced')::boolean AND new_sell < (q->>'min_sell')::numeric - 0.005 AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع % أقل من الحد الأدنى % للغرفة في التواريخ دي', new_sell, q->>'min_sell' USING ERRCODE = '23514';
  END IF;
  guest := coalesce(rm.guest_names[_unit + 1], ''); gphone := coalesce(rm.guest_phones[_unit + 1], ''); gnote := coalesce(rm.guest_notes[_unit + 1], '');
  gkids := coalesce(rm.child_ages->_unit, '[]'::jsonb);

  IF room_total = 1 THEN
    -- الغرفة الوحيدة: التعديل في نفس الحجز
    UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + cf,
           adjustment_reason = CASE WHEN cf > 0 THEN btrim(adjustment_reason || ' غرامة تغيير تاريخ: ' || why) ELSE adjustment_reason END WHERE id = st.id;
    IF hf > 0 THEN
      UPDATE public.reservation_stay_costs SET cost_adjustment = cost_adjustment + hf, cost_note = btrim(cost_note || ' غرامة فندق: ' || why) WHERE stay_id = st.id;
    END IF;
    PERFORM set_config('vx.skip_refund', 'on', true);
    res := ops_private.hb_amend(_reservation, jsonb_build_object('check_in', _in, 'check_out', _out,
             'rooms', jsonb_build_array(jsonb_build_object('room_type_id', _room_type, 'qty', 1)))
             || CASE WHEN _sell IS NOT NULL THEN jsonb_build_object('sell_total', new_sell) ELSE '{}'::jsonb END, why);
    PERFORM set_config('vx.skip_refund', '', true);
    RETURN jsonb_build_object('mode', 'in_place', 'new_booking', NULL, 'amend', res);
  END IF;

  -- باقي الغرف بتفضل بأسمائها وتليفوناتها وأطفالها
  FOR r2 IN SELECT * FROM public.reservation_stay_rooms WHERE stay_id = st.id ORDER BY room_type_code LOOP
    names := '{}'; phones := '{}'; notes := '{}'; kids := '[]'; cnt := 0;
    FOR i IN 0 .. r2.qty - 1 LOOP
      CONTINUE WHEN r2.room_type_id = _room_type AND i = _unit;
      cnt := cnt + 1;
      names := names || coalesce(r2.guest_names[i + 1], '');
      phones := phones || coalesce(r2.guest_phones[i + 1], '');
      notes := notes || coalesce(r2.guest_notes[i + 1], '');
      kids := kids || jsonb_build_array(coalesce(r2.child_ages->i, '[]'::jsonb));
    END LOOP;
    IF cnt > 0 THEN
      kept := kept || jsonb_build_array(jsonb_build_object('room_type_id', r2.room_type_id, 'qty', cnt, 'guest_names', to_jsonb(names), 'children', kids,
                                                            '_phones', to_jsonb(phones), '_notes', to_jsonb(notes)));
    END IF;
  END LOOP;
  UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + cf,
         adjustment_reason = CASE WHEN cf > 0 THEN btrim(adjustment_reason || ' غرامة تغيير تاريخ: ' || why) ELSE adjustment_reason END WHERE id = st.id;
  IF hf > 0 THEN
    UPDATE public.reservation_stay_costs SET cost_adjustment = cost_adjustment + hf, cost_note = btrim(cost_note || ' غرامة فندق: ' || why) WHERE stay_id = st.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'مفيش تكلفة مسجلة للحجز لتسجيل غرامة الفندق' USING ERRCODE = '23514'; END IF;
  END IF;
  PERFORM set_config('vx.skip_refund', 'on', true);
  res := ops_private.hb_amend(_reservation, jsonb_build_object('rooms', (SELECT jsonb_agg(x - '_phones' - '_notes') FROM jsonb_array_elements(kept) x)), why);
  PERFORM set_config('vx.skip_refund', '', true);
  back_c := coalesce((res->>'back_to_customer')::numeric, 0);
  FOR r2 IN SELECT value AS it FROM jsonb_array_elements(kept) LOOP
    UPDATE public.reservation_stay_rooms SET guest_phones = ARRAY(SELECT jsonb_array_elements_text(r2.it->'_phones')),
           guest_notes = ARRAY(SELECT jsonb_array_elements_text(r2.it->'_notes'))
     WHERE stay_id = st.id AND room_type_id = (r2.it->>'room_type_id')::uuid;
  END LOOP;
  IF stage_before = 'confirmed' THEN
    UPDATE public.hotel_bookings SET stage = 'confirmed', hotel_confirmed_at = b.hotel_confirmed_at, hotel_confirmed_by = b.hotel_confirmed_by WHERE reservation_id = _reservation;
  END IF;

  have := least(greatest(back_c, 0), new_sell, coalesce(fin_private.confirmed_credit(r.customer_party_id, cur), 0));
  p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', cur, 'into', _reservation, 'passengers', '[]'::jsonb,
         'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', st.accommodation_id, 'check_in', _in, 'check_out', _out,
                  'meal_plan', st.meal_plan, 'currency', cur,
                  'rooms', jsonb_build_array(jsonb_build_object('room_type_id', _room_type, 'qty', 1,
                       'info', jsonb_build_array(jsonb_build_object('name', guest, 'phone', gphone, 'notes', gnote)))))),
         'payment', jsonb_build_object('use_balance', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE '{}'::jsonb END,
                                       'due_date', _pay_date, 'rest_way', _pay_way));
  out := ops_private.ub_create(p);
  new_id := (out->'bookings'->0->>'id')::uuid; new_ref := out->'bookings'->0->>'ref';
  IF new_id IS NOT NULL THEN
    IF round(new_sell, 2) <> round(coalesce((q->>'list_sell')::numeric, -1), 2) THEN PERFORM ops_private.hb_apply_total(new_id, new_sell); END IF;
    UPDATE public.reservation_stay_rooms SET child_ages = jsonb_build_array(gkids)
     WHERE stay_id = (SELECT stay_id FROM public.hotel_bookings WHERE reservation_id = new_id) AND room_type_id = _room_type;
  END IF;
  owes := greatest(new_sell - have, 0);
  IF owes > 0.005 AND new_id IS NOT NULL AND _pay_date IS NOT NULL THEN
    UPDATE public.reservations SET customer_due_date = _pay_date, customer_pay_way = coalesce(_pay_way, customer_pay_way) WHERE id = new_id;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'room_moved', 'stay', st.id, why,
    jsonb_build_object('room_type', _room_type, 'unit', _unit, 'from', jsonb_build_object('in', st.check_in, 'out', st.check_out),
                       'to', jsonb_build_object('in', _in, 'out', _out), 'new_booking', new_ref, 'sell', new_sell,
                       'customer_fee', cf, 'hotel_fee', hf, 'owes', round(owes, 2)));
  RETURN jsonb_build_object('mode', 'split', 'new_booking', new_ref, 'new_id', new_id, 'sell', new_sell, 'owes', round(owes, 2),
                            'credit_left', round(greatest(back_c - have, 0), 2));
END $function$;

CREATE OR REPLACE FUNCTION public.hotel_room_info(_reservation uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_info(_reservation) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_info_set(_reservation uuid, _room_type uuid, _unit int, _guest text, _phone text, _room_no text)
 RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_info_set(_reservation, _room_type, _unit, _guest, _phone, _room_no) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_move_quote(_reservation uuid, _room_type uuid, _unit int, _in date, _out date) RETURNS jsonb
 LANGUAGE sql STABLE SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_move_quote(_reservation, _room_type, _unit, _in, _out) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_move(_reservation uuid, _room_type uuid, _unit int, _in date, _out date, _sell numeric,
        _customer_fee numeric, _hotel_fee numeric, _reason text, _pay_way text, _pay_date date) RETURNS jsonb
 LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_move(_reservation, _room_type, _unit, _in, _out, _sell, _customer_fee, _hotel_fee, _reason, _pay_way, _pay_date) $f$;
REVOKE ALL ON FUNCTION public.hotel_room_info(uuid), public.hotel_room_info_set(uuid, uuid, int, text, text, text),
  public.hotel_room_move_quote(uuid, uuid, int, date, date),
  public.hotel_room_move(uuid, uuid, int, date, date, numeric, numeric, numeric, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_room_info(uuid), public.hotel_room_info_set(uuid, uuid, int, text, text, text),
  public.hotel_room_move_quote(uuid, uuid, int, date, date),
  public.hotel_room_move(uuid, uuid, int, date, date, numeric, numeric, numeric, text, text, date) TO authenticated;
