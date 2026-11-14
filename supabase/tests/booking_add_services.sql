-- «ضيف خدمة على الحجز»: unified_booking_create with `into`. Run inside BEGIN … ROLLBACK.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','add.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.c2',(SELECT id::text FROM parties WHERE name <> 'شركة عميل (تجربة)' ORDER BY created_at LIMIT 1),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE ln jsonb; res jsonb; add jsonb; again jsonb; k uuid := gen_random_uuid(); x jsonb; t date := ops_private.hb_today();
  p jsonb := jsonb_build_array(jsonb_build_object('name', 'ADD أحمد', 'phone', '', 'type', 'adult'));
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'ADD Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', p, 'idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln), 'payment', jsonb_build_object('due_date', t + 5)));
  -- add a second hotel into it; the payload's customer is ignored
  add := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', coalesce(current_setting('t.c2'), ''),
    'into', res->'bookings'->0->>'id',
    'passengers', p || jsonb_build_array(jsonb_build_object('name', 'ADD منى', 'phone', '', 'type', 'adult')),
    'idem_key', k, 'lines', jsonb_build_array(ln || jsonb_build_object('hotel_name', 'ADD Second')),
    'payment', jsonb_build_object('due_date', t + 6)));
  PERFORM pg_temp.ok('01 add joins the same group', add->>'group_id' = res->>'group_id', add->>'group_id');
  PERFORM pg_temp.ok('02 same customer as the booking', add->>'customer_id' = res->>'customer_id');
  x := public.hotel_booking_detail((res->'bookings'->0->>'id')::uuid);
  PERFORM pg_temp.ok('03 the booking now shows two services', jsonb_array_length(x->'group'->'members') = 2,
    (x->'group'->'members')::text);
  again := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'into', res->'bookings'->0->>'id',
    'passengers', p, 'idem_key', k, 'lines', jsonb_build_array(ln)));
  PERFORM pg_temp.ok('04 same key replays the add', (again->>'replayed')::boolean AND again->'bookings'->0->>'id' = add->'bookings'->0->>'id');
  PERFORM pg_temp.ok('05 the new service went to the supplier', (SELECT stage FROM hotel_bookings WHERE reservation_id = (add->'bookings'->0->>'id')::uuid) = 'hotel_confirmation');
  PERFORM pg_temp.ok('06 unknown booking refused', pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
    jsonb_build_object('currency', 'EGP', 'into', gen_random_uuid(), 'passengers', p, 'idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln)))) LIKE '%غير موجود%');
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
