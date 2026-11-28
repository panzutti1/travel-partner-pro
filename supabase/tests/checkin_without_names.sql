-- Rollback-only: a paid, confirmed hotel booking with no receiver names checks in (owner 2026-11-27).
BEGIN;
DO $t$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; r record; st text;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  SELECT x.id, x.ref, hb.stay_id INTO r FROM public.reservations x JOIN public.hotel_bookings hb ON hb.reservation_id = x.id
   WHERE hb.stage = 'confirmed' AND hb.stay_id IS NOT NULL AND ops_private.hb_start(x.id) <= ops_private.hb_today()
     AND (ops_private.hb_money(x.id)).due - (ops_private.hb_money(x.id)).paid <= 0.005 LIMIT 1;
  IF r.id IS NULL THEN RAISE NOTICE 'no booking to test'; RETURN; END IF;
  UPDATE public.reservation_stay_rooms SET guest_names = '{}' WHERE stay_id = r.stay_id;
  PERFORM public.hotel_booking_check_in(r.id, 'تجربة من غير أسماء');
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = r.id;
  IF st <> 'checked_in' THEN RAISE EXCEPTION 'check-in without names failed on %', r.ref; END IF;
END $t$;
ROLLBACK;
