-- Phase 4 acceptance: receipts, supplier payments, allocations, refunds, direct-to-hotel payments,
-- reversals, balances, statements, reconciliation. ROLLBACK-ONLY.
-- Reservation figures follow the Excel row used in Phase 3: R1 sell 37,721.25 / cost 34,627.50.
-- Concurrency (parallel sessions) is covered separately by phase4_concurrency.sql.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','p4.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','p4.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c3333333-3333-4333-8333-333333333333','authenticated','authenticated','p4.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c4444444-4444-4444-8444-444444444444','authenticated','authenticated','p4.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'), ('c2222222-2222-4222-8222-222222222222','finance'),
 ('c3333333-3333-4333-8333-333333333333','purchasing'), ('c4444444-4444-4444-8444-444444444444','general_manager');
INSERT INTO public.access_approval_limits(user_id,permission,currency,maximum_amount)
VALUES ('c4444444-4444-4444-8444-444444444444','transactions.approve','EGP',1000000);
-- master data (as owner)
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'شركة العميل الأول', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'شركة العميل الثاني', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'P4 Galala Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,tax_id,commercial_registration) SELECT '', 'P4 Galala', 'contracted', id, 'T4-901', 'CR4-901' FROM public.parties WHERE name='P4 Galala Hotel';
-- hotel documents fixture (required before cost prices since 2026-10-27)
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('P4 Galala');
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/test.pdf', 'test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('P4 Galala');
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('P4CB','P4 خزينة','cashbox','EGP'),('P4BK','P4 بنك','bank','EGP'),('P4US','P4 خزينة دولار','cashbox','USD');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='شركة العميل الأول'),true);
SELECT set_config('t.c2',(SELECT id::text FROM public.parties WHERE name='شركة العميل الثاني'),true);
SELECT set_config('t.h',(SELECT id::text FROM public.parties WHERE name='P4 Galala Hotel'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='P4 Galala'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.cb',(SELECT id::text FROM public.cash_accounts WHERE name='P4 خزينة'),true);
SELECT set_config('t.bk',(SELECT id::text FROM public.cash_accounts WHERE name='P4 بنك'),true);
SELECT set_config('t.us',(SELECT id::text FROM public.cash_accounts WHERE name='P4 خزينة دولار'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.bt',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.hc',(SELECT id::text FROM public.payment_methods WHERE code='hotel_cash'),true);
WITH c AS (INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,child_price)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-01','2026-08-31',1657.50) RETURNING id)
INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price)
  SELECT c.id, rt.id, CASE rt.code WHEN 'DBL' THEN 6630 ELSE 9885 END FROM c, public.room_types rt WHERE rt.code IN ('DBL','TBL');
WITH s AS (INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,child_price)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-08-01','2026-08-31',1796.25) RETURNING id)
INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price)
  SELECT s.id, rt.id, CASE rt.code WHEN 'DBL' THEN 7185 ELSE 10777.50 END FROM s, public.room_types rt WHERE rt.code IN ('DBL','TBL');
SELECT set_config('t.r','',true);
SET LOCAL ROLE authenticated;

-- ---------------- sales builds reservations: R1 (Excel row), R3, R4 (other customer), R2 stays draft
SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb; rooms jsonb := jsonb_build_array(jsonb_build_object('room_type_id',current_setting('t.tbl'),'qty',1));
BEGIN
  res := public.reservation_create(current_setting('t.c')::uuid,'agency','wael mohammed',3,1); PERFORM set_config('t.r1',res->>'id',true);
  PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'2026-08-01','2026-08-04','','EGP',rooms,1);
  PERFORM public.reservation_set_status((res->>'id')::uuid,'submit');
  res := public.reservation_create(current_setting('t.c')::uuid,'agency','draft guest',3); PERFORM set_config('t.r2',res->>'id',true);
  PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'2026-08-05','2026-08-06','','EGP',rooms);
  res := public.reservation_create(current_setting('t.c')::uuid,'agency','r3 guest',3); PERFORM set_config('t.r3',res->>'id',true);
  PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'2026-08-20','2026-08-21','','EGP',rooms);
  PERFORM public.reservation_set_status((res->>'id')::uuid,'submit');
  res := public.reservation_create(current_setting('t.c2')::uuid,'agency','other customer',3); PERFORM set_config('t.r4',res->>'id',true);
  PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'2026-08-22','2026-08-23','','EGP',rooms);
  PERFORM public.reservation_set_status((res->>'id')::uuid,'submit');
