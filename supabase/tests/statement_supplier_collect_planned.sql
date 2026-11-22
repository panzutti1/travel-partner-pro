-- A part planned to be paid at the hotel / supplier is shown as paid there on both statements (detail, running ledger)
-- and left out of the payment request (migrations 20261122152532, 20261122152737). Rollback-only: plans the whole
-- remainder of the latest owing booking at the supplier, then checks. Ends with 'R:'.
DO $$
DECLARE rid uuid; cus uuid; sup uuid; owe numeric; c jsonb; b jsonb; e0 numeric; e1 numeric; s0 numeric; s1 numeric; bad int := 0; out text := '';
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SELECT hb.reservation_id INTO rid FROM public.hotel_bookings hb
   WHERE hb.stage IN ('hotel_confirmation','confirmed') AND (SELECT m.currency FROM ops_private.hb_money(hb.reservation_id) m) = 'EGP'
     AND (SELECT m.due - m.paid FROM ops_private.hb_money(hb.reservation_id) m) > 100
     AND NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id = hb.reservation_id AND p.hotel_amount > 0)
   ORDER BY hb.created_at DESC LIMIT 1;
  SELECT customer_party_id INTO cus FROM public.reservations WHERE id = rid;
  sup := ops_private.pay_supplier(rid);
  SELECT m.due - m.paid INTO owe FROM ops_private.hb_money(rid) m;
  SELECT sum(charge - payment) INTO e0 FROM fin_private.statement_entries(cus, 'customer', 'EGP');
  SELECT sum(charge - payment) INTO s0 FROM fin_private.statement_entries(sup, 'supplier', 'EGP');
  PERFORM public.booking_supplier_collect_set(rid, owe);
  SELECT sum(charge - payment) INTO e1 FROM fin_private.statement_entries(cus, 'customer', 'EGP');
  SELECT sum(charge - payment) INTO s1 FROM fin_private.statement_entries(sup, 'supplier', 'EGP');
  IF round(e0 - e1, 2) <> round(owe, 2) THEN bad := bad + 1; out := out || E'\nFAIL customer ledger moved by ' || (e0 - e1); END IF;
  IF s1 > s0 THEN bad := bad + 1; out := out || E'\nFAIL supplier ledger went up'; END IF;
  c := ops_private.party_statement_detail(cus, 'customer', 'EGP', NULL, NULL);
  SELECT x INTO b FROM jsonb_array_elements(c->'bookings') x WHERE (x->>'id')::uuid = rid;
  IF (b->>'amount')::numeric - (b->>'paid')::numeric > 0.005 THEN bad := bad + 1; out := out || E'\nFAIL booking still owes'; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(c->'moves') m WHERE m->>'id' = 'plan-' || rid) THEN bad := bad + 1; out := out || E'\nFAIL no planned move'; END IF;
  IF ops_private.collection_request(cus, 'customer', ARRAY[rid])->'groups' <> '[]'::jsonb THEN bad := bad + 1; out := out || E'\nFAIL payment request still asks'; END IF;
  RAISE EXCEPTION 'R:% failures (owe %, supplier ledger % → %)%', bad, owe, s0, s1, out;
END $$;
