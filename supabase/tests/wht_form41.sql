-- «نموذج 41» — rollback-only (ends with RAISE EXCEPTION 'R:…').
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        res uuid := 'cdea63e7-d232-4ed6-b842-b55e4a1969c3';
        bank uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106';
        meth uuid := (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer');
        y int := extract(year FROM ops_private.hb_today())::int; qn int := extract(quarter FROM ops_private.hb_today())::int;
        f jsonb; r jsonb; bal0 numeric; k uuid := gen_random_uuid(); led jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.supplier_wht_period_apply(gen_random_uuid(), sup, '2000-01-01', '2100-01-01',
    jsonb_build_array(jsonb_build_object('reservation_id', res, 'gross', 8600)));
  f := public.wht_form41(y, qn);
  IF (f->>'total')::numeric < 226.31 OR NOT EXISTS (SELECT 1 FROM jsonb_array_elements(f->'rows') x WHERE (x->>'party_id')::uuid = sup) THEN
    RAISE EXCEPTION 'form %', f; END IF;
  bal0 := fin_private.account_balance(bank);
  BEGIN
    PERFORM public.wht_remit(gen_random_uuid(), y, qn, bank, meth, (f->>'total')::numeric + 1, NULL, 'TX', '');
    RAISE EXCEPTION 'over-remit allowed';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  r := public.wht_remit(k, y, qn, bank, meth, 226.31, NULL, 'TX-41', 'توريد تجربة');
  IF (public.wht_remit(k, y, qn, bank, meth, 226.31, NULL, 'TX-41', '')->>'duplicate')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'replay'; END IF;
  IF bal0 - fin_private.account_balance(bank) <> 226.31 THEN RAISE EXCEPTION 'bank'; END IF;
  PERFORM ops_private.ledger_post_document((SELECT document_id FROM public.wht_remittances WHERE idempotency_key = k));
  SELECT jsonb_agg(jsonb_build_object('acc', a.code, 'dr', l.debit, 'cr', l.credit)) INTO led
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE e.document_id = (SELECT document_id FROM public.wht_remittances WHERE idempotency_key = k);
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(led) x WHERE x->>'acc' = '2210' AND (x->>'dr')::numeric = 226.31) THEN RAISE EXCEPTION 'ledger %', led; END IF;
  f := public.wht_form41(y, qn);
  IF (f->>'remitted')::numeric <> 226.31 THEN RAISE EXCEPTION 'remitted %', f->'remitted'; END IF;
  RAISE EXCEPTION 'R:ok % %', led, f->'payments';
END $t$;