END $$;

-- ---------------- finance
SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN _info <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.bal(_a text) RETURNS numeric LANGUAGE sql AS $$
  SELECT balance FROM public.fin_cash_account_summary() WHERE id = current_setting(_a)::uuid $$;
CREATE FUNCTION pg_temp.k(_n int) RETURNS uuid LANGUAGE sql AS $$ SELECT ('00000000-0000-4000-8000-' || lpad(_n::text, 12, '0'))::uuid $$;
CREATE FUNCTION pg_temp.cs(_res text) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.fin_reservation_summary(current_setting(_res)::uuid)->'customer'->0 $$;
CREATE FUNCTION pg_temp.ss(_res text) RETURNS jsonb LANGUAGE sql AS $$ SELECT public.fin_reservation_summary(current_setting(_res)::uuid)->'suppliers'->0 $$;

DO $$ DECLARE ok boolean; r jsonb; n int; e text;
BEGIN
  PERFORM public.fin_opening_balance(pg_temp.k(1), current_setting('t.cb')::uuid, 10000, current_date, 'رصيد افتتاحي');
  PERFORM pg_temp.ok('01 opening balance 10,000 in the cashbox', pg_temp.bal('t.cb') = 10000, pg_temp.bal('t.cb')::text);
  ok := false; BEGIN PERFORM public.fin_opening_balance(pg_temp.k(2), current_setting('t.cb')::uuid, 5, current_date); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('02 second opening balance rejected', ok);

  r := public.fin_record_receipt(pg_temp.k(10), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid,
         20000, current_date, '', 'wael', 'دفعة أولى', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 20000)));
  PERFORM set_config('t.k1', r->>'id', true);
  PERFORM pg_temp.ok('03 receipt 20,000 posted with movement and allocation', (r->>'ref') ~ '^RC[0-9]{2}-[0-9]{5}$' AND pg_temp.bal('t.cb') = 30000
    AND (pg_temp.cs('t.r1')->>'paid')::numeric = 20000 AND pg_temp.cs('t.r1')->>'status' = 'partial', (r->>'ref') || ' / ' || (pg_temp.cs('t.r1')->>'status'));

  r := public.fin_record_receipt(pg_temp.k(10), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid,
         20000, current_date, '', 'wael', 'دفعة أولى', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 20000)));
  SELECT count(*) INTO n FROM public.fin_documents WHERE kind = 'receipt';
  PERFORM pg_temp.ok('04 retried request returns the same receipt (no duplicate)', (r->>'duplicate')::boolean AND r->>'id' = current_setting('t.k1') AND n = 1
    AND pg_temp.bal('t.cb') = 30000);

  ok := false; BEGIN
    PERFORM public.fin_record_receipt(pg_temp.k(11), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid,
         30000, current_date, '', '', '', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 30000)));
  EXCEPTION WHEN check_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  SELECT count(*) INTO n FROM public.fin_documents WHERE idempotency_key = pg_temp.k(11);
  PERFORM pg_temp.ok('05 over-allocation rejects the whole receipt atomically', ok AND n = 0 AND pg_temp.bal('t.cb') = 30000, e);

  ok := false; BEGIN
    PERFORM public.fin_record_receipt(pg_temp.k(12), current_setting('t.c')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid, 100, current_date);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('06 bank transfer without transfer number rejected', ok);

  r := public.fin_record_receipt(pg_temp.k(13), current_setting('t.c')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid,
         25000, current_date, 'TRX-889', '', 'مقدم');
  PERFORM set_config('t.k3', r->>'id', true);
  PERFORM pg_temp.ok('07 unallocated receipt stays as customer credit (advance, not revenue)',
    (public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0->>'unallocated_credit')::numeric = 25000 AND pg_temp.bal('t.bk') = 25000);

  r := public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r1')::uuid, 17721.25, 'استكمال');
  PERFORM set_config('t.a3', r->>'id', true);
  PERFORM pg_temp.ok('08 allocation completes R1 → paid; credit 7,278.75', pg_temp.cs('t.r1')->>'status' = 'paid' AND (r->>'unallocated')::numeric = 7278.75
    AND (pg_temp.cs('t.r1')->>'outstanding')::numeric = 0);

  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r1')::uuid, 1); EXCEPTION WHEN unique_violation THEN ok := true; END;
  PERFORM pg_temp.ok('09 duplicate allocation of the same document to the same reservation rejected', ok);
  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r3')::uuid, 10000); EXCEPTION WHEN check_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('10 allocation above the unallocated document amount rejected', ok, e);
  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r3')::uuid, 100.005); EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  PERFORM pg_temp.ok('11 more than two decimals rejected (no silent rounding)', ok);
  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r2')::uuid, 100); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('12 allocation to a draft reservation rejected', ok);
  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r4')::uuid, 100); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('13 allocation to another customer''s reservation rejected', ok);
  ok := false; BEGIN
    PERFORM public.fin_record_receipt(pg_temp.k(14), current_setting('t.c')::uuid, current_setting('t.us')::uuid, current_setting('t.cash')::uuid,
         100, current_date, '', '', '', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 100)));
  EXCEPTION WHEN check_violation THEN ok := true; END;
  SELECT count(*) INTO n FROM public.fin_documents WHERE currency = 'USD';
  PERFORM pg_temp.ok('14 USD money cannot settle an EGP reservation (nothing saved)', ok AND n = 0);

  ok := false; BEGIN PERFORM public.fin_release_allocation(current_setting('t.a3')::uuid, ''); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM public.fin_release_allocation(current_setting('t.a3')::uuid, 'تخصيص خاطئ');
  PERFORM pg_temp.ok('15 release needs a reason; released amount returns to credit', ok AND pg_temp.cs('t.r1')->>'status' = 'partial'
    AND (public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0->>'unallocated_credit')::numeric = 25000
    AND (SELECT status FROM public.fin_allocations WHERE id = current_setting('t.a3')::uuid) = 'released');

  ok := false; BEGIN
    PERFORM public.fin_record_refund(pg_temp.k(15), 'customer', current_setting('t.c')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid, 30000, current_date, 'RF-0');
  EXCEPTION WHEN check_violation THEN ok := true; END;
  r := public.fin_record_refund(pg_temp.k(16), 'customer', current_setting('t.c')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid, 5000, current_date, 'RF-1');
  PERFORM set_config('t.k7', r->>'id', true);
  PERFORM pg_temp.ok('16 refund limited to unallocated credit; 5,000 refunded from the bank', ok AND pg_temp.bal('t.bk') = 20000
    AND (public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0->>'unallocated_credit')::numeric = 20000);

  ok := false; BEGIN
    PERFORM public.fin_record_supplier_payment(pg_temp.k(17), current_setting('t.h')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, 40000, current_date);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  SELECT count(*) INTO n FROM public.fin_documents WHERE idempotency_key = pg_temp.k(17);
  PERFORM pg_temp.ok('17 cashbox cannot go below zero (40,000 > 30,000)', ok AND n = 0 AND pg_temp.bal('t.cb') = 30000);

  r := public.fin_record_supplier_payment(pg_temp.k(18), current_setting('t.h')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid,
         30000, current_date, '', 'مندوب الفندق', '', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 30000)));
  PERFORM set_config('t.k9', r->>'id', true);
  PERFORM pg_temp.ok('18 supplier payment 30,000 allocated to R1 cost', pg_temp.bal('t.cb') = 0 AND (pg_temp.ss('t.r1')->>'outstanding')::numeric = 4627.50,
    pg_temp.ss('t.r1')::text);

  ok := false; BEGIN
    PERFORM public.fin_record_supplier_payment(pg_temp.k(19), current_setting('t.h')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid,
         5000, current_date, 'TT-5', '', '', jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r1'), 'amount', 5000)));
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('19 paying the supplier more than the booked cost is rejected', ok AND pg_temp.bal('t.bk') = 20000);

  r := public.fin_record_direct_payment(pg_temp.k(20), current_setting('t.c')::uuid, current_setting('t.h')::uuid, current_setting('t.r1')::uuid,
         'EGP', 4627.50, current_date, current_setting('t.hc')::uuid, '', 'دفع في الاستقبال');
  SELECT count(*) INTO n FROM public.fin_cash_movements WHERE document_id = (r->>'id')::uuid;
  PERFORM pg_temp.ok('20 direct payment at the hotel: no company cash, settles customer and supplier', n = 0 AND pg_temp.bal('t.cb') = 0
    AND (pg_temp.cs('t.r1')->>'paid')::numeric = 24627.50 AND (pg_temp.ss('t.r1')->>'outstanding')::numeric = 0);

  ok := false; BEGIN
    PERFORM public.fin_record_receipt(pg_temp.k(21), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.hc')::uuid, 100, current_date);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('21 hotel-collected money cannot be booked into a company cashbox', ok);
  ok := false; BEGIN
    PERFORM public.fin_record_direct_payment(pg_temp.k(22), current_setting('t.c')::uuid, current_setting('t.h')::uuid, current_setting('t.r1')::uuid, 'EGP', 1, current_date);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('22 direct payment above the supplier''s remaining cost rejected', ok);

  ok := false; BEGIN PERFORM public.fin_reverse(pg_temp.k(23), current_setting('t.k1')::uuid, 'test'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('23 finance cannot reverse posted documents (needs approval)', ok);
  ok := false; BEGIN UPDATE public.fin_documents SET amount = 1 WHERE id = current_setting('t.k1')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('24 no direct writes to financial tables through the API', ok);
END $$;

-- immutability even for the table owner
RESET ROLE;
DO $$ DECLARE ok1 boolean := false; ok2 boolean := false; ok3 boolean := false;
BEGIN
  BEGIN UPDATE public.fin_documents SET amount = 1 WHERE id = current_setting('t.k1')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok1 := true; END;
  BEGIN DELETE FROM public.fin_cash_movements WHERE document_id = current_setting('t.k1')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok2 := true; END;
  BEGIN DELETE FROM public.fin_allocations WHERE document_id = current_setting('t.k1')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok3 := true; END;
  PERFORM pg_temp.ok('25 posted documents, movements and allocations cannot be edited or deleted', ok1 AND ok2 AND ok3);
END $$;
SET LOCAL ROLE authenticated;

-- ---------------- sales: payment status only
SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; n int; s jsonb;
BEGIN
  SELECT count(*) INTO n FROM public.fin_documents;
  s := public.fin_reservation_summary(current_setting('t.r1')::uuid);
  ok := false; BEGIN
    PERFORM public.fin_record_receipt(pg_temp.k(30), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, 100, current_date);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('26 sales: sees payment status only, no documents, costs or receipt creation', ok AND n = 0
    AND (s->'customer'->0->>'paid')::numeric = 24627.50 AND s->'customer'->0->>'status' = 'partial'
    AND s->'allocations' = 'null'::jsonb AND s->'suppliers' = 'null'::jsonb);
END $$;

-- ---------------- general manager: reversals
SELECT set_config('request.jwt.claim.sub','c4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE ok boolean; r jsonb; n int;
BEGIN
  ok := false; BEGIN PERFORM public.fin_reverse(pg_temp.k(40), current_setting('t.k1')::uuid, 'خطأ'); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('27 reversing a receipt cannot take the cashbox below zero', ok AND pg_temp.bal('t.cb') = 0);

  ok := false; BEGIN PERFORM public.fin_reverse(pg_temp.k(41), current_setting('t.k9')::uuid, ''); EXCEPTION WHEN check_violation THEN ok := true; END;
  r := public.fin_reverse(pg_temp.k(42), current_setting('t.k9')::uuid, 'دفعة مكررة');
  PERFORM pg_temp.ok('28 reversal needs a reason; supplier payment reversed → cash back, allocation released', ok AND pg_temp.bal('t.cb') = 30000
    AND (SELECT status FROM public.fin_documents WHERE id = current_setting('t.k9')::uuid) = 'reversed'
    AND (r->>'ref') ~ '^RV' AND (pg_temp.ss('t.r1')->>'outstanding')::numeric = 30000);

  r := public.fin_reverse(pg_temp.k(43), current_setting('t.k1')::uuid, 'إيصال خاطئ');
  SELECT count(*) INTO n FROM public.fin_documents WHERE id = current_setting('t.k1')::uuid AND status = 'reversed' AND amount = 20000;
  PERFORM pg_temp.ok('29 receipt reversed; original kept, R1 back to direct payment only', n = 1 AND pg_temp.bal('t.cb') = 10000
    AND (pg_temp.cs('t.r1')->>'paid')::numeric = 4627.50);
  ok := false; BEGIN PERFORM public.fin_reverse(pg_temp.k(44), current_setting('t.k1')::uuid, 'مرة أخرى'); EXCEPTION WHEN check_violation THEN ok := true; END;
  r := public.fin_reverse(pg_temp.k(43), current_setting('t.k1')::uuid, 'إيصال خاطئ');
  PERFORM pg_temp.ok('30 double reversal rejected; retried reversal returns the same document', ok AND (r->>'duplicate')::boolean);

  ok := false; BEGIN PERFORM public.fin_reverse(pg_temp.k(45), current_setting('t.k3')::uuid, 'خطأ'); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM public.fin_reverse(pg_temp.k(46), current_setting('t.k7')::uuid, 'الرد لم يتم');
  PERFORM public.fin_reverse(pg_temp.k(47), current_setting('t.k3')::uuid, 'التحويل مرتد');
  PERFORM pg_temp.ok('31 receipt with a refund taken from it reverses only after the refund is reversed', ok AND pg_temp.bal('t.bk') = 0
    AND (public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0->>'unallocated_credit')::numeric = 0);
END $$;

-- ---------------- contracting requests a supplier payment, finance posts it
SELECT set_config('request.jwt.claim.sub','c3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE ok boolean; r jsonb; n int;
BEGIN
  r := public.fin_request_supplier_payment(pg_temp.k(50), current_setting('t.h')::uuid, 'EGP', 3000, 'عربون الحجز',
         jsonb_build_array(jsonb_build_object('reservation', current_setting('t.r3'), 'amount', 3000)));
  PERFORM set_config('t.pq', r->>'id', true);
  SELECT count(*) INTO n FROM public.fin_cash_movements WHERE document_id = (r->>'id')::uuid;
  ok := false; BEGIN PERFORM public.fin_post_supplier_payment((r->>'id')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, current_date);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('32 contracting raises a payment request (draft, no money moves) but cannot pay', r->>'status' = 'draft' AND n = 0 AND ok);
END $$;

SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE ok boolean; r jsonb;
BEGIN
  r := public.fin_post_supplier_payment(current_setting('t.pq')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, current_date, '', 'مندوب');
  PERFORM pg_temp.ok('33 finance pays the request: cash out and planned allocation applied', r->>'status' = 'posted' AND pg_temp.bal('t.cb') = 7000
    AND (pg_temp.ss('t.r3')->>'paid')::numeric = 3000);
  r := public.fin_post_supplier_payment(current_setting('t.pq')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, current_date);
  ok := false; BEGIN PERFORM public.fin_cancel_draft(current_setting('t.pq')::uuid, 'x'); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('34 posting twice is harmless; posted payment cannot be cancelled', (r->>'duplicate')::boolean AND pg_temp.bal('t.cb') = 7000 AND ok);

  PERFORM public.fin_account_transfer(pg_temp.k(60), current_setting('t.cb')::uuid, current_setting('t.bk')::uuid, 1000, current_date, 'DEP-1', 'إيداع');
  ok := false; BEGIN PERFORM public.fin_account_transfer(pg_temp.k(61), current_setting('t.cb')::uuid, current_setting('t.us')::uuid, 10, current_date); EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('35 transfer between same-currency accounts; EGP→USD rejected', ok AND pg_temp.bal('t.cb') = 6000 AND pg_temp.bal('t.bk') = 1000);
END $$;

-- ---------------- cancelled booking with a supplier deposit
SELECT set_config('request.jwt.claim.sub','c4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE w bigint;
BEGIN
  PERFORM public.reservation_set_status(current_setting('t.r3')::uuid, 'cancel', 'العميل ألغى');
  SELECT problem_count INTO w FROM public.fin_reconcile() WHERE check_code = 'suppliers_overpaid';
  PERFORM pg_temp.ok('36 cancelled booking with a paid deposit is flagged by reconciliation', w = 1);
END $$;
SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE ok boolean; aid uuid; bad bigint; b jsonb; last_c numeric; last_s numeric; mv numeric;
BEGIN
  ok := false; BEGIN PERFORM public.fin_allocate(current_setting('t.k3')::uuid, current_setting('t.r3')::uuid, 1); EXCEPTION WHEN check_violation THEN ok := true; END;
  SELECT id INTO aid FROM public.fin_allocations WHERE reservation_id = current_setting('t.r3')::uuid AND status = 'active';
  PERFORM public.fin_release_allocation(aid, 'الحجز ألغي — المبلغ مقدم لدى الفندق');
  PERFORM public.fin_record_refund(pg_temp.k(70), 'supplier', current_setting('t.h')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, 3000, current_date);
  PERFORM pg_temp.ok('37 reversed documents take no allocations; deposit released to supplier advance and refunded into the cashbox', ok AND pg_temp.bal('t.cb') = 9000);

  SELECT count(*) FILTER (WHERE problem_count > 0) INTO bad FROM public.fin_reconcile();
  PERFORM pg_temp.ok('38 reconciliation: every check clean (movements = documents, no negatives, no over-allocation)', bad = 0,
    (SELECT string_agg(check_code || '=' || problem_count, ', ') FROM public.fin_reconcile() WHERE problem_count > 0));

  b := public.fin_party_balances(current_setting('t.c')::uuid);
  PERFORM pg_temp.ok('39 customer balance: charged 37,721.25, received 4,627.50, remaining 33,093.75',
    (b->'customer'->0->>'charged')::numeric = 37721.25 AND (b->'customer'->0->>'received')::numeric = 4627.50
    AND (b->'customer'->0->>'remaining')::numeric = 33093.75 AND (b->'customer'->0->>'net_balance')::numeric = 33093.75, (b->'customer')::text);
  b := public.fin_party_balances(current_setting('t.h')::uuid);
  PERFORM pg_temp.ok('40 supplier balance: owed 44,512.50, paid 7,627.50, refunded 3,000, remaining 39,885',
    (b->'supplier'->0->>'owed')::numeric = 44512.50 AND (b->'supplier'->0->>'paid')::numeric = 7627.50 AND (b->'supplier'->0->>'refunded')::numeric = 3000
    AND (b->'supplier'->0->>'remaining')::numeric = 39885 AND (b->'supplier'->0->>'net_balance')::numeric = 39885
    AND (b->'supplier'->0->>'unallocated_advance')::numeric = 0, (b->'supplier')::text);

  SELECT s.balance INTO last_c FROM (SELECT x.balance, row_number() OVER () rn FROM public.fin_party_statement(current_setting('t.c')::uuid, 'customer', 'EGP') x) s ORDER BY s.rn DESC LIMIT 1;
  SELECT s.balance INTO last_s FROM (SELECT x.balance, row_number() OVER () rn FROM public.fin_party_statement(current_setting('t.h')::uuid, 'supplier', 'EGP') x) s ORDER BY s.rn DESC LIMIT 1;
  PERFORM pg_temp.ok('41 statements close at the same balances', last_c = 33093.75 AND last_s = 39885, last_c || ' / ' || last_s);

  SELECT m.balance INTO mv FROM public.fin_account_movements(current_setting('t.cb')::uuid) m LIMIT 1;
  PERFORM pg_temp.ok('42 cashbox: running balance = summary = 9,000; bank 1,000; USD 0', mv = 9000 AND pg_temp.bal('t.cb') = 9000
    AND pg_temp.bal('t.bk') = 1000 AND pg_temp.bal('t.us') = 0);
END $$;

-- 43: money already refunded cannot also be allocated (bug found by the concurrency run)
DO $$ DECLARE ok boolean := false; r jsonb; e text;
BEGIN
  r := public.fin_record_receipt(pg_temp.k(80), current_setting('t.c2')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid, 500, current_date, 'TRX-500');
  PERFORM public.fin_record_refund(pg_temp.k(81), 'customer', current_setting('t.c2')::uuid, current_setting('t.bk')::uuid, current_setting('t.bt')::uuid, 500, current_date, 'RF-2');
  BEGIN PERFORM public.fin_allocate((r->>'id')::uuid, current_setting('t.r4')::uuid, 500); EXCEPTION WHEN check_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('43 money already refunded cannot also be allocated', ok AND pg_temp.bal('t.bk') = 1000, e);
END $$;

RESET ROLE;
SET LOCAL ROLE anon;
DO $$ DECLARE ok boolean := false;
BEGIN
  BEGIN PERFORM public.fin_record_receipt(pg_temp.k(90), current_setting('t.c')::uuid, current_setting('t.cb')::uuid, current_setting('t.cash')::uuid, 1, current_date);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('44 anonymous callers rejected', ok);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'PHASE4 RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
