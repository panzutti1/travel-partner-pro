-- Rollback-only, on the live bookings of 2026-12-06 (skip if they moved on): cancelling a booking paid partly at the hotel.
-- (20261206150000: the decision does it, the hotel owes us our part of the fee) R26-00002: 1,100 to us + 10,000 at the hotel; R26-00017: 15,450 all at the hotel; R26-00004: nothing paid.
BEGIN;
DO $$
DECLARE emp uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57'; gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  r2 uuid := '11a0803f-3bf4-4bbd-837c-c3207482d48e'; r17 uuid := 'e07a524e-f270-4642-9908-3fe16921f0f2'; r4 uuid := '139005a0-bf8b-40db-8f63-37ad826a0aa2';
  c2 uuid; s2 uuid; s17 uuid; cb numeric; sb numeric; ca numeric; sa numeric; res jsonb; out text := '';
BEGIN
  c2 := (SELECT customer_party_id FROM reservations WHERE id = r2); s2 := (SELECT supplier_party_id FROM reservation_extras WHERE reservation_id = r2);
  s17 := (SELECT supplier_party_id FROM reservation_extras WHERE reservation_id = r17);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  SELECT (j->>'net_balance')::numeric INTO cb FROM fin_private.party_balances(c2) b, jsonb_array_elements(to_jsonb(b)->'customer') j WHERE j->>'currency'='EGP';
  SELECT (j->>'net_balance')::numeric INTO sb FROM fin_private.party_balances(s2) b, jsonb_array_elements(to_jsonb(b)->'supplier') j WHERE j->>'currency'='EGP';
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_cancel_settle(r2, 'اختبار', 0, 0);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM public.cancellation_decide(r2, 0, 0, 'balance', NULL, 'x');
  SELECT (j->>'net_balance')::numeric INTO ca FROM fin_private.party_balances(c2) b, jsonb_array_elements(to_jsonb(b)->'customer') j WHERE j->>'currency'='EGP';
  SELECT (j->>'net_balance')::numeric INTO sa FROM fin_private.party_balances(s2) b, jsonb_array_elements(to_jsonb(b)->'supplier') j WHERE j->>'currency'='EGP';
  IF ca - cb <> -4800 THEN out := out || ' A1 customer ' || (ca - cb); END IF;
  IF sa - sb <> -4400 THEN out := out || ' A2 hotel ' || (sa - sb); END IF;
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_cancel_settle(r17, 'اختبار', 2000, 1000);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM public.cancellation_decide(r17, 2000, 1000, 'balance', NULL, 'x');
  IF (SELECT m.due - m.paid FROM ops_private.hb_money(r17) m) <> 0 THEN out := out || ' B3 customer fee not paid by the hotel money'; END IF;
  -- the hotel kept 1,000 for its fee and holds our 1,000: R26-00017's supplier change = −(18,000 − 15,450) − 1,000 = −3,550
  IF fin_private.sup_due(r17, s17, 'EGP') - fin_private.sup_paid(r17, s17, 'EGP') <> 0 THEN out := out || ' B4'; END IF;
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_cancel_settle(r4, 'اختبار', 1000, 500);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM public.cancellation_decide(r4, 1000, 500, 'balance', NULL, 'x');
  IF (SELECT m.due - m.paid FROM ops_private.hb_money(r4) m) <> 1000 THEN out := out || ' C2'; END IF;
  RAISE EXCEPTION 'R:%', CASE WHEN out = '' THEN 'ok' ELSE 'FAIL' || out END;
END $$;
ROLLBACK;
