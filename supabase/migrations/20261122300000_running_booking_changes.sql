-- حجز شغّال (اتأكد تسكينه) لسه مدته ما خلصتش (owner 2026-11-22): يقبل تعديل وفترة جديدة على نفس المجموعة،
-- وتمديد غرفة ساكنة = فترة جديدة تبدأ من خروجها الحالي (الغرفة نفسها ما بتتغيرش).
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend(uuid,jsonb,text)'::regprocedure);
  d2 := replace(d, 'b := ops_private.hb_lock(_reservation, ARRAY[''awaiting'',''hotel_confirmation'',''confirmed'']);',
    'b := ops_private.hb_lock(_reservation, ARRAY[''awaiting'',''hotel_confirmation'',''confirmed'',''checked_in'']);
  IF b.stage = ''checked_in'' AND coalesce((SELECT s0.check_out FROM public.reservation_stays s0 WHERE s0.id = b.stay_id), ops_private.hb_today()) < ops_private.hb_today() THEN
    RAISE EXCEPTION ''الحجز ده خلصت مدته'' USING ERRCODE = ''23514'';
  END IF;');
  IF d2 = d THEN RAISE EXCEPTION 'hb_amend patch did not match'; END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.hb_room_move(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  d2 := replace(d, 'b := ops_private.hb_lock(_reservation, ARRAY[''hotel_confirmation'', ''confirmed'']);',
                   'b := ops_private.hb_lock(_reservation, ARRAY[''hotel_confirmation'', ''confirmed'', ''checked_in'']);');
  IF d2 = d THEN RAISE EXCEPTION 'hb_room_move lock patch did not match'; END IF;
  d := d2;
  d2 := replace(d, 'AND w.status = ''in'') THEN', 'AND w.status = ''in'') AND _in < st.check_out THEN');
  IF d2 = d THEN RAISE EXCEPTION 'hb_room_move in-check patch did not match'; END IF;
  d := d2;
  d2 := replace(d, E'  IF room_total = 1 THEN\n    UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + cf,',
$x$  IF _in >= st.check_out AND EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation AND w.room_type_id = _room_type
                                         AND w.unit_idx = _unit AND w.status = 'in') THEN
    -- تمديد غرفة ساكنة: فترة جديدة بعد خروجها الحالي على نفس مجموعة الحجز، والغرفة الحالية زي ما هي
    IF b.stage = 'checked_in' AND st.check_out < ops_private.hb_today() THEN RAISE EXCEPTION 'الحجز ده خلصت مدته' USING ERRCODE = '23514'; END IF;
    p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', cur, 'into', _reservation, 'passengers', '[]'::jsonb,
           'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', st.accommodation_id, 'check_in', _in, 'check_out', _out,
                    'meal_plan', st.meal_plan, 'currency', cur,
                    'rooms', jsonb_build_array(jsonb_build_object('room_type_id', _room_type, 'qty', 1,
                         'info', jsonb_build_array(jsonb_build_object('name', guest, 'phone', gphone, 'notes', gnote)))))),
           'payment', jsonb_build_object('use_balance', '{}'::jsonb, 'due_date', _pay_date, 'rest_way', _pay_way));
    out := ops_private.ub_create(p);
    new_id := (out->'bookings'->0->>'id')::uuid; new_ref := out->'bookings'->0->>'ref';
    IF new_id IS NOT NULL THEN
      IF round(new_sell, 2) <> round(coalesce((q->>'list_sell')::numeric, -1), 2) THEN PERFORM ops_private.hb_apply_total(new_id, new_sell); END IF;
      UPDATE public.reservation_stay_rooms SET child_ages = jsonb_build_array(gkids)
       WHERE stay_id = (SELECT stay_id FROM public.hotel_bookings WHERE reservation_id = new_id) AND room_type_id = _room_type;
      IF _pay_date IS NOT NULL THEN
        UPDATE public.reservations SET customer_due_date = _pay_date, customer_pay_way = coalesce(_pay_way, customer_pay_way) WHERE id = new_id;
      END IF;
    END IF;
    PERFORM ops_private.res_event(_reservation, 'room_extended', 'stay', st.id, why,
      jsonb_build_object('room_type', _room_type, 'unit', _unit, 'to', jsonb_build_object('in', _in, 'out', _out), 'new_booking', new_ref, 'sell', new_sell));
    RETURN jsonb_build_object('mode', 'extension', 'new_booking', new_ref, 'new_id', new_id, 'sell', new_sell, 'owes', round(new_sell, 2), 'credit_left', 0);
  END IF;

  IF room_total = 1 THEN
    UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + cf,$x$);
  IF d2 = d THEN RAISE EXCEPTION 'hb_room_move extension patch did not match'; END IF;
  EXECUTE d2;
END $m$;
