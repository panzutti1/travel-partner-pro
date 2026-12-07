-- Rollback-only, on the live bookings of 2026-12-07 (skip if they moved on): paying MORE than what is left (20261207120000).
-- Run it together with the migration inside the same transaction before it is applied (passed 2026-12-07: R:ok).
-- A R26-00009 «سجّل دفعة» (group) cash 500 above · B R26-00026 one payment cash 500 above · C R26-00004 arrival collection 500 above
-- D R26-00024 collected at the hotel 500 above · E R26-00019 (fully paid) 300 at the hotel · F R26-00011 normal payment (unchanged)
-- G a bank transfer 500 above (counts once confirmed) · every case: NET-EGP stays 0 and the cash moved = what was paid.
BEGIN;
CREATE FUNCTION pg_temp.bal(_party uuid, _side text) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->_side) j WHERE j->>'currency' = 'EGP'), 0) $f$;
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;
DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; emp uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57';
  cash uuid := '3d5e1377-d886-4879-841c-d3aba4ab4177'; bank uuid := 'fb1934a4-eedd-4b9c-8a2e-0b643bbf64d0';
  net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  mcash uuid := '75c7872c-d6f5-44b2-8479-ceefe789d1f3'; mbank uuid := '00c1869c-4fcb-463e-9c97-1395bd3649e8';
  ra uuid; rb uuid; rc uuid; rd uuid; re uuid; rf uuid; rg uuid; c uuid; s uuid;
  b0 numeric; b1 numeric; s0 numeric; s1 numeric; l0 numeric; a0 numeric; n0 numeric; res jsonb; out text := ''; ok text := '';
