-- The exact table/RPC calls the hotel screens make (supabase-js → PostgREST), run as real roles. ROLLBACK-ONLY.
-- Hotel page (contracting): cost season, upsert room prices, remove a room type, special days, allotment.
-- Sell pricing (finance): sell season linked to the cost season, with minimum prices (rooms, child, special day).
-- Sales: calendar / search / quote see the sell price; selling between minimum and sell is free, below needs GM.
-- Plus weekend-day change on the hotel and governorate + city in reference data.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','u.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','u.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f3333333-3333-4333-8333-333333333333','authenticated','authenticated','u.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','u.gm@test.invalid','{"full_name":"GM"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5555555-5555-4555-8555-555555555555','authenticated','authenticated','u.admin@test.invalid','{"full_name":"Admin"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','finance'),
 ('f3333333-3333-4333-8333-333333333333','purchasing'), ('f4444444-4444-4444-8444-444444444444','general_manager'),
 ('f5555555-5555-4555-8555-555555555555','system_administrator');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'U عميل', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'U Hotel Acc', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'U Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='شرم الشيخ'), 5, 'TU-901', 'CRU-901' FROM public.parties p WHERE p.name='U Hotel Acc';
INSERT INTO public.accommodation_room_types(accommodation_id, room_type_id)
  SELECT a.id, t.id FROM public.accommodations a, public.room_types t WHERE a.name='U Palm' AND t.code IN ('DBL','TBL','SGL');
-- hotel documents fixture (required before cost prices since 2026-10-27)
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('U Palm');
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/test.pdf', 'test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('U Palm');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='U عميل'),true);
SELECT set_config('t.h',(SELECT id::text FROM public.parties WHERE name='U Hotel Acc'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='U Palm'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.sgl',(SELECT id::text FROM public.room_types WHERE code='SGL'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.dbl(_qty int, _unit numeric) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_array(jsonb_strip_nulls(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', _qty, 'sell_unit', _unit))) $$;
SET LOCAL ROLE authenticated;

-- ---------------- contracting: hotel page → cost season (Dec, HB): DBL 3000/3500, TBL 4000, SGL then removed
SELECT set_config('request.jwt.claim.sub','f3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE s uuid; n int; ok boolean := false;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan,child_price,status,notes)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-12-01','2026-12-31','HB',300,'active','') RETURNING id INTO s;
  PERFORM set_config('t.cs', s::text, true);
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,2900,3500),(s,current_setting('t.tbl')::uuid,4000,NULL),(s,current_setting('t.sgl')::uuid,2250,NULL)
  ON CONFLICT (rate_id,room_type_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,3000,3500),(s,current_setting('t.tbl')::uuid,4000,NULL)
  ON CONFLICT (rate_id,room_type_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price;
  DELETE FROM public.stay_rate_rooms WHERE rate_id = s AND room_type_id NOT IN (current_setting('t.dbl')::uuid, current_setting('t.tbl')::uuid);
  SELECT count(*) INTO n FROM public.stay_rate_rooms WHERE rate_id = s;
  PERFORM pg_temp.ok('01 hotel page: cost season, upsert room prices, remove a room type', n = 2
    AND (SELECT weekday_price FROM public.stay_rate_rooms WHERE rate_id = s AND room_type_id = current_setting('t.dbl')::uuid) = 3000, n::text);
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price,note) VALUES (s,current_setting('t.dbl')::uuid,'2026-12-31',6000,'رأس السنة')
  ON CONFLICT (rate_id,room_type_id,rate_date) DO UPDATE SET price = excluded.price, note = excluded.note;
  PERFORM pg_temp.ok('02 cost special day saved', (SELECT count(*) FROM public.stay_rate_dates WHERE rate_id = s) = 1);
  BEGIN
    INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan) VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-12-01','2026-12-31','HB');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('03 contracting cannot create sell prices', ok);
  PERFORM public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-12-01', '2026-12-31', 5, NULL, NULL, 'عقد');
  PERFORM public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-12-31', '2026-12-31', NULL, true, NULL, '');
  PERFORM pg_temp.ok('04 allotment set for the month', (SELECT count(*) FROM public.room_allotments WHERE accommodation_id = current_setting('t.x')::uuid) = 31);
