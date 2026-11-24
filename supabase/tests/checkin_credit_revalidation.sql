-- Batch 2 (owner 2026-11-24): credit re-checked at check-in, the rule recorded, offset on a new liability.
-- Booking R26-00771 / 00772 / 00773 (our share 30,000; 00771 is all paid at the hotel). The customer is made a
-- credit customer inside the test. Rollback-only: ends with 'R:ok'. Skips itself when the booking moved on.
DO $$
DECLARE r771 uuid := '78e22eb1-19c1-4a89-abcf-db7ab2add350'; r772 uuid := '34d38366-9eee-4116-8208-e2f7d4fb53db';
  r773 uuid := '392daf3b-bf74-4f6d-92c6-e471d6f3edeb'; gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  cust uuid; c jsonb; x jsonb; ok boolean; n numeric; base numeric; marks jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE reservation_id IN (r771, r772, r773))
     OR EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id IN (r771, r772, r773) AND stage <> 'confirmed') THEN
    RAISE EXCEPTION 'R:ok (booking has moved on, nothing to test)';
  END IF;
  SELECT customer_party_id INTO cust FROM public.reservations WHERE id = r771;
  UPDATE public.parties SET payment_mode = 'credit', credit_limit = 0, default_currency = 'EGP' WHERE id = cust;
  base := coalesce((ops_private.checkin_coverage(r773)->>'credit_other_exposure')::numeric, 0);

  -- 1. enough credit: every room covered by credit, cash and credit apart
  UPDATE public.parties SET credit_limit = base + 50000 WHERE id = cust;
  c := ops_private.checkin_coverage(r773);
  IF (c->>'credit_available')::numeric <> 50000 OR (c->>'short')::numeric <> 0 THEN RAISE EXCEPTION 'enough credit %', c; END IF;
  SELECT sum((u->>'covered_credit')::numeric) INTO n FROM jsonb_array_elements(c->'periods') p, jsonb_array_elements(p->'units') u;
  IF n <> 30000 THEN RAISE EXCEPTION 'credit used %', n; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(c->'periods') p, jsonb_array_elements(p->'units') u
              WHERE (u->>'required')::numeric > 0 AND u->>'coverage' <> 'credit') THEN
    RAISE EXCEPTION 'coverage should read credit: %', c;
  END IF;

  -- 2. not enough: 20,000 covers 00772 (900) and 19,100 of 00773; 10,000 short. An approval given when the
  --    booking was sent no longer lets it in.
  UPDATE public.parties SET credit_limit = base + 20000 WHERE id = cust;
  UPDATE public.hotel_bookings SET credit_approved_at = now() WHERE reservation_id = r773;
  c := ops_private.checkin_coverage(r773);
  IF (c->>'short')::numeric <> 10000 THEN RAISE EXCEPTION 'short with 20,000 credit %', c->>'short'; END IF;
  ok := false;
  BEGIN PERFORM ops_private.hb_check_in(r773, 'test');
  EXCEPTION WHEN check_violation THEN ok := SQLERRM LIKE '%حد الكريديت%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'credit check-in over the limit must be refused with the credit message'; END IF;

  -- 3. credit customers are no longer skipped by the whole check-in; 00771 (our share 0) goes in and its rule is kept
  BEGIN
    PERFORM ops_private.hb_check_in(r771, 'test');
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%اسم مستلم%' THEN RAISE; END IF;
  END;
  IF (SELECT stage FROM public.hotel_bookings WHERE reservation_id = r771) = 'checked_in' THEN
    SELECT details INTO x FROM public.reservation_events WHERE reservation_id = r771 AND event = 'checkin_eligibility'
     ORDER BY created_at DESC LIMIT 1;
    IF x IS NULL OR jsonb_array_length(x->'units') = 0 THEN RAISE EXCEPTION 'rule not recorded %', x; END IF;
  END IF;

  -- 4. room by room: the rule of each room marked «سكن» is recorded (00772 is not due yet, so mark on 00771 only
  --    when it was not checked in above)
  IF (SELECT stage FROM public.hotel_bookings WHERE reservation_id = r771) = 'confirmed' THEN
    SELECT jsonb_agg(jsonb_build_object('room_type_id', u->>'room_type_id', 'unit_idx', (u->>'unit_idx')::int, 'status', 'in'))
      INTO marks FROM jsonb_array_elements(ops_private.checkin_units(r771)) u;
    PERFORM ops_private.hb_room_mark(r771, marks);
    IF NOT EXISTS (SELECT 1 FROM public.reservation_events WHERE reservation_id = r771 AND event = 'checkin_eligibility') THEN
      RAISE EXCEPTION 'room marks did not record the rule';
    END IF;
  END IF;

  -- 5. a new liability runs the offset and never blocks the booking
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'hotel_bookings_offset_on_new_liability') THEN
    RAISE EXCEPTION 'offset trigger missing';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation' WHERE reservation_id = r772;

  RAISE EXCEPTION 'R:ok';
END $$;
