-- Children in hotel bookings: age bands per child order, max children per room, booking totals. ROLLBACK-ONLY.
-- Sell (BB/EGP): DBL 1000/night; child 1: 0–5.99 free, 6–11.99 350 (min 300); child 2: 0–11.99 500.
-- Cost: DBL 700/night; child 1: 0–5.99 free, 6–11.99 200; child 2: 0–11.99 300; any other child 400.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','ch.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e3333333-3333-4333-8333-333333333333','authenticated','authenticated','ch.view@test.invalid','{"full_name":"Viewer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e1111111-1111-4111-8111-111111111111','sales'), ('e3333333-3333-4333-8333-333333333333','viewer');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'CH Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'CH عميل', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'CH Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TCH-1', 'CRCH-1' FROM public.parties p WHERE p.name='CH Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'CH Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'CH Palm';
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.cost(_res uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cost_total FROM public.reservation_line_totals WHERE reservation_id = _res $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

-- seasons (as owner)
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='CH Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='CH Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan,child_price,child_bands)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB',400,
    '[{"child_no":2,"age_from":0,"age_to":11.99,"price":300},{"child_no":1,"age_from":6,"age_to":11.99,"price":200,"min_price":1},{"child_no":1,"age_from":0,"age_to":5.99,"price":0}]')
  RETURNING id INTO s;
  PERFORM set_config('t.cost', s::text, true);
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id,child_bands)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s,
    '[{"child_no":1,"age_from":0,"age_to":5.99,"price":0},{"child_no":1,"age_from":6,"age_to":11.99,"price":350,"min_price":300},{"child_no":2,"age_from":0,"age_to":11.99,"price":500}]')
  RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='CH Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='CH عميل'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);

SELECT pg_temp.ok('01 bands are sorted by child and age; cost seasons drop minimum prices',
  (SELECT (child_bands->0->>'age_from')::numeric = 0 AND (child_bands->1->>'age_from')::numeric = 6 AND child_bands->2->>'child_no' = '2'
          AND NOT (child_bands->1 ? 'min_price') FROM public.stay_rates WHERE id = current_setting('t.cost')::uuid));
SELECT pg_temp.ok('02 overlapping ages for the same child are refused',
  pg_temp.err($$UPDATE public.stay_rates SET child_bands = '[{"child_no":1,"age_from":0,"age_to":6,"price":0},{"child_no":1,"age_from":5,"age_to":11.99,"price":200}]' WHERE id = current_setting('t.cost')::uuid$$) LIKE '%متداخلة%');
SELECT pg_temp.ok('03 ages above 17.99 are refused',
  pg_temp.err($$UPDATE public.stay_rates SET child_bands = '[{"child_no":1,"age_from":0,"age_to":18,"price":0}]' WHERE id = current_setting('t.cost')::uuid$$) LIKE '%سن الشريحة%');

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'e3333333-3333-4333-8333-333333333333', true);
SELECT pg_temp.ok('04 a viewer cannot price children',
  pg_temp.err($$SELECT public.hotel_booking_child_quote(current_setting('t.x')::uuid, ops_private.hb_today() + 3, ops_private.hb_today() + 5, 'BB', 'EGP', NULL, '[]')$$) IS NOT NULL);
SELECT set_config('request.jwt.claim.sub', 'e1111111-1111-4111-8111-111111111111', true);

DO $$ DECLARE q jsonb; t date := ops_private.hb_today(); res jsonb; d jsonb; e text;
BEGIN
  q := public.hotel_booking_child_quote(current_setting('t.x')::uuid, t + 3, t + 5, 'BB', 'EGP', current_setting('t.c')::uuid,
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'children', '[[4, 9]]'::jsonb)));
  PERFORM pg_temp.ok('05 quote: the older child is the first child (9 → 350/night), the younger the second (4 → 500/night)',
    (q->>'total')::numeric = 1700 AND (q->>'min_total')::numeric = 1600 AND q->'lines'->0->>'age' = '9' AND q->'lines'->0->>'child_no' = '1'
    AND (q->'lines'->1->>'sell')::numeric = 1000, q::text);

  e := pg_temp.err(format($f$SELECT public.hotel_booking_book(%L::uuid, %L::date, %L::date, 'BB', 'EGP', %L::jsonb, %L::uuid, NULL, '', NULL)$f$,
        current_setting('t.x'), t + 3, t + 5,
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'children', '[[4, 9, 10]]'::jsonb)), current_setting('t.c')));
  PERFORM pg_temp.ok('06 a double takes 2 children at most', e LIKE '%تاخد 2 أطفال%', e);

  e := pg_temp.err(format($f$SELECT public.hotel_booking_book(%L::uuid, %L::date, %L::date, 'BB', 'EGP', %L::jsonb, %L::uuid, NULL, '', NULL)$f$,
        current_setting('t.x'), t + 3, t + 5,
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'children', '[[13]]'::jsonb)), current_setting('t.c')));
  PERFORM pg_temp.ok('07 a child outside every sell band (and no general child price) is refused with the age', e LIKE '%لا يوجد سعر بيع لطفل سنه 13%', e);

  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 3, t + 5, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', '["أحمد"]'::jsonb, 'children', '[[4, 9]]'::jsonb)),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.b', res->>'id', true);
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('08 booking: room 2000 + children 1700 = 3700 due, 2 children with their ages',
    (d->>'due')::numeric = 3700 AND (d->'children'->>'count')::int = 2 AND (d->'children'->>'sell_total')::numeric = 1700
    AND d->'rooms'->0->'child_ages' = '[[4, 9]]'::jsonb AND (d->'rooms'->0->>'max_children')::int = 2, d->>'due');
  PERFORM pg_temp.ok('09 cost: room 1400 + children (200 + 300) × 2 nights = 2400',
    pg_temp.cost((res->>'id')::uuid) = 2400, pg_temp.cost((res->>'id')::uuid)::text);
  PERFORM pg_temp.ok('10 the reservation header counts the children',
    (SELECT children FROM public.reservations WHERE id = (res->>'id')::uuid) = 2);

  PERFORM public.hotel_booking_set_rooms((res->>'id')::uuid,
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2, 'children', '[[5], [8]]'::jsonb)), '');
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('11 changing the children re-prices them: 5 years free, 8 years 700 → 4000 + 700',
    (d->>'due')::numeric = 4700 AND (d->'children'->>'count')::int = 2, d->>'due');

  PERFORM public.hotel_booking_set_rooms((res->>'id')::uuid,
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1)), '');
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('12 fewer rooms drop the children of the removed room', (d->>'due')::numeric = 2000
    AND d->'rooms'->0->'child_ages' = '[[5]]'::jsonb AND (d->'children'->>'sell_total')::numeric = 0, d->>'due');

  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 3, t + 5, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'children', '[[9, 4]]'::jsonb)),
    current_setting('t.c')::uuid, NULL, '', 3900);
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('13 agreed price covers rooms and children: children keep 1700, the room takes 2200',
    (d->>'due')::numeric = 3900 AND (d->'rooms'->0->>'total')::numeric = 2200, d->>'due');
  e := pg_temp.err(format($f$SELECT public.hotel_booking_book(%L::uuid, %L::date, %L::date, 'BB', 'EGP', %L::jsonb, %L::uuid, NULL, '', 3500)$f$,
        current_setting('t.x'), t + 3, t + 5,
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'children', '[[9, 4]]'::jsonb)), current_setting('t.c')));
  PERFORM pg_temp.ok('14 below rooms + children minimum (2000 + 1600) is refused', e LIKE '%الحد الأدنى%', e);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
