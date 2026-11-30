-- Rollback-only test of migration 20261130080000_cheques_phase1_more (instalments follow the cheques, bounce
-- charges). Ends with RAISE EXCEPTION 'RESULT …' so nothing stays. Users: GM bb05656c…, finance 1a821d61…, sales 4e96f2bd….
-- Expected:
--  2 after replace: 0d:40000 (bounced c1, due now) | 40d:30000 | 70d:20000 | 100d:<rest>
--  3 after the replacement: 20d:40000 | 40d | 70d | 100d:<rest> (nothing due today, the agreed rest unchanged)
--  4 after giving c2 back: 0d:30000 | 20d | 70d | 100d:<rest>
--  5 fee: finance refused, GM once, retry again=true; owed +150
--  6 finance set its own debt plan → a bounce / charge doesn't touch it (event plan_kept, same plan id)
DO $$
DECLARE gm text := '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}';
        fin text := '{"sub":"1a821d61-9976-48b5-a072-e36712215394","role":"authenticated"}';
        sal text := '{"sub":"4e96f2bd-e219-4205-b206-5f808f087955","role":"authenticated"}';
        res uuid; party uuid; party2 uuid; bank uuid; r jsonb; b uuid; c1 uuid; c2 uuid; a1 uuid; pid uuid;
        out text := ''; o0 numeric; o1 numeric; t date := ops_private.hb_today(); lines text;
