-- Transfer verification: managers may review their own transfers; finance staff may not. ROLLBACK-ONLY.
-- Uses the real admin+GM account (moazwael1997@gmail.com) inside the rolled-back transaction.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','b2222222-2222-4222-8222-222222222222','authenticated','authenticated','tc.fin@test.invalid','{"full_name":"Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('b2222222-2222-4222-8222-222222222222','finance');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'TC Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'TC عميل', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'TC Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TTC-1', 'CRTC-1' FROM public.parties p WHERE p.name='TC Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TC Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TC Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('TCBK','TC بنك','bank','EGP');
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='TC Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='TC Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.r','',true);
SELECT set_config('t.moaz',(SELECT id::text FROM public.profiles WHERE email='moazwael1997@gmail.com'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='TC Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='TC عميل'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='TCBK'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.moaz'), true);
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; r record;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 3, t + 4, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1)), current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.b', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-GM', '');
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 200, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-GM2', '');
  SELECT * INTO r FROM public.transfer_checks('pending', 'TR-GM') x WHERE x.transfer_ref = 'TR-GM';
  PERFORM pg_temp.ok('M1 manager sees own transfer as reviewable', r.own = false);
  PERFORM public.transfer_verify(r.document_id, true, '');
  PERFORM pg_temp.ok('M2 manager confirms a transfer they recorded', EXISTS (SELECT 1 FROM public.transfer_checks('confirmed','TR-GM') x WHERE x.transfer_ref = 'TR-GM'));
  PERFORM pg_temp.ok('M3 every pending transfer (incl. the real moaz one) is reviewable by you', NOT EXISTS (SELECT 1 FROM public.transfer_checks('pending','') x WHERE x.own));
END $$;
SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE e text; d uuid;
BEGIN
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.b')::uuid, 100, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-F', '');
  SELECT x.document_id INTO d FROM public.transfer_checks('pending','TR-F') x WHERE x.transfer_ref = 'TR-F';
  e := pg_temp.err(format('SELECT public.transfer_verify(%L, true)', d));
  PERFORM pg_temp.ok('M4 a regular finance employee still cannot review their own transfer', e LIKE '%سجلته بنفسك%', e);
  PERFORM public.transfer_verify((SELECT x.document_id FROM public.transfer_checks('pending','TR-GM2') x WHERE x.transfer_ref = 'TR-GM2'), false, 'مش موجود');
  PERFORM pg_temp.ok('M5 finance can review the manager''s transfer', EXISTS (SELECT 1 FROM public.transfer_checks('rejected','TR-GM2') x WHERE x.transfer_ref = 'TR-GM2'));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
