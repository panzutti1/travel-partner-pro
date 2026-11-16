-- Unified booking («حجز جديد»): travellers are not new customers (phone optional), hotel + offers + external hotel in one call,
-- idempotency, individuals unique by phone, offers catalog permissions. ROLLBACK-ONLY.
-- Sell (BB/EGP): DBL 1000/night; child 1: 0–11.99 350. Cost: DBL 700/night; child 200.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','ub.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','ub.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','purchasing');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'UB Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'UB Air Agency', id, true, '{agency}' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'UB Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TUB-1', 'CRUB-1' FROM public.parties p WHERE p.name='UB Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'UB Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'UB Palm';
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.cost(_res uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cost_total FROM public.reservation_line_totals WHERE reservation_id = _res $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='UB Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='UB Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan,child_bands)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB','[{"child_no":1,"age_from":0,"age_to":11.99,"price":200}]') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id,child_bands)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s,'[{"child_no":1,"age_from":0,"age_to":11.99,"price":350}]') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='UB Palm'),true);
SELECT set_config('t.air',(SELECT id::text FROM public.parties WHERE name='UB Air Agency'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);

-- names: individuals may repeat, companies may not
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'UB محمد علي', id, true FROM public.party_categories WHERE code_prefix='IND';
SELECT pg_temp.ok('01 two individuals may share a name',
  pg_temp.err($$INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'UB محمد علي', id, true FROM public.party_categories WHERE code_prefix='IND'$$) IS NULL
  AND (SELECT bool_and(is_individual) FROM public.parties WHERE name = 'UB محمد علي'));
SELECT pg_temp.ok('02 two companies may not share a name',
  pg_temp.err($$INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'UB Air Agency', id, true FROM public.party_categories WHERE code_prefix='CRP'$$) IS NOT NULL);

INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'UB شركة النيل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.co',(SELECT id::text FROM public.parties WHERE name='UB شركة النيل'),true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('03 sales cannot edit the offers catalog',
  pg_temp.err(format($f$SELECT public.service_offer_save('{"kind":"flight","title":"x","supplier_id":"%s","currency":"EGP","sell":10,"cost":5}')$f$, current_setting('t.air'))) LIKE '%فريق التعاقدات%');

SELECT set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('04 an offer below cost is refused',
  pg_temp.err(format($f$SELECT public.service_offer_save('{"kind":"flight","title":"UB رخيص","supplier_id":"%s","currency":"EGP","sell":10,"cost":50}')$f$, current_setting('t.air'))) LIKE '%أقل من التكلفة%');
SELECT set_config('t.off', public.service_offer_save(jsonb_build_object('kind','flight','title','UB طيران القاهرة ⇄ جدة',
  'supplier_id', current_setting('t.air'), 'currency','EGP','pricing','person','sell',9000,'min_sell',8500,'cost',8000,
  'details', jsonb_build_object('from','القاهرة','to','جدة')))::text, true);

SELECT set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('05 sales sees the offer price but not its cost',
  (SELECT o->>'sell' = '9000.00' AND o->'cost' = 'null'::jsonb
     FROM jsonb_array_elements(public.service_offers_list('flight', 'UB', NULL, false)) o));

DO $$ DECLARE t date := ops_private.hb_today(); p jsonb; res jsonb; e text; key uuid := gen_random_uuid(); hb uuid; fl uuid; ex uuid;
BEGIN
  p := jsonb_build_object(
    'idem_key', key, 'currency', 'EGP', 'notes', '', 'payment', jsonb_build_object('due_date', t + 2),
    'new_customer', jsonb_build_object('name', 'UB سارة حسن', 'phone', '0100 111 2233', 'kind', 'individual'),
    'passengers', jsonb_build_array(
       jsonb_build_object('name', 'UB سارة حسن', 'phone', '01001112233', 'type', 'adult'),
       jsonb_build_object('name', 'UB كريم حسن', 'phone', '01004445566', 'type', 'adult'),
       jsonb_build_object('name', 'UB ليلى', 'phone', '01001112233', 'type', 'child', 'age', 9)),
    'lines', jsonb_build_array(
       jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'), 'check_in', t + 3, 'check_out', t + 5, 'meal_plan', 'BB',
         'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[0,1,2]]'::jsonb))),
       jsonb_build_object('type', 'service', 'offer_id', current_setting('t.off'), 'service_date', t + 3, 'passengers', '[0,1,2]'::jsonb),
       jsonb_build_object('type', 'external_hotel', 'supplier_id', current_setting('t.air'), 'hotel_name', 'Hilton Jeddah', 'city', 'جدة',
         'check_in', t + 5, 'check_out', t + 8, 'meal_plan', 'BB', 'rooms_text', '1 دبل', 'cost', 6000, 'sell', 7500)));

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         jsonb_set(jsonb_set(p, '{idem_key}', to_jsonb(gen_random_uuid())), '{passengers,1,phone}', '"12"')));
  PERFORM pg_temp.ok('06 a traveller phone, when typed, must look like a phone', e LIKE '%رقم تليفون المسافر%مش مظبوط%', e);

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         jsonb_set(jsonb_set(p, '{idem_key}', to_jsonb(gen_random_uuid())), '{lines,0,rooms,0}',
           jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2, 'guests', '[[0,1],[1]]'::jsonb))));
  PERFORM pg_temp.ok('07 a passenger in two rooms is refused', e LIKE '%في أكتر من غرفة%', e);

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         jsonb_set(jsonb_set(p, '{idem_key}', to_jsonb(gen_random_uuid())), '{lines,1,sell}', '20000')));
  PERFORM pg_temp.ok('08 an offer sold under its minimum (3 × 8500) is refused for sales', e LIKE '%الحد الأدنى للعرض%', e);

  res := public.unified_booking_create(p);
  PERFORM set_config('t.res', res::text, true);
  hb := (res->'bookings'->0->>'id')::uuid; fl := (res->'bookings'->1->>'id')::uuid; ex := (res->'bookings'->2->>'id')::uuid;
  PERFORM pg_temp.ok('09 one call → three bookings in one group for one customer',
    jsonb_array_length(res->'bookings') = 3
    AND (SELECT count(*) = 3 AND count(DISTINCT group_id) = 1 AND bool_and(group_id = (res->>'group_id')::uuid)
                AND bool_and(customer_party_id = (res->>'customer_id')::uuid)
           FROM public.reservations WHERE id IN (hb, fl, ex)), res::text);

  PERFORM pg_temp.ok('10 hotel: adults are the receiver, the child is priced by age (2 nights × 350), phones kept',
    (SELECT r->'guest_names' = '["UB سارة حسن + UB كريم حسن"]'::jsonb AND r->'guest_phones' = '["01001112233"]'::jsonb
            AND r->'child_ages' = '[[9]]'::jsonb
       FROM pg_temp.q(format('SELECT guest_names, guest_phones, child_ages FROM public.reservation_stay_rooms sr JOIN public.hotel_bookings b ON b.stay_id = sr.stay_id WHERE b.reservation_id = %L', hb)) r)
    AND (SELECT (x->>'child_sell_total')::numeric = 700
           FROM pg_temp.q(format('SELECT child_sell_total FROM public.reservation_stays s JOIN public.hotel_bookings b ON b.stay_id = s.id WHERE b.reservation_id = %L', hb)) x),
    (SELECT to_jsonb(r) FROM pg_temp.q(format('SELECT guest_names, guest_phones, child_ages FROM public.reservation_stay_rooms sr JOIN public.hotel_bookings b ON b.stay_id = sr.stay_id WHERE b.reservation_id = %L', hb)) r)::text);

  PERFORM pg_temp.ok('11 flight offer: priced per person (3 × 9000), cost 3 × 8000, supplier from the offer',
    (SELECT (x->>'sell_unit')::numeric = 27000 AND x->>'service_kind' = 'flight' AND x->>'persons' = '3'
            AND x->>'supplier_party_id' = current_setting('t.air')
       FROM pg_temp.q(format('SELECT sell_unit, service_kind, persons, supplier_party_id FROM public.reservation_extras WHERE reservation_id = %L', fl)) x)
    AND pg_temp.cost(fl) = 24000, pg_temp.cost(fl)::text);

  PERFORM pg_temp.ok('12 external hotel is a service of kind hotel with its details',
    (SELECT x->>'service_kind' = 'hotel' AND x->'details'->>'hotel_name' = 'Hilton Jeddah' AND (x->'details'->>'external')::boolean
       FROM pg_temp.q(format('SELECT service_kind, details FROM public.reservation_extras WHERE reservation_id = %L', ex)) x));

  PERFORM pg_temp.ok('13 travellers are not new customers: the one named like the customer is the customer, the rest unlinked',
    (SELECT x->>'n' = '1' FROM pg_temp.q(format('SELECT count(DISTINCT party_id) n FROM public.reservation_guests WHERE reservation_id = %L', hb)) x)
    AND (SELECT x->>'n' = '9' FROM pg_temp.q(format('SELECT count(*) n FROM public.reservation_guests WHERE reservation_id IN (%L, %L, %L)', hb, fl, ex)) x)
    AND (SELECT x->>'same' = 'true' FROM pg_temp.q(format(
          'SELECT party_id = %L::uuid AS same FROM public.reservation_guests WHERE reservation_id = %L AND full_name = %L', res->>'customer_id', hb, 'UB سارة حسن')) x)
    AND (SELECT x->>'n' = '0' FROM pg_temp.q($q$SELECT count(*) n FROM public.parties WHERE name IN ('UB كريم حسن', 'UB ليلى')$q$) x));

  res := public.unified_booking_create(p);
  PERFORM pg_temp.ok('14 the same key again returns the same bookings and creates nothing',
    (res->>'replayed')::boolean AND res->'bookings' = (current_setting('t.res')::jsonb)->'bookings'
    AND (SELECT x->>'n' = '1' FROM pg_temp.q(format('SELECT count(*) n FROM public.booking_groups WHERE idem_key = %L', key)) x));

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         jsonb_set(jsonb_set(p, '{idem_key}', to_jsonb(gen_random_uuid())), '{new_customer,name}', '"UB اسم تاني"')));
  PERFORM pg_temp.ok('15 a new individual customer with a phone already used by another name must be picked', e LIKE '%الرقم ده مسجل باسم%', e);

  PERFORM pg_temp.ok('16 phone lookup finds the customer',
    (SELECT bool_or(c->>'name' = 'UB سارة حسن') FROM jsonb_array_elements(public.customer_by_phone('01001112233')) c));

  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'payment', jsonb_build_object('due_date', t + 2),
    'customer_id', (current_setting('t.res')::jsonb)->>'customer_id',
    'passengers', jsonb_build_array(jsonb_build_object('name', 'UB سارة حسن', 'phone', '01001112233', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'service', 'kind', 'transport', 'supplier_id', current_setting('t.air'),
       'title', 'نقل القاهرة ← الغردقة · ذهاب · 3 كرسي', 'service_date', t + 3, 'currency', 'EGP', 'cost', 900, 'sell', 1200,
       'seat_names', '["UB سارة حسن", "أحمد سمير", "سلمى"]'::jsonb, 'passengers', '[0]'::jsonb))));
  PERFORM pg_temp.ok('17 transport seats carry their own names and count (not only the passengers)',
    (SELECT x->>'persons' = '3' AND x->'guest_names' = '["UB سارة حسن", "أحمد سمير", "سلمى"]'::jsonb
       FROM pg_temp.q(format('SELECT persons, guest_names FROM public.reservation_extras WHERE reservation_id = %L', res->'bookings'->0->>'id')) x));

  -- a company customer, a traveller with another name and no phone, seats without names
  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'payment', jsonb_build_object('due_date', t + 2),
    'customer_id', current_setting('t.co'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'UB مسافر الشركة', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'service', 'kind', 'transport', 'supplier_id', current_setting('t.air'),
       'title', 'نقل القاهرة ← دهب · 4 كرسي', 'service_date', t + 3, 'currency', 'EGP', 'cost', 1200, 'sell', 1600,
       'seat_names', '["", "", "", ""]'::jsonb, 'passengers', '[0]'::jsonb))));
  PERFORM pg_temp.ok('18 company booking: the traveller is not registered as a customer, no phone needed',
    (res->>'customer_id') = current_setting('t.co')
    AND (SELECT x->>'n' = '0' FROM pg_temp.q($q$SELECT count(*) n FROM public.parties WHERE name = 'UB مسافر الشركة'$q$) x)
    AND (SELECT x->>'pid' IS NULL AND x->>'phone' = '' FROM pg_temp.q(format(
          'SELECT party_id pid, phone FROM public.reservation_guests WHERE reservation_id = %L', res->'bookings'->0->>'id')) x), res::text);
  PERFORM pg_temp.ok('19 seats with no names: 4 seats, the traveller''s name on the first',
    (SELECT x->>'persons' = '4' AND x->'guest_names' = '["UB مسافر الشركة", "", "", ""]'::jsonb
       FROM pg_temp.q(format('SELECT persons, guest_names FROM public.reservation_extras WHERE reservation_id = %L', res->'bookings'->0->>'id')) x));

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         jsonb_set(jsonb_set(p, '{idem_key}', to_jsonb(gen_random_uuid())), '{new_customer,kind}', '"company"')));
  PERFORM pg_temp.ok('20 a new customer from the booking page is an individual only', e LIKE '%لازم يكون فرد%', e);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