BEGIN
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT rr.id, rr.customer_party_id INTO res, party
    FROM public.reservations rr CROSS JOIN LATERAL ops_private.hb_money(rr.id) m
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
   WHERE m.currency = 'EGP' AND m.due - m.paid >= 100000 AND coalesce(hb.stage, '') <> 'cancelled' AND rr.status <> 'cancelled'
   ORDER BY m.due - m.paid DESC LIMIT 1;
  SELECT id INTO bank FROM public.cash_accounts WHERE kind = 'bank' AND is_active AND currency = 'EGP' AND code NOT LIKE 'NET-%' LIMIT 1;
  SET LOCAL ROLE authenticated;

  -- 1. three cheques + the rest on t+100
  PERFORM set_config('request.jwt.claims', sal, true);
  r := public.cheques_register(party, res, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '910001', 'bank', 'بنك مصر', 'amount', 40000, 'date', t + 10),
    jsonb_build_object('no', '910002', 'bank', 'بنك مصر', 'amount', 30000, 'date', t + 40),
    jsonb_build_object('no', '910003', 'bank', 'بنك مصر', 'amount', 20000, 'date', t + 70)), t + 100, 'transfer', 'اختبار', NULL);
  b := (r->>'batch')::uuid;
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_confirm(b, true, '');
  out := out || '1 plan=' || (r->>'plan_status') || ' ' || (r->>'plan_note') || '; ';
  RESET ROLE;
  SELECT id INTO c1 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '910001';
  SELECT id INTO c2 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '910002';
  SET LOCAL ROLE authenticated;

  -- 2. c1 bounces → GM «replace»
  PERFORM public.cheque_request_early(c1, 'تجربة');
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_early(c1, true, '');
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.cheque_deposit(c1, bank, NULL);
  PERFORM public.cheque_bounce(c1, 'الرصيد لا يسمح', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_bounce(c1, 'replace', '');
  RESET ROLE;
  SELECT string_agg((i.due_date - t) || 'd:' || i.amount, ' | ' ORDER BY i.due_date) INTO lines
    FROM public.customer_installments i WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL;
  out := out || '2 after replace: ' || lines || '; ';
  SET LOCAL ROLE authenticated;

  -- 3. the replacement cheque (no rest date sent) → the agreed rest stays, nothing due today
  PERFORM set_config('request.jwt.claims', sal, true);
  r := public.cheques_register(party, res, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '910009', 'bank', 'CIB', 'amount', 40000, 'date', t + 20)), NULL, NULL, 'بديل', c1);
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_confirm((r->>'batch')::uuid, true, '');
  RESET ROLE;
  SELECT string_agg((i.due_date - t) || 'd:' || i.amount, ' | ' ORDER BY i.due_date) INTO lines
    FROM public.customer_installments i WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL;
  out := out || '3 after replacement (' || (r->>'plan_status') || '): ' || lines || '; ';
  SET LOCAL ROLE authenticated;

  -- 4. finance gives c2 back
  PERFORM public.cheque_return(c2, 'العميل دفع تحويل');
  RESET ROLE;
  SELECT string_agg((i.due_date - t) || 'd:' || i.amount || ':' || i.way, ' | ' ORDER BY i.due_date) INTO lines
    FROM public.customer_installments i WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL;
  out := out || '4 after return: ' || lines || '; ';
  SET LOCAL ROLE authenticated;

  -- 5. bounce charges on c1
  BEGIN PERFORM public.cheque_bounce_fee(c1, 150, ''); out := out || '5 FINANCE CHARGED!; ';
  EXCEPTION WHEN others THEN out := out || '5 finance refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  BEGIN PERFORM public.cheque_bounce_fee(c2, 150, ''); out := out || '5b NOT BOUNCED CHARGED!; ';
  EXCEPTION WHEN others THEN out := out || '5b not bounced refused; '; END;
  RESET ROLE; o0 := ops_private.customer_owed_now(party, 'EGP'); SET LOCAL ROLE authenticated;
  r := public.cheque_bounce_fee(c1, 150, 'مصاريف البنك');
  RESET ROLE; o1 := ops_private.customer_owed_now(party, 'EGP'); SET LOCAL ROLE authenticated;
  out := out || '5c fee=' || (r->>'fee') || ' owed +' || (o1 - o0);
  r := public.cheque_bounce_fee(c1, 150, '');
  out := out || ' retry again=' || (r->>'again') || '; ';

  -- 6. whole debt: finance sets its own plan after the cheques → a bounce never rebuilds it
  RESET ROLE;
  SELECT x.party_id INTO party2 FROM (
    SELECT (e->>'customer_id')::uuid party_id, sum((e->>'outstanding')::numeric) o
      FROM jsonb_array_elements(ops_private.receivables()) e WHERE e->>'currency' = 'EGP' AND e->>'customer_id' IS NOT NULL
     GROUP BY 1 ORDER BY 2 DESC) x WHERE x.party_id <> party LIMIT 1;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_register(party2, NULL, 'EGP', jsonb_build_array(
    jsonb_build_object('no', 'B1', 'bank', 'QNB', 'amount', 30000, 'date', t),
    jsonb_build_object('no', 'B2', 'bank', 'QNB', 'amount', 30000, 'date', t + 35)), t + 65, 'transfer', '', NULL);
  r := public.cheques_confirm((r->>'batch')::uuid, true, '');
  out := out || '6 plan=' || (r->>'plan_status');
  RESET ROLE;
  o0 := ops_private.customer_owed_now(party2, 'EGP');
  SELECT id INTO a1 FROM public.customer_cheques WHERE party_id = party2 AND cheque_no = 'B1' AND status = 'in_hand';
  SET LOCAL ROLE authenticated;
  r := public.customer_debt_plan_set(party2, 'EGP', jsonb_build_array(jsonb_build_object('date', t + 30, 'amount', o0)), 'خطة الحسابات');
  pid := (r->>'id')::uuid;
  PERFORM public.cheque_deposit(a1, bank, NULL);
  PERFORM public.cheque_bounce(a1, 'توقيع مختلف', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_bounce(a1, 'cash', '');
  PERFORM public.cheque_bounce_fee(a1, 200, '');
  RESET ROLE;
  out := out || ' finance plan still live=' || EXISTS (SELECT 1 FROM public.customer_debt_plans WHERE id = pid AND replaced_at IS NULL)
         || ' plan_kept events=' || (SELECT count(*) FROM public.customer_cheque_events WHERE cheque_id = a1 AND event = 'plan_kept') || '; ';
  RAISE EXCEPTION 'RESULT %', out;
END $$;
