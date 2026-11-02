-- Umrah/Hajj programs: options × room prices, costs hidden, booking by people per room. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','ub.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','ub.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('f1111111-1111-4111-8111-111111111111','sales'),('f2222222-2222-4222-8222-222222222222','purchasing');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'UP Umrah Co', id, true, '{umrah}' FROM public.party_categories WHERE code_prefix='TA';
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.cost(_res uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cost_total FROM public.reservation_line_totals WHERE reservation_id = _res $$;
SELECT set_config('t.sup',(SELECT id::text FROM public.parties WHERE name='UP Umrah Co'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f2222222-2222-4222-8222-222222222222', true);
SELECT set_config('t.prog', jsonb_build_object('days',15,'nights',14,'route','القاهرة ← جدة ← المدينة ← القاهرة','airline','مصر للطيران',
  'includes', '["تذكرة طيران","إقامة","تأشيرة + باركود"]'::jsonb, 'child_price', 31500, 'infant_price', 19500, 'child_age','2 – 11.9',
  'options', jsonb_build_array(
    jsonb_build_object('name','منازل العين + وادي السفراء','stays', '[{"city":"مكة","nights":11,"hotel":"منازل العين","note":"بالباص"},{"city":"المدينة","nights":3,"hotel":"وادي السفراء"}]'::jsonb,
       'prices', jsonb_build_object('double',56500,'triple',49200,'quad',45600)),
    jsonb_build_object('name','أنوار الضيافة + المختارة','stays', '[{"city":"مكة","nights":11,"hotel":"أنوار الضيافة"},{"city":"المدينة","nights":3,"hotel":"المختارة الغربي"}]'::jsonb,
       'prices', jsonb_build_object('double',62000,'triple',53000,'quad',48800))))::text, true);
SELECT pg_temp.ok('01 cost above price refused', pg_temp.err(format($f$SELECT public.service_offer_save(jsonb_build_object('kind','umrah','title','عمرة 3 يناير','supplier_id',%L,'currency','EGP','sell',1,'cost',0,
  'program', %L::jsonb, 'program_cost', '{"options":[{"double":60000,"triple":45000,"quad":42000},{"double":57000,"triple":49000,"quad":45000}],"child":28000,"infant":17000}'::jsonb))$f$,
  current_setting('t.sup'), current_setting('t.prog'))) LIKE '%التكلفة أعلى%');
SELECT set_config('t.off', public.service_offer_save(jsonb_build_object('kind','umrah','title','عمرة 3 يناير','supplier_id',current_setting('t.sup'),'currency','EGP','sell',1,'cost',0,
  'valid_from','2027-01-03', 'program', current_setting('t.prog')::jsonb,
  'program_cost', '{"options":[{"double":52000,"triple":45000,"quad":42000},{"double":57000,"triple":49000,"quad":45000}],"child":28000,"infant":17000}'::jsonb))::text, true);
SELECT pg_temp.ok('02 from-price is the cheapest room', (SELECT sell_price = 45600 FROM public.service_offers WHERE id = current_setting('t.off')::uuid));
SELECT set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('03 sales sees the program but not the costs',
  (SELECT (o->'program'->'options'->1->'prices'->>'quad')::numeric = 48800 AND o->'program_cost' = 'null'::jsonb
     FROM jsonb_array_elements(public.service_offers_list('umrah','',NULL,false)) o WHERE o->>'id' = current_setting('t.off')));
DO $$ DECLARE res jsonb; e text; p jsonb; BEGIN
  p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency','EGP',
    'new_customer', jsonb_build_object('name','UP منى','phone','01009871111','kind','individual'),
    'passengers', jsonb_build_array(jsonb_build_object('name','UP منى','phone','01009871111','type','adult')),
    'lines', jsonb_build_array(jsonb_build_object('type','service','offer_id',current_setting('t.off'),'service_date','2027-01-03',
       'program', jsonb_build_object('option',1,'rooms',jsonb_build_object('triple',3),'children',1),
       'seat_names', '["MONA ALI","AHMED ALI","SAMIR ALI","LOJAIN ALI"]'::jsonb, 'passengers','[0]'::jsonb)));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', jsonb_set(jsonb_set(p,'{idem_key}',to_jsonb(gen_random_uuid())),'{lines,0,seat_names}','["A A","B B"]')));
  PERFORM pg_temp.ok('04 names must match the people in rooms', e LIKE '%لازم يساوي%', e);
  res := public.unified_booking_create(p);
  PERFORM pg_temp.ok('05 3 triple + 1 child on option 2 = 3×53000 + 31500; cost 3×49000 + 28000',
    (SELECT (x->>'sell_unit')::numeric = 190500 AND x->>'persons' = '4' AND x->'details'->>'rooms' = '3 ثلاثي + 1 طفل'
       FROM pg_temp.q(format('SELECT sell_unit, persons, details FROM public.reservation_extras WHERE reservation_id = %L', res->'bookings'->0->>'id')) x)
    AND pg_temp.cost((res->'bookings'->0->>'id')::uuid) = 175000, pg_temp.cost((res->'bookings'->0->>'id')::uuid)::text);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
