-- rollback-only: «اخصم من التأمين» by one amount, spread automatically (real supplier «روايه ان الغردقه», rolled back)
DO $t$
DECLARE party uuid := 'a08c4880-e8cb-4261-8d8b-7ddfb8a51ba8'; r text := ''; j jsonb; k uuid := gen_random_uuid();
        ins0 numeric; bal0 numeric; open0 numeric; owed_b numeric; owed_all numeric; seq0 bigint; it jsonb;
        paid0 jsonb := '{}'; sum_items numeric; acc numeric; bal_item numeric; ok boolean; txt text; ins1 numeric; bal1 numeric; d jsonb; st0 numeric; st1 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  SELECT insurance, balance INTO ins0, bal0 FROM ops_private.sup_pools(party, 'EGP');
  open0 := greatest(round(fin_private.adj_open(party, 'supplier', 'EGP'), 2), 0);
  SELECT coalesce(sum(o), 0) INTO owed_b FROM (
    SELECT sum(t.cost_total) - fin_private.sup_paid(t.reservation_id, party, 'EGP')
           - coalesce((SELECT sum(q.amount) FROM public.transfer_requests q WHERE q.reservation_id = t.reservation_id
                        AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved') AND q.currency::text = 'EGP'), 0) AS o
      FROM public.reservation_line_totals t WHERE t.supplier_party_id = party AND t.currency = 'EGP' GROUP BY t.reservation_id) z WHERE o > 0;
  owed_all := open0 + owed_b;
  r := r || format('[ins %s bal %s account %s bookings %s] ', ins0, bal0, open0, owed_b);
  SELECT jsonb_object_agg(rid, paid) INTO paid0 FROM (SELECT DISTINCT t.reservation_id rid, fin_private.sup_paid(t.reservation_id, party, 'EGP') paid
      FROM public.reservation_line_totals t WHERE t.supplier_party_id = party AND t.currency = 'EGP') z;
  SELECT last_value INTO seq0 FROM pg_sequences WHERE sequencename = 'ledger_entry_seq';

  -- 1 refusals: zero, above the insurance, mixed with another item, a hand-made balance item, the balance pool, no reason
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":0}]', 'تجربة'); r := r || '1a:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'اكتب المبلغ%' THEN '1a:ok ' ELSE '1a:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('auto', true, 'amount', ins0 + 1)), 'تجربة'); r := r || '1b:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'التأمين اللي عند المورد مش مكفي%' THEN '1b:ok ' ELSE '1b:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":10},{"account":true,"amount":5}]', 'تجربة'); r := r || '1c:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'اكتب مبلغ واحد%' THEN '1c:ok ' ELSE '1c:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"balance":true,"amount":10}]', 'تجربة'); r := r || '1d:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'الصنف ده مش متاح%' THEN '1d:ok ' ELSE '1d:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'balance', '[{"auto":true,"amount":10}]', 'تجربة'); r := r || '1e:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'الخصم بمبلغ واحد%' THEN '1e:ok ' ELSE '1e:FAIL('||SQLERRM||') ' END; END;
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":10}]', ' '); r := r || '1f:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'اكتب سبب%' THEN '1f:ok ' ELSE '1f:FAIL('||SQLERRM||') ' END; END;

  -- 2 part of the account dues only: insurance and dues go down together, nothing on bookings, nothing to balance
  j := public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":1000}]', 'خصم تلقائي من التأمين');
  r := r || CASE WHEN open0 >= 1000 THEN
          CASE WHEN (j->>'amount')::numeric = 1000 AND jsonb_array_length(j->'items') = 1 AND (j->'items'->0->>'account') = 'true'
                AND (SELECT insurance FROM ops_private.sup_pools(party, 'EGP')) = ins0 - 1000
                AND round(fin_private.adj_open(party, 'supplier', 'EGP'), 2) = open0 - 1000 THEN '2:ok ' ELSE '2:FAIL ' END
        ELSE '2:skip(account<1000) ' END;
  open0 := open0 - (CASE WHEN open0 >= 1000 THEN 1000 ELSE 0 END);
  SELECT insurance, balance INTO ins0, bal0 FROM ops_private.sup_pools(party, 'EGP');

  -- 3 same key twice = one deduction
  k := gen_random_uuid();
  j := public.supplier_pool_apply(k, party, 'EGP', 'insurance', '[{"auto":true,"amount":500}]', 'مرتين');
  j := public.supplier_pool_apply(k, party, 'EGP', 'insurance', '[{"auto":true,"amount":500}]', 'مرتين');
  r := r || CASE WHEN (j->>'replayed')::boolean AND (SELECT insurance FROM ops_private.sup_pools(party, 'EGP')) = ins0 - 500
                  AND (SELECT count(*) FROM public.supplier_insurance_uses WHERE idempotency_key = k) = 1 THEN '3:ok ' ELSE '3:FAIL ' END;
  SELECT insurance, balance INTO ins0, bal0 FROM ops_private.sup_pools(party, 'EGP');
  open0 := greatest(round(fin_private.adj_open(party, 'supplier', 'EGP'), 2), 0);

  -- 4 more than the account dues: spills onto bookings, earliest first, never above what is owed on one
  SELECT jsonb_object_agg(rid, paid) INTO paid0 FROM (SELECT DISTINCT t.reservation_id rid, fin_private.sup_paid(t.reservation_id, party, 'EGP') paid
      FROM public.reservation_line_totals t WHERE t.supplier_party_id = party AND t.currency = 'EGP') z;
  d := public.party_statement_detail(party, 'supplier', 'EGP', NULL, NULL);
  st0 := (SELECT coalesce(sum((b->>'amount')::numeric - (b->>'paid')::numeric), 0) FROM jsonb_array_elements(d->'bookings') b) + (d->>'opening_due_total')::numeric;
  j := public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('auto', true, 'amount', open0 + 2500)), 'يتوزع على الحجوزات');
  sum_items := 0; ok := true;
  FOR it IN SELECT value FROM jsonb_array_elements(j->'items') LOOP
    sum_items := sum_items + (it->>'amount')::numeric;
    IF it ? 'reservation' THEN
      ok := ok AND fin_private.sup_paid((it->>'reservation')::uuid, party, 'EGP') = (paid0->>(it->>'reservation'))::numeric + (it->>'amount')::numeric;
    END IF;
  END LOOP;
  r := r || CASE WHEN ok AND sum_items = open0 + 2500 AND (j->>'amount')::numeric = open0 + 2500
                  AND (SELECT insurance FROM ops_private.sup_pools(party, 'EGP')) = ins0 - open0 - 2500
                  AND (j->'items'->0->>'account' = 'true' OR open0 = 0)
                  AND round(fin_private.adj_open(party, 'supplier', 'EGP'), 2) = 0 THEN '4:ok ' ELSE '4:FAIL ' END;
  d := public.party_statement_detail(party, 'supplier', 'EGP', NULL, NULL);
  st1 := (SELECT coalesce(sum((b->>'amount')::numeric - (b->>'paid')::numeric), 0) FROM jsonb_array_elements(d->'bookings') b) + (d->>'opening_due_total')::numeric;
  r := r || CASE WHEN st0 - st1 = sum_items THEN '4s:ok ' ELSE format('4s:FAIL(%s->%s) ', st0, st1) END;
  r := r || CASE WHEN EXISTS (SELECT 1 FROM public.fin_allocations WHERE status = 'released' AND release_reason LIKE 'ضم خصم جديد%' AND released_at >= now() - interval '1 hour') THEN '4h:ok ' ELSE '4h:none ' END;
  r := r || format('[4 ok=%s sum=%s items %s] ', ok, sum_items, j->'items');
  SELECT insurance, balance INTO ins0, bal0 FROM ops_private.sup_pools(party, 'EGP');

  -- 5 more than we owe at all: the rest becomes balance (insurance down, balance up, nothing over-paid)
  SELECT coalesce(sum(o), 0) INTO owed_b FROM (
    SELECT sum(t.cost_total) - fin_private.sup_paid(t.reservation_id, party, 'EGP')
           - coalesce((SELECT sum(q.amount) FROM public.transfer_requests q WHERE q.reservation_id = t.reservation_id
                        AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved') AND q.currency::text = 'EGP'), 0) AS o
      FROM public.reservation_line_totals t WHERE t.supplier_party_id = party AND t.currency = 'EGP' GROUP BY t.reservation_id) z WHERE o > 0;
  j := public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', jsonb_build_array(jsonb_build_object('auto', true, 'amount', owed_b + 7000)), 'أكتر من اللي علينا');
  SELECT insurance, balance INTO ins1, bal1 FROM ops_private.sup_pools(party, 'EGP');
  SELECT coalesce(sum((x->>'amount')::numeric) FILTER (WHERE x->>'balance' = 'true'), 0) INTO bal_item FROM jsonb_array_elements(j->'items') x;
  r := r || CASE WHEN bal_item = 7000 AND (j->>'amount')::numeric = owed_b + 7000 AND ins1 = ins0 - owed_b - 7000 AND bal1 = bal0 + 7000 THEN '5:ok ' ELSE '5:FAIL ' END;
  r := r || format('[5 ins %s->%s bal %s->%s balitem %s] ', ins0, ins1, bal0, bal1, bal_item);

  -- 6 we owe nothing now: all of it goes to balance
  ins0 := ins1; bal0 := bal1;
  j := public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":1234.5}]', 'مفيش علينا حاجة');
  SELECT insurance, balance INTO ins1, bal1 FROM ops_private.sup_pools(party, 'EGP');
  r := r || CASE WHEN jsonb_array_length(j->'items') = 1 AND (j->'items'->0->>'balance') = 'true' AND ins1 = ins0 - 1234.5 AND bal1 = bal0 + 1234.5 THEN '6:ok ' ELSE '6:FAIL ' END;

  -- 7 no ledger entry; the statement lines say amount, date and what it did
  r := r || CASE WHEN (SELECT last_value FROM pg_sequences WHERE sequencename = 'ledger_entry_seq') >= seq0 THEN '' ELSE '7x ' END;
  SELECT string_agg(x.descr, ' || ') INTO txt FROM fin_private.statement_entries_base(party, 'supplier', 'EGP') x WHERE x.typ = 'pool_use' AND x.ts >= now() - interval '1 hour';
  r := r || CASE WHEN txt LIKE '%خصم من التأمين مبلغ 1,234.50 EGP بتاريخ %' AND txt LIKE '%اللي علينا للمورد نقص%' AND txt LIKE '%اتحولت لرصيدنا عند المورد%' THEN '7:ok ' ELSE '7:FAIL ' END;
  r := r || format('[7 %s] ', txt);
  r := r || CASE WHEN public.supplier_profile(party)::text LIKE '%خصم تلقائي من التأمين%' THEN '8:ok ' ELSE '8:FAIL ' END;

  -- 9 a sales employee can't
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM public.supplier_pool_apply(gen_random_uuid(), party, 'EGP', 'insurance', '[{"auto":true,"amount":1}]', 'تجربة'); r := r || '9:FAIL ';
  EXCEPTION WHEN others THEN r := r || '9:ok '; END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
