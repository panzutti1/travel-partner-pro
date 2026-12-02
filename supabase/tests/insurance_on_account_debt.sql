-- rollback-only: insurance used on a supplier's account dues (opening balance / additions)
DO $t$
DECLARE party uuid := 'a08c4880-e8cb-4261-8d8b-7ddfb8a51ba8'; r text := ''; ins0 numeric; open0 numeric; j jsonb; seq0 bigint;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  SELECT insurance INTO ins0 FROM ops_private.sup_pools(party, 'EGP');
  open0 := fin_private.adj_open(party, 'supplier', 'EGP');
  SELECT last_value INTO seq0 FROM pg_sequences WHERE sequencename = 'ledger_entry_seq';
  -- 1 more than the account dues -> refused
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('account', true, 'amount', open0 + 1)), 'تجربة');
    r := r || '1:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'المبلغ أكبر من المديونية%' THEN '1:ok ' ELSE '1:FAIL('||SQLERRM||') ' END; END;
  -- 2 the balance pool can't be used this way
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'balance', jsonb_build_array(jsonb_build_object('account', true, 'amount', 1)), 'تجربة');
    r := r || '2:FAIL ';
  EXCEPTION WHEN others THEN r := r || '2:ok '; END;
  -- 3 part of the dues from insurance: both go down by the same amount
  j := public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('account', true, 'amount', 3000)), 'خصم من التأمين على المديونية');
  r := r || CASE WHEN (j->>'amount')::numeric = 3000
                  AND (SELECT insurance FROM ops_private.sup_pools(party, 'EGP')) = ins0 - 3000
                  AND fin_private.adj_open(party, 'supplier', 'EGP') = open0 - 3000 THEN '3:ok ' ELSE '3:FAIL ' END;
  -- 4 the rest can't be taken twice beyond the dues
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('account', true, 'amount', open0 - 3000 + 1)), 'تجربة');
    r := r || '4:FAIL ';
  EXCEPTION WHEN others THEN r := r || '4:ok '; END;
  -- 5 no ledger entry; the statement and the log show it
  r := r || CASE WHEN (SELECT last_value FROM pg_sequences WHERE sequencename = 'ledger_entry_seq') = seq0
                  AND EXISTS (SELECT 1 FROM fin_private.statement_entries_base(party, 'supplier', 'EGP') x WHERE x.typ = 'pool_use' AND x.ref = 'مديونية على الحساب')
                  AND public.supplier_profile(party)::text LIKE '%مديونية على الحساب%' THEN '5:ok ' ELSE '5:FAIL ' END;
  -- 6 a sales employee can't
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('account', true, 'amount', 1)), 'تجربة');
    r := r || '6:FAIL ';
  EXCEPTION WHEN others THEN r := r || '6:ok '; END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
