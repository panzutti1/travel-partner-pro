-- Room by room at the supplier (rollback-only; run after 20261124230000_supplier_collect_by_room.sql).
-- R26-00771-1: 24,000 all agreed at the hotel, cost 19,000, rooms دبل 14,000 + سنجل 10,000.
DO $$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; r uuid := '78e22eb1-19c1-4a89-abcf-db7ab2add350';
  sup uuid; pos0 numeric; pos1 numeric; pv jsonb; res jsonb; n int; st jsonb; extra_ev numeric; ok boolean;
  dbl jsonb := '[{"room_type_id":"5e049137-3f7e-49cf-8bc2-5f3275cd0bbb","unit_idx":0,"status":"in"}]';
  sgl jsonb := '[{"room_type_id":"e1eafb04-4bea-4ae6-b2ec-e87e51bebbd7","unit_idx":0,"status":"in"}]';
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  sup := ops_private.pay_supplier(r);
  -- what we owe him on the booking, less the part agreed at the hotel (−5,000 = his part above cost)
  pos0 := fin_private.sup_due(r, sup, 'EGP') - fin_private.sup_paid(r, sup, 'EGP') - ops_private.sup_collect_planned(r);
  IF ops_private.sup_collect_planned(r) <> 24000 OR pos0 <> -5000 THEN RAISE EXCEPTION 'start % %', ops_private.sup_collect_planned(r), pos0; END IF;
  -- the screen asks: the double's share of the 24,000
  pv := public.checkin_marks_preview(r, dbl);
  IF (pv->>'hotel_left')::numeric <> 24000 OR NOT (pv->>'can_record')::boolean THEN RAISE EXCEPTION 'preview %', pv; END IF;
  -- part 1: 14,000 paid at the hotel with the double
  res := public.hotel_room_mark_collect(r, dbl, 14000, 'مع الدبل');
  IF ops_private.sup_collect_planned(r) <> 10000 THEN RAISE EXCEPTION 'planned after 1: %', ops_private.sup_collect_planned(r); END IF;
  pos1 := fin_private.sup_due(r, sup, 'EGP') - fin_private.sup_paid(r, sup, 'EGP') - ops_private.sup_collect_planned(r);
  IF pos1 <> pos0 THEN RAISE EXCEPTION 'what we owe him moved: % → %', pos0, pos1; END IF;
  IF fin_private.cust_paid(r, 'EGP') <> 14000 THEN RAISE EXCEPTION 'customer paid %', fin_private.cust_paid(r, 'EGP'); END IF;
  IF (SELECT hotel_document_id FROM public.reservation_payment_plans WHERE reservation_id = r) IS NOT NULL THEN RAISE EXCEPTION 'closed too early'; END IF;
  -- the statement: one real line of 14,000 and 10,000 still planned
  st := public.party_statement_detail((SELECT customer_party_id FROM public.reservations WHERE id = r), 'customer', 'EGP', NULL, NULL);
  SELECT count(*) INTO n FROM jsonb_array_elements(st->'moves') m
   WHERE m->>'kind' = 'direct_payment' AND (m->>'amount')::numeric = 14000 AND coalesce(m->>'status', '') <> 'planned';
  IF n <> 1 THEN RAISE EXCEPTION 'statement real line % · %', n, left(st->>'moves', 600); END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(st->'moves') m WHERE m->>'id' = 'plan-' || r::text AND (m->>'amount')::numeric = 10000;
  IF n <> 1 THEN RAISE EXCEPTION 'statement planned line %', n; END IF;
  -- more than the customer owes is refused
  ok := false;
  BEGIN PERFORM public.hotel_room_mark_collect(r, sgl, 10000.01, ''); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'over the customer''s balance must be refused'; END IF;
  -- part 2: 10,000 with the single — 5,000 reaches his cost, 5,000 above it is ours with him
  res := public.hotel_room_mark_collect(r, sgl, 10000, 'مع السنجل');
  IF (res IS NULL) THEN RAISE EXCEPTION 'mark'; END IF;
  IF ops_private.sup_collect_planned(r) <> 0 THEN RAISE EXCEPTION 'planned after 2'; END IF;
  IF (SELECT hotel_document_id FROM public.reservation_payment_plans WHERE reservation_id = r) IS NULL THEN RAISE EXCEPTION 'not closed'; END IF;
  IF fin_private.sup_paid(r, sup, 'EGP') <> 19000 THEN RAISE EXCEPTION 'supplier paid %', fin_private.sup_paid(r, sup, 'EGP'); END IF;
  SELECT sum(extra) INTO extra_ev FROM public.supplier_collect_parts WHERE reservation_id = r;
  IF extra_ev <> 5000 THEN RAISE EXCEPTION 'ours with him %', extra_ev; END IF;
  IF (SELECT count(*) FROM public.supplier_collect_parts WHERE reservation_id = r) <> 2 THEN RAISE EXCEPTION 'parts'; END IF;
  -- the log can't be changed
  ok := false;
  BEGIN UPDATE public.supplier_collect_parts SET amount = 1 WHERE reservation_id = r; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'parts must be append-only'; END IF;
  -- nothing more to collect there: check-in records nothing again
  PERFORM ops_private.pay_hotel_part(r);
  IF (SELECT count(*) FROM public.supplier_collect_parts WHERE reservation_id = r) <> 2 THEN RAISE EXCEPTION 'recorded twice'; END IF;
  -- the other booking with a planned part is untouched
  IF ops_private.sup_collect_planned('34d38366-9eee-4116-8208-e2f7d4fb53db') <> 12900 THEN
    RAISE EXCEPTION 'other booking %', ops_private.sup_collect_planned('34d38366-9eee-4116-8208-e2f7d4fb53db');
  END IF;
  RAISE EXCEPTION 'R:ok %', (SELECT jsonb_agg(jsonb_build_object('amount', amount, 'cost', cost_part, 'extra', extra)) FROM public.supplier_collect_parts WHERE reservation_id = r);
END $$;
