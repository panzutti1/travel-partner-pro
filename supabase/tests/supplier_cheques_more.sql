-- Rollback-only test of the GM's decision on our bounced cheque (migration 20261201140000_supplier_cheques_more).
-- Ends with RAISE EXCEPTION 'RESULT …' so nothing stays. Users: GM bb05656c…, finance 1a821d61….
DO $$
DECLARE gm text := '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}';
        fin text := '{"sub":"1a821d61-9976-48b5-a072-e36712215394","role":"authenticated"}';
        sup uuid; sres uuid; bank uuid; book uuid; r jsonb; s1 uuid; s2 uuid; s3 uuid; x public.supplier_cheques;
        room0 numeric; room1 numeric; out text := ''; n int; t date := ops_private.hb_today();
BEGIN
  SELECT p.id INTO sup FROM public.parties p
   WHERE p.is_supplier AND NOT p.is_customer
     AND (SELECT coalesce(sum(o.owed), 0) FROM ops_private.supplier_open_dues(p.id, 'EGP') o) >= 30000
   ORDER BY (SELECT coalesce(sum(o.owed), 0) FROM ops_private.supplier_open_dues(p.id, 'EGP') o) DESC LIMIT 1;
  SELECT o.reservation_id INTO sres FROM ops_private.supplier_open_dues(sup, 'EGP') o ORDER BY o.owed DESC LIMIT 1;
  SELECT a.id INTO bank FROM public.cash_accounts a WHERE a.kind = 'bank' AND a.is_active AND a.currency = 'EGP' AND a.code NOT LIKE 'NET-%'
   ORDER BY fin_private.account_balance(a.id) DESC LIMIT 1;
  SET LOCAL ROLE authenticated;

  PERFORM set_config('request.jwt.claims', fin, true);
  r := public.cheque_book_add(bank, '900001', '900050', 'دفتر تجربة'); book := (r->>'id')::uuid;
  r := public.supplier_cheque_issue(sup, sres, book, NULL, 4000, t, '', 'اختبار'); s1 := (r->>'id')::uuid;
  r := public.supplier_cheque_issue(sup, NULL, book, NULL, 1500, t + 3, '', ''); s2 := (r->>'id')::uuid;
  r := public.supplier_cheque_issue(sup, NULL, book, NULL, 700, t + 4, '', ''); s3 := (r->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.supplier_cheque_decide(s1, true, ''); PERFORM public.supplier_cheque_decide(s2, true, '');
  PERFORM public.supplier_cheque_decide(s3, true, '');

  -- 1. bounce: kept count + date; finance can't cancel it any more; GM queue lists it
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.supplier_cheque_bounce(s1, 'رصيد غير كافي', NULL);
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s1; SET LOCAL ROLE authenticated;
  out := out || '1 count=' || x.bounce_count || ' on=' || (x.bounced_on = t);
  BEGIN PERFORM public.supplier_cheque_cancel(s1, 'x'); out := out || ' FINANCE CANCELLED BOUNCED!';
  EXCEPTION WHEN others THEN out := out || ' finance cancel refused'; END;
  BEGIN PERFORM public.supplier_cheque_bounce_decide(s1, 'represent', t + 2, ''); out := out || ' FINANCE DECIDED!';
  EXCEPTION WHEN others THEN out := out || ' finance decide refused'; END;
  PERFORM set_config('request.jwt.claims', gm, true);
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_cheques_gm_queue()) e WHERE (e->>'id')::uuid = s1;
  out := out || ' in gm queue=' || n || '; ';

  -- 2. represent on a new date → issued again; past date refused; bounce again → count 2
  BEGIN PERFORM public.supplier_cheque_bounce_decide(s1, 'represent', t - 1, ''); out := out || '2 PAST DATE OK!';
  EXCEPTION WHEN others THEN out := out || '2 past refused'; END;
  BEGIN PERFORM public.supplier_cheque_bounce_decide(s1, 'whatever', NULL, ''); out := out || ' BAD WAY OK!';
  EXCEPTION WHEN others THEN out := out || ' bad way refused'; END;
  PERFORM public.supplier_cheque_bounce_decide(s1, 'represent', t + 2, 'اتكلمت مع البنك');
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s1; SET LOCAL ROLE authenticated;
  out := out || ' status=' || x.status || ' due+' || (x.due_date - t) || ' way=' || x.bounce_way;
  BEGIN PERFORM public.supplier_cheque_bounce_decide(s1, 'close', NULL, ''); out := out || ' DECIDED TWICE!';
  EXCEPTION WHEN others THEN out := out || ' not bounced refused'; END;
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.supplier_cheque_bounce(s1, 'تاني', NULL);
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s1; SET LOCAL ROLE authenticated;
  out := out || ' count=' || x.bounce_count || ' way reset=' || (x.bounce_way IS NULL) || '; ';

  -- 3. replace → cancelled, frees its room for a new cheque
  PERFORM set_config('request.jwt.claims', gm, true);
  RESET ROLE; room0 := ops_private.scq_room(sup, sres, 'EGP', NULL); SET LOCAL ROLE authenticated;
  PERFORM public.supplier_cheque_bounce_decide(s1, 'replace', NULL, 'اكتبوا شيك من دفتر تاني');
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s1; room1 := ops_private.scq_room(sup, sres, 'EGP', NULL);
  SET LOCAL ROLE authenticated;
  out := out || '3 status=' || x.status || ' way=' || x.bounce_way || ' room same=' || (room0 = room1) || '; ';

  -- 4. transfer / close on the others; represent refused when it no longer fits what we owe
  PERFORM set_config('request.jwt.claims', fin, true);
  PERFORM public.supplier_cheque_bounce(s2, 'x', NULL); PERFORM public.supplier_cheque_bounce(s3, 'y', NULL);
  PERFORM set_config('request.jwt.claims', gm, true);
  PERFORM public.supplier_cheque_bounce_decide(s2, 'transfer', NULL, '');
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s2;
  -- the whole account's room shrinks under s3: a big cheque takes it
  UPDATE public.supplier_cheques SET amount = 99999999 WHERE id = s3; SET LOCAL ROLE authenticated;
  out := out || '4 transfer=' || x.status || '/' || x.bounce_way;
  BEGIN PERFORM public.supplier_cheque_bounce_decide(s3, 'represent', t, ''); out := out || ' OVER ROOM REPRESENTED!';
  EXCEPTION WHEN others THEN out := out || ' over room refused'; END;
  PERFORM public.supplier_cheque_bounce_decide(s3, 'close', NULL, 'مؤقتا');
  RESET ROLE; SELECT * INTO x FROM public.supplier_cheques WHERE id = s3; SET LOCAL ROLE authenticated;
  out := out || ' close=' || x.status || '/' || x.bounce_way;
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_cheque_events(s1)) e WHERE e->>'event' = 'bounce_decided';
  out := out || ' events=' || n;
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_cheques_list('all', sup, '')) e WHERE (e->>'bounce_count')::int > 0;
  out := out || ' list bounce_count=' || n;

  RAISE EXCEPTION 'RESULT %', out;
END $$;
