-- Rollback-only: a check-in refused for money is asked as an exception, shows on the GM desk, and the GM's
-- approval checks the room in (money unchanged); a refusal leaves the booking as it was. Run after the migration.
BEGIN;
DO $t$
DECLARE emp text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; gm2 text := 'e4902204-e23b-4e4e-b899-d18a0564ec87';
  r uuid := 'a265f47f-607a-4ab8-83ec-86d5a769acc2'; rt text := '5e049137-3f7e-49cf-8bc2-5f3275cd0bbb'; j jsonb; st text; d0 numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = r AND stage = 'confirmed') THEN RAISE NOTICE 'R26-00780 moved on'; RETURN; END IF;
  d0 := (ops_private.hb_money(r)).due;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  j := public.checkin_exception_request(r, jsonb_build_array(jsonb_build_object('room_type_id', rt, 'unit_idx', 1)), 'العميل هيحول بكرة', 'وصل', NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  IF jsonb_array_length(public.gm_inbox()->'checkin_ex') < 1 THEN RAISE EXCEPTION 'not on the GM desk'; END IF;
  PERFORM public.checkin_exception_decide((j->>'id')::uuid, false, 'لازم يدفع');
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = r;
  IF st <> 'confirmed' THEN RAISE EXCEPTION 'refusal changed the booking'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  j := public.checkin_exception_request(r, NULL, 'الحجز كله', 'وصلوا', NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  j := public.checkin_exception_decide((j->>'id')::uuid, true, '');
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = r;
  IF st <> 'checked_in' OR (ops_private.hb_money(r)).due <> d0 THEN RAISE EXCEPTION 'approval: % %', st, j; END IF;
END $t$;
ROLLBACK;
