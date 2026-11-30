-- «الخصم تحت حساب الضريبة» — rollback-only (ends with RAISE EXCEPTION 'R:…'). Run against live data after the migration.
-- Owner's example: 8,600 → base 7,543.86 → 226.31 (piasters cut); 100 → 87.72 → 2.63 → 97.37 transferred.
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        res uuid := 'cdea63e7-d232-4ed6-b842-b55e4a1969c3';
        bank uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106';
        meth uuid := (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer');
        r jsonb; q public.transfer_requests; paid0 numeric; paid1 numeric; bal0 numeric; bal1 numeric; e public.wht_entries;
        n jsonb; pv jsonb; pa jsonb; row1 jsonb; led jsonb; out jsonb := '{}';
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);

  -- maths
  IF ops_private.wht_calc(8600, 3, true) <> 226.31 THEN RAISE EXCEPTION 'calc 8600 = %', ops_private.wht_calc(8600, 3, true); END IF;
  IF ops_private.wht_calc(100, 3, true) <> 2.63 THEN RAISE EXCEPTION 'calc 100'; END IF;
  IF ops_private.wht_calc(100, 3, false) <> 3 THEN RAISE EXCEPTION 'calc 100 no vat'; END IF;
  IF ops_private.wht_calc(1000, 1, true) <> 8.77 THEN RAISE EXCEPTION 'calc 1%%'; END IF;

  -- settings
  r := public.supplier_wht_settings_save(sup, true, 3, true, 'period');
  IF NOT (r->>'apply_default')::boolean THEN RAISE EXCEPTION 'settings'; END IF;
  r := public.supplier_wht_quote(sup, 'EGP', 1000);
  IF (r->>'amount')::numeric <> 26.31 OR (r->>'net')::numeric <> 973.69 THEN RAISE EXCEPTION 'quote %', r; END IF;

  -- a transfer request with the tick
  paid0 := fin_private.sup_paid(res, sup, 'EGP');
  bal0 := fin_private.account_balance(bank);
  r := public.transfer_request_create('supplier_deposit', 1000, 'اختبار خصم', 'bank', NULL, '', 'الحسابات', sup, res, 'EGP', 'اختبار', 'CIB', '1234567890');
  SELECT * INTO q FROM public.transfer_requests WHERE id = (r->>'id')::uuid;
  r := public.transfer_request_wht_set(q.id, true);
  IF (r->>'amount')::numeric <> 26.31 THEN RAISE EXCEPTION 'wht_set %', r; END IF;
  r := public.transfer_requests_wht(ARRAY[q.id]);
  IF (r->0->>'net')::numeric <> 973.69 OR NOT (r->0->>'can_set')::boolean THEN RAISE EXCEPTION 'overlay %', r; END IF;
  PERFORM public.transfer_request_decide(q.id, true, bank, '');
  r := public.transfer_request_pay(gen_random_uuid(), q.id, meth, bank, 'TST-1', '', ops_private.hb_today(), q.id || '/r.pdf', '', NULL, 0);
  IF (r->>'wht')::numeric <> 26.31 OR (r->>'transferred')::numeric <> 973.69 THEN RAISE EXCEPTION 'pay %', r; END IF;
  paid1 := fin_private.sup_paid(res, sup, 'EGP');
  bal1 := fin_private.account_balance(bank);
  IF bal0 - bal1 <> 973.69 THEN RAISE EXCEPTION 'bank moved %', bal0 - bal1; END IF;
  -- the booking group got the full 1,000 (973.69 cash + 26.31 tax); this booking had room, so all of it is here
  IF paid1 - paid0 <> 1000 THEN RAISE EXCEPTION 'booking paid moved %', paid1 - paid0; END IF;
  SELECT * INTO e FROM public.wht_entries WHERE request_id = q.id;
  IF e.amount <> 26.31 OR e.gross <> 1000 OR e.base <> 877.19 OR e.pair_document_id IS NULL THEN RAISE EXCEPTION 'entry %', to_jsonb(e); END IF;
  IF (SELECT fin_private.account_balance(id) FROM public.cash_accounts WHERE code = 'NET-WHT-EGP') <> 0 THEN RAISE EXCEPTION 'internal account not 0'; END IF;
  -- books: the pair credits 2210, the tax payment debits suppliers
  PERFORM ops_private.ledger_post_document(e.pair_document_id);
  PERFORM ops_private.ledger_post_document(e.document_id);
  SELECT jsonb_agg(jsonb_build_object('acc', a.code, 'dr', l.debit, 'cr', l.credit)) INTO led
  FROM public.ledger_lines l JOIN public.ledger_entries le ON le.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE le.document_id IN (e.pair_document_id, e.document_id);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(led) x WHERE x->>'acc' = '2210' AND (x->>'cr')::numeric = 26.31) THEN RAISE EXCEPTION 'ledger 2210 %', led; END IF;
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(led) x WHERE x->>'acc' = '2100' AND (x->>'dr')::numeric = 26.31) THEN RAISE EXCEPTION 'ledger 2100 %', led; END IF;

  -- a notice for the booking
  n := public.wht_notice_issue(sup, 'booking', res, NULL, NULL);
  IF (n->>'amount')::numeric <> 26.31 OR (n->>'gross')::numeric <> 1000 OR n->>'no' !~ '^\d{4}/\d{4}$' THEN RAISE EXCEPTION 'notice %', n; END IF;
  BEGIN
    PERFORM public.wht_notice_issue(sup, 'booking', res, NULL, NULL);
    RAISE EXCEPTION 'second notice allowed';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;

  -- a period on this supplier: the booking above already has 1,000 withheld
  pv := public.supplier_wht_period_preview(sup, '2000-01-01', '2100-01-01');
  SELECT x INTO row1 FROM jsonb_array_elements(pv->'rows') x WHERE (x->>'reservation_id')::uuid = res;
  IF (row1->>'withheld_gross')::numeric <> 1000 THEN RAISE EXCEPTION 'preview withheld %', row1; END IF;
  pa := public.supplier_wht_period_apply(gen_random_uuid(), sup, '2000-01-01', '2100-01-01',
          jsonb_build_array(jsonb_build_object('reservation_id', res, 'gross', 8600)));
  IF (pa->>'amount')::numeric <> 226.31 THEN RAISE EXCEPTION 'period %', pa; END IF;
  IF fin_private.sup_paid(res, sup, 'EGP') - paid1 <> 226.31 THEN RAISE EXCEPTION 'period not on booking'; END IF;
  BEGIN
    PERFORM public.supplier_wht_period_apply(gen_random_uuid(), sup, '2000-01-01', '2100-01-01',
          jsonb_build_array(jsonb_build_object('reservation_id', res, 'gross', (row1->>'open_gross')::numeric)));
    RAISE EXCEPTION 'over-withholding allowed';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  n := public.wht_notice_issue(sup, 'period', NULL, '2000-01-01', '2100-01-01');
  IF (n->>'amount')::numeric <> 226.31 THEN RAISE EXCEPTION 'period notice %', n; END IF;
  r := public.wht_notice_void((n->>'id')::uuid, 'تجربة');
  IF r->>'status' <> 'void' THEN RAISE EXCEPTION 'void'; END IF;
  r := public.supplier_wht(sup);
  r := public.booking_wht(res);
  IF (r->>'withheld_gross')::numeric <> 9600 THEN RAISE EXCEPTION 'booking_wht %', r->>'withheld_gross'; END IF;

  RAISE EXCEPTION 'R:ok %', jsonb_build_object('notice', n->>'no', 'ledger', led);
END $t$;
