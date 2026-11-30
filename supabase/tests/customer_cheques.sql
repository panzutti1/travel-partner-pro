-- Rollback-only test of «الشيكات» (migration 20261130060000_customer_cheques). Ends with RAISE EXCEPTION 'RESULT …'
-- so nothing stays. Users: GM bb05656c…, finance 1a821d61…, sales 4e96f2bd….
DO $$
DECLARE gm text := '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}';
        fin text := '{"sub":"1a821d61-9976-48b5-a072-e36712215394","role":"authenticated"}';
        sal text := '{"sub":"4e96f2bd-e219-4205-b206-5f808f087955","role":"authenticated"}';
        res uuid; party uuid; party2 uuid; bank uuid; r jsonb; b uuid; c1 uuid; c2 uuid; c3 uuid; nc uuid;
        paid0 numeric; paid1 numeric; owed0 numeric; owed1 numeric; out text := ''; ok boolean; msg text; n int;
        t date := ops_private.hb_today();
BEGIN
  -- a booking still owing (the biggest one) and a customer with a whole debt
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT rr.id, rr.customer_party_id INTO res, party
    FROM public.reservations rr CROSS JOIN LATERAL ops_private.hb_money(rr.id) m
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
   WHERE m.currency = 'EGP' AND m.due - m.paid >= 100000 AND coalesce(hb.stage, '') <> 'cancelled' AND rr.status <> 'cancelled'
   ORDER BY m.due - m.paid DESC LIMIT 1;
  SELECT id INTO bank FROM public.cash_accounts WHERE kind = 'bank' AND is_active AND currency = 'EGP' AND code NOT LIKE 'NET-%' LIMIT 1;
  SELECT m.paid INTO paid0 FROM ops_private.hb_money(res) m;
  owed0 := ops_private.customer_owed_now(party, 'EGP');
  SET LOCAL ROLE authenticated;

  -- 1. sales registers 3 cheques on the booking
  PERFORM set_config('request.jwt.claims', sal, true);
  r := public.cheques_register(party, res, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '900001', 'bank', 'بنك مصر', 'amount', 40000, 'date', t + 10),
    jsonb_build_object('no', '900002', 'bank', 'بنك مصر', 'amount', 30000, 'date', t + 40),
    jsonb_build_object('no', '900003', 'bank', 'بنك مصر', 'amount', 20000, 'date', t + 70, 'crossed', true)),
    t + 100, 'transfer', 'اختبار', NULL);
  b := (r->>'batch')::uuid;
  out := out || '1 registered=' || (r->>'count') || '; ';
  -- the same cheque again → refused
  BEGIN
    PERFORM public.cheques_register(party, res, 'EGP', '[{"no":"900001","bank":"بنك مصر","amount":1,"date":"2027-01-01"}]', NULL, NULL, '', NULL);
    out := out || '1b DUP NOT REFUSED!; ';
  EXCEPTION WHEN others THEN out := out || '1b dup refused; '; END;
  -- sales can't do the whole debt
  BEGIN
    PERFORM public.cheques_register(party, NULL, 'EGP', '[{"no":"1","bank":"x","amount":1,"date":"2027-01-01"}]', NULL, NULL, '', NULL);
    out := out || '1c WHOLE DEBT ALLOWED FOR SALES!; ';
  EXCEPTION WHEN others THEN out := out || '1c whole debt refused for sales; '; END;
  -- sales can't confirm
  BEGIN
    PERFORM public.cheques_confirm(b, true, '');
    out := out || '1d SALES CONFIRMED!; ';
  EXCEPTION WHEN others THEN out := out || '1d sales confirm refused; '; END;
  -- more than owed → refused
  BEGIN
    PERFORM public.cheques_register(party, res, 'EGP', '[{"no":"77","bank":"x","amount":99999999,"date":"2027-01-01"}]', NULL, NULL, '', NULL);
    out := out || '1e OVER OWED ALLOWED!; ';
  EXCEPTION WHEN others THEN out := out || '1e over owed refused; '; END;

  -- 2. finance confirms → in hand + instalments
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_confirm(b, true, 'استلمتهم');
  out := out || '2 confirm ' || r::text || '; ';
  RESET ROLE;
  SELECT id INTO c1 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '900001';
  SELECT id INTO c2 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '900002';
  SELECT id INTO c3 FROM public.customer_cheques WHERE batch_id = b AND cheque_no = '900003';
  SELECT count(*) INTO n FROM public.customer_installments i
   WHERE i.anchor_id = ops_private.inst_anchor(res) AND i.replaced_at IS NULL AND i.note LIKE 'شيك%';
  out := out || '2b cheque instalments=' || n || '; ';
  SET LOCAL ROLE authenticated;

  -- 3. deposit before the date → refused; crossed can't even ask
  BEGIN PERFORM public.cheque_deposit(c1, bank, NULL); out := out || '3 EARLY DEPOSIT ALLOWED!; ';
  EXCEPTION WHEN others THEN out := out || '3 early refused; '; END;
  BEGIN PERFORM public.cheque_request_early(c3, 'عايزين نودعه'); out := out || '3b CROSSED EARLY ASKED!; ';
  EXCEPTION WHEN others THEN out := out || '3b crossed early refused; '; END;
  PERFORM public.cheque_request_early(c1, 'العميل وافق');
  BEGIN PERFORM public.cheque_decide_early(c1, true, ''); out := out || '3c FINANCE DECIDED EARLY!; ';
  EXCEPTION WHEN others THEN out := out || '3c finance early decide refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT count(*) INTO n FROM jsonb_array_elements(public.cheques_gm_queue());
  out := out || '3d gm queue=' || n || '; ';
  PERFORM public.cheque_decide_early(c1, true, 'تمام');

  -- 4. finance deposits and clears c1 → the booking gets paid, the whole debt goes down
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.cheque_deposit(c1, bank, NULL);
  BEGIN PERFORM public.cheque_deposit(c1, bank, NULL); out := out || '4 DOUBLE DEPOSIT!; ';
  EXCEPTION WHEN others THEN out := out || '4 double deposit refused; '; END;
  RESET ROLE;
  owed1 := fin_private.confirmed_credit(party, 'EGP');
  SET LOCAL ROLE authenticated;
  r := public.cheque_clear(c1, NULL);
  RESET ROLE;
  out := out || '4a free balance before=' || owed1 || ' after=' || fin_private.confirmed_credit(party, 'EGP')
         || ' allocated from the cheque=' || (SELECT coalesce(sum(al.amount), 0) FROM public.fin_allocations al
                                              JOIN public.customer_cheques c ON c.receipt_document_id = al.document_id
                                             WHERE c.id = c1 AND al.status = 'active') || '; ';
  SELECT m.paid INTO paid1 FROM ops_private.hb_money(res) m;
  owed1 := ops_private.customer_owed_now(party, 'EGP');
  out := out || '4b cleared doc=' || (r->>'document') || ' booking paid +' || (paid1 - paid0) || ' owed -' || (owed0 - owed1) || '; ';
  SELECT count(*) INTO n FROM public.fin_transfer_checks t JOIN public.customer_cheques c ON c.receipt_document_id = t.document_id
   WHERE c.id = c1 AND t.status = 'confirmed';
  out := out || '4c confirmed check=' || n || '; ';
  SET LOCAL ROLE authenticated;
  r := public.cheque_clear(c1, NULL);
  out := out || '4d retry returns the first answer=' || coalesce(r->>'again', 'NO') || '; ';

  -- 5. c2: early ok, deposit, bounce → GM decides «replace», sales registers the replacement
  PERFORM public.cheque_request_early(c2, 'تجربة');
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_early(c2, true, '');
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.cheque_deposit(c2, bank, NULL);
  PERFORM public.cheque_bounce(c2, 'الرصيد لا يسمح', NULL);
  RESET ROLE;
  SELECT m.paid INTO paid0 FROM ops_private.hb_money(res) m;
  SET LOCAL ROLE authenticated;
  out := out || '5 bounced, paid unchanged=' || (paid0 = paid1) || '; ';
  BEGIN PERFORM public.cheque_decide_bounce(c2, 'replace', ''); out := out || '5b FINANCE DECIDED BOUNCE!; ';
  EXCEPTION WHEN others THEN out := out || '5b finance bounce decide refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.cheque_decide_bounce(c2, 'replace', 'هات شيك بديل');
  PERFORM set_config('request.jwt.claims', sal, true);
  r := public.cheques_register(party, res, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '900009', 'bank', 'CIB', 'amount', 30000, 'date', t + 20)), NULL, NULL, 'بديل', c2);
  RESET ROLE;
  SELECT replaced_by INTO nc FROM public.customer_cheques WHERE id = c2;
  out := out || '5c replaced_by set=' || (nc IS NOT NULL) || '; ';
  SET LOCAL ROLE authenticated;

  -- 6. the whole debt by finance (another customer if possible)
  PERFORM set_config('request.jwt.claims', fin, true);
  RESET ROLE;
  SELECT x.party_id INTO party2 FROM (
    SELECT (e->>'customer_id')::uuid party_id, sum((e->>'outstanding')::numeric) o
      FROM jsonb_array_elements(ops_private.receivables()) e WHERE e->>'currency' = 'EGP' AND e->>'customer_id' IS NOT NULL
     GROUP BY 1 ORDER BY 2 DESC) x WHERE x.party_id <> party LIMIT 1;
  owed0 := ops_private.customer_owed_now(party2, 'EGP');
  SET LOCAL ROLE authenticated;
  r := public.cheques_register(party2, NULL, 'EGP', jsonb_build_array(
    jsonb_build_object('no', 'A1', 'bank', 'QNB', 'amount', round(owed0 / 3, 2), 'date', t + 5),
    jsonb_build_object('no', 'A2', 'bank', 'QNB', 'amount', round(owed0 / 3, 2), 'date', t + 35)), t + 65, 'transfer', '', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  r := public.cheques_confirm((r->>'batch')::uuid, true, '');
  out := out || '6 whole debt owed=' || owed0 || ' plan=' || (r->>'plan_status') || ' ' || (r->>'plan_note') || '; ';

  -- 7. lists, events, reminder
  SELECT count(*) INTO n FROM jsonb_array_elements(public.cheques_list('', NULL, ''));
  out := out || '7 alive=' || n;
  SELECT count(*) INTO n FROM jsonb_array_elements(public.cheque_events(c2));
  out := out || ' c2 events=' || n;
  out := out || ' summary=' || public.cheques_summary()::text;
  RESET ROLE;
  out := out || ' notify=' || ops_private.cheques_notify_due();
  -- a viewer without rights sees nothing
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  SELECT count(*) INTO n FROM jsonb_array_elements(public.cheques_list('all', NULL, ''));
  out := out || ' stranger sees=' || n;
  RAISE EXCEPTION 'RESULT %', out;
END $$;
