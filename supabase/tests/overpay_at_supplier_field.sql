-- Rollback-only, on the live bookings of 2026-12-07 (skip if they moved on), run with 20261207150000 in the same
-- transaction before it is applied (passed 2026-12-07: R:ok).
-- H R26-00005 check-in: 8,070 paid to us, 9,630 agreed at the hotel, paid 11,630 there → closed, 2,000 his balance
-- I R26-00019 fully paid (hotel part recorded): 300 more at the hotel → 300 balance, the supplier owes 300, part stays recorded
-- J the same at check-in: another 200 → recorded, checked in. NET-EGP stays 0.
BEGIN;
CREATE FUNCTION pg_temp.bal(_party uuid, _side text) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->_side) j WHERE j->>'currency' = 'EGP'), 0) $f$;
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;
DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  rh uuid; ri uuid; c uuid; s uuid; b0 numeric; b1 numeric; s0 numeric; s1 numeric; l0 numeric; n0 numeric; res jsonb; out text := '';
BEGIN
  SELECT id INTO rh FROM reservations WHERE ref = 'R26-00005'; SELECT id INTO ri FROM reservations WHERE ref = 'R26-00019';
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  n0 := pg_temp.acc(net);
  c := (SELECT customer_party_id FROM reservations WHERE id = rh); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(rh);
  PERFORM ops_private.hb_check_in_collect(rh, 'اختبار', l0 + 2000);
  b1 := pg_temp.bal(c, 'customer');
  IF pg_temp.left_(rh) <> 0 THEN out := out || ' H1'; END IF;
  IF b1 - b0 <> -(l0 + 2000) THEN out := out || ' H2'; END IF;
  IF (SELECT stage FROM hotel_bookings WHERE reservation_id = rh) <> 'checked_in' THEN out := out || ' H3'; END IF;
  IF (SELECT (details->>'amount')::numeric FROM reservation_events WHERE reservation_id = rh AND event = 'overpaid_to_balance') <> 2000 THEN out := out || ' H4'; END IF;
  IF (SELECT hotel_document_id FROM reservation_payment_plans WHERE reservation_id = rh) IS NULL THEN out := out || ' H5'; END IF;
  c := (SELECT customer_party_id FROM reservations WHERE id = ri); s := ops_private.pay_supplier(ri);
  b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier');
  res := public.booking_supplier_collect_record(ri, 300, 'اختبار');
  IF pg_temp.bal(c, 'customer') - b0 <> -300 OR pg_temp.bal(s, 'supplier') - s0 <> -300 THEN out := out || ' I1'; END IF;
  IF (SELECT hotel_document_id FROM reservation_payment_plans WHERE reservation_id = ri) IS NULL THEN out := out || ' I2'; END IF;
  b0 := pg_temp.bal(c, 'customer');
  PERFORM ops_private.hb_check_in_collect(ri, 'اختبار', 200);
  IF pg_temp.bal(c, 'customer') - b0 <> -200 THEN out := out || ' J1'; END IF;
  IF (SELECT stage FROM hotel_bookings WHERE reservation_id = ri) <> 'checked_in' THEN out := out || ' J2'; END IF;
  IF pg_temp.acc(net) <> n0 THEN out := out || ' Z'; END IF;
  RAISE EXCEPTION 'R:%', CASE WHEN out = '' THEN 'ok' ELSE 'FAIL' || out END;
END $$;
ROLLBACK;
