-- Hotel rate calendar & allotment acceptance. ROLLBACK-ONLY.
-- Hotel weekend = Thu+Fri nights (default). 2026-08-12 Wed, 13 Thu, 14 Fri, 15 Sat, 16 Sun.
-- Sell Aug (BB/EGP): DBL 2000 / weekend 2500, TBL 2800 / 3300, child 500 / 600; Aug 15 DBL special 3000.
-- Cost Aug: DBL 1500 / 1900, TBL 2100 / 2500, child 300.  Sell Sep: DBL 1800 / 2200.  Cost Sep: DBL 1400 / 1700.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','h.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e3333333-3333-4333-8333-333333333333','authenticated','authenticated','h.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e4444444-4444-4444-8444-444444444444','authenticated','authenticated','h.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e1111111-1111-4111-8111-111111111111','sales'), ('e3333333-3333-4333-8333-333333333333','purchasing'), ('e4444444-4444-4444-8444-444444444444','general_manager');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'H عميل', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'H Sea View Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'H Sea View', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TH-901', 'CRH-901' FROM public.parties p WHERE p.name='H Sea View Hotel';
INSERT INTO public.accommodations(code,name,contract_mode,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'H No Rates', 'on_request', (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TH-902', 'CRH-902';
-- hotel documents fixture (required before cost prices since 2026-10-27)
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('H Sea View');
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/test.pdf', 'test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('H Sea View');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='H عميل'),true);
SELECT set_config('t.h',(SELECT id::text FROM public.parties WHERE name='H Sea View Hotel'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='H Sea View'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.gov',(SELECT id::text FROM public.governorates WHERE name='البحر الأحمر'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.rooms(_dbl int, _tbl int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(x) FROM (SELECT jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', _dbl) x WHERE _dbl > 0
                            UNION ALL SELECT jsonb_build_object('room_type_id', current_setting('t.tbl'), 'qty', _tbl) WHERE _tbl > 0) q $$;
SET LOCAL ROLE authenticated;

-- ---------------- contracting enters COST seasons on the hotel page (table API, RLS)
SELECT set_config('request.jwt.claim.sub','e3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE s uuid; ok boolean := false;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan,child_price)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-01','2026-08-31','BB',300) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,1500,1900),(s,current_setting('t.tbl')::uuid,2100,2500);
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-09-01','2026-09-30','BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES (s,current_setting('t.dbl')::uuid,1400,1700);
  BEGIN
    INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
    VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-20','2026-09-05','BB');
  EXCEPTION WHEN exclusion_violation THEN ok := true; END;
  PERFORM pg_temp.ok('01 overlapping season for the same scope rejected', ok);
  ok := false;
  BEGIN INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price) VALUES (s,current_setting('t.dbl')::uuid,'2026-10-05',999);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM pg_temp.ok('02 special-date price outside its season rejected', ok);
END $$;

-- ---------------- sell prices: finance / GM (sell_prices.manage)
SELECT set_config('request.jwt.claim.sub','e4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE s uuid;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,child_price,child_weekend_price)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-08-01','2026-08-31','BB',500,600) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES
    (s,current_setting('t.dbl')::uuid,2000,2500),(s,current_setting('t.tbl')::uuid,2800,3300);
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price,note) VALUES (s,current_setting('t.dbl')::uuid,'2026-08-15',3000,'حفلة');
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan) VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-09-01','2026-09-30','BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES (s,current_setting('t.dbl')::uuid,1800,2200);
END $$;

-- ---------------- sales: quote, add stay
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE q jsonb; n int; res jsonb; sid uuid;
BEGIN
  SELECT count(*) INTO n FROM public.stay_rate_rooms rr JOIN public.stay_rates r ON r.id = rr.rate_id WHERE r.kind = 'cost';
  PERFORM pg_temp.ok('03 sales cannot read cost room prices', n = 0, n::text);
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-08-12','2026-08-16','BB','EGP');
  PERFORM pg_temp.ok('04 nightly sell: DBL 2000+2500+2500+3000(special)=10000, TBL 12200, child 2200',
    (q->'sell'->'DBL'->>'total')::numeric = 10000 AND (q->'sell'->'TBL'->>'total')::numeric = 12200 AND (q->'sell'->'_child'->>'total')::numeric = 2200
    AND (q->'sell'->'DBL'->'nights'->3->>'special')::boolean AND (q->'sell'->'DBL'->'nights'->1->>'weekend')::boolean
    AND q->'cost' = 'null'::jsonb AND (q->>'cost_found')::boolean,
    (q->'sell'->'DBL'->>'total') || '/' || (q->'sell'->'TBL'->>'total') || '/' || (q->'sell'->'_child'->>'total'));
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-08-30','2026-09-02','BB','EGP');
  PERFORM pg_temp.ok('05 a stay across two seasons is priced night by night (2000+2000+1800=5800)',
    (q->'sell'->'DBL'->>'total')::numeric = 5800 AND jsonb_array_length(q->'sell'->'_seasons') = 2 AND jsonb_array_length(q->'issues') = 0,
    q->'sell'->'DBL'->>'total');
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-08-30','2026-09-02','HB','EGP');
  PERFORM pg_temp.ok('06 no season for that meal plan → flagged, nothing invented', jsonb_array_length(q->'issues') > 0 AND NOT (q->'sell' ? 'DBL'));

  res := public.reservation_create(current_setting('t.c')::uuid,'agency','R1 guest',4,1); PERFORM set_config('t.r1',res->>'id',true);
  sid := public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-12','2026-08-16','BB','EGP', pg_temp.rooms(1,1), 1);
  PERFORM set_config('t.s1', sid::text, true);
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id = sid AND sell_total = 24400 AND cost_total IS NULL;
  PERFORM pg_temp.ok('07 booked line total = 10000 + 12200 + 2200 = 24400 (cost hidden from sales)', n = 1);
  SELECT jsonb_array_length(nightly_sell) INTO n FROM public.reservation_stay_rooms WHERE stay_id = sid AND room_type_code = 'DBL';
  PERFORM pg_temp.ok('08 the nightly prices are frozen on the booking', n = 4);
