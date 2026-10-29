-- Deposit requests fill themselves: saved payout account as payee, reason written from the booking. ROLLBACK-ONLY.
-- Booking P: 1 DBL × 2 nights at SP Palm, arrival today+10, cost 1400; the hotel has one saved CIB account.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','sp.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','sp.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','sp.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','finance'),
 ('f4444444-4444-4444-8444-444444444444','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'SP عميل', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'SP Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'SP Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TSP-1', 'CRSP-1' FROM public.parties p WHERE p.name='SP Hotel Own';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SP Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SP Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('SPCB','SP خزينة','cashbox','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  SELECT id, supplier_party_id INTO h FROM public.accommodations WHERE name = 'SP Palm';
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='SP Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='SP عميل'),true);
SELECT set_config('t.sup',(SELECT id::text FROM public.parties WHERE name='SP Hotel Own'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='SPCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'f1111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'f2222222-2222-4222-8222-222222222222' ELSE 'f4444444-4444-4444-8444-444444444444' END, true) $$;
CREATE FUNCTION pg_temp.events(_e text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM public.reservation_events WHERE reservation_id = current_setting('t.p')::uuid AND event = _e $$;
INSERT INTO public.party_payout_accounts(party_id, kind, label, holder_name, bank_name, branch, account_number, currency, is_default)
  SELECT id, 'bank', 'الحساب الرئيسي', 'SP Palm Hotels Co.', 'CIB', 'الغردقة', '100023334567', 'EGP', true FROM public.parties WHERE name = 'SP Hotel Own';
CREATE FUNCTION pg_temp.drop_accounts() RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.party_payout_accounts SET is_active = false, is_default = false WHERE party_id = current_setting('t.sup')::uuid $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; t date := ops_private.hb_today(); pv jsonb;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 10, t + 12, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('ضيف'))),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.p', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'أحمد');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  pv := public.transfer_request_deposit_preview((res->>'id')::uuid, 700);
  PERFORM pg_temp.ok('01 preview: the reason names the booking, hotel, rooms, arrival, customer, amount and due date',
    pv->>'reason' LIKE 'جدية حجز ' || (SELECT ref FROM public.reservations WHERE id = (res->>'id')::uuid) || ' — SP Palm%'
    AND pv->>'reason' LIKE '%1 دبل%' AND pv->>'reason' LIKE '%وصول ' || ops_private.ar_date(t + 10) || ' (2 ليالي)%' AND pv->>'reason' LIKE '%العميل SP عميل%'
    AND pv->>'reason' LIKE '%المطلوب 700.00 من 1400.00 EGP%' AND pv->>'reason' LIKE '%آخر ميعاد للدفع ' || ops_private.ar_date(t + 7), pv->>'reason');
  PERFORM pg_temp.ok('02 the booking team sees the saved account masked',
    pv->'account'->>'holder' = 'SP Palm Hotels Co.' AND pv->'account'->>'number' = '••••4567' AND pv->'account'->>'bank' = 'CIB (الغردقة)', (pv->'account')::text);

  res := public.transfer_request_create('supplier_deposit', 700, '', 'bank', _reservation => current_setting('t.p')::uuid);
  PERFORM set_config('t.q1', res->>'id', true);
  PERFORM pg_temp.ok('03 empty reason + empty payee: request filled from the booking and the saved account',
    (res->>'payout_saved')::boolean
    AND EXISTS (SELECT 1 FROM public.transfer_requests_list('mine', '') l WHERE l.id = (res->>'id')::uuid
                AND l.payee_name = 'SP Palm Hotels Co.' AND l.payee_bank = 'CIB (الغردقة)' AND l.payee_account = '100023334567'
                AND l.description LIKE 'جدية حجز %' AND l.description LIKE '%المطلوب 700.00%'), res::text);
  res := public.transfer_request_create('supplier_deposit', 100, 'الفندق طالب مقدم', 'bank', _reservation => current_setting('t.p')::uuid);
  PERFORM pg_temp.ok('04 a note the employee writes is kept under the automatic reason',
    EXISTS (SELECT 1 FROM public.transfer_requests_list('mine', '') l WHERE l.id = (res->>'id')::uuid
            AND l.description LIKE 'جدية حجز %' || E'\n' || 'الفندق طالب مقدم'));
  res := public.transfer_request_create('supplier_deposit', 50, '', 'bank', _reservation => current_setting('t.p')::uuid,
           _payee_name => 'حساب تاني', _payee_bank => 'NBE', _payee_account => '999');
  PERFORM pg_temp.ok('05 a payee typed by hand wins over the saved account',
    NOT (res->>'payout_saved')::boolean
    AND EXISTS (SELECT 1 FROM public.transfer_requests_list('mine', '') l WHERE l.id = (res->>'id')::uuid AND l.payee_account = '999'));
END $$;

SELECT pg_temp.as_('fin');
DO $$ DECLARE pv jsonb; e text;
BEGIN
  pv := public.transfer_request_deposit_preview(current_setting('t.p')::uuid, 700);
  PERFORM pg_temp.ok('06 finance sees the full account number', pv->'account'->>'number' = '100023334567', pv->'account'->>'number');
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 100, %L, %L, _category => %L, _payee_name => %L)', 'other', '', 'bank', 'purchase', 'x'));
  PERFORM pg_temp.ok('07 other purposes still need a written reason', e LIKE '%تفاصيل الطلب%', e);
  PERFORM pg_temp.drop_accounts();
END $$;

SELECT pg_temp.as_('sales');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.transfer_request_create(%L, 50, %L, %L, _reservation => %L)', 'supplier_deposit', '', 'bank', current_setting('t.p')));
  PERFORM pg_temp.ok('08 no saved account and nothing typed: asks for the account', e LIKE '%مفيش حساب تحويل محفوظ%', e);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
