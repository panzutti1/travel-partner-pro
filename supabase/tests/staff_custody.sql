-- «العهدة» (20261202130000_staff_custody) — rollback-only: ends with RAISE 'R:ok'.
-- request → GM approves → finance pays (custody_pay via transfer_request_pay; the plain path refused) → expense + return
-- lines reviewed → settled; a second custody past its date blocks a new request; GM: extend / to salary / write off.
-- Books: 1250 back to where it started after each path.
DO $t$
DECLARE
  gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  fin uuid; emp uuid; bank uuid; box uuid; bt uuid; cash uuid;
  r jsonb; c1 uuid; c2 uuid; c3 uuid; q uuid; i1 uuid; i2 uuid; ok boolean; j jsonb;
  b0 numeric; b1 numeric;
BEGIN
  SELECT a.user_id INTO fin FROM public.access_assignments a WHERE a.role_code = 'finance'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments g WHERE g.user_id = a.user_id AND g.role_code IN ('general_manager','system_administrator')) LIMIT 1;
  SELECT a.user_id INTO emp FROM public.access_assignments a WHERE a.role_code = 'sales'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments g WHERE g.user_id = a.user_id AND g.role_code IN ('general_manager','system_administrator','finance')) LIMIT 1;
  SELECT id INTO bank FROM public.cash_accounts WHERE kind = 'bank' AND is_active AND code NOT LIKE 'NET-%' AND currency = 'EGP' ORDER BY name LIMIT 1;
  SELECT id INTO box FROM public.cash_accounts WHERE kind = 'cashbox' AND is_active AND currency = 'EGP' ORDER BY name LIMIT 1;
  SELECT id INTO bt FROM public.payment_methods WHERE code = 'bank_transfer';
  SELECT id INTO cash FROM public.payment_methods WHERE code = 'cash';
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) INTO b0 FROM public.ledger_lines l WHERE l.account_id = ops_private.ledger_key('staff_advances');

  -- 1) the employee asks
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  r := public.custody_request(1000, 'مأمورية الغردقة', ops_private.custody_today() + 5, 'bank', NULL, 'محفظة فودافون', '01000000000');
  c1 := (r->>'custody_id')::uuid; q := (r->>'id')::uuid;
  -- he can't pay it nor review
  ok := false;
  BEGIN PERFORM public.custody_decide(c1, 'extend', ops_private.custody_today() + 9, NULL, 'تجربة'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'employee decided'; END IF;

  -- 2) the GM approves (existing function)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_decide(q, true, NULL, '');

  -- 3) finance pays through the usual button
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM ops_private.tr_execute_fx(gen_random_uuid(), q, bank, bt, 'TX-C1', '', CURRENT_DATE, '', '', NULL, 0);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'paid as a plain expense'; END IF;
  r := public.transfer_request_pay(gen_random_uuid(), q, bt, bank, 'TX-C1', '', CURRENT_DATE, '', '', NULL, 0);
  IF (SELECT status FROM public.staff_custodies WHERE id = c1) <> 'open' THEN RAISE EXCEPTION 'not open'; END IF;
  IF (SELECT expense_account_id FROM public.fin_documents WHERE id = (r->>'id')::uuid) <> ops_private.ledger_key('staff_advances') THEN
    RAISE EXCEPTION 'not on 1250';
  END IF;

  -- 4) the employee records 700 spent and 300 back
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  i1 := (public.custody_item_add(c1, 'expense', 700, CURRENT_DATE, 'mission', 'تذاكر وأكل', '', 'تاكسي', NULL)->>'id')::uuid;
  ok := false;
  BEGIN PERFORM public.custody_item_add(c1, 'expense', 400, CURRENT_DATE, 'other', 'زيادة', '', '', NULL); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'spent above the custody'; END IF;
  i2 := (public.custody_item_add(c1, 'return', 300, CURRENT_DATE, '', 'الباقي', '', '', box)->>'id')::uuid;
  ok := false;
  BEGIN PERFORM public.custody_item_review(i1, true, ''); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'employee reviewed'; END IF;

  -- 5) finance reviews: settled
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.custody_item_review(i1, true, '');
  PERFORM public.custody_item_review(i2, true, '');
  IF (SELECT status FROM public.staff_custodies WHERE id = c1) <> 'settled' THEN RAISE EXCEPTION 'not settled'; END IF;

  -- books: 1250 is back where it was once ledger_sync posts the documents
  PERFORM ops_private.ledger_sync();
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) INTO b1 FROM public.ledger_lines l WHERE l.account_id = ops_private.ledger_key('staff_advances');
  IF abs(b1 - b0) > 0.005 THEN RAISE EXCEPTION '1250 moved by % (expected 0)', b1 - b0; END IF;

  -- 6) a second custody, made late: a new request is refused; GM extends, then to salary
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  r := public.custody_request(500, 'شراء مستلزمات', ops_private.custody_today(), 'bank', NULL, 'محفظة فودافون', '01000000000');
  c2 := (r->>'custody_id')::uuid; q := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_decide(q, true, NULL, '');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_pay(gen_random_uuid(), q, bt, bank, 'TX-C2', '', CURRENT_DATE, '', '', NULL, 0);
  UPDATE public.staff_custodies SET due_on = CURRENT_DATE - 2 WHERE id = c2;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.custody_request(100, 'تالتة', NULL, 'bank', NULL, 'محفظة فودافون', '01000000000'); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'new custody while one is late'; END IF;
  j := public.my_custodies();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j) x WHERE x->>'id' = c2::text AND (x->>'overdue')::boolean) THEN RAISE EXCEPTION 'not overdue'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.custody_decide(c2, 'extend', ops_private.custody_today() + 3, NULL, 'لسه في المأمورية');
  PERFORM public.custody_decide(c2, 'to_salary', NULL, 250, 'ماسوّاش');
  IF (SELECT status FROM public.staff_custodies WHERE id = c2) <> 'to_salary' THEN RAISE EXCEPTION 'not to salary'; END IF;
  IF ops_private.advance_left((SELECT advance_id FROM public.staff_custodies WHERE id = c2)) <> 500 THEN RAISE EXCEPTION 'advance wrong'; END IF;

  -- 7) a third: written off
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  r := public.custody_request(200, 'ضيافة', NULL, 'cashbox', box, '', '');
  c3 := (r->>'custody_id')::uuid; q := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_decide(q, true, NULL, '');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  PERFORM public.transfer_request_pay(gen_random_uuid(), q, cash, box, '', 'الموظف', CURRENT_DATE, '', '', NULL, 0);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.custody_decide(c3, 'write_off', NULL, NULL, 'مصروف ضيافة من غير فواتير');
  IF (SELECT status FROM public.staff_custodies WHERE id = c3) <> 'written_off' THEN RAISE EXCEPTION 'not written off'; END IF;

  -- board for finance; the employee sees only his own
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  IF jsonb_array_length(public.custodies_board()) < 3 THEN RAISE EXCEPTION 'board'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.custodies_board(); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'employee read the board'; END IF;

  RAISE EXCEPTION 'R:ok';
END $t$;
