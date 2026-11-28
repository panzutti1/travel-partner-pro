-- Booking number (rollback-only): run after 20261124210000_booking_number.sql in the same transaction.
DO $$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; refs text; g774 uuid; g776 uuid; n int; d jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  -- three periods of one booking = one number with parts; the old numbers are kept
  SELECT string_agg(ref || '<' || legacy_ref, ',' ORDER BY part_no) INTO refs FROM public.reservations
   WHERE legacy_ref IN ('R26-00771', 'R26-00772', 'R26-00773');
  IF refs <> 'R26-00771-1<R26-00771,R26-00771-2<R26-00772,R26-00771-3<R26-00773' THEN RAISE EXCEPTION 'periods %', refs; END IF;
  -- a booking with one service keeps its number
  IF NOT EXISTS (SELECT 1 FROM public.reservations WHERE ref = 'R26-00774' AND legacy_ref = 'R26-00774' AND part_no = 1) THEN
    RAISE EXCEPTION 'single changed';
  END IF;
  -- the old number still finds it on the sheet; the booking number finds every part
  SELECT count(*) INTO n FROM public.booking_board('', 'R26-00772') b WHERE b.ref = 'R26-00771-2';
  IF n <> 1 THEN RAISE EXCEPTION 'search old number %', n; END IF;
  SELECT count(*) INTO n FROM public.booking_board('', 'R26-00771') b WHERE b.ref LIKE 'R26-00771-%';
  IF n <> 3 THEN RAISE EXCEPTION 'search booking number %', n; END IF;
  -- a service added later takes the next part; the first keeps the booking number
  SELECT group_id INTO g774 FROM public.reservations WHERE legacy_ref = 'R26-00774';
  SELECT group_id INTO g776 FROM public.reservations WHERE legacy_ref = 'R26-00776';
  UPDATE public.reservations SET group_id = g774 WHERE legacy_ref = 'R26-00776';
  SELECT string_agg(ref, ',' ORDER BY part_no) INTO refs FROM public.reservations WHERE group_id = g774;
  IF refs <> 'R26-00774-1,R26-00774-2' THEN RAISE EXCEPTION 'added %', refs; END IF;
  -- and leaving gives both their numbers back
  UPDATE public.reservations SET group_id = g776 WHERE legacy_ref = 'R26-00776';
  IF NOT EXISTS (SELECT 1 FROM public.reservations WHERE ref = 'R26-00774' AND group_id = g774)
     OR NOT EXISTS (SELECT 1 FROM public.reservations WHERE ref = 'R26-00776' AND group_id = g776) THEN
    RAISE EXCEPTION 'left %', (SELECT string_agg(ref, ',') FROM public.reservations WHERE group_id IN (g774, g776));
  END IF;
  -- the dashboard counts bookings, not services
  d := ops_private.company_dashboard(current_date, true);
  SELECT count(DISTINCT coalesce(r.group_id, r.id)) INTO n FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id
    JOIN public.reservation_line_totals t ON t.reservation_id = r.id AND t.line_id = coalesce(b.stay_id, b.extra_id)
   WHERE t.currency = 'EGP' AND b.stage <> 'cancelled'
     AND (r.created_at AT TIME ZONE 'Africa/Cairo')::date >= date_trunc('month', current_date)::date;
  IF (d->'kpis'->>'bookings')::int <> n THEN RAISE EXCEPTION 'dashboard % vs %', d->'kpis'->>'bookings', n; END IF;
  RAISE EXCEPTION 'R:ok dashboard bookings % · %', n, (SELECT string_agg(ref, ' ' ORDER BY ref) FROM public.reservations);
END $$;
