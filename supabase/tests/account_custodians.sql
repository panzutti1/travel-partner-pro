-- «مسؤول الخزنة / الحساب» (20261202090000_account_custodians) — rollback-only: ends with RAISE 'R:ok', nothing stays.
-- Finance can't name a custodian; the GM names one on a bank account; on that account finance can't confirm, the
-- custodian and the GM can; the custodian reads only his account; without a custodian the old rule is back.
DO $t$
DECLARE
  gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  fin uuid;  cus uuid;  acc uuid;  other uuid;  party uuid;  bt uuid;
  k1 uuid := gen_random_uuid();  k2 uuid := gen_random_uuid();  k3 uuid := gen_random_uuid();  d1 uuid;  d2 uuid;  d3 uuid;  j jsonb;  n int;  ok boolean;
BEGIN
  SELECT a.user_id INTO fin FROM public.access_assignments a WHERE a.role_code = 'finance'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments g WHERE g.user_id = a.user_id AND g.role_code IN ('general_manager','system_administrator')) LIMIT 1;
  SELECT a.user_id INTO cus FROM public.access_assignments a WHERE a.role_code = 'sales'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments g WHERE g.user_id = a.user_id AND g.role_code IN ('general_manager','system_administrator','finance')) LIMIT 1;
  SELECT id INTO acc FROM public.cash_accounts WHERE kind = 'bank' AND is_active AND code NOT LIKE 'NET-%' AND currency = 'EGP' ORDER BY name LIMIT 1;
  SELECT id INTO other FROM public.cash_accounts WHERE id <> acc AND code NOT LIKE 'NET-%' LIMIT 1;
  SELECT id INTO party FROM public.parties WHERE is_customer AND status = 'active' AND NOT coalesce(is_demo, false) LIMIT 1;
  SELECT id INTO bt FROM public.payment_methods WHERE code = 'bank_transfer';
  IF fin IS NULL OR cus IS NULL OR acc IS NULL OR party IS NULL THEN RAISE EXCEPTION 'test data missing'; END IF;

  -- 1) finance can't name a custodian
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.cash_account_set_custodian(acc, cus); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'finance named a custodian'; END IF;
  -- … nor through the table itself (its update right is finance's)
  ok := false;
  BEGIN UPDATE public.cash_accounts SET custodian_id = fin WHERE id = acc; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'finance set custodian_id directly'; END IF;

  -- 2) the GM names one on a bank account
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.cash_account_set_custodian(acc, cus);
  IF (SELECT custodian_id FROM public.cash_accounts WHERE id = acc) IS DISTINCT FROM cus THEN RAISE EXCEPTION 'not saved'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'cash_account_custodian' AND entity_id = acc) THEN RAISE EXCEPTION 'not audited'; END IF;

  -- 3) a transfer into that account (recorded by finance) can't be confirmed by finance
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.customer_payment_record(k1, party, 100, acc, bt, 'VX-CUST-T1', '', CURRENT_DATE, '', 'balance');
  SELECT id INTO d1 FROM public.fin_documents WHERE idempotency_key = k1 AND kind = 'receipt';
  ok := false;
  BEGIN PERFORM public.transfer_verify(d1, true, ''); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'finance confirmed on a custodian account'; END IF;

  -- 4) the custodian sees only his account, the pending transfer, and confirms it
  PERFORM set_config('request.jwt.claims', json_build_object('sub', cus, 'role', 'authenticated')::text, true);
  j := public.my_cash_accounts();
  IF jsonb_array_length(j) <> 1 OR (j->0->>'id')::uuid <> acc OR (j->0->>'pending_count')::int < 1 THEN RAISE EXCEPTION 'my accounts: %', j; END IF;
  SELECT count(*) INTO n FROM public.my_cash_checks(acc, 'pending');
  IF n < 1 THEN RAISE EXCEPTION 'pending not listed'; END IF;
  PERFORM 1 FROM public.my_cash_movements(acc);
  ok := false;
  BEGIN PERFORM 1 FROM public.my_cash_movements(other); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'read another account'; END IF;
  ok := false;
  BEGIN PERFORM public.cash_account_set_custodian(acc, NULL); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'custodian changed the custodian'; END IF;
  PERFORM public.transfer_verify(d1, true, '');
  IF (SELECT status FROM public.fin_transfer_checks WHERE document_id = d1) <> 'confirmed' THEN RAISE EXCEPTION 'not confirmed'; END IF;
  IF coalesce(current_setting('vx.cashbox_ok', true), '') = 'on' THEN RAISE EXCEPTION 'cashbox flag leaked'; END IF;

  -- the GM confirms there too
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.customer_payment_record(k3, party, 70, acc, bt, 'VX-CUST-T3', '', CURRENT_DATE, '', 'balance');
  SELECT id INTO d3 FROM public.fin_documents WHERE idempotency_key = k3 AND kind = 'receipt';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_verify(d3, true, '');
  IF (SELECT status FROM public.fin_transfer_checks WHERE document_id = d3) <> 'confirmed' THEN RAISE EXCEPTION 'GM could not confirm'; END IF;

  -- 5) the GM takes him off; finance confirms there again (old rule)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.cash_account_set_custodian(acc, NULL);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.customer_payment_record(k2, party, 50, acc, bt, 'VX-CUST-T2', '', CURRENT_DATE, '', 'balance');
  SELECT id INTO d2 FROM public.fin_documents WHERE idempotency_key = k2 AND kind = 'receipt';
  PERFORM public.transfer_verify(d2, false, 'تجربة');
  IF (SELECT status FROM public.fin_transfer_checks WHERE document_id = d2) <> 'rejected' THEN RAISE EXCEPTION 'old rule broken'; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', cus, 'role', 'authenticated')::text, true);
  IF jsonb_array_length(public.my_cash_accounts()) <> 0 THEN RAISE EXCEPTION 'still sees it'; END IF;

  RAISE EXCEPTION 'R:ok';
END $t$;
