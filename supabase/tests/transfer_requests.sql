-- Transfer requests: any employee asks, only the general manager approves, finance executes. ROLLBACK-ONLY.
-- Money: customer «TQ عميل» deposits 10000 cash (cashbox) + 5000 by transfer (bank, confirmed) = balance 15000.
-- Booking B for «TQ نقدي»: 1 DBL × 2 nights at TQ Palm, cost 700/night = 1400 owed to the hotel.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','d1111111-1111-4111-8111-111111111111','authenticated','authenticated','tq.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d2222222-2222-4222-8222-222222222222','authenticated','authenticated','tq.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d3333333-3333-4333-8333-333333333333','authenticated','authenticated','tq.gm@test.invalid','{"full_name":"GM"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d4444444-4444-4444-8444-444444444444','authenticated','authenticated','tq.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('d1111111-1111-4111-8111-111111111111','sales'), ('d2222222-2222-4222-8222-222222222222','finance'),
 ('d3333333-3333-4333-8333-333333333333','general_manager'), ('d4444444-4444-4444-8444-444444444444','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'TQ عميل', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'TQ نقدي', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'TQ Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'TQ Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TTQ-1', 'CRTQ-1' FROM public.parties p WHERE p.name='TQ Hotel Own';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TQ Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TQ Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('TQBK','TQ بنك','bank','EGP'), ('TQCB','TQ خزينة','cashbox','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  SELECT id, supplier_party_id INTO h FROM public.accommodations WHERE name = 'TQ Palm';
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='TQ Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='TQ عميل'),true);
SELECT set_config('t.c2',(SELECT id::text FROM public.parties WHERE name='TQ نقدي'),true);
SELECT set_config('t.sup',(SELECT id::text FROM public.parties WHERE name='TQ Hotel Own'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='TQBK'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='TQCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'd1111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'd2222222-2222-4222-8222-222222222222' WHEN 'gm' THEN 'd3333333-3333-4333-8333-333333333333'
    ELSE 'd4444444-4444-4444-8444-444444444444' END, true) $$;
CREATE FUNCTION pg_temp.bal(_acc text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.account_balance(current_setting(_acc)::uuid) $$;
CREATE FUNCTION pg_temp.credit() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.confirmed_credit(current_setting('t.c')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.st(_id text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT status FROM public.transfer_requests WHERE id = current_setting(_id)::uuid $$;
CREATE FUNCTION pg_temp.sp() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.sup_paid(current_setting('t.b')::uuid, current_setting('t.sup')::uuid, 'EGP') $$;
CREATE FUNCTION pg_temp.adv() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.supplier_advance(current_setting('t.sup')::uuid, 'EGP') $$;
SET LOCAL ROLE authenticated;

-- ---------------- money in: cash 10000 + transfer 5000 (finance confirms); booking B for the other customer
SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb;
BEGIN
  PERFORM public.customer_deposit(gen_random_uuid(), current_setting('t.c')::uuid, 10000, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'محمد');
  PERFORM public.customer_deposit(gen_random_uuid(), current_setting('t.c')::uuid, 5000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TQ-DEP', '');
  res := public.hotel_booking_book(current_setting('t.x')::uuid, ops_private.hb_today() + 5, ops_private.hb_today() + 7, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('ضيف'))),
    current_setting('t.c2')::uuid, NULL, '', NULL);
  PERFORM set_config('t.b', res->>'id', true);
END $$;
SELECT pg_temp.as_('fin');
DO $$ BEGIN
  PERFORM public.transfer_verify((SELECT t.document_id FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id WHERE d.transfer_ref = 'TQ-DEP'), true, '');
  PERFORM pg_temp.ok('00 setup: balance 15000, cashbox 10000, bank 5000',
    pg_temp.credit() = 15000 AND pg_temp.bal('t.box') = 10000 AND pg_temp.bal('t.bank') = 5000);
END $$;

-- ---------------- other purpose (purchases) by purchasing, from the cashbox
SELECT pg_temp.as_('buy');
DO $$ DECLARE res jsonb; e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 500, %L, %L, %L, %L)', 'other', 'أوراق', 'cashbox', current_setting('t.box'), ''));
  PERFORM pg_temp.ok('01 other purpose needs a category', e IS NOT NULL, e);
  res := public.transfer_request_create('other', 500, 'شراء أوراق وأحبار', 'cashbox', current_setting('t.box')::uuid, 'purchase', 'المشتريات',
           _payee_name => 'مكتبة النور');
  PERFORM set_config('t.q1', res->>'id', true);
  PERFORM pg_temp.ok('02 purchasing creates a cashbox request → waiting for the GM', pg_temp.st('t.q1') = 'pending' AND res->>'ref' LIKE 'TQ%');
  e := pg_temp.err(format('SELECT public.transfer_request_decide(%L, true)', res->>'id'));
  PERFORM pg_temp.ok('03 the requester cannot approve', e IS NOT NULL, e);
END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_decide(%L, true)', current_setting('t.q1')));
  PERFORM pg_temp.ok('04 finance cannot approve (GM only)', e LIKE '%العام فقط%', e);
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, NULL, %L, %L)', current_setting('t.q1'), current_setting('t.cash'), '', 'سعيد'));
  PERFORM pg_temp.ok('05 finance cannot pay before the GM approves', e LIKE '%لم يوافق%', e);
  PERFORM pg_temp.ok('06 the request is not in «طلب تحويل عاجل» yet',
    NOT EXISTS (SELECT 1 FROM public.transfer_requests_list('urgent', '') WHERE id = current_setting('t.q1')::uuid));
END $$;
SELECT pg_temp.as_('gm');
DO $$ BEGIN
  PERFORM pg_temp.ok('07 GM sees it in approvals', EXISTS (SELECT 1 FROM public.transfer_requests_list('approval', '') WHERE id = current_setting('t.q1')::uuid));
  PERFORM public.transfer_request_decide(current_setting('t.q1')::uuid, true);
  PERFORM pg_temp.ok('08 GM approves', pg_temp.st('t.q1') = 'approved');
END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text; res jsonb;
BEGIN
  PERFORM pg_temp.ok('09 approved request shows in «طلب تحويل عاجل»', EXISTS (SELECT 1 FROM public.transfer_requests_list('urgent', '') WHERE id = current_setting('t.q1')::uuid));
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, %L)', current_setting('t.q1'), current_setting('t.cash'), current_setting('t.bank')));
  PERFORM pg_temp.ok('10 cashbox named in the request cannot be swapped for a bank', e IS NOT NULL, e);
  res := public.transfer_request_execute(gen_random_uuid(), current_setting('t.q1')::uuid, current_setting('t.cash')::uuid, NULL, '', 'سعيد');
  PERFORM pg_temp.ok('11 finance pays from the cashbox: expense document, cashbox 9500',
    pg_temp.st('t.q1') = 'executed' AND pg_temp.bal('t.box') = 9500
    AND (SELECT kind FROM public.fin_documents WHERE ref = res->>'ref') = 'expense' AND res->>'ref' LIKE 'EX%', res::text);
END $$;

-- ---------------- customer withdrawal from the bank
SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 16000, %L, %L, _party => %L, _payee_account => %L)', 'customer_withdrawal', 'سحب', 'bank', current_setting('t.c'), 'EG12'));
  PERFORM pg_temp.ok('12 withdrawal above the balance refused', e LIKE '%رصيد العميل%', e);
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 3000, %L, %L, _party => %L)', 'customer_withdrawal', 'سحب', 'bank', current_setting('t.c')));
  PERFORM pg_temp.ok('13 bank request needs the payee account', e LIKE '%حساب أو محفظة المستفيد%', e);
  res := public.transfer_request_create('customer_withdrawal', 3000, 'العميل طلب سحب جزء من رصيده', 'bank', _party => current_setting('t.c')::uuid,
           _payee_bank => 'CIB', _payee_account => 'EG1200001');
  PERFORM set_config('t.q2', res->>'id', true);
  PERFORM pg_temp.ok('14 balance not touched while waiting (15000)', pg_temp.credit() = 15000);
END $$;
SELECT pg_temp.as_('gm');
DO $$ BEGIN
  PERFORM pg_temp.ok('15 GM sees the customer balance next to the request',
    (SELECT available FROM public.transfer_requests_list('approval', '') WHERE id = current_setting('t.q2')::uuid) = 15000);
  PERFORM public.transfer_request_decide(current_setting('t.q2')::uuid, true, current_setting('t.bank')::uuid, 'من البنك');
END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, NULL, %L)', current_setting('t.q2'), current_setting('t.trf'), 'TRX-W'));
  PERFORM pg_temp.ok('16 bank payment needs the receipt image', e LIKE '%إيصال%', e);
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, NULL, %L, _receipt_path => %L)', current_setting('t.q2'), current_setting('t.trf'), 'TRX-W', 'other/x.jpg'));
  PERFORM pg_temp.ok('17 receipt must sit under the request folder', e LIKE '%مسار%', e);
  PERFORM public.transfer_request_execute(gen_random_uuid(), current_setting('t.q2')::uuid, current_setting('t.trf')::uuid, NULL, 'TRX-W',
            _receipt_path => current_setting('t.q2') || '/r.jpg');
  PERFORM pg_temp.ok('18 paid: balance 12000, bank 2000 (GM fixed the account)', pg_temp.credit() = 12000 AND pg_temp.bal('t.bank') = 2000,
    pg_temp.credit() || '/' || pg_temp.bal('t.bank'));
