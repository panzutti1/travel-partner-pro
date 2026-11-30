-- Rollback-only test of migration 20261130080000_cheques_phase1_more (instalments follow the cheques, bounce
-- charges). Ends with RAISE EXCEPTION 'RESULT …' so nothing stays. Users: GM bb05656c…, finance 1a821d61…, sales 4e96f2bd….
DO $$
DECLARE gm text := '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}';
        fin text := '{"sub":"1a821d61-9976-48b5-a072-e36712215394","role":"authenticated"}';
        sal text := '{"sub":"4e96f2bd-e219-4205-b206-5f808f087955","role":"authenticated"}';
        res uuid; party uuid; party2 uuid; bank uuid; r jsonb; b uuid; c1 uuid; c2 uuid; a1 uuid;
        out text := ''; n int; o0 numeric; o1 numeric; lines text; t date := ops_private.hb_today();
BEGIN
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT rr.id, rr.customer_party_id INTO res, party
    FROM public.reservations rr CROSS JOIN LATERAL ops_private.hb_money(rr.id) m
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
   WHERE m.currency = 'EGP' AND m.due - m.paid >= 100000 AND coalesce(hb.stage, '') <> 'cancelled' AND rr.status <> 'cancelled'
   ORDER BY m.due - m.paid DESC LIMIT 1;
  SELECT id INTO bank FROM public.cash_accounts WHERE kind = 'bank' AND is_active AND currency = 'EGP' AND code NOT LIKE 'NET-%' LIMIT 1;
  SET LOCAL ROLE authenticated;

  -- 1. three cheques on the booking, confirmed → a plan of 4 (3 cheques + the rest)
  PERFORM set_config('request.jwt.claims', sal, true);
  r := public.cheques_register(party, res, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '910001', 'bank', 'بنك مصر', 'amount', 40000, 'date', t + 10),
    jsonb_build_object('no', '910002', 'bank', 'بنك مصر', 'amount', 30000, 'date', t + 40),
    jsonb_build_object('no', '910003', 'bank', 'بنك مصر', 'amount', 20000, 'date', t + 70)),
    t + 100, 'transfer', 'اختبار', NULL);
  b := (r->>'batch')::uuid;
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_confirm(b, true, '');
  out := out || '1 plan=' || (r->>'plan_status') || ' ' || (r->>'plan_note') || '; ';
  RESET ROLE;
  SELECT id INTO c1 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '910001';
  SELECT id INTO c2 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '910002';
  SET LOCAL ROLE authenticated;

  -- 2. c1 deposited early (GM ok) and bounces → GM decides «cash» → the plan: rest due TODAY, way cash, c1 gone
  PERFORM public.cheque_request_early(c1, 'تجربة');
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_early(c1, true, '');
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.cheque_deposit(c1, bank, NULL);
  PERFORM public.cheque_bounce(c1, 'الرصيد لا يسمح', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_bounce(c1, 'cash', 'يدفع كاش');
  RESET ROLE;
  -- expected: 0d:40000:cash | 40d:30000 | 70d:20000 | 100d:<rest> (the agreed rest keeps its date)
  SELECT string_agg((i.due_date - t) || 'd:' || i.amount || ':' || i.way, ' | ' ORDER BY i.due_date) INTO lines
    FROM public.customer_installments i WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL;
  out := out || '2 after cash: ' || lines
         || ' event=' || (SELECT count(*) FROM public.customer_cheque_events WHERE cheque_id = c1 AND event = 'replanned') || '; ';
  SET LOCAL ROLE authenticated;

  -- 3. bounce charges: finance / sales refused, GM once, retry = again
  PERFORM set_config('request.jwt.claims', fin, true);
  BEGIN PERFORM public.cheque_bounce_fee(c1, 150, ''); out := out || '3 FINANCE CHARGED!; ';
  EXCEPTION WHEN others THEN out := out || '3 finance refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  BEGIN PERFORM public.cheque_bounce_fee(c2, 150, ''); out := out || '3b NOT BOUNCED CHARGED!; ';
  EXCEPTION WHEN others THEN out := out || '3b not bounced refused; '; END;
  RESET ROLE; o0 := ops_private.customer_owed_now(party, 'EGP'); SET LOCAL ROLE authenticated;
  r := public.cheque_bounce_fee(c1, 150, 'مصاريف البنك');
  RESET ROLE; o1 := ops_private.customer_owed_now(party, 'EGP'); SET LOCAL ROLE authenticated;
  out := out || '3c fee=' || (r->>'fee') || ' owed +' || (o1 - o0);
  r := public.cheque_bounce_fee(c1, 150, '');
  out := out || ' retry again=' || (r->>'again') || '; ';
  SELECT count(*) INTO n FROM jsonb_array_elements(public.cheques_list('all', NULL, '910001')) e WHERE (e->>'bounce_fee')::numeric = 150 AND e->>'fee_due' = 'false';
  out := out || '3d list shows fee=' || n || '; ';

  -- 4. finance gives c2 back → plan rebuilt, c2 gone
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.cheque_return(c2, 'العميل دفع تحويل');
  RESET ROLE;
  -- expected: 0d:70000 (c1 + c2 now) | 70d:20000 | 100d:<rest>
  SELECT string_agg((i.due_date - t) || 'd:' || i.amount || ':' || i.way, ' | ' ORDER BY i.due_date) INTO lines
    FROM public.customer_installments i WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL;
  out := out || '4 after return: ' || lines || '; ';

  -- 5. whole debt: 2 cheques + rest, A1 bounces, GM «legal» + fee → the debt plan = what he owes now
  SELECT x.party_id INTO party2 FROM (
    SELECT (e->>'customer_id')::uuid party_id, sum((e->>'outstanding')::numeric) o
      FROM jsonb_array_elements(ops_private.receivables()) e WHERE e->>'currency' = 'EGP' AND e->>'customer_id' IS NOT NULL
     GROUP BY 1 ORDER BY 2 DESC) x WHERE x.party_id <> party LIMIT 1;
  o0 := ops_private.customer_owed_now(party2, 'EGP');
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_register(party2, NULL, 'EGP', jsonb_build_array(
    jsonb_build_object('no', 'B1', 'bank', 'QNB', 'amount', least(30000, round(o0 / 3, 2)), 'date', t),
    jsonb_build_object('no', 'B2', 'bank', 'QNB', 'amount', least(30000, round(o0 / 3, 2)), 'date', t + 35)), t + 65, 'transfer', '', NULL);
  r := public.cheques_confirm((r->>'batch')::uuid, true, '');
  out := out || '5 plan=' || (r->>'plan_status');
  RESET ROLE;
  SELECT id INTO a1 FROM public.customer_cheques WHERE party_id = party2 AND cheque_no = 'B1' AND status = 'in_hand';
  SET LOCAL ROLE authenticated;
  PERFORM public.cheque_deposit(a1, bank, NULL);
  PERFORM public.cheque_bounce(a1, 'توقيع مختلف', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_bounce(a1, 'legal', '');
  PERFORM public.cheque_bounce_fee(a1, 200, '');
  RESET ROLE;
  o1 := ops_private.customer_owed_now(party2, 'EGP');
  -- expected: 0d:<B1 + 200> | 35d:<B2> | 65d:<rest>, total = owed now
  SELECT string_agg((it.due_date - t) || 'd:' || it.amount, ' | ' ORDER BY it.seq), sum(it.amount) INTO lines, o0
    FROM public.customer_debt_plans p JOIN public.customer_debt_plan_items it ON it.plan_id = p.id
   WHERE p.party_id = party2 AND p.currency = 'EGP' AND p.replaced_at IS NULL;
  out := out || ' after legal+fee: ' || lines || ' equal=' || (abs(o0 - o1) < 0.01) || '; ';
  RAISE EXCEPTION 'RESULT %', out;
END $$;
