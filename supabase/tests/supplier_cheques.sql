-- Rollback-only test of «شيكات الموردين» (migration 20261130100000_supplier_cheques). Ends with RAISE EXCEPTION
-- 'RESULT …' so nothing stays. Users: GM bb05656c…, finance 1a821d61…, sales 4e96f2bd….
DO $$
DECLARE gm text := '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}';
        fin text := '{"sub":"1a821d61-9976-48b5-a072-e36712215394","role":"authenticated"}';
        sal text := '{"sub":"4e96f2bd-e219-4205-b206-5f808f087955","role":"authenticated"}';
        sup uuid; sres uuid; bank uuid; book uuid; r jsonb; s1 uuid; s2 uuid; e1 uuid; e2 uuid; cres uuid; cparty uuid;
        cb uuid; c1 uuid; c2 uuid; o0 numeric; o1 numeric; p0 numeric; p1 numeric; out text := ''; n int; t date := ops_private.hb_today();
BEGIN
  -- a supplier we owe (EGP), the bank with the most money, a customer booking still owing
  SELECT p.id INTO sup FROM public.parties p
   WHERE p.is_supplier AND NOT p.is_customer
     AND (SELECT coalesce(sum(o.owed), 0) FROM ops_private.supplier_open_dues(p.id, 'EGP') o) >= 60000
   ORDER BY (SELECT coalesce(sum(o.owed), 0) FROM ops_private.supplier_open_dues(p.id, 'EGP') o) DESC LIMIT 1;
  SELECT o.reservation_id INTO sres FROM ops_private.supplier_open_dues(sup, 'EGP') o ORDER BY o.owed DESC LIMIT 1;
  SELECT a.id INTO bank FROM public.cash_accounts a WHERE a.kind = 'bank' AND a.is_active AND a.currency = 'EGP' AND a.code NOT LIKE 'NET-%'
   ORDER BY fin_private.account_balance(a.id) DESC LIMIT 1;
  SELECT rr.id, rr.customer_party_id INTO cres, cparty
    FROM public.reservations rr CROSS JOIN LATERAL ops_private.hb_money(rr.id) m
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
   WHERE m.currency = 'EGP' AND m.due - m.paid >= 100000 AND coalesce(hb.stage, '') <> 'cancelled' AND rr.status <> 'cancelled'
     AND rr.customer_party_id <> sup
   ORDER BY m.due - m.paid DESC LIMIT 1;
  out := 'bank balance=' || fin_private.account_balance(bank) || '; ';
  SET LOCAL ROLE authenticated;

  -- 1. books: sales refused; finance adds 000101-000150; overlap refused; a leaf voided
  PERFORM set_config('request.jwt.claims', sal, true);
  BEGIN PERFORM public.cheque_book_add(bank, '000101', '000150', ''); out := out || '1 SALES ADDED A BOOK!; ';
  EXCEPTION WHEN others THEN out := out || '1 sales refused; '; END;
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheque_book_add(bank, '000101', '000150', 'دفتر تجربة'); book := (r->>'id')::uuid;
  BEGIN PERFORM public.cheque_book_add(bank, '000140', '000160', ''); out := out || '1b OVERLAP ALLOWED!; ';
  EXCEPTION WHEN others THEN out := out || '1b overlap refused; '; END;
  PERFORM public.cheque_leaf_void(book, '000101', 'اتكتبت غلط');
  out := out || '1c next after void=' || (SELECT e->>'next' FROM jsonb_array_elements(public.cheque_books_list()) e
                                          WHERE (e->>'id')::uuid = book) || '; ';

  -- 2. our cheque: over what we owe refused; 5,000 on the booking → GM; finance can't decide
  BEGIN PERFORM public.supplier_cheque_issue(sup, sres, book, NULL, 99999999, t + 5, '', ''); out := out || '2 OVER ALLOWED!; ';
  EXCEPTION WHEN others THEN out := out || '2 over refused; '; END;
  r := public.supplier_cheque_issue(sup, sres, book, NULL, 5000, t, '', 'اختبار'); s1 := (r->>'id')::uuid;
  out := out || '2b no=' || (r->>'cheque_no');
  BEGIN PERFORM public.supplier_cheque_issue(sup, sres, book, r->>'cheque_no', 100, t, '', ''); out := out || ' SAME LEAF!';
  EXCEPTION WHEN others THEN out := out || ' same leaf refused'; END;
  BEGIN PERFORM public.supplier_cheque_decide(s1, true, ''); out := out || ' FINANCE DECIDED!; ';
  EXCEPTION WHEN others THEN out := out || ' finance decide refused; '; END;
  BEGIN PERFORM public.supplier_cheque_clear(s1, NULL); out := out || '2c CLEARED BEFORE GM!; ';
  EXCEPTION WHEN others THEN out := out || '2c clear before GM refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_cheques_gm_queue());
  out := out || '2d gm queue=' || n;
  PERFORM public.supplier_cheque_decide(s1, true, 'تمام');

  -- 3. cleared → one supplier payment from the bank, the booking's supplier due -5,000; retry = again
  PERFORM set_config('request.jwt.claims', fin, true);
  RESET ROLE;
  SELECT coalesce(sum(o.owed), 0) INTO o0 FROM ops_private.supplier_open_dues(sup, 'EGP') o WHERE o.reservation_id = sres;
  p0 := fin_private.account_balance(bank);
  SET LOCAL ROLE authenticated;
  r := public.supplier_cheque_clear(s1, NULL);
  RESET ROLE;
  SELECT coalesce(sum(o.owed), 0) INTO o1 FROM ops_private.supplier_open_dues(sup, 'EGP') o WHERE o.reservation_id = sres;
  p1 := fin_private.account_balance(bank);
  out := out || '; 3 doc=' || (r->>'document') || ' booking due -' || (o0 - o1) || ' bank -' || (p0 - p1);
  SET LOCAL ROLE authenticated;
  r := public.supplier_cheque_clear(s1, NULL);
  out := out || ' retry again=' || coalesce(r->>'again', 'NO') || '; ';

  -- 4. a second cheque refused by the GM frees its leaf; one cancelled keeps it
  r := public.supplier_cheque_issue(sup, NULL, book, NULL, 1000, t + 10, '', ''); s2 := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', gm, true);
  BEGIN PERFORM public.supplier_cheque_decide(s2, false, ''); out := out || '4 REJECT WITHOUT REASON!; ';
  EXCEPTION WHEN others THEN out := out || '4 reason needed; '; END;
  PERFORM public.supplier_cheque_decide(s2, false, 'مش دلوقتي');
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.supplier_cheque_issue(sup, NULL, book, NULL, 1000, t + 10, '', '');
  out := out || '4b leaf reused=' || (r->>'cheque_no');
  PERFORM public.supplier_cheque_cancel((r->>'id')::uuid, 'المورد رجّعه');
  out := out || ' next after cancel=' || (SELECT e->>'next' FROM jsonb_array_elements(public.cheque_books_list()) e WHERE (e->>'id')::uuid = book) || '; ';

  -- 5. endorsement: a customer cheque in hand → supplier; cleared at the supplier → both sides paid, NET stays 0
  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheques_register(cparty, cres, 'EGP', jsonb_build_array(
    jsonb_build_object('no', '920001', 'bank', 'بنك مصر', 'amount', 4000, 'date', t + 10),
    jsonb_build_object('no', '920002', 'bank', 'بنك مصر', 'amount', 3000, 'date', t + 40)), t + 100, 'transfer', '', NULL);
  cb := (r->>'batch')::uuid;
  PERFORM public.cheques_confirm(cb, true, '');
  RESET ROLE;
  SELECT id INTO c1 FROM public.customer_cheques WHERE batch_id = cb AND cheque_no = '920001';
  SELECT id INTO c2 FROM public.customer_cheques WHERE batch_id = cb AND cheque_no = '920002';
  SELECT m.paid INTO p0 FROM ops_private.hb_money(cres) m;
  SELECT coalesce(sum(o.owed), 0) INTO o0 FROM ops_private.supplier_open_dues(sup, 'EGP') o;
  SET LOCAL ROLE authenticated;
  r := public.supplier_cheque_endorse(c1, sup, NULL, 'تظهير'); e1 := (r->>'id')::uuid;
  BEGIN PERFORM public.supplier_cheque_endorse(c1, sup, NULL, ''); out := out || '5 DOUBLE ENDORSE!; ';
  EXCEPTION WHEN others THEN out := out || '5 double endorse refused; '; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.supplier_cheque_decide(e1, true, '');
  RESET ROLE;
  out := out || '5b customer cheque=' || (SELECT status FROM public.customer_cheques WHERE id = c1)
         || ' still covers=' || ops_private.chq_covering((SELECT status FROM public.customer_cheques WHERE id = c1));
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', fin, true);
  BEGIN PERFORM public.cheque_deposit(c1, bank, NULL); out := out || ' DEPOSITED AN ENDORSED CHEQUE!';
  EXCEPTION WHEN others THEN out := out || ' deposit refused'; END;
  r := public.supplier_cheque_clear(e1, NULL);
  RESET ROLE;
  SELECT m.paid INTO p1 FROM ops_private.hb_money(cres) m;
  SELECT coalesce(sum(o.owed), 0) INTO o1 FROM ops_private.supplier_open_dues(sup, 'EGP') o;
  out := out || '; 5c receipt=' || (r->>'receipt') || ' payment=' || (r->>'document') || ' customer booking paid +' || (p1 - p0)
         || ' supplier due -' || (o0 - o1) || ' NET=' || fin_private.account_balance((ops_private.net_account('EGP')).id)
         || ' customer cheque=' || (SELECT status FROM public.customer_cheques WHERE id = c1) || '; ';
  SET LOCAL ROLE authenticated;

  -- 6. endorse c2, it bounces at the supplier → customer cheque bounced (for the GM), nothing paid
  r := public.supplier_cheque_endorse(c2, sup, NULL, ''); e2 := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.supplier_cheque_decide(e2, true, '');
  PERFORM set_config('request.jwt.claims', fin, true);
  RESET ROLE; SELECT m.paid INTO p0 FROM ops_private.hb_money(cres) m; SET LOCAL ROLE authenticated;
  PERFORM public.supplier_cheque_bounce(e2, 'الرصيد لا يسمح', NULL);
  RESET ROLE;
  SELECT m.paid INTO p1 FROM ops_private.hb_money(cres) m;
  out := out || '6 customer cheque=' || (SELECT status || '/' || bounce_count FROM public.customer_cheques WHERE id = c2)
         || ' paid unchanged=' || (p0 = p1)
         || ' in GM queue=' || EXISTS (SELECT 1 FROM public.customer_cheques WHERE id = c2 AND status = 'bounced' AND decision IS NULL) || '; ';
  -- 7. a stranger sees nothing
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_cheques_list('all', NULL, ''));
  out := out || '7 stranger sees=' || n || ' books=' || jsonb_array_length(public.cheque_books_list());
  RAISE EXCEPTION 'RESULT %', out;
END $$;