END $$;

-- ---------------- GM sees the cost; contracting sets the allotment
SELECT set_config('request.jwt.claim.sub','e4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id = current_setting('t.s1')::uuid AND cost_total = 17200;
  PERFORM pg_temp.ok('09 cost night by night: 6800 + 9200 + 1200 = 17200', n = 1);
END $$;
SELECT set_config('request.jwt.claim.sub','e3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE r jsonb;
BEGIN
  r := public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-08-01','2026-08-31', 2);
  PERFORM pg_temp.ok('10 allotment set for a month in one call (31 nights × 2 DBL)', (r->>'days')::int = 31, r::text);
  r := public.set_allotment(current_setting('t.x')::uuid, current_setting('t.dbl')::uuid, '2026-08-20','2026-08-20', NULL, true, NULL, 'صيانة');
  PERFORM pg_temp.ok('11 stop sale on one night keeps its room count', (SELECT rooms FROM public.room_allotments WHERE accommodation_id = current_setting('t.x')::uuid
    AND room_type_id = current_setting('t.dbl')::uuid AND allot_date = '2026-08-20') = 2);
END $$;

-- ---------------- sales books against the allotment
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb; ok boolean := false; e text; sid uuid; a int;
BEGIN
  res := public.reservation_create(current_setting('t.c')::uuid,'agency','R2 guest',2); PERFORM set_config('t.r2',res->>'id',true);
  BEGIN PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-12','2026-08-14','BB','EGP', pg_temp.rooms(2,0));
  EXCEPTION WHEN check_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('12 2 DBL requested but only 1 left (R1 holds one) → rejected, nothing saved', ok
    AND NOT EXISTS (SELECT 1 FROM public.reservation_stays WHERE reservation_id = (res->>'id')::uuid), e);
  sid := public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-12','2026-08-14','BB','EGP', pg_temp.rooms(1,0));
  SELECT available INTO a FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-08-12', '2026-08-12', 'BB', 'EGP') WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('13 last room booked; calendar shows 0 left on 12 Aug', a = 0, a::text);
  ok := false;
  BEGIN PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-19','2026-08-21','BB','EGP', pg_temp.rooms(1,0));
  EXCEPTION WHEN check_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('14 stop-sale night blocks the booking', ok, e);
  PERFORM pg_temp.ok('15 stay added before the allotment existed counted as on request',
    (SELECT (details->>'untracked_nights')::int FROM public.reservation_events WHERE line_id = current_setting('t.s1')::uuid AND event = 'stay_added') = 8);
END $$;

-- ---------------- GM may overbook (logged); removing a draft line frees the rooms
SELECT set_config('request.jwt.claim.sub','e4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE sid uuid; a int; ev jsonb;
BEGIN
  sid := public.reservation_add_stay(current_setting('t.r2')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-12','2026-08-13','BB','EGP', pg_temp.rooms(1,0));
  SELECT details INTO ev FROM public.reservation_events WHERE line_id = sid AND event = 'stay_added';
  SELECT available INTO a FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-08-12', '2026-08-12', 'BB', 'EGP') WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('16 GM overbooking allowed and recorded on the booking history', jsonb_array_length(ev->'overbooked') = 1 AND a = -1, a::text);
  PERFORM public.reservation_remove_draft_line('stay', sid);
  SELECT available INTO a FROM public.hotel_calendar(current_setting('t.x')::uuid, '2026-08-12', '2026-08-12', 'BB', 'EGP') WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('17 removed line releases the room', a = 0, a::text);
END $$;

-- ---------------- amendments and costs on nightly totals
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean := false; t numeric;
BEGIN
  PERFORM public.reservation_amend_sell('stay', current_setting('t.s1')::uuid, jsonb_build_object('rooms', jsonb_build_object('DBL', 2600)), 'ترقية إطلالة');
  SELECT sell_total INTO t FROM public.reservation_stay_rooms WHERE stay_id = current_setting('t.s1')::uuid AND room_type_code = 'DBL';
  BEGIN PERFORM public.reservation_amend_sell('stay', current_setting('t.s1')::uuid, jsonb_build_object('rooms', jsonb_build_object('DBL', 1000)), 'خصم');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('18 amended price per night × 4 nights = 10400; lowering needs approval', t = 10400 AND ok, t::text);
END $$;
SELECT set_config('request.jwt.claim.sub','e3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE t numeric;
BEGIN
  PERFORM public.reservation_set_cost('stay', current_setting('t.s1')::uuid, jsonb_build_object('rooms', jsonb_build_object('DBL', 1600)), 'فاتورة الفندق');
  SELECT (room_cost_totals->>'DBL')::numeric INTO t FROM public.reservation_stay_costs WHERE stay_id = current_setting('t.s1')::uuid;
  PERFORM pg_temp.ok('19 recorded cost per night × nights = 6400', t = 6400, t::text);
END $$;

-- ---------------- pricing request answered with room prices
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE pr uuid;
BEGIN
  INSERT INTO public.pricing_requests(ref, customer_party_id, accommodation_id, check_in, check_out, meal_plan, rooms, adults)
  VALUES ('', current_setting('t.c')::uuid, current_setting('t.x')::uuid, '2026-10-01','2026-10-03','BB','{"DBL":1}', 2) RETURNING id INTO pr;
  PERFORM set_config('t.pr', pr::text, true);
END $$;
SELECT set_config('request.jwt.claim.sub','e3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE ok boolean := false;
BEGIN
  BEGIN PERFORM public.pricing_request_add_offer(current_setting('t.pr')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, 'EGP','BB',
      '2026-10-01','2026-10-02', current_date + 7, '{"DBL":{"weekday":1000,"weekend":1200}}', NULL, '{"DBL":{"weekday":1300,"weekend":1100}}', NULL);
  EXCEPTION WHEN check_violation THEN ok := true; END;
  PERFORM public.pricing_request_add_offer(current_setting('t.pr')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, 'EGP','BB',
      '2026-10-01','2026-10-02', current_date + 7, '{"DBL":{"weekday":1000,"weekend":1200}}', 200, '{"DBL":{"weekday":1300,"weekend":1500}}', 250);
  PERFORM pg_temp.ok('20 offer below cost rejected; valid offer saved as customer season', ok
    AND EXISTS (SELECT 1 FROM public.stay_rates WHERE source_request_id = current_setting('t.pr')::uuid AND kind = 'sell' AND customer_party_id = current_setting('t.c')::uuid));
END $$;
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE q jsonb;
BEGIN
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-10-01','2026-10-03','BB','EGP');
  -- 1 Oct Thu (weekend) 1500, 2 Oct Fri (weekend) 1500
  PERFORM pg_temp.ok('21 offer price used for that customer (Thu+Fri weekend 1500×2)', (q->'sell'->'DBL'->>'total')::numeric = 3000
    AND q->'sell'->'_scopes' ? 'customer', q->'sell'->'DBL'->>'total');
END $$;

-- ---------------- search
DO $$ DECLARE n int; t numeric; ok boolean;
BEGIN
  SELECT total INTO t FROM public.search_hotel_offers('2026-08-12','2026-08-16', current_setting('t.gov')::uuid) WHERE hotel_name = 'H Sea View' AND room_code = 'DBL' AND meal_plan = 'BB';
  PERFORM pg_temp.ok('22 search by governorate finds the hotel with the stay total', t = 10000, t::text);
  SELECT count(*) INTO n FROM public.search_hotel_offers('2026-08-12','2026-08-16', current_setting('t.gov')::uuid, NULL, '', NULL, NULL, 'EGP', NULL, 1, 2600)
   WHERE hotel_name = 'H Sea View' AND room_code IS NOT NULL;
  PERFORM pg_temp.ok('23 max average price filter keeps DBL (avg 2500) and drops TBL (avg 3050)', n = 1, n::text);
  SELECT count(*) INTO n FROM public.search_hotel_offers('2026-08-12','2026-08-14', NULL, NULL, 'sea view', NULL, NULL, 'EGP', NULL, 1, NULL, true)
   WHERE room_code = 'DBL';
  PERFORM pg_temp.ok('24 "only available" hides the sold-out DBL', n = 0, n::text);
  SELECT bool_and(NOT priced) INTO ok FROM public.search_hotel_offers('2026-08-12','2026-08-16', current_setting('t.gov')::uuid) WHERE hotel_name = 'H No Rates';
  PERFORM pg_temp.ok('25 hotel without prices listed as on request', ok);
END $$;

RESET ROLE;
SET LOCAL ROLE anon;
DO $$ DECLARE ok boolean := false;
BEGIN
  BEGIN PERFORM public.search_hotel_offers('2026-08-12','2026-08-16'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('26 anonymous callers rejected', ok);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'HOTEL RATES RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
