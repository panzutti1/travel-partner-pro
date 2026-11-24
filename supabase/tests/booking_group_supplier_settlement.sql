-- One commercial booking, three periods (R26-00771 / 00772 / 00773, «إيسترن الجلالة», شركة السويس للزيت):
-- sell 66,900, cost 55,000, planned collection at the hotel 36,900 → expected payable 18,100.
-- Checks the one formula, the request guard (no period may ask more than the group, one open request per
-- group) and that what the hotel collects above a period's cost stays inside the booking.
-- Rollback-only: ends with 'R:ok'. Skips itself when the booking has moved on.
DO $$
DECLARE root uuid := '48dbbfc7-065d-46ee-9170-f19678a81914'; sup uuid := '6d35f78a-416f-473e-ab9f-082e41a59b05';
  r771 uuid := '78e22eb1-19c1-4a89-abcf-db7ab2add350'; r772 uuid := '34d38366-9eee-4116-8208-e2f7d4fb53db';
  r773 uuid := '392daf3b-bf74-4f6d-92c6-e471d6f3edeb';
  s jsonb; p jsonb; pay jsonb; ok boolean; req jsonb; n int;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE reservation_id IN (r771, r772, r773))
     OR EXISTS (SELECT 1 FROM public.transfer_requests WHERE reservation_id IN (r771, r772, r773)) THEN
    RAISE EXCEPTION 'R:ok (booking has money on it now, nothing to test)';
  END IF;

  -- 1. the formula
  s := ops_private.group_settle_core(root, sup, 'EGP');
  IF s->>'status' <> 'ok' THEN RAISE EXCEPTION 'status %', s; END IF;
  IF (s->>'periods')::int <> 3 THEN RAISE EXCEPTION 'periods %', s->>'periods'; END IF;
  IF (s->>'sell_for_supplier_services')::numeric <> 66900 THEN RAISE EXCEPTION 'sell %', s->>'sell_for_supplier_services'; END IF;
  IF (s->>'supplier_cost')::numeric <> 55000 THEN RAISE EXCEPTION 'cost %', s->>'supplier_cost'; END IF;
  IF (s->>'gross_profit')::numeric <> 11900 THEN RAISE EXCEPTION 'profit %', s->>'gross_profit'; END IF;
  IF (s->>'direct_collection_planned')::numeric <> 36900 THEN RAISE EXCEPTION 'planned %', s->>'direct_collection_planned'; END IF;
  -- one number from day one (owner 2026-11-24): what the customer pays the hotel directly is not ours
  IF (s->>'supplier_payable')::numeric <> 18100 THEN RAISE EXCEPTION 'payable %', s->>'supplier_payable'; END IF;
  IF (s->>'supplier_remaining_confirmed')::numeric <> 18100 OR (s->>'supplier_remaining_expected')::numeric <> 18100 THEN
    RAISE EXCEPTION 'older keys must equal the one number: %', s;
  END IF;
  IF (s->>'our_credit')::numeric <> 0 THEN RAISE EXCEPTION 'credit before any money %', s->>'our_credit'; END IF;
  IF (s->>'request_room')::numeric <> 18100 THEN RAISE EXCEPTION 'room %', s->>'request_room'; END IF;
  IF (s->>'supplier_paid_confirmed')::numeric <> 0 OR (s->>'direct_collected_confirmed')::numeric <> 0 THEN
    RAISE EXCEPTION 'a planned collection counted as paid: %', s;
  END IF;
  IF s->>'request_ref' <> 'R26-00771' THEN RAISE EXCEPTION 'request period %', s->>'request_ref'; END IF;

  -- 2. every period sees the group's room, never its own 24,000 / 19,000 / 12,000
  IF ops_private.tr_deposit_room(r773, NULL) <> 18100 OR ops_private.tr_deposit_room(r771, NULL) <> 18100
     OR ops_private.tr_deposit_room(r772, NULL) <> 18100 THEN
    RAISE EXCEPTION 'room per period: % / % / %', ops_private.tr_deposit_room(r771, NULL),
      ops_private.tr_deposit_room(r772, NULL), ops_private.tr_deposit_room(r773, NULL);
  END IF;

  -- 3. the old 24,000 on R26-00773 is refused; 18,100 goes through; a second request on another period is refused
  ok := false;
  BEGIN
    PERFORM ops_private.tr_create('supplier_deposit', '', '', NULL, r773, 'EGP', 24000, '', 'bank', NULL, 'test', 'test', 'TEST-ACC');
  EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '24,000 on R26-00773 should be refused'; END IF;
  req := ops_private.tr_create('supplier_deposit', '', '', NULL, r773, 'EGP', 18100, '', 'bank', NULL, 'test', 'test', 'TEST-ACC');
  ok := false;
  BEGIN
    PERFORM ops_private.tr_create('supplier_deposit', '', '', NULL, r771, 'EGP', 1, '', 'bank', NULL, 'test', 'test', 'TEST-ACC');
  EXCEPTION WHEN unique_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a second open request in the same booking should be refused'; END IF;
  s := ops_private.group_settle_core(root, sup, 'EGP');
  IF (s->>'requests_open')::numeric <> 18100 OR (s->>'request_room')::numeric <> 0 THEN
    RAISE EXCEPTION 'after the request: %', s;
  END IF;
  -- executing re-checks against the group without counting itself
  IF ops_private.tr_deposit_room(r771, (req->>'id')::uuid) <> 18100 THEN
    RAISE EXCEPTION 'room at execution %', ops_private.tr_deposit_room(r771, (req->>'id')::uuid);
  END IF;

  -- 4. the hotel collects on R26-00771 (24,000 for a 19,000 period) and R26-00772 (12,900 for 12,000):
  --    the 5,900 above cost stays inside the booking, so the confirmed payable lands on 18,100
  PERFORM ops_private.pay_hotel_part(r771);
  PERFORM ops_private.pay_hotel_part(r772);
  s := ops_private.group_settle_core(root, sup, 'EGP');
  IF (s->>'direct_collected_confirmed')::numeric <> 36900 THEN RAISE EXCEPTION 'collected %', s; END IF;
  IF (s->>'supplier_remaining_confirmed')::numeric <> 18100 THEN RAISE EXCEPTION 'confirmed after collection %', s; END IF;
  IF (s->>'supplier_remaining_expected')::numeric <> 18100 THEN RAISE EXCEPTION 'expected after collection %', s; END IF;
  IF (s->>'direct_collection_planned')::numeric <> 0 THEN RAISE EXCEPTION 'planned left %', s->>'direct_collection_planned'; END IF;
  IF fin_private.sup_paid(r773, sup, 'EGP') <> 5900 THEN RAISE EXCEPTION 'R26-00773 got % of the excess', fin_private.sup_paid(r773, sup, 'EGP'); END IF;

  -- 5. the supplier profile: one commercial booking with three periods, one payable entry of 18,100
  p := ops_private.supplier_profile(sup);
  SELECT count(*) INTO n FROM jsonb_array_elements(p->'bookings') b WHERE (b->>'group_id')::uuid = root;
  IF n <> 3 THEN RAISE EXCEPTION 'period rows %', n; END IF;
  IF (SELECT bool_and((b->>'group_periods')::int = 3) FROM jsonb_array_elements(p->'bookings') b WHERE (b->>'group_id')::uuid = root) IS NOT TRUE THEN
    RAISE EXCEPTION 'group_periods missing';
  END IF;
  IF (p->'stats'->'commercial'->>'periods')::int - (p->'stats'->'commercial'->>'total')::int < 2 THEN
    RAISE EXCEPTION 'commercial count %', p->'stats'->'commercial';
  END IF;
  SELECT jsonb_agg(x) INTO pay FROM jsonb_array_elements(p->'payables') x WHERE (x->>'group_id')::uuid = root;
  IF jsonb_array_length(coalesce(pay, '[]')) <> 1 THEN RAISE EXCEPTION 'payables for the booking: %', pay; END IF;
  IF (pay->0->>'remaining')::numeric <> 18100 THEN RAISE EXCEPTION 'payable %', pay->0; END IF;

  RAISE EXCEPTION 'R:ok';
END $$;