END $$;

-- ---------------- hotel deposit for booking B, then the booking is cancelled
SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 1500, %L, %L, _reservation => %L, _payee_account => %L)', 'supplier_deposit', 'جدية', 'bank', current_setting('t.b'), 'H-1'));
  PERFORM pg_temp.ok('19 deposit above what we owe the hotel (1400) refused', e LIKE '%المتبقي للمورد%', e);
  res := public.transfer_request_create('supplier_deposit', 1000, 'جدية للفندق لتأكيد الحجز', 'bank', _reservation => current_setting('t.b')::uuid, _payee_account => 'H-1');
  PERFORM set_config('t.q3', res->>'id', true);
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 500, %L, %L, _reservation => %L, _payee_account => %L)', 'supplier_deposit', 'جدية', 'bank', current_setting('t.b'), 'H-1'));
  PERFORM pg_temp.ok('20 pending requests count: another 500 refused (400 left)', e LIKE '%المتبقي للمورد%', e);
  PERFORM pg_temp.ok('21 deposit goes to the booking''s hotel', (SELECT party_name FROM public.transfer_requests_list('mine', '') WHERE id = current_setting('t.q3')::uuid) = 'TQ Hotel Own');
  res := public.transfer_request_create('supplier_deposit', 200, 'جدية إضافية', 'bank', _reservation => current_setting('t.b')::uuid, _payee_account => 'H-1');
  PERFORM set_config('t.q4', res->>'id', true);
