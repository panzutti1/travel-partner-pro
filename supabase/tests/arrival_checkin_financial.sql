-- Arrival check-in & supplier collection (batch 1, owner 2026-11-24) on the booking R26-00771 / 00772 / 00773
-- (sell 66,900, cost 55,000, the customer pays the hotel 24,000 on 00771 and 12,900 on 00772 → payable 18,100).
-- Needs 20261124090000 and 20261124120000. Rollback-only: ends with 'R:ok'. Skips itself when the booking moved on.
DO $$
DECLARE root uuid := '48dbbfc7-065d-46ee-9170-f19678a81914'; sup uuid := '6d35f78a-416f-473e-ab9f-082e41a59b05';
  r771 uuid := '78e22eb1-19c1-4a89-abcf-db7ab2add350'; r772 uuid := '34d38366-9eee-4116-8208-e2f7d4fb53db';
  r773 uuid := '392daf3b-bf74-4f6d-92c6-e471d6f3edeb';
  gm_maker text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; gm_other text := 'e4902204-e23b-4e4e-b899-d18a0564ec87';
  bank uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106'; box uuid := '42b41120-e423-4379-a1bb-64ee2921a8f3';
  m_cash uuid; m_bank uuid; c jsonb; u jsonb; s jsonb; x jsonb; ok boolean; ex uuid; pl public.reservation_payment_plans; n numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm_maker, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm_maker, true);
  IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE reservation_id IN (r771, r772, r773))
     OR EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id IN (r771, r772, r773) AND stage <> 'confirmed') THEN
    RAISE EXCEPTION 'R:ok (booking has moved on, nothing to test)';
  END IF;
  SELECT id INTO m_cash FROM public.payment_methods WHERE code = 'cash';
  SELECT id INTO m_bank FROM public.payment_methods WHERE code = 'bank_transfer';

  -- 1. our share per room; the hotel part never blocks
  c := ops_private.checkin_coverage(r771);
  IF jsonb_array_length(c->'periods') <> 3 THEN RAISE EXCEPTION 'periods %', c; END IF;
  SELECT x2 INTO x FROM jsonb_array_elements(c->'periods') x2 WHERE x2->>'ref' = 'R26-00771';
  IF (x->>'ours')::numeric <> 0 OR (x->>'at_hotel')::numeric <> 24000 THEN RAISE EXCEPTION '00771 share %', x; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(x->'units') u2 WHERE NOT (u2->>'eligible')::boolean) THEN
    RAISE EXCEPTION 'a room paid at the hotel must not block: %', x;
  END IF;
  IF (SELECT sum((u2->>'required')::numeric) FROM jsonb_array_elements(c->'periods') p, jsonb_array_elements(p->'units') u2) <> 30000 THEN
    RAISE EXCEPTION 'our share of the booking must be 30,000: %', c;
  END IF;
  IF (SELECT sum((u2->>'at_hotel')::numeric) FROM jsonb_array_elements(c->'periods') p, jsonb_array_elements(p->'units') u2) <> 36900 THEN
    RAISE EXCEPTION 'hotel part must be 36,900: %', c;
  END IF;
  IF (ops_private.checkin_coverage(r772)->>'short')::numeric <> 900 THEN RAISE EXCEPTION '00772 short %', ops_private.checkin_coverage(r772); END IF;

  -- 2. 10,000 cash on 00773 and a 900 transfer (finance hasn't confirmed it) on 00772:
  --    the money of the booking covers rooms in order: 00772's 900 from the cash, 00773 gets 9,100 + the 900 transfer
  PERFORM ops_private.hb_record_payment(gen_random_uuid(), r773, 10000, box, m_cash, '', 'test', ops_private.hb_today(), 'test');
  PERFORM ops_private.hb_record_payment(gen_random_uuid(), r772, 900, bank, m_bank, 'T-TEST-1', '', ops_private.hb_today(), 'test');
  IF ops_private.hb_pending_transfers(r772) <> 1 THEN RAISE EXCEPTION 'the transfer should wait for finance'; END IF;
  c := ops_private.checkin_coverage(r773);
  SELECT x2 INTO x FROM jsonb_array_elements(c->'periods') x2 WHERE x2->>'ref' = 'R26-00772';
  IF (x->'units'->0->>'coverage') <> 'confirmed' THEN RAISE EXCEPTION '00772 room %', x; END IF;
  SELECT x2 INTO x FROM jsonb_array_elements(c->'periods') x2 WHERE x2->>'ref' = 'R26-00773';
  SELECT sum((u2->>'covered_confirmed')::numeric) INTO n FROM jsonb_array_elements(x->'units') u2;
  IF n <> 9100 THEN RAISE EXCEPTION '00773 confirmed %', x; END IF;
  SELECT sum((u2->>'covered_pending')::numeric) INTO n FROM jsonb_array_elements(x->'units') u2;
  IF n <> 900 THEN RAISE EXCEPTION '00773 pending %', x; END IF;
  IF (c->>'short')::numeric <> 19100 THEN RAISE EXCEPTION '00773 short %', c->>'short'; END IF;
  -- a waiting transfer no longer stops check-in
  IF position('hb_pending_transfers' in pg_get_functiondef('ops_private.hb_check_in_base(uuid,text)'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'check-in still blocks on transfers';
  END IF;

  -- 3. GM exception: never on a booking he made / follows; the other GM may
  ok := false;
  BEGIN PERFORM public.checkin_exception_grant(r773, NULL, NULL, 'العميل هيحوّل بكرة');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'the GM who made the booking must not allow it'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm_other, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm_other, true);
  ex := public.checkin_exception_grant(r773, NULL, NULL, 'العميل هيحوّل بكرة');
  c := ops_private.checkin_coverage(r773);
  IF (c->>'short')::numeric <> 0 THEN RAISE EXCEPTION 'exception not applied %', c; END IF;
  SELECT x2 INTO x FROM jsonb_array_elements(c->'periods') x2 WHERE x2->>'ref' = 'R26-00773';
  IF x->'units'->0->>'coverage' <> 'gm_exception' THEN RAISE EXCEPTION 'coverage %', x; END IF;
  PERFORM public.checkin_exception_revoke(ex, 'اتحوّل');
  IF (ops_private.checkin_coverage(r773)->>'short')::numeric <> 19100 THEN RAISE EXCEPTION 'revoke not applied'; END IF;
  ok := false;
  BEGIN UPDATE public.checkin_exceptions SET reason = 'x' WHERE id = ex;
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'an exception must not be edited'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm_maker, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm_maker, true);

  -- 4. one number before anything is collected
  s := ops_private.group_settle_core(root, sup, 'EGP');
  IF (s->>'supplier_payable')::numeric <> 18100 OR (s->>'our_credit')::numeric <> 0 THEN RAISE EXCEPTION 'before %', s; END IF;

  -- 5. the hotel collected only 20,000 of the agreed 24,000 on 00771: 19,000 against its cost, 1,000 above it
  --    (offset on the booking, logged), and 4,000 stay between the customer and the hotel (assignment)
  s := public.booking_supplier_collect_record(r771, 20000, 'الضيف دفع 20 ألف بس');
  IF (s->>'assigned')::numeric <> 4000 THEN RAISE EXCEPTION 'record %', s; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = r771;
  IF pl.hotel_agreed <> 24000 OR pl.hotel_amount <> 20000 OR pl.hotel_assigned <> 4000 OR pl.hotel_document_id IS NULL THEN
    RAISE EXCEPTION 'plan %', to_jsonb(pl);
  END IF;
  SELECT sum(a.amount) INTO n FROM public.fin_allocations a JOIN public.fin_documents d ON d.id = a.document_id
    JOIN public.payment_methods pm ON pm.id = d.payment_method_id
   WHERE pm.code = 'hotel_assign' AND a.status = 'active' AND a.reservation_id = r773 AND a.side = 'direct';
  IF coalesce(n, 0) <> 4000 THEN RAISE EXCEPTION 'assignment should land on 00773 (ours), got %', n; END IF;
  IF EXISTS (SELECT 1 FROM public.fin_cash_movements mv JOIN public.fin_documents d ON d.id = mv.document_id
              JOIN public.payment_methods pm ON pm.id = d.payment_method_id WHERE pm.code = 'hotel_assign') THEN
    RAISE EXCEPTION 'the assignment must not move cash';
  END IF;
  s := ops_private.group_settle_core(root, sup, 'EGP');
  IF (s->>'supplier_payable')::numeric <> 18100 THEN RAISE EXCEPTION 'payable after a short collection %', s; END IF;
  IF (s->>'our_credit')::numeric <> 0 THEN RAISE EXCEPTION 'credit %', s; END IF;
  SELECT coalesce(sum(amount), 0) INTO n FROM public.supplier_offset_log WHERE source_reservation_id = r771 AND kind = 'hotel_excess';
  IF n <> 1000 THEN RAISE EXCEPTION 'offset log %', n; END IF;
  -- once only
  ok := false;
  BEGIN PERFORM public.booking_supplier_collect_record(r771, 1, '');
  EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a second record must be refused'; END IF;

  -- 6. 00771 checks in (our share 0) — what the hotel collected is already recorded
  BEGIN
    PERFORM ops_private.hb_check_in(r771, 'test');
    IF (SELECT stage FROM public.hotel_bookings WHERE reservation_id = r771) <> 'checked_in' THEN RAISE EXCEPTION 'not checked in'; END IF;
  EXCEPTION WHEN check_violation THEN
    IF SQLERRM NOT LIKE '%اسم مستلم%' THEN RAISE; END IF;   -- receivers' names missing on live data: not this test
  END;

  RAISE EXCEPTION 'R:ok';
END $$;
