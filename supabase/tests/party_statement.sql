-- Detailed statement of account (party_statement_detail). ROLLBACK-ONLY.
-- Booking P: 1 DBL × 2 nights at SP Palm (sell 2000, cost 1400), receiver «سارة»; 500 paid cash.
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
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; t date := ops_private.hb_today(); e text;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 10, t + 12, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('سارة'))),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.p', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'أحمد');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  e := pg_temp.err(format('SELECT public.party_statement_detail(%L, %L, %L)', current_setting('t.c'), 'customer', 'EGP'));
  PERFORM pg_temp.ok('01 the booking team cannot open statements', e LIKE '%كشوف الحساب%', e);
END $$;
SELECT pg_temp.as_('fin');
DO $$ DECLARE d jsonb; b jsonb; m jsonb; t date := ops_private.hb_today();
BEGIN
  d := public.party_statement_detail(current_setting('t.c')::uuid, 'customer', 'EGP');
  b := d->'bookings'->0; m := d->'moves'->0;
  PERFORM pg_temp.ok('02 customer: the booking with hotel, dates, nights, meal, room and receiver',
    jsonb_array_length(d->'bookings') = 1 AND (b->>'amount')::numeric = 2000 AND (b->>'paid')::numeric = 500
    AND b->'lines'->0->>'title' = 'SP Palm' AND b->'lines'->0->>'check_in' = (t + 10)::text AND b->'lines'->0->>'check_out' = (t + 12)::text
    AND (b->'lines'->0->>'nights')::int = 2 AND b->'lines'->0->>'meal_plan' = 'BB'
    AND b->'lines'->0->'rooms'->0->>'type' = 'دبل' AND b->'lines'->0->'rooms'->0->'names'->>0 = 'سارة', b::text);
  PERFORM pg_temp.ok('03 customer: the 500 cash receipt, in, with the cashbox and the booking it paid',
    jsonb_array_length(d->'moves') = 1 AND m->>'direction' = 'in' AND (m->>'amount')::numeric = 500 AND m->>'account' = 'SP خزينة'
    AND m->'bookings'->0->>'ref' = b->>'ref' AND d->'party'->>'name' = 'SP عميل', m::text);
  d := public.party_statement_detail(current_setting('t.c')::uuid, 'customer', 'EGP', t + 20, NULL);
  PERFORM pg_temp.ok('04 period filter: nothing after the arrival', jsonb_array_length(d->'bookings') = 0);
  d := public.party_statement_detail(current_setting('t.sup')::uuid, 'supplier', 'EGP');
  PERFORM pg_temp.ok('05 supplier: the same booking at cost 1400 with the customer name, nothing paid yet',
    jsonb_array_length(d->'bookings') = 1 AND (d->'bookings'->0->>'amount')::numeric = 1400 AND (d->'bookings'->0->>'paid')::numeric = 0
    AND d->'bookings'->0->>'customer' = 'SP عميل' AND jsonb_array_length(d->'moves') = 0 AND (d->'party'->>'payment_days')::int = 3, d::text);
END $$;
SELECT pg_temp.as_('buy');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.party_statement_detail(%L, %L, %L)', current_setting('t.sup'), 'supplier', 'EGP'));
  PERFORM pg_temp.ok('06 contracting without statements rights cannot open it', e IS NOT NULL, e);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
