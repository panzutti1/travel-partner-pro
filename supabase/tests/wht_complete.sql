-- rollback-only: the 3% finished (run after 20261201140000_wht_complete). Money must never double or grow.
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        a uuid := '9d517421-58e3-4948-950d-edb809169079';   -- R26-00779: customer paid part, supplier nothing
        b uuid := '62123949-1a29-4710-8870-004adf86a317';   -- R26-00776 \ one period document
        c uuid := '62e66bec-d8f8-4d8c-a771-062faa3c3717';   -- R26-00827 /
        dd uuid := 'c15cfa07-44a9-4ea0-803e-c9e62cbd8d34';  -- R26-00778: for the 1270 offset
        cust uuid; s0 numeric; c0 numeric; cc0 numeric; sa0 numeric; st record; r jsonb; rc jsonb; v numeric; x numeric;
        net uuid; p jsonb; cpaid_c numeric; cs record; doc_old uuid; e public.wht_entries; o jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT id INTO net FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  SELECT customer_party_id INTO cust FROM public.reservations WHERE id = a;

  -- ── A: both sides withheld, then cancelled with no fees ──────────────────────────────────────────────────────
  s0 := fin_private.sup_paid(a, sup, 'EGP');
  SELECT * INTO st FROM ops_private.cust_wht_state(a); c0 := st.paid;
  cc0 := fin_private.customer_credit(cust, 'EGP'); sa0 := fin_private.supplier_advance(sup, 'EGP');
  r := public.booking_wht_apply(gen_random_uuid(), a);
  rc := public.booking_cust_wht_apply(gen_random_uuid(), a, 3, true);
  IF fin_private.sup_paid(a, sup, 'EGP') <> s0 + (r->>'amount')::numeric THEN RAISE EXCEPTION 'A sup paid'; END IF;
  SELECT * INTO st FROM ops_private.cust_wht_state(a);
  IF st.paid <> c0 + (rc->>'amount')::numeric THEN RAISE EXCEPTION 'A cust paid'; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 after apply'; END IF;
  IF fin_private.customer_credit(cust, 'EGP') <> cc0 OR fin_private.supplier_advance(sup, 'EGP') <> sa0 THEN
    RAISE EXCEPTION 'balances moved on apply';
  END IF;

  PERFORM public.hotel_booking_cancel_settle(a, 'اختبار إلغاء', 0, 0);
  IF EXISTS (SELECT 1 FROM public.wht_entries WHERE reservation_id = a) OR EXISTS (SELECT 1 FROM public.cust_wht_entries WHERE reservation_id = a) THEN
    RAISE EXCEPTION 'A entries left';
  END IF;
  IF (SELECT count(*) FROM public.wht_removed WHERE reservation_id = a) <> 2 THEN RAISE EXCEPTION 'A not archived'; END IF;
  SELECT * INTO cs FROM public.cancellation_settlements WHERE reservation_id = a;
  IF cs.paid <> c0 OR cs.supplier_paid <> s0 THEN RAISE EXCEPTION 'A settlement counts the tax: % % vs % %', cs.paid, cs.supplier_paid, c0, s0; END IF;
  -- the customer gets back only his real cash, the supplier owes us only real cash; the tax never becomes a balance
  IF fin_private.customer_credit(cust, 'EGP') <> cc0 + c0 THEN RAISE EXCEPTION 'A customer credit % vs %', fin_private.customer_credit(cust, 'EGP'), cc0 + c0; END IF;
  IF fin_private.supplier_advance(sup, 'EGP') <> sa0 + s0 THEN RAISE EXCEPTION 'A supplier advance'; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 after cancel'; END IF;
  BEGIN PERFORM public.booking_cust_wht_apply(gen_random_uuid(), a, 3, true); RAISE EXCEPTION 'tax on a cancelled booking';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  BEGIN PERFORM public.booking_wht_apply(gen_random_uuid(), a); RAISE EXCEPTION 'tax on a cancelled booking (supplier)';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  IF EXISTS (SELECT 1 FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
             WHERE al.reservation_id = a AND al.status = 'active' AND d.payment_method_id IN (fin_private.wht_method(), fin_private.cust_wht_method())) THEN
    RAISE EXCEPTION 'A tax allocation left';
  END IF;
  IF EXISTS (SELECT 1 FROM fin_private.statement_entries_base(cust, 'customer', 'EGP') WHERE descr LIKE 'خصم 3%%' AND payment > 0) THEN
    -- the reversed receipt and its reversal both show on the running ledger and cancel out; the papers drop both
    NULL;
  END IF;

  -- ── B + C: one period document, B cancelled, C keeps its tax ─────────────────────────────────────────────────
  cpaid_c := fin_private.sup_paid(c, sup, 'EGP');
  p := public.supplier_wht_period_apply(gen_random_uuid(), sup, '2020-01-01', '2030-12-31',
         jsonb_build_array(jsonb_build_object('reservation_id', b, 'gross', 10000), jsonb_build_object('reservation_id', c, 'gross', 8600)));
  SELECT * INTO e FROM public.wht_entries WHERE reservation_id = c; doc_old := e.document_id;
  IF (SELECT document_id FROM public.wht_entries WHERE reservation_id = b) <> doc_old THEN RAISE EXCEPTION 'not one document'; END IF;
  x := fin_private.sup_paid(c, sup, 'EGP');
  sa0 := fin_private.supplier_advance(sup, 'EGP');
  PERFORM public.hotel_booking_cancel_settle(b, 'اختبار إلغاء فترة', 0, 0);
  IF EXISTS (SELECT 1 FROM public.wht_entries WHERE reservation_id = b) THEN RAISE EXCEPTION 'B left'; END IF;
  SELECT * INTO e FROM public.wht_entries WHERE reservation_id = c;
  IF e.id IS NULL OR e.document_id = doc_old THEN RAISE EXCEPTION 'C not booked again'; END IF;
  IF fin_private.sup_paid(c, sup, 'EGP') <> x THEN RAISE EXCEPTION 'C paid changed % vs %', fin_private.sup_paid(c, sup, 'EGP'), x; END IF;
  IF (SELECT amount FROM public.fin_documents WHERE id = e.document_id) <> e.amount THEN RAISE EXCEPTION 'C doc amount'; END IF;
  IF fin_private.supplier_advance(sup, 'EGP') <> sa0 THEN RAISE EXCEPTION 'B tax became a balance'; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 after period cancel'; END IF;

  -- ── notice of the customer + 1270 offset ─────────────────────────────────────────────────────────────────────
  rc := public.booking_cust_wht_apply(gen_random_uuid(), dd, 3, true);
  o := public.cust_wht_notice_set((SELECT id FROM public.cust_wht_entries WHERE reservation_id = dd), true);
  IF NOT (o->>'notice_received')::boolean THEN RAISE EXCEPTION 'notice'; END IF;
  v := ops_private.wht_receivable_left();
  o := public.wht_offset_record(gen_random_uuid(), round(v / 2, 2), NULL, 'إقرار اختبار', '');
  IF ops_private.wht_receivable_left() <> v - round(v / 2, 2) THEN RAISE EXCEPTION 'offset left'; END IF;
  BEGIN PERFORM public.wht_offset_record(gen_random_uuid(), v, NULL, 'إقرار اختبار', ''); RAISE EXCEPTION 'over offset';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 after offset'; END IF;

  -- ── lists and the dashboard ──────────────────────────────────────────────────────────────────────────────────
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.expenses_overview(NULL, NULL)->'expenses') j
             WHERE j->>'cash_account_name' LIKE '%خصم تحت حساب الضريبة%') THEN RAISE EXCEPTION 'tax in expenses'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(public.other_income_list(NULL, NULL)->'rows') j
             WHERE j->>'cash' LIKE '%خصم تحت حساب الضريبة%') THEN RAISE EXCEPTION 'tax in other income'; END IF;
  IF NOT EXISTS (SELECT 1 FROM strat_private.collection_facts() f WHERE f.rid = dd AND f.amount = (rc->>'amount')::numeric) THEN
    RAISE EXCEPTION 'customer tax not a collection';
  END IF;
  o := public.strategy_tax('2026-01-01', '2026-12-31');
  IF (o->>'customer_balance')::numeric <> ops_private.wht_receivable_left() THEN RAISE EXCEPTION 'tax card'; END IF;

  RAISE EXCEPTION 'R:ok A % / %, period %, card %', r->>'amount', rc->>'amount', p->>'amount', o;
END $t$;
ROLLBACK;
