-- Hotels bought direct or through an intermediary («مباشر» / «وسيط»), contracted and external. ROLLBACK-ONLY.
-- External hotel rooms: 2 دبل × (700 cost / 1000 sell) + 1 تربل × (900 / 1300), 3 nights → cost 6900, sell 9900.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','ch.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','ch.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'), ('c2222222-2222-4222-8222-222222222222','purchasing');
INSERT INTO public.accommodations(code,name,contract_mode,destination_id,stars)
  SELECT '', 'CH Sea Breeze', 'on_request', (SELECT id FROM public.destinations WHERE name='الغردقة'), 4;
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'CH عميل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.r','',true);
SELECT set_config('t.h',(SELECT id::text FROM public.accommodations WHERE name='CH Sea Breeze'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='CH عميل'),true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

SET LOCAL ROLE authenticated;
-- contracting registers an intermediary company («وسيط فنادق»)
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('01 sales cannot register an intermediary', pg_temp.err($$SELECT public.hotel_agent_save('CH Red Sea DMC', '01001234567')$$) LIKE '%للتعاقدات%');
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
SELECT set_config('t.agent', public.hotel_agent_save('CH Red Sea DMC', '0100 123 4567', '', '')::text, true);
SELECT pg_temp.ok('02 contracting registers an intermediary as an «agency» supplier with its phone',
  (SELECT x->>'ok' = 'true' FROM pg_temp.q(format($q$SELECT p.is_supplier AND p.supplier_types = '{agency}'
     AND EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id AND c.phone = '0100 123 4567') AS ok
     FROM public.parties p WHERE p.id = %L$q$, current_setting('t.agent'))) x));

-- contracted hotel: direct or through the intermediary
SELECT pg_temp.ok('03 the intermediary cannot be the hotel''s own account',
  pg_temp.err(format($q$UPDATE public.accommodations SET supplier_party_id = %1$L, intermediary_party_id = %1$L WHERE id = %2$L$q$,
    current_setting('t.agent'), current_setting('t.h'))) LIKE '%غير حساب الفندق%');
UPDATE public.accommodations SET intermediary_party_id = current_setting('t.agent')::uuid WHERE id = current_setting('t.h')::uuid;
SELECT pg_temp.ok('04 with no cost season the booking goes to the intermediary',
  ops_private.hb_supplier(current_setting('t.h')::uuid, 'BB', 'EGP', current_date) = current_setting('t.agent')::uuid);
UPDATE public.accommodations SET intermediary_party_id = NULL WHERE id = current_setting('t.h')::uuid;

-- external hotel lines in «إنشاء حجز»
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE t date := ops_private.hb_today(); base jsonb; ln jsonb; res jsonb; e text; rid uuid; tot jsonb;
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'direct', 'hotel_id', current_setting('t.h'), 'hotel_name', '',
          'city', 'الغردقة', 'address', 'طريق الجونة', 'check_in', t + 10, 'check_out', t + 13, 'meal_plan', 'AI', 'currency', 'EGP',
          'room_lines', jsonb_build_array(
             jsonb_build_object('room', 'دبل', 'qty', 2, 'cost_night', 700, 'sell_night', 1000),
             jsonb_build_object('room', 'تربل', 'qty', 1, 'cost_night', 900, 'sell_night', 1300)));
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
          'passengers', jsonb_build_array(jsonb_build_object('name', 'CH أحمد', 'phone', '', 'type', 'adult')));

  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln)));
  rid := (res->'bookings'->0->>'id')::uuid;
  tot := pg_temp.q(format('SELECT t.cost_total, t.sell_total, t.supplier_party_id, p.name AS sup_name, p.supplier_types, x.details
                             FROM public.reservation_line_totals t JOIN public.parties p ON p.id = t.supplier_party_id
                             JOIN public.reservation_extras x ON x.id = t.line_id WHERE t.reservation_id = %L', rid));
  PERFORM pg_temp.ok('05 direct: the server works out cost 6900 and sell 9900 from the rooms × 3 nights',
    (tot->>'cost_total')::numeric = 6900 AND (tot->>'sell_total')::numeric = 9900, tot::text);
  PERFORM pg_temp.ok('06 direct: the supplier is the hotel''s own account, made on the fly',
    tot->>'sup_name' = 'CH Sea Breeze' AND tot->'supplier_types' = '["hotel"]'::jsonb
    AND (SELECT x->>'s' FROM pg_temp.q(format('SELECT supplier_party_id::text s FROM public.accommodations WHERE id = %L', current_setting('t.h'))) x) = tot->>'supplier_party_id');
  PERFORM pg_temp.ok('07 details keep channel, hotel, address, room lines and a readable rooms text',
    tot->'details'->>'channel' = 'direct' AND tot->'details'->>'hotel_id' = current_setting('t.h')
    AND tot->'details'->>'hotel_name' = 'CH Sea Breeze' AND tot->'details'->>'address' = 'طريق الجونة'
    AND tot->'details'->>'rooms' = '2 دبل + 1 تربل' AND jsonb_array_length(tot->'details'->'room_lines') = 2
    AND tot->'details'->>'nights' = '3', (tot->'details')::text);

  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
           ln || jsonb_build_object('channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'CH Lagoon', 'supplier_id', current_setting('t.agent')))));
  rid := (res->'bookings'->0->>'id')::uuid;
  tot := pg_temp.q(format('SELECT t.supplier_party_id, t.cost_total, x.details FROM public.reservation_line_totals t
                             JOIN public.reservation_extras x ON x.id = t.line_id WHERE t.reservation_id = %L', rid));
  PERFORM pg_temp.ok('08 intermediary: the supplier is the company, same totals',
    tot->>'supplier_party_id' = current_setting('t.agent') AND (tot->>'cost_total')::numeric = 6900
    AND tot->'details'->>'channel' = 'intermediary' AND tot->'details'->>'hotel_name' = 'CH Lagoon', tot::text);

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
         'lines', jsonb_build_array(ln || jsonb_build_object('channel', 'intermediary', 'hotel_name', 'CH Lagoon', 'supplier_id', '')))));
  PERFORM pg_temp.ok('09 intermediary needs the company', e LIKE '%الشركة الوسيط%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
         'lines', jsonb_build_array(ln || jsonb_build_object('hotel_id', '')))));
  PERFORM pg_temp.ok('10 direct needs the hotel', e LIKE '%اختار الفندق%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
         'lines', jsonb_build_array(ln || jsonb_build_object('room_lines', jsonb_build_array(
            jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 0)))))));
  PERFORM pg_temp.ok('11 a room without a selling price is refused', e LIKE '%سعر بيع الليلة%', e);

  -- the old shape (a company + typed totals) still books
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
           jsonb_build_object('type', 'external_hotel', 'supplier_id', current_setting('t.agent'), 'hotel_name', 'CH Old Way', 'city', '',
             'check_in', t + 5, 'check_out', t + 7, 'meal_plan', 'BB', 'rooms_text', '1 دبل', 'currency', 'EGP', 'cost', 1500, 'sell', 2000))));
  rid := (res->'bookings'->0->>'id')::uuid;
  tot := pg_temp.q(format('SELECT cost_total, sell_total FROM public.reservation_line_totals WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('12 the old shape (company + typed totals) still books', (tot->>'cost_total')::numeric = 1500 AND (tot->>'sell_total')::numeric = 2000, tot::text);
END $$;

RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'HOTEL CHANNELS RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
