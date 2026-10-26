-- The exact table/RPC calls the hotel screens make (supabase-js → PostgREST), run as real roles. ROLLBACK-ONLY.
-- Season editor: insert season, upsert room prices (ON CONFLICT rate_id,room_type_id), delete removed rooms;
-- special days: upsert ON CONFLICT (rate_id,room_type_id,rate_date) + delete; hotel form: weekend_days;
-- reference data: governorate + destination link; calendar, allotment and search RPCs.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','u.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f3333333-3333-4333-8333-333333333333','authenticated','authenticated','u.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','u.gm@test.invalid','{"full_name":"GM"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5555555-5555-4555-8555-555555555555','authenticated','authenticated','u.admin@test.invalid','{"full_name":"Admin"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f3333333-3333-4333-8333-333333333333','purchasing'), ('f4444444-4444-4444-8444-444444444444','general_manager'),
 ('f5555555-5555-4555-8555-555555555555','system_administrator');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'U Hotel Acc', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars)
  SELECT '', 'U Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='شرم الشيخ'), 5 FROM public.parties p WHERE p.name='U Hotel Acc';
INSERT INTO public.accommodation_room_types(accommodation_id, room_type_id)
  SELECT a.id, t.id FROM public.accommodations a, public.room_types t WHERE a.name='U Palm' AND t.code IN ('DBL','TBL','SGL');
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='U Palm'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.sgl',(SELECT id::text FROM public.room_types WHERE code='SGL'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
SET LOCAL ROLE authenticated;

-- contracting: season editor
SELECT set_config('request.jwt.claim.sub','f3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE s uuid; n int; ok boolean := false;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,child_price,child_weekend_price,status,notes)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-12-01','2026-12-31','HB',400,NULL,'active','') RETURNING id INTO s;
  PERFORM set_config('t.s', s::text, true);
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,3000,3600),(s,current_setting('t.tbl')::uuid,4200,NULL),(s,current_setting('t.sgl')::uuid,2250,NULL)
  ON CONFLICT (rate_id,room_type_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price;
  -- edit: DBL weekday changes, SGL removed from the grid
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,3100,3600),(s,current_setting('t.tbl')::uuid,4200,NULL)
  ON CONFLICT (rate_id,room_type_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price;
  DELETE FROM public.stay_rate_rooms WHERE rate_id = s AND room_type_id NOT IN (current_setting('t.dbl')::uuid, current_setting('t.tbl')::uuid);
  SELECT count(*) INTO n FROM public.stay_rate_rooms WHERE rate_id = s;
  PERFORM pg_temp.ok('01 season editor: upsert room prices + remove a room type', n = 2
    AND (SELECT weekday_price FROM public.stay_rate_rooms WHERE rate_id = s AND room_type_id = current_setting('t.dbl')::uuid) = 3100, n::text);
  -- special days: New Year's Eve for all room types, then upsert the same day again, then delete one
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price,note) VALUES
    (s,current_setting('t.dbl')::uuid,'2026-12-31',6000,'رأس السنة'),(s,current_setting('t.tbl')::uuid,'2026-12-31',8000,'رأس السنة')
  ON CONFLICT (rate_id,room_type_id,rate_date) DO UPDATE SET price = excluded.price, note = excluded.note;
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price,note) VALUES (s,current_setting('t.dbl')::uuid,'2026-12-31',6500,'رأس السنة')
  ON CONFLICT (rate_id,room_type_id,rate_date) DO UPDATE SET price = excluded.price, note = excluded.note;
  DELETE FROM public.stay_rate_dates WHERE rate_id = s AND room_type_id = current_setting('t.tbl')::uuid;
  PERFORM pg_temp.ok('02 special days: upsert + delete', (SELECT count(*) FROM public.stay_rate_dates WHERE rate_id = s) = 1
    AND (SELECT price FROM public.stay_rate_dates WHERE rate_id = s) = 6500);
  -- allotment from the calendar dialog: 5 DBL every night, stop sale on Dec 31
  PERFORM public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-12-01', '2026-12-31', 5, NULL, NULL, 'عقد');
  PERFORM public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-12-31', '2026-12-31', NULL, true, NULL, '');
  PERFORM pg_temp.ok('03 allotment set for the month', (SELECT count(*) FROM public.room_allotments WHERE accommodation_id = current_setting('t.x')::uuid) = 31);
END $$;

-- sales: calendar + search + quote see the same nightly prices
SELECT set_config('request.jwt.claim.sub','f1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE c record; s record; n int; ok boolean := false;
BEGIN
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-03';
  PERFORM pg_temp.ok('04 calendar Thu Dec 3 = weekend price 3600, 5 available, no cost for sales',
    c.sell_price = 3600 AND c.weekend AND c.available = 5 AND c.cost_price IS NULL, c.sell_price::text);
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-31';
  PERFORM pg_temp.ok('05 calendar Dec 31 = special 6500 and stop sale', c.sell_price = 6500 AND c.sell_special AND c.stop_sale);
  SELECT * INTO s FROM public.search_hotel_offers('2026-12-01','2026-12-04', (SELECT governorate_id FROM public.destinations WHERE name='شرم الشيخ'), NULL, 'U Palm', NULL, 'HB', 'EGP')
   WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('06 search by governorate: DBL Tue+Wed+Thu = 3100+3100+3600 = 9800',
    s.total = 9800 AND s.avg_per_night = 3266.67 AND s.tracked AND s.available = 5, s.total::text || ' / ' || s.avg_per_night::text);
  SELECT count(*) INTO n FROM public.search_hotel_offers('2026-12-30','2027-01-01', NULL, NULL, 'U Palm', NULL, 'HB', 'EGP', NULL, 1, NULL, true);
  PERFORM pg_temp.ok('07 "only available" hides the stopped DBL night (TBL untracked stays)', n = 1, n::text);
  BEGIN PERFORM public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-12-01', '2026-12-01', 9);
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('08 sales cannot change allotment', ok);
  ok := false;
  BEGIN UPDATE public.stay_rate_rooms SET weekday_price = 1 WHERE rate_id = current_setting('t.s')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT; ok := n = 0;
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('09 sales cannot edit season prices', ok);
END $$;

-- contracting (hotels.manage): hotel form weekend days
SELECT set_config('request.jwt.claim.sub','f3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE c record; n int;
BEGIN
  UPDATE public.accommodations SET weekend_days = '{5,6}' WHERE id = current_setting('t.x')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-03';
  PERFORM pg_temp.ok('10 weekend days changed to Fri+Sat → Thu is weekday again', n = 1 AND c.sell_price = 3100 AND NOT c.weekend, n::text);
END $$;

-- system administrator (settings.edit): reference data governorate + linked city
SELECT set_config('request.jwt.claim.sub','f5555555-5555-4555-8555-555555555555',true);
DO $$ DECLARE g uuid;
BEGIN
  INSERT INTO public.governorates(name, sort_order, is_active) VALUES ('محافظة تجربة', 900, true) RETURNING id INTO g;
  INSERT INTO public.destinations(name, governorate_id, sort_order, is_active) VALUES ('مدينة تجربة', g, 900, true);
  PERFORM pg_temp.ok('11 governorate + linked city created from reference data',
    EXISTS (SELECT 1 FROM public.destinations WHERE name = 'مدينة تجربة' AND governorate_id = g));
END $$;

RESET ROLE;
DO $$ BEGIN RAISE NOTICE '%', current_setting('t.r'); END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