END $$;

-- ---------------- finance: sell pricing for that cost season, with minimums
-- DBL sell 3600 / 4200 (min 3300 / 3900); TBL 4800 (min 4500); child 500 (min 400); Dec 31 DBL 7000 (min 6500).
SELECT set_config('request.jwt.claim.sub','f2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE s uuid; ok boolean := false; costs int;
BEGIN
  SELECT count(*) INTO costs FROM public.stay_rate_rooms rr JOIN public.stay_rates r ON r.id = rr.rate_id WHERE r.id = current_setting('t.cs')::uuid;
  PERFORM pg_temp.ok('05 finance sees the cost prices it prices from', costs = 2, costs::text);
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,child_price,child_min_price,cost_rate_id,status,notes)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-12-01','2026-12-31','HB',500,400,current_setting('t.cs')::uuid,'active','') RETURNING id INTO s;
  PERFORM set_config('t.ss', s::text, true);
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price,min_weekday_price,min_weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,3600,4200,3300,3900),(s,current_setting('t.tbl')::uuid,4800,NULL,4500,NULL)
  ON CONFLICT (rate_id,room_type_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price,
    min_weekday_price = excluded.min_weekday_price, min_weekend_price = excluded.min_weekend_price;
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price,min_price,note) VALUES (s,current_setting('t.dbl')::uuid,'2026-12-31',7000,6500,'رأس السنة');
  PERFORM pg_temp.ok('06 finance saves sell + minimum linked to the cost season', (SELECT cost_rate_id FROM public.stay_rates WHERE id = s) = current_setting('t.cs')::uuid
    AND (SELECT count(*) FROM public.stay_rate_rooms WHERE rate_id = s AND min_weekday_price IS NOT NULL) = 2);
  BEGIN UPDATE public.stay_rate_rooms SET min_weekday_price = 9999 WHERE rate_id = s AND room_type_id = current_setting('t.dbl')::uuid;
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('07 minimum above the sell price rejected', ok);
  ok := false;
  BEGIN
    INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2027-01-01','2027-01-31','HB');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('08 finance cannot create cost prices (contracting does)', ok);
END $$;