BEGIN
  SELECT id INTO ra FROM reservations WHERE ref = 'R26-00009'; SELECT id INTO rb FROM reservations WHERE ref = 'R26-00026';
  SELECT id INTO rc FROM reservations WHERE ref = 'R26-00004'; SELECT id INTO rd FROM reservations WHERE ref = 'R26-00024';
  SELECT id INTO re FROM reservations WHERE ref = 'R26-00019'; SELECT id INTO rf FROM reservations WHERE ref = 'R26-00011';
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  n0 := pg_temp.acc(net);

  -- A: group payment, cash, 500 above what is left
  c := (SELECT customer_party_id FROM reservations WHERE id = ra); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(ra); a0 := pg_temp.acc(cash);
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.booking_group_pay(gen_random_uuid(), ra, jsonb_build_object('payments', jsonb_build_array(
           jsonb_build_object('amount', l0 + 500, 'account_id', cash, 'method_id', mcash, 'receiver', 'اختبار'))));
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  b1 := pg_temp.bal(c, 'customer');
  IF (res->'receipts'->0->>'extra')::numeric <> 500 THEN out := out || ' A1 extra=' || coalesce(res->'receipts'->0->>'extra', '-'); END IF;
  IF pg_temp.left_(ra) <> 0 THEN out := out || ' A2 left=' || pg_temp.left_(ra); END IF;
  IF b1 - b0 <> -(l0 + 500) THEN out := out || ' A3 balance ' || (b1 - b0); END IF;
  IF pg_temp.acc(cash) - a0 <> l0 + 500 THEN out := out || ' A4 cash ' || (pg_temp.acc(cash) - a0); END IF;
  IF NOT EXISTS (SELECT 1 FROM reservation_events WHERE reservation_id = ra AND event = 'overpaid_to_balance') THEN out := out || ' A5 event'; END IF;
  ok := ok || ' A(left ' || l0 || ', paid ' || (l0 + 500) || ', balance ' || b0 || '→' || b1 || ')';

  -- B: one booking's payment, cash, 500 above
  c := (SELECT customer_party_id FROM reservations WHERE id = rb); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(rb);
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_record_payment(gen_random_uuid(), rb, l0 + 500, cash, mcash, '', 'اختبار', NULL, 'اختبار');
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  b1 := pg_temp.bal(c, 'customer');
  IF pg_temp.left_(rb) <> 0 THEN out := out || ' B1 left=' || pg_temp.left_(rb); END IF;
  IF b1 - b0 <> -(l0 + 500) THEN out := out || ' B2 balance ' || (b1 - b0); END IF;
  IF (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->>'id')::uuid) <> l0 THEN out := out || ' B3 alloc'; END IF;
  ok := ok || ' B(left ' || l0 || ', balance ' || b0 || '→' || b1 || ')';

  -- C: arrival collection, 500 above
  INSERT INTO reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, arrival_account_id)
  VALUES (rc, 'EGP', fin_private.cust_due(rc, 'EGP'), 0, 0, fin_private.cust_due(rc, 'EGP'), cash)
  ON CONFLICT (reservation_id) DO UPDATE SET arrival_account_id = cash;
  c := (SELECT customer_party_id FROM reservations WHERE id = rc); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(rc);
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.arrival_collect(gen_random_uuid(), rc, l0 + 500, 'اختبار', 'اختبار');
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  b1 := pg_temp.bal(c, 'customer');
  IF pg_temp.left_(rc) <> 0 THEN out := out || ' C1 left=' || pg_temp.left_(rc); END IF;
  IF b1 - b0 <> -(l0 + 500) THEN out := out || ' C2 balance ' || (b1 - b0); END IF;
  ok := ok || ' C(left ' || l0 || ', balance ' || b0 || '→' || b1 || ')';

  -- D: collected at the hotel, 500 above what is left
  c := (SELECT customer_party_id FROM reservations WHERE id = rd); s := ops_private.pay_supplier(rd);
  b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); l0 := pg_temp.left_(rd);
  res := public.booking_supplier_collect_record(rd, l0 + 500, 'اختبار');
  b1 := pg_temp.bal(c, 'customer'); s1 := pg_temp.bal(s, 'supplier');
  IF pg_temp.left_(rd) <> 0 THEN out := out || ' D1 left=' || pg_temp.left_(rd); END IF;
  IF b1 - b0 <> -l0 - 500 THEN out := out || ' D2 customer ' || (b1 - b0); END IF;
  IF pg_temp.acc(net) <> n0 THEN out := out || ' D3 NET ' || pg_temp.acc(net); END IF;
  ok := ok || ' D(left ' || l0 || ', customer ' || b0 || '→' || b1 || ', supplier ' || s0 || '→' || s1 || ', ' || res::text || ')';

  -- E: already fully paid, 300 at the hotel → all of it his balance
  c := (SELECT customer_party_id FROM reservations WHERE id = re); s := ops_private.pay_supplier(re);
  b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); l0 := pg_temp.left_(re);
  res := public.booking_supplier_collect_record(re, 300, 'اختبار');
  b1 := pg_temp.bal(c, 'customer'); s1 := pg_temp.bal(s, 'supplier');
  IF b1 - b0 <> -(300 - greatest(l0, 0)) - greatest(l0, 0) THEN out := out || ' E1 customer ' || (b1 - b0); END IF;
  ok := ok || ' E(left ' || l0 || ', customer ' || b0 || '→' || b1 || ', supplier ' || s0 || '→' || s1 || ', ' || res::text || ')';

  -- F: a normal payment below what is left: nothing changes
  c := (SELECT customer_party_id FROM reservations WHERE id = rf); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(rf);
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_record_payment(gen_random_uuid(), rf, 1000, cash, mcash, '', 'اختبار', NULL, 'اختبار');
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  IF pg_temp.left_(rf) <> l0 - 1000 THEN out := out || ' F1 left'; END IF;
  IF pg_temp.bal(c, 'customer') - b0 <> -1000 THEN out := out || ' F2 balance'; END IF;
  IF EXISTS (SELECT 1 FROM reservation_events WHERE reservation_id = rf AND event = 'overpaid_to_balance') THEN out := out || ' F3 event'; END IF;

  -- G: bank transfer 500 above what is left now (R26-00011)
  l0 := pg_temp.left_(rf);
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  res := public.hotel_booking_record_payment(gen_random_uuid(), rf, l0 + 500, bank, mbank, 'TEST-OVERPAY', '', NULL, 'اختبار');
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  IF (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->>'id')::uuid) <> l0 THEN out := out || ' G1 alloc'; END IF;
  IF NOT EXISTS (SELECT 1 FROM fin_transfer_checks WHERE document_id = (res->>'id')::uuid) THEN out := out || ' G2 not waiting for finance'; END IF;

  IF pg_temp.acc(net) <> n0 THEN out := out || ' Z NET ' || pg_temp.acc(net); END IF;
  RAISE EXCEPTION 'R:% |%', CASE WHEN out = '' THEN 'ok' ELSE 'FAIL' || out END, ok;
END $$;
ROLLBACK;
