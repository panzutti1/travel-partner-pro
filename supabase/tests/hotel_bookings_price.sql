-- Hotel bookings: price agreed with the customer. ROLLBACK-ONLY.
-- Sell DBL 1000 (min 900), TBL 1500 (min 1300); cost 700 / 1000. 2 DBL + 1 TBL × 2 nights: list 7000, min 6200.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','b1111111-1111-4111-8111-111111111111','authenticated','authenticated','hb.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('b1111111-1111-4111-8111-111111111111','sales');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'HB Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'HB عميل', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'HB Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'THB-1', 'CRHB-1' FROM public.parties p WHERE p.name='HB Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'HB Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'HB Palm';
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='HB Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='HB Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 700 ELSE 1000 END FROM public.room_types WHERE code IN ('DBL','TBL');
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,min_weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 1000 ELSE 1500 END, CASE code WHEN 'DBL' THEN 900 ELSE 1300 END FROM public.room_types WHERE code IN ('DBL','TBL');
END $$;
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE t date := ops_private.hb_today(); h uuid := (SELECT id FROM public.accommodations WHERE name='HB Palm');
  c uuid := (SELECT id FROM public.parties WHERE name='HB عميل');
  rooms jsonb := jsonb_build_array(jsonb_build_object('room_type_id',(SELECT id FROM public.room_types WHERE code='DBL'),'qty',2),
                                   jsonb_build_object('room_type_id',(SELECT id FROM public.room_types WHERE code='TBL'),'qty',1));
  e text; res jsonb; d numeric;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_create(%L,%L,%L,%L,%L,%L,%L)', h, t+3, t+5, 'BB','EGP', rooms, c));
  PERFORM pg_temp.ok('B1 old entry point closed', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.hotel_booking_book(%L,%L,%L,%L,%L,%L,%L,NULL,%L,6000)', h, t+3, t+5, 'BB','EGP', rooms, c, ''));
  PERFORM pg_temp.ok('B2 below the minimum (6200) refused, nothing created', e LIKE '%الحد الأدنى%6200%'
    AND NOT EXISTS (SELECT 1 FROM public.hotel_bookings), e);
  res := public.hotel_booking_book(h, t+3, t+5, 'BB','EGP', rooms, c, NULL, '', 6500);
  SELECT due INTO d FROM public.hotel_booking_board('') WHERE reservation_id = (res->>'id')::uuid;
  PERFORM pg_temp.ok('B3 agreed 6500 (list 7000, min 6200) → due 6500', d = 6500, d::text);
  PERFORM public.hotel_booking_set_rooms((res->>'id')::uuid, jsonb_build_array(
    jsonb_build_object('room_type_id',(SELECT id FROM public.room_types WHERE code='DBL'),'qty',3)), '');
  SELECT due INTO d FROM public.hotel_booking_board('') WHERE reservation_id = (res->>'id')::uuid;
  PERFORM pg_temp.ok('B4 +1 DBL at the agreed per-room price: 3714.29/2×3 + 2785.71 = 8357.15', d = 8357.15, d::text);
  res := public.hotel_booking_book(h, t+3, t+5, 'BB','EGP', rooms, c, NULL, '', 7500);
  SELECT due INTO d FROM public.hotel_booking_board('') WHERE reservation_id = (res->>'id')::uuid;
  PERFORM pg_temp.ok('B5 above the list price allowed (7500)', d = 7500, d::text);
  res := public.hotel_booking_book(h, t+3, t+5, 'BB','EGP', rooms, c, NULL, '', NULL);
  SELECT due INTO d FROM public.hotel_booking_board('') WHERE reservation_id = (res->>'id')::uuid;
  PERFORM pg_temp.ok('B6 no price typed → list price 7000', d = 7000, d::text);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
