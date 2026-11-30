-- rollback-only: a transfer reversed by hand takes its 3% with it; a partial cancellation re-sizes it (run after 20261201150000)
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        a uuid := '9d517421-58e3-4948-950d-edb809169079'; b uuid := '62123949-1a29-4710-8870-004adf86a317';
        cib uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106'; req uuid := 'a6b97030-bd48-4628-9fba-ef98eccff81f';
        net uuid; s0 numeric; r jsonb; cash jsonb; wdoc uuid; pdoc uuid; s1 numeric; c1 numeric; st record; rc jsonb; out jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT id INTO net FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  -- 1. a transfer's cash reversed by hand → its withholding goes too
  s0 := fin_private.sup_paid(a, sup, 'EGP');
  r := public.booking_wht_apply(gen_random_uuid(), a);
  SELECT document_id, pair_document_id INTO wdoc, pdoc FROM public.wht_entries WHERE reservation_id = a;
  cash := public.fin_record_supplier_payment(gen_random_uuid(), sup, cib,
            (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'), 1, ops_private.hb_today(), 'T-WHT-1', 'اختبار', '', '[]');
  UPDATE public.transfer_requests SET status = 'executed', document_id = (cash->>'id')::uuid, wht_document_id = wdoc WHERE id = req;
  PERFORM fin_private.reverse(gen_random_uuid(), (cash->>'id')::uuid, 'اختبار');
  IF EXISTS (SELECT 1 FROM public.wht_entries WHERE reservation_id = a) THEN RAISE EXCEPTION 'entries left after reversal'; END IF;
  IF (SELECT status FROM public.fin_documents WHERE id = wdoc) <> 'reversed' OR (SELECT status FROM public.fin_documents WHERE id = pdoc) <> 'reversed' THEN
    RAISE EXCEPTION 'tax documents not reversed';
  END IF;
  IF fin_private.sup_paid(a, sup, 'EGP') <> s0 THEN RAISE EXCEPTION 'supplier paid changed'; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 (1)'; END IF;
  -- 2. a partial cancellation: off after the locks, back on the (same here) price before closing
  r := public.booking_wht_apply(gen_random_uuid(), b);
  rc := public.booking_cust_wht_apply(gen_random_uuid(), b, 3, true);
  s1 := fin_private.sup_paid(b, sup, 'EGP'); SELECT * INTO st FROM ops_private.cust_wht_state(b); c1 := st.paid;
  PERFORM ops_private.wht_cancel_booking(b, 'اختبار جزئي');
  out := ops_private.wht_rehold(b, 'اختبار جزئي');
  IF jsonb_array_length(out) <> 2 THEN RAISE EXCEPTION 'rehold %', out; END IF;
  IF fin_private.sup_paid(b, sup, 'EGP') <> s1 THEN RAISE EXCEPTION 'supplier paid after rehold'; END IF;
  SELECT * INTO st FROM ops_private.cust_wht_state(b);
  IF st.paid <> c1 THEN RAISE EXCEPTION 'customer paid after rehold'; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0 (2)'; END IF;
  IF position('wht_rehold' IN pg_get_functiondef('ops_private.hb_room_noshow_decide_stay'::regproc)) = 0
     OR position('wht_cancel_booking' IN pg_get_functiondef('ops_private.hb_early_exit_decide'::regproc)) = 0 THEN
    RAISE EXCEPTION 'hooks missing';
  END IF;
  RAISE EXCEPTION 'R:ok %', out;
END $t$;
ROLLBACK;
