-- rollback-only: a price drop by amendment re-sizes the 3% and gives back real cash (run after 20261201160000)
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        b uuid := '62123949-1a29-4710-8870-004adf86a317'; cib uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106';
        net uuid; cust uuid; stay uuid; m uuid; rc jsonb; rs jsonb; cash jsonb; scash jsonb; d public.fin_documents;
        tax0 numeric; cash0 numeric; tax1 numeric; st record; over numeric; cash_al numeric; tax_al numeric; s0 numeric; ent int;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT id INTO net FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  SELECT customer_party_id INTO cust FROM public.reservations WHERE id = b;
  SELECT stay_id INTO stay FROM public.hotel_bookings WHERE reservation_id = b;
  SELECT id INTO m FROM public.payment_methods WHERE code = 'bank_transfer';
  -- the customer withholds 3% and pays the rest in cash; we pay the supplier net of our 3%
  rc := public.booking_cust_wht_apply(gen_random_uuid(), b, 3, true);
  SELECT amount INTO tax0 FROM public.cust_wht_entries WHERE reservation_id = b;
  cash0 := 25800 - tax0;
  cash := public.fin_record_receipt(gen_random_uuid(), cust, cib, m, cash0, ops_private.hb_today(), 'T-AM-1', 'اختبار', '', '[]');
  SELECT * INTO d FROM public.fin_documents WHERE id = (cash->>'id')::uuid;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  PERFORM fin_private.alloc(d, b, cash0, 'اختبار');
  rs := public.booking_wht_apply(gen_random_uuid(), b);
  scash := public.fin_record_supplier_payment(gen_random_uuid(), sup, cib, m, 24000 - (rs->>'amount')::numeric, ops_private.hb_today(), 'T-AM-2', 'اختبار', '', '[]');
  SELECT * INTO d FROM public.fin_documents WHERE id = (scash->>'id')::uuid;
  PERFORM fin_private.alloc(d, b, 24000 - (rs->>'amount')::numeric, 'اختبار');
  PERFORM set_config('vx.sys_alloc', '', true);
  s0 := fin_private.sup_paid(b, sup, 'EGP');
  -- the price goes down from 25800 to 24000
  PERFORM ops_private.reservation_amend_sell('stay', stay, '{"rooms":{"DBL":8000}}', 'اختبار تعديل');
  SELECT * INTO st FROM ops_private.cust_wht_state(b);
  SELECT amount INTO tax1 FROM public.cust_wht_entries WHERE reservation_id = b;
  IF (SELECT gross FROM public.cust_wht_entries WHERE reservation_id = b) <> 24000 THEN RAISE EXCEPTION 'customer gross not resized'; END IF;
  SELECT coalesce(sum(a.amount), 0) INTO tax_al FROM public.fin_allocations a JOIN public.cust_wht_entries e ON e.document_id = a.document_id
   WHERE a.reservation_id = b AND a.status = 'active';
  SELECT coalesce(sum(a.amount), 0) INTO cash_al FROM public.fin_allocations a WHERE a.document_id = (cash->>'id')::uuid AND a.status = 'active';
  SELECT coalesce(sum(amount), 0) INTO over FROM public.booking_overpaid WHERE reservation_id = b;
  IF tax_al <> tax1 THEN RAISE EXCEPTION 'tax not kept first: % of %', tax_al, tax1; END IF;
  IF cash_al + tax1 <> 24000 THEN RAISE EXCEPTION 'paid % + % <> 24000', cash_al, tax1; END IF;
  IF over <> round(cash0 - (24000 - tax1), 2) THEN RAISE EXCEPTION 'refund % expected %', over, cash0 - (24000 - tax1); END IF;
  SELECT count(*) INTO ent FROM public.wht_entries WHERE reservation_id = b;
  IF ent <> 1 OR fin_private.sup_paid(b, sup, 'EGP') <> s0 THEN RAISE EXCEPTION 'supplier side changed: % entries, paid % vs %', ent, fin_private.sup_paid(b, sup, 'EGP'), s0; END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0'; END IF;
  RAISE EXCEPTION 'R:ok tax % -> %, refund %, cash kept %', tax0, tax1, over, cash_al;
END $t$;
ROLLBACK;

-- the supplier side: the cost goes down, what the supplier owes back is cash only
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; sup uuid := '12b32277-450a-4db3-9eea-bb0ce4bb1c78';
        b uuid := '62123949-1a29-4710-8870-004adf86a317'; cib uuid := 'd45c9825-695f-4747-94b3-4e3b96ad8106';
        net uuid; stay uuid; m uuid; rs jsonb; scash jsonb; d public.fin_documents; t0 numeric; t1 numeric; rel jsonb; c1 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT id INTO net FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  SELECT stay_id INTO stay FROM public.hotel_bookings WHERE reservation_id = b;
  SELECT id INTO m FROM public.payment_methods WHERE code = 'bank_transfer';
  rs := public.booking_wht_apply(gen_random_uuid(), b); t0 := (rs->>'amount')::numeric;
  scash := public.fin_record_supplier_payment(gen_random_uuid(), sup, cib, m, 24000 - t0, ops_private.hb_today(), 'T-AM-3', 'اختبار', '', '[]');
  SELECT * INTO d FROM public.fin_documents WHERE id = (scash->>'id')::uuid;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  PERFORM fin_private.alloc(d, b, 24000 - t0, 'اختبار');
  PERFORM set_config('vx.sys_alloc', '', true);
  UPDATE public.reservation_stay_costs SET room_cost_totals = '{"DBL": 20000}' WHERE stay_id = stay;
  c1 := fin_private.sup_due(b, sup, 'EGP');
  rel := ops_private.hb_release_over(b, 'اختبار تكلفة');
  SELECT amount INTO t1 FROM public.wht_entries WHERE reservation_id = b;
  IF (SELECT gross FROM public.wht_entries WHERE reservation_id = b) <> c1 THEN RAISE EXCEPTION 'supplier gross not resized'; END IF;
  IF fin_private.sup_paid(b, sup, 'EGP') <> c1 THEN RAISE EXCEPTION 'paid % <> cost %', fin_private.sup_paid(b, sup, 'EGP'), c1; END IF;
  IF (rel->>'due_from_supplier')::numeric <> (24000 - t0) - (c1 - t1) THEN RAISE EXCEPTION 'due back % expected %', rel->>'due_from_supplier', (24000 - t0) - (c1 - t1); END IF;
  IF fin_private.account_balance(net) <> 0 THEN RAISE EXCEPTION 'NET not 0'; END IF;
  RAISE EXCEPTION 'R:ok cost % tax % -> %, due back %', c1, t0, t1, rel->>'due_from_supplier';
END $t$;
ROLLBACK;