END $$;
SELECT pg_temp.as_('buy');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_cancel(%L)', current_setting('t.q4')));
  PERFORM pg_temp.ok('22 only the requester cancels a request', e IS NOT NULL, e);
  PERFORM pg_temp.ok('23 other employees do not see it', NOT EXISTS (SELECT 1 FROM public.transfer_requests WHERE id = current_setting('t.q4')::uuid));
END $$;
SELECT pg_temp.as_('sales');
DO $$ BEGIN
  PERFORM public.transfer_request_cancel(current_setting('t.q4')::uuid, 'مش محتاجين');
  PERFORM pg_temp.ok('24 requester cancels while pending', pg_temp.st('t.q4') = 'cancelled');
END $$;
SELECT pg_temp.as_('gm');
DO $$ BEGIN PERFORM public.transfer_request_decide(current_setting('t.q3')::uuid, true); END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_execute(gen_random_uuid(), %L, %L, NULL, %L, _receipt_path => %L)', current_setting('t.q3'), current_setting('t.trf'), 'TRX-H', current_setting('t.q3') || '/r.jpg'));
  PERFORM pg_temp.ok('25 bank not fixed: finance must choose the account', e LIKE '%اختر الحساب%', e);
  PERFORM public.transfer_request_execute(gen_random_uuid(), current_setting('t.q3')::uuid, current_setting('t.trf')::uuid, current_setting('t.bank')::uuid,
            'TRX-H', _receipt_path => current_setting('t.q3') || '/r.jpg');
  PERFORM pg_temp.ok('26 deposit paid: 1000 allocated to the hotel on booking B, bank 1000',
    pg_temp.sp() = 1000 AND pg_temp.bal('t.bank') = 1000);
END $$;
SELECT pg_temp.as_('sales');
DO $$ BEGIN
  PERFORM public.hotel_booking_cancel(current_setting('t.b')::uuid, 'العميل ألغى');
END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE e text;
BEGIN
  PERFORM pg_temp.ok('27 cancelled booking: deposit is due back from the hotel',
    EXISTS (SELECT 1 FROM public.transfer_requests_list('refunds', '') WHERE id = current_setting('t.q3')::uuid AND refund_due));
  PERFORM public.transfer_request_refund(gen_random_uuid(), current_setting('t.q3')::uuid, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'RF-H');
  PERFORM pg_temp.ok('28 refund recorded: bank back to 2000, nothing due, hotel advance 0',
    pg_temp.bal('t.bank') = 2000 AND NOT EXISTS (SELECT 1 FROM public.transfer_requests_list('refunds', ''))
    AND pg_temp.adv() = 0);
END $$;

-- ---------------- rejection, visibility, receipts
SELECT pg_temp.as_('buy');
DO $$ DECLARE res jsonb; BEGIN
  res := public.transfer_request_create('other', 300, 'مأمورية الغردقة', 'bank', _category => 'mission', _payee_name => 'أحمد', _payee_account => '0100');
  PERFORM set_config('t.q5', res->>'id', true);
END $$;
SELECT pg_temp.as_('gm');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_decide(%L, false)', current_setting('t.q5')));
  PERFORM pg_temp.ok('29 rejecting needs a reason', e LIKE '%سبب%', e);
  PERFORM public.transfer_request_decide(current_setting('t.q5')::uuid, false, NULL, 'غير ضروري');
  PERFORM pg_temp.ok('30 GM rejects', pg_temp.st('t.q5') = 'rejected');
END $$;
SELECT pg_temp.as_('buy');
DO $$ DECLARE e text;
BEGIN
  PERFORM pg_temp.ok('31 requester sees the rejection reason',
    (SELECT decision_note FROM public.transfer_requests_list('mine', '') WHERE id = current_setting('t.q5')::uuid) = 'غير ضروري');
  e := pg_temp.err('SELECT count(*) FROM public.transfer_requests_list(''approval'', '''')');
  PERFORM pg_temp.ok('32 employees cannot open the approvals list', e IS NOT NULL, e);
  PERFORM pg_temp.ok('33 requester can read own receipt folder, not others''',
    ops_private.tr_receipt_readable(current_setting('t.q1') || '/x.jpg') AND NOT ops_private.tr_receipt_readable(current_setting('t.q2') || '/r.jpg'));
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