-- ---------------- sales: calendar, search, quote and the minimum rule
SELECT set_config('request.jwt.claim.sub','f1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE c record; s record; q jsonb; n int; ok boolean := false; res jsonb; e text;
BEGIN
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-03';
  PERFORM pg_temp.ok('09 calendar Thu Dec 3 = weekend sell 4200, 5 available, no cost for sales',
    c.sell_price = 4200 AND c.weekend AND c.available = 5 AND c.cost_price IS NULL, c.sell_price::text);
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-31';
  PERFORM pg_temp.ok('10 calendar Dec 31 = special 7000 and stop sale', c.sell_price = 7000 AND c.sell_special AND c.stop_sale);
  SELECT * INTO s FROM public.search_hotel_offers('2026-12-01','2026-12-04', (SELECT governorate_id FROM public.destinations WHERE name='شرم الشيخ'), NULL, 'U Palm', NULL, 'HB', 'EGP')
   WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('11 search by governorate: DBL Tue+Wed+Thu = 3600+3600+4200 = 11400', s.total = 11400 AND s.avg_per_night = 3800 AND s.available = 5, s.total::text);
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-12-01','2026-12-04','HB','EGP');
  PERFORM pg_temp.ok('12 quote carries the minimum: DBL 3300+3300+3900 = 10500 (avg 3500), TBL 13500',
    (q->'sell'->'DBL'->>'min_total')::numeric = 10500 AND (q->'sell'->'DBL'->>'min_avg')::numeric = 3500
    AND (q->'sell'->'TBL'->>'min_total')::numeric = 13500, q->'sell'->'DBL'->>'min_total');

  res := public.reservation_create(current_setting('t.c')::uuid,'agency','U guest',2); PERFORM set_config('t.r1', res->>'id', true);
  PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-12-01','2026-12-04','HB','EGP', pg_temp.dbl(1, 3600));
  SELECT rm.sell_total, rm.min_total INTO s FROM public.reservation_stay_rooms rm JOIN public.reservation_stays st ON st.id = rm.stay_id WHERE st.reservation_id = (res->>'id')::uuid;
  PERFORM pg_temp.ok('13 sales sells 3600/night (between min and sell) without approval or reason; minimum frozen',
    s.sell_total = 10800 AND s.min_total = 10500, s.sell_total || ' / ' || s.min_total);
  BEGIN
    PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-12-05','2026-12-06','HB','EGP', pg_temp.dbl(1, 3000), 0, NULL, 0, 0, '', 'عرض خاص');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('14 below the minimum (3000 < 3300) needs GM approval', ok, e);
  ok := false;
  PERFORM public.reservation_amend_sell('stay', (SELECT id FROM public.reservation_stays WHERE reservation_id = (res->>'id')::uuid), jsonb_build_object('rooms', jsonb_build_object('DBL', 3500)), 'خصم للعميل');
  BEGIN
    PERFORM public.reservation_amend_sell('stay', (SELECT id FROM public.reservation_stays WHERE reservation_id = (res->>'id')::uuid), jsonb_build_object('rooms', jsonb_build_object('DBL', 3000)), 'خصم أكبر');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('15 amend: down to the minimum allowed (3500×3 = 10500), below it needs GM', ok
    AND (SELECT rm.sell_total FROM public.reservation_stay_rooms rm JOIN public.reservation_stays st ON st.id = rm.stay_id WHERE st.reservation_id = (res->>'id')::uuid) = 10500);
  ok := false;
  BEGIN UPDATE public.stay_rate_rooms SET weekday_price = 1 WHERE rate_id = current_setting('t.ss')::uuid;
    GET DIAGNOSTICS n = ROW_COUNT; ok := n = 0;
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('16 sales cannot edit prices', ok);
END $$;

-- ---------------- GM: below the minimum with a reason
SELECT set_config('request.jwt.claim.sub','f4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE sid uuid;
BEGIN
  sid := public.reservation_add_stay(current_setting('t.r1')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-12-05','2026-12-06','HB','EGP', pg_temp.dbl(1, 3200), 0, NULL, 0, 0, '', 'موافقة المدير: عميل دائم');
  PERFORM pg_temp.ok('17 GM sells below the minimum with a written reason', (SELECT sell_total FROM public.reservation_stay_rooms WHERE stay_id = sid) = 3200);
END $$;

-- ---------------- contracting (hotels.manage): hotel weekend days
SELECT set_config('request.jwt.claim.sub','f3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE c record; n int;
BEGIN
  UPDATE public.accommodations SET weekend_days = '{5,6}' WHERE id = current_setting('t.x')::uuid;
  GET DIAGNOSTICS n = ROW_COUNT;
  SELECT * INTO c FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-12-01', '2026-12-31', 'HB', 'EGP') WHERE room_code = 'DBL' AND night = '2026-12-03';
  PERFORM pg_temp.ok('18 weekend days changed to Fri+Sat → Thu is weekday again', n = 1 AND c.sell_price = 3600 AND NOT c.weekend, n::text);
END $$;

-- ---------------- system administrator (settings.edit): reference data governorate + linked city
SELECT set_config('request.jwt.claim.sub','f5555555-5555-4555-8555-555555555555',true);
DO $$ DECLARE g uuid;
BEGIN
  INSERT INTO public.governorates(name, sort_order, is_active) VALUES ('محافظة تجربة', 900, true) RETURNING id INTO g;
  INSERT INTO public.destinations(name, governorate_id, sort_order, is_active) VALUES ('مدينة تجربة', g, 900, true);
  PERFORM pg_temp.ok('19 governorate + linked city created from reference data',
    EXISTS (SELECT 1 FROM public.destinations WHERE name = 'مدينة تجربة' AND governorate_id = g));
END $$;

RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
