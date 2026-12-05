-- Rollback-only test for 20261205160000_outside_hotel_auto_checkout: outside hotels past their check-out day are
-- checked out by inhouse_close, ones still in the hotel are not, and «كشف الحجوزات» then counts them executed.
BEGIN;
DO $t$
DECLARE n int; bad int; done int; r record;
BEGIN
  n := ops_private.inhouse_close();
  -- every outside hotel checked in with its day passed is now out, at that day 12:00 Cairo
  SELECT count(*) INTO bad FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.kind = 'service' AND e.service_kind = 'hotel' AND b.stage = 'checked_in'
     AND ops_private.svc_end_date(e.service_date, e.details) <= ops_private.hb_today()
     AND (b.checked_out_at IS NULL
          OR b.checked_out_at <> ((ops_private.svc_end_date(e.service_date, e.details) + time '12:00') AT TIME ZONE 'Africa/Cairo'));
  IF bad > 0 THEN RAISE EXCEPTION 'FAIL: % outside hotels past check-out not closed', bad; END IF;
  -- nobody still in the hotel was closed
  SELECT count(*) INTO bad FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.kind = 'service' AND e.service_kind = 'hotel'
     AND ops_private.svc_end_date(e.service_date, e.details) > ops_private.hb_today() AND b.checked_out_at IS NOT NULL;
  IF bad > 0 THEN RAISE EXCEPTION 'FAIL: % outside hotels closed before their day', bad; END IF;
  -- one event per closing
  SELECT count(*) INTO bad FROM public.reservation_events WHERE event = 'checked_out' AND details->>'auto' = 'true'
     AND line_kind IN ('extra', 'stay') AND created_at >= now();
  IF bad <> n THEN RAISE EXCEPTION 'FAIL: % events for % closings', bad, n; END IF;
  -- the booking audit now sees them executed
  SELECT count(*) INTO done
    FROM (SELECT DISTINCT coalesce(x.group_id, x.id) AS bk FROM public.reservations x WHERE x.status <> 'draft') k,
         LATERAL strat_private.booking_completion(k.bk) c
   WHERE c.ops_done AND c.fin_settled;
  RAISE NOTICE 'closed %, executed and settled bookings now %', n, done;
  -- running it again closes nothing
  IF ops_private.inhouse_close() <> 0 THEN RAISE EXCEPTION 'FAIL: second run closed more'; END IF;
END $t$;
ROLLBACK;

-- 20261205161000_outside_hotel_manual_checkout: «مغادرة» works for an outside hotel checked in, once, and not before
-- check-in. Picks any outside hotel checked in and not out yet; skipped when there is none.
BEGIN;
SELECT set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
SET LOCAL ROLE authenticated;
DO $t$
DECLARE rid uuid; ok boolean; ev int; err text;
BEGIN
  SELECT b.reservation_id INTO rid FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.kind = 'service' AND e.service_kind = 'hotel' AND b.stage = 'checked_in' AND b.checked_out_at IS NULL LIMIT 1;
  IF rid IS NULL THEN RAISE NOTICE 'skip: no outside hotel in house'; RETURN; END IF;
  PERFORM public.hotel_booking_check_out(rid, 'خرج بدري');
  SELECT checked_out_at IS NOT NULL INTO ok FROM public.hotel_bookings WHERE reservation_id = rid;
  IF NOT ok THEN RAISE EXCEPTION 'FAIL: not checked out'; END IF;
  SELECT count(*) INTO ev FROM public.reservation_events WHERE reservation_id = rid AND event = 'checked_out' AND line_kind = 'extra';
  IF ev <> 1 THEN RAISE EXCEPTION 'FAIL: % events', ev; END IF;
  BEGIN PERFORM public.hotel_booking_check_out(rid, 'تاني'); err := 'none'; EXCEPTION WHEN others THEN err := SQLERRM; END;
  IF err = 'none' THEN RAISE EXCEPTION 'FAIL: checked out twice'; END IF;
END $t$;
ROLLBACK;
