-- «حساب تمويل الشريك» (20261219020000_partner_loan_account) — rollback-only: ends with RAISE 'R:ok …', nothing stays.
-- Finance can't create it; the GM creates it (book account = liability under 2); opening debt; paying an expense from
-- it grows the debt (no «الرصيد غير كافٍ»), finance can't; a customer payment can't go in; paying him back from a
-- company account lowers it, never past zero; reversing a payment brings the debt back down; the books agree;
-- it is out of the customer payment accounts and the cash totals; the flag never changes.
DO $t$
DECLARE
  gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  fin uuid;  party uuid;  bt uuid;  bank uuid;  bank_bal numeric;  pl uuid;  la public.ledger_accounts;
  k1 uuid := gen_random_uuid();  k2 uuid := gen_random_uuid();  k3 uuid := gen_random_uuid();  k4 uuid := gen_random_uuid();
  k5 uuid := gen_random_uuid();  k6 uuid := gen_random_uuid();  k7 uuid := gen_random_uuid();
  ex_doc uuid;  owed numeric;  j jsonb;  ok boolean;  msg text;  repay numeric;  cr numeric;  dr numeric;
BEGIN
  SELECT a.user_id INTO fin FROM public.access_assignments a WHERE a.role_code = 'finance'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments g WHERE g.user_id = a.user_id AND g.role_code IN ('general_manager','system_administrator')) LIMIT 1;
  SELECT id INTO party FROM public.parties WHERE is_customer AND status = 'active' AND NOT coalesce(is_demo, false) LIMIT 1;
  SELECT id INTO bt FROM public.payment_methods WHERE code = 'bank_transfer';
  SELECT c.id, fin_private.account_balance(c.id) INTO bank, bank_bal FROM public.cash_accounts c
   WHERE c.is_active AND c.currency = 'EGP' AND c.code NOT LIKE 'NET-%' AND NOT c.partner_loan
   ORDER BY fin_private.account_balance(c.id) DESC LIMIT 1;
  IF fin IS NULL OR party IS NULL OR bank IS NULL OR bank_bal < 100 THEN RAISE EXCEPTION 'test data missing (bank %)', bank_bal; END IF;

  -- 1) finance can't create a partner-loan account, nor flag one through the table
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.partner_loan_account_create('عاطف (تمويل شخصي)', 'PL-TEST'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '1: finance created it'; END IF;
  ok := false;
  BEGIN INSERT INTO public.cash_accounts(code, name, kind, currency, partner_loan) VALUES ('PL-X', 'x', 'wallet', 'EGP', true);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '1: flagged through the table'; END IF;

  -- 2) the GM creates it; its book account is a liability under «الالتزامات»
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  pl := public.partner_loan_account_create('عاطف (تمويل شخصي) تجربة', 'PL-TEST');
  SELECT * INTO la FROM public.ledger_accounts WHERE cash_account_id = pl;
  IF la.type <> 'liability' OR la.parent_id <> ops_private.ledger_key('liabilities') OR la.code NOT LIKE '25%' THEN
    RAISE EXCEPTION '2: book account %/%', la.type, la.code; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'partner_loan_account_create' AND entity_id = pl) THEN RAISE EXCEPTION '2: not audited'; END IF;

  -- 3) opening debt 1,000 (GM only, before any movement)
  PERFORM public.partner_loan_opening(k1, pl, 1000, CURRENT_DATE, NULL);
  IF fin_private.account_balance_all(pl) <> -1000 THEN RAISE EXCEPTION '3: balance %', fin_private.account_balance_all(pl); END IF;
  ok := false;
  BEGIN PERFORM public.partner_loan_opening(k2, pl, 5, CURRENT_DATE, NULL); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '3: second opening'; END IF;

  -- 4) an expense of 50 paid from his money: debt 1,050; finance can't pay from it
  j := to_jsonb(public.expense_record(k3, pl, ops_private.ledger_key('exp_other'), NULL, 50, CURRENT_DATE, 'مرتبات (تجربة)', 'من جيب عاطف', NULL, NULL));
  SELECT id INTO ex_doc FROM public.fin_documents WHERE idempotency_key = k3;
  IF fin_private.account_balance_all(pl) <> -1050 THEN RAISE EXCEPTION '4: balance %', fin_private.account_balance_all(pl); END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', fin, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.expense_record(gen_random_uuid(), pl, ops_private.ledger_key('exp_other'), NULL, 10, CURRENT_DATE, 'x', '', NULL, NULL);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '4: finance paid from it'; END IF;

  -- 5) a customer payment can't go into it (even by the GM)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.customer_payment_record(k4, party, 10, pl, bt, 'VX-PL-T1', '', CURRENT_DATE, '', 'balance');
  EXCEPTION WHEN OTHERS THEN ok := SQLERRM LIKE '%تمويل الشريك%'; msg := SQLERRM; END;
  IF NOT ok THEN RAISE EXCEPTION '5: customer money went in (%)', msg; END IF;

  -- 6) paying him back from a company account lowers the debt
  repay := least(300, bank_bal);
  PERFORM public.fin_account_transfer(k5, bank, pl, repay, CURRENT_DATE, '', 'سداد لعاطف (تجربة)');
  IF fin_private.account_balance_all(pl) <> -1050 + repay THEN RAISE EXCEPTION '6: balance %', fin_private.account_balance_all(pl); END IF;

  -- 7) never past zero
  owed := -fin_private.account_balance_all(pl);
  IF bank_bal - repay >= owed + 1 THEN
    ok := false;
    BEGIN PERFORM public.fin_account_transfer(k6, bank, pl, owed + 1, CURRENT_DATE, '', 'x');
    EXCEPTION WHEN check_violation THEN ok := SQLERRM LIKE '%أكبر من الدين%'; msg := SQLERRM; END;
    IF NOT ok THEN RAISE EXCEPTION '7: repaid past zero (%)', msg; END IF;
  END IF;

  -- 8) reversing the expense brings the debt down by 50
  PERFORM public.fin_reverse(k7, ex_doc, 'تجربة');
  IF fin_private.account_balance_all(pl) <> -1000 + repay THEN RAISE EXCEPTION '8: balance %', fin_private.account_balance_all(pl); END IF;

  -- 9) what the screen reads
  j := public.partner_loans();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(j) e WHERE (e->>'id')::uuid = pl AND (e->>'owed')::numeric = 1000 - repay
                 AND (e->>'lent')::numeric = 1050 AND (e->>'repaid')::numeric = repay + 50) THEN RAISE EXCEPTION '9: %', j; END IF;

  -- 10) the books: the loan account carries exactly the debt (credit − debit)
  PERFORM ops_private.ledger_sync();
  SELECT coalesce(sum(l.credit), 0), coalesce(sum(l.debit), 0) INTO cr, dr FROM public.ledger_lines l WHERE l.account_id = la.id;
  IF cr - dr <> 1000 - repay THEN RAISE EXCEPTION '10: books % − % ≠ %', cr, dr, 1000 - repay; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
                 JOIN public.fin_documents d ON d.id = e.document_id
                 WHERE d.idempotency_key = k1 AND l.account_id = ops_private.ledger_key('opening') AND l.debit = 1000) THEN
    RAISE EXCEPTION '10: opening not on «أرصدة افتتاحية»'; END IF;

  -- 11) out of the customer payment accounts and the cash totals
  IF pg_get_functiondef('ops_private.hb_accounts'::regproc) NOT LIKE '%NOT c.partner_loan%'
     OR pg_get_functiondef('ops_private.company_dashboard'::regproc) NOT LIKE '%NOT a.partner_loan%'
     OR pg_get_functiondef('ops_private.cash_forecast'::regproc) NOT LIKE '%NOT a.partner_loan%' THEN RAISE EXCEPTION '11: totals'; END IF;

  -- 12) the flag never changes; a normal account keeps «الرصيد غير كافٍ»
  ok := false;
  BEGIN UPDATE public.cash_accounts SET partner_loan = false WHERE id = pl; EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION '12: flag changed'; END IF;
  ok := false;
  BEGIN PERFORM public.expense_record(gen_random_uuid(), bank, ops_private.ledger_key('exp_other'), NULL, bank_bal - repay + 1, CURRENT_DATE, 'x', '', NULL, NULL);
  EXCEPTION WHEN check_violation THEN ok := SQLERRM LIKE '%الرصيد غير كافٍ%'; END;
  IF NOT ok THEN RAISE EXCEPTION '12: normal account overdrawn'; END IF;

  RAISE EXCEPTION 'R:ok partner_loan (repaid %, owed %)', repay, 1000 - repay;
END $t$;
