-- Customer credit accounts and netting. ROLLBACK-ONLY.
-- Sell DBL 1000/night (cost 700). Credit customer «CR شركة» limit 3000 EGP.
-- A: today+3, 2 DBL × 2 nights = 4000. B: today+4, 1 DBL 1 night = 1000. C: today+5, 1000.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','cr.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','cr.fin@test.invalid','{"full_name":"Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'), ('c2222222-2222-4222-8222-222222222222','finance');
INSERT INTO public.parties(code,name,category_id,is_customer,is_supplier,supplier_types,default_currency)
  SELECT '', 'CR شركة', id, true, true, '{hotel}', 'EGP' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'CR نقدي', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'CR Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'CR Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TCR-1', 'CRCR-1' FROM public.parties p WHERE p.name='CR Hotel Own';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'CR Partner Hotel', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TCR-2', 'CRCR-2' FROM public.parties p WHERE p.name='CR شركة';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name LIKE 'CR %';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name LIKE 'CR %';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('CRBK','CR بنك','bank','EGP'), ('CRCB','CR خزينة','cashbox','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  FOR h IN SELECT id, supplier_party_id FROM public.accommodations WHERE name LIKE 'CR %' LOOP
    INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
    INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
    INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
    INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
  END LOOP;
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='CR Palm'),true);
SELECT set_config('t.x2',(SELECT id::text FROM public.accommodations WHERE name='CR Partner Hotel'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='CR شركة'),true);
SELECT set_config('t.c2',(SELECT id::text FROM public.parties WHERE name='CR نقدي'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='CRBK'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='CRCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.book(_hotel text, _cust text, _in int, _nights int, _qty int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.hotel_booking_book(current_setting(_hotel)::uuid, ops_private.hb_today() + _in, ops_private.hb_today() + _in + _nights, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', _qty,
      'guest_names', (SELECT jsonb_agg('ضيف ' || g) FROM generate_series(1, _qty) g))),
    current_setting(_cust)::uuid, NULL, '', NULL) $$;
CREATE FUNCTION pg_temp.stage(_id text) RETURNS text LANGUAGE sql AS $$ SELECT stage FROM public.hotel_bookings WHERE reservation_id = _id::uuid $$;
SET LOCAL ROLE authenticated;

-- ---------------- finance sets the customer to credit 3000; booking team can't
SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.customer_set_credit(%L, %L, 3000)', current_setting('t.c'), 'credit'));
  PERFORM pg_temp.ok('01 booking team cannot set credit', e IS NOT NULL, e);
END $$;
SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN
  PERFORM public.customer_set_credit(current_setting('t.c')::uuid, 'credit', 3000);
  PERFORM pg_temp.ok('02 finance sets credit customer with limit 3000',
    (SELECT payment_mode = 'credit' AND credit_limit = 3000 FROM public.customer_accounts('', current_setting('t.c')::uuid)));
END $$;

-- ---------------- booking team: top-up by transfer (pending) and a booking over the limit
SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE a record; res jsonb; e text;
BEGIN
  PERFORM public.customer_deposit(gen_random_uuid(), current_setting('t.c')::uuid, 2000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'DEP-1', '');
  SELECT * INTO a FROM public.customer_accounts('', current_setting('t.c')::uuid);
  PERFORM pg_temp.ok('03 transfer top-up waits for finance: balance 0, pending 2000', a.balance = 0 AND a.pending_deposits = 2000, a.balance || '/' || a.pending_deposits);
  res := pg_temp.book('t.x', 't.c', 3, 2, 2);
  PERFORM set_config('t.a', res->>'id', true);
  PERFORM pg_temp.ok('04 booking A 4000 > limit 3000: stays «انتظار التأكيد»', NOT (res->>'auto_sent')::boolean AND pg_temp.stage(res->>'id') = 'awaiting');
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', res->>'id'));
  PERFORM pg_temp.ok('05 sending says it needs finance approval', e LIKE '%الحد الائتماني%', e);
END $$;

SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE a record;
BEGIN
  PERFORM public.transfer_verify((SELECT t.document_id FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id WHERE d.transfer_ref = 'DEP-1'), true, '');
  PERFORM pg_temp.ok('06 confirmed top-up is spent on booking A automatically (paid 2000)',
    (public.hotel_booking_detail(current_setting('t.a')::uuid)->>'paid')::numeric = 2000);
END $$;

SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb; a record; e text;
BEGIN
  PERFORM public.hotel_booking_send_to_hotel(current_setting('t.a')::uuid);
  PERFORM pg_temp.ok('07 A owes 2000 ≤ limit → goes to the hotel without a payment step', pg_temp.stage(current_setting('t.a')) = 'hotel_confirmation');
  res := pg_temp.book('t.x', 't.c', 4, 1, 1);
  PERFORM set_config('t.b', res->>'id', true);
  PERFORM pg_temp.ok('08 booking B 1000 fits the remaining 1000 → sent to the hotel automatically',
    (res->>'auto_sent')::boolean AND pg_temp.stage(res->>'id') = 'hotel_confirmation');
  res := pg_temp.book('t.x', 't.c', 5, 1, 1);
  PERFORM set_config('t.cc', res->>'id', true);
  PERFORM pg_temp.ok('09 booking C 1000 with limit used up → waits', pg_temp.stage(res->>'id') = 'awaiting');
  e := pg_temp.err(format('SELECT public.hotel_booking_credit_approve(%L, %L)', res->>'id', 'x'));
  PERFORM pg_temp.ok('10 booking team cannot approve going over the limit', e IS NOT NULL, e);
END $$;

SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE res jsonb; a record;
BEGIN
  res := public.hotel_booking_credit_approve(current_setting('t.cc')::uuid, 'عميل قديم');
  PERFORM pg_temp.ok('11 finance approves → C goes to the hotel', (res->>'auto_sent')::boolean AND pg_temp.stage(current_setting('t.cc')) = 'hotel_confirmation');
  PERFORM public.customer_deposit(gen_random_uuid(), current_setting('t.c')::uuid, 1500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'محمد');
  SELECT * INTO a FROM public.customer_accounts('', current_setting('t.c')::uuid);
  PERFORM pg_temp.ok('12 cash top-up 1500 is applied at once to the oldest booking (A paid 3500); used 500+1000+1000',
    (public.hotel_booking_detail(current_setting('t.a')::uuid)->>'paid')::numeric = 3500 AND a.used = 2500 AND a.headroom = 500 AND a.balance = 0,
    a.used || '/' || a.headroom || '/' || a.balance);
END $$;

-- ---------------- netting: the credit customer is also the supplier of «CR Partner Hotel»
SELECT set_config('request.jwt.claim.sub','c1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb; e text;
BEGIN
  res := pg_temp.book('t.x2', 't.c2', 6, 1, 1);   -- a cash customer's booking: we owe «CR شركة» 700 as supplier
  PERFORM set_config('t.d', res->>'id', true);
  e := pg_temp.err(format('SELECT public.party_netting(gen_random_uuid(), %L, %L, 100, %L)', current_setting('t.c'), 'EGP', 'x'));
  PERFORM pg_temp.ok('13 booking team cannot do netting', e IS NOT NULL, e);
END $$;

SELECT set_config('request.jwt.claim.sub','c2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE e text; a record; net numeric;
BEGIN
  PERFORM pg_temp.ok('14 finance sees 700 owed to the customer as supplier',
    (SELECT supplier_owed FROM public.customer_accounts('', current_setting('t.c')::uuid)) = 700);
  e := pg_temp.err(format('SELECT public.party_netting(gen_random_uuid(), %L, %L, 800, %L)', current_setting('t.c'), 'EGP', 'مقاصة'));
  PERFORM pg_temp.ok('15 netting more than we owe is refused', e LIKE '%أكبر من المستحق%', e);
  PERFORM public.party_netting(gen_random_uuid(), current_setting('t.c')::uuid, 'EGP', 700, 'مقاصة فندق الشريك');
  SELECT * INTO a FROM public.customer_accounts('', current_setting('t.c')::uuid);
  SELECT sum(m.direction * m.amount) INTO net FROM public.fin_cash_movements m JOIN public.cash_accounts c ON c.id = m.cash_account_id WHERE c.code = 'NET-EGP';
  PERFORM pg_temp.ok('16 netting 700: supplier dues paid, customer debt down to 1800, netting account stays 0',
    a.supplier_owed = 0 AND a.used = 1800 AND net = 0, a.supplier_owed || '/' || a.used || '/' || net);
  PERFORM pg_temp.ok('17 netting account is not offered for payments',
    NOT EXISTS (SELECT 1 FROM public.hotel_booking_accounts() x WHERE x.name LIKE 'حساب المقاصة%'));
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
