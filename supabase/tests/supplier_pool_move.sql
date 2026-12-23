-- rollback-only: «حوّل بين الرصيد والتأمين» (real supplier «روايه ان الغردقه», rolled back)
DO $t$
DECLARE party uuid := 'a08c4880-e8cb-4261-8d8b-7ddfb8a51ba8'; r text := ''; j jsonb; k uuid := gen_random_uuid();
        i0 numeric; b0 numeric; i1 numeric; b1 numeric; adv0 numeric; docs0 bigint; al0 bigint; led0 bigint; cash0 bigint; st0 numeric; txt text; cp0 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  SELECT insurance, balance INTO i0, b0 FROM ops_private.sup_pools(party, 'EGP');
  adv0 := fin_private.supplier_advance(party, 'EGP');
  SELECT count(*) INTO docs0 FROM public.fin_documents; SELECT count(*) INTO al0 FROM public.fin_allocations;
  SELECT count(*) INTO led0 FROM public.ledger_entries; SELECT count(*) INTO cash0 FROM public.fin_cash_movements;
  SELECT sum(x.charge - x.payment) INTO st0 FROM fin_private.party_statement(party, 'supplier', 'EGP', NULL, NULL) x WHERE x.entry_type <> 'opening';
  cp0 := ops_private.cp_sup_offset_at((now() AT TIME ZONE 'Africa/Cairo')::date);
  r := r || format('[ins %s bal %s cp %s] ', i0, b0, cp0);

  -- 1 balance -> insurance, then the same key again = one move
  j := public.supplier_pool_move(k, party, 'EGP', 'balance', 1000.50, 'تجربة تحويل للتأمين');
  j := public.supplier_pool_move(k, party, 'EGP', 'balance', 1000.50, 'تجربة تحويل للتأمين');
  SELECT insurance, balance INTO i1, b1 FROM ops_private.sup_pools(party, 'EGP');
  r := r || CASE WHEN i1 = i0 + 1000.50 AND b1 = b0 - 1000.50 AND (j->>'replayed')::boolean THEN '1:ok ' ELSE format('1:FAIL(%s %s) ', i1, b1) END;
  -- 2 all the balance can go, and then nothing is left for the automatic offset
  PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', b1, 'كل الرصيد');
  SELECT insurance, balance INTO i1, b1 FROM ops_private.sup_pools(party, 'EGP');
  r := r || CASE WHEN b1 = 0 AND i1 = i0 + b0 AND ops_private.supplier_auto_offset(party, 'EGP', NULL) = 0 THEN '2:ok ' ELSE '2:FAIL ' END;
  r := r || format('[cp all-in-insurance %s] ', ops_private.cp_sup_offset_at((now() AT TIME ZONE 'Africa/Cairo')::date));
  -- 3 insurance -> balance: back to where we started
  PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'insurance', b0, 'رجوع');
  SELECT insurance, balance INTO i1, b1 FROM ops_private.sup_pools(party, 'EGP');
  r := r || CASE WHEN i1 = i0 AND b1 = b0 AND ops_private.cp_sup_offset_at((now() AT TIME ZONE 'Africa/Cairo')::date) = cp0 THEN '3:ok ' ELSE '3:FAIL ' END;
  -- 4 refusals
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', b0 + 0.01, 'زيادة'); r := r || '4a:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE '%مش مكفي%' THEN '4a:ok ' ELSE '4a:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'insurance', i0 + 1, 'زيادة'); r := r || '4b:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE '%مش مكفي%' THEN '4b:ok ' ELSE '4b:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', 0, 'صفر'); r := r || '4c:FAIL '; EXCEPTION WHEN others THEN r := r || '4c:ok '; END;
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', -5, 'سالب'); r := r || '4d:FAIL '; EXCEPTION WHEN others THEN r := r || '4d:ok '; END;
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', 5, ' '); r := r || '4e:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'اكتب سبب%' THEN '4e:ok ' ELSE '4e:FAIL ' END; END;
  -- 5 no document, allocation, cash or ledger entry; the statement total does not move
  r := r || CASE WHEN docs0 = (SELECT count(*) FROM public.fin_documents) AND al0 = (SELECT count(*) FROM public.fin_allocations)
     AND led0 = (SELECT count(*) FROM public.ledger_entries) AND cash0 = (SELECT count(*) FROM public.fin_cash_movements)
     AND adv0 = fin_private.supplier_advance(party, 'EGP')
     AND st0 = (SELECT sum(x.charge - x.payment) FROM fin_private.party_statement(party, 'supplier', 'EGP', NULL, NULL) x WHERE x.entry_type <> 'opening') THEN '5:ok ' ELSE '5:FAIL ' END;
  -- 6 statement lines and the log on his page
  SELECT string_agg(x.description, ' || ') INTO txt FROM fin_private.party_statement(party, 'supplier', 'EGP', NULL, NULL) x WHERE x.entry_type = 'pool_move';
  r := r || CASE WHEN txt LIKE '%1,000.50 EGP من الرصيد للتأمين — تجربة%' AND txt LIKE '%من التأمين للرصيد — رجوع%' THEN '6a:ok ' ELSE '6a:FAIL('||coalesce(txt,'-')||') ' END;
  r := r || CASE WHEN (SELECT count(*) FROM jsonb_array_elements(public.supplier_profile(party)->'insurance_log') l WHERE l->>'kind' = 'moved') = 3 THEN '6b:ok ' ELSE '6b:FAIL ' END;
  -- 7 a sales employee can't
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM public.supplier_pool_move(gen_random_uuid(), party, 'EGP', 'balance', 1, 'تجربة'); r := r || '7:FAIL ';
  EXCEPTION WHEN insufficient_privilege THEN r := r || '7:ok '; END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
