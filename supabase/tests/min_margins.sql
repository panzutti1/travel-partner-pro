-- Minimum profit on outside services: the GM sets it, an outside line under it is held for the GM. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c5555555-5555-4555-8555-555555555555','authenticated','authenticated','mm.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c5555555-5555-4555-8555-555555555555','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c5555555-5555-4555-8555-555555555555', true);
DO $$ DECLARE e text; g jsonb;
BEGIN
  g := public.min_margins_get();
  PERFORM pg_temp.ok('01 sales read the rules, can''t edit', jsonb_array_length(g->'items') = 8 AND NOT (g->>'can_edit')::boolean
    AND g->'items'->0->>'unit' = 'room_night', g::text);
  e := pg_temp.err($q$SELECT public.min_margins_save('[{"kind":"hotel","amount":100}]')$q$);
  PERFORM pg_temp.ok('02 sales can''t save', e LIKE '%المدير العام%', e);
END $$;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE g jsonb; e text;
BEGIN
  e := pg_temp.err($q$SELECT public.min_margins_save('[{"kind":"hotel","amount":-5}]')$q$);
  PERFORM pg_temp.ok('03 negative refused', e LIKE '%بالسالب%', e);
  g := public.min_margins_save('[{"kind":"hotel","amount":100},{"kind":"visa","amount":50},{"kind":"other","amount":300},{"kind":"flight","amount":0}]');
  PERFORM pg_temp.ok('04 the GM saves', (g->>'can_edit')::boolean
    AND (SELECT amount FROM jsonb_to_recordset(g->'items') x(kind text, amount numeric) WHERE kind = 'hotel') = 100, g::text);
END $$;
SELECT set_config('request.jwt.claim.sub', 'c5555555-5555-4555-8555-555555555555', true);
DO $$ DECLARE base jsonb; res jsonb; rid uuid; e text; t date := ops_private.hb_today();
  xl jsonb;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'MM أحمد', 'phone', '', 'type', 'adult')),
    'payment', jsonb_build_object('due_date', t + 5));
  -- 1 room × 2 nights × 100 = 200 profit needed; cost 1400
  xl := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'MM Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 750)));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
    base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(xl))));
  PERFORM pg_temp.ok('10 profit 100 under 200 → needs the GM', e LIKE '%الحد الأدنى للمكسب%' AND e LIKE '%محتاج موافقة المدير العام%', e);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم',
    'lines', jsonb_build_array(xl)));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('11 with a reason → held', jsonb_array_length(res->'held') = 1
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'awaiting'
    AND public.price_approval_get(rid)->>'issues' LIKE '%الحد الأدنى للمكسب%', res::text);
  PERFORM set_config('t.held', rid::text, true);
  xl := jsonb_set(xl, '{room_lines,0,sell_night}', '800');
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(xl)));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('13 profit 200 → booked and sent', coalesce(jsonb_array_length(res->'held'), 0) = 0
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'hotel_confirmation', res::text);
  PERFORM set_config('t.fine', rid::text, true);
END $$;
DO $$ DECLARE rid uuid := current_setting('t.fine')::uuid; t date := ops_private.hb_today(); e text; xl jsonb;
BEGIN
  xl := jsonb_build_object('type', 'external_hotel', 'check_in', t + 20, 'check_out', t + 22, 'meal_plan', 'AI',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 750)));
  e := pg_temp.err(format('SELECT public.hotel_booking_amend_external(%L, %L::jsonb, %L)', rid, xl, 'تجربة'));
  PERFORM pg_temp.ok('15 changing it under the floor is refused for the employee', e LIKE '%الحد الأدنى للمكسب%', e);
END $$;
RESET ROLE;
DO $$ DECLARE f jsonb; rid uuid := current_setting('t.held')::uuid;
BEGIN
  f := ops_private.margin_floor('visa', '{}', 3, 'EGP');
  PERFORM pg_temp.ok('05 visa per person', (f->>'profit')::numeric = 150, f::text);
  f := ops_private.margin_floor('other', '{}', 3, 'EGP');
  PERFORM pg_temp.ok('06 other per booking', (f->>'profit')::numeric = 300, f::text);
  f := ops_private.margin_floor('hotel', '{"nights":3}', 2, 'EGP');
  PERFORM pg_temp.ok('07 hotel per room per night (no rooms typed = 1 room)', (f->>'profit')::numeric = 300, f::text);
  f := ops_private.margin_floor('hotel', '{"nights":2,"room_lines":[{"room":"دبل","qty":1}]}', 4, 'EGP');
  PERFORM pg_temp.ok('17 people don''t count for a hotel: 1 room × 2 nights', (f->>'profit')::numeric = 200 AND f->>'unit' = 'room_night', f::text);
  f := ops_private.margin_floor('hotel', '{"nights":1}', 1, 'USD');
  PERFORM pg_temp.ok('08 dollars converted', (f->>'profit')::numeric = round(100 * ops_private.fx_cross('EGP', 'USD', ops_private.hb_today()), 2), f::text);
  f := ops_private.margin_floor('hotel', '{"nights":2,"room_lines":[{"room":"دبل","qty":3}]}', 1, 'EGP');
  PERFORM pg_temp.ok('16 3 rooms × 2 nights', (f->>'profit')::numeric = 600, f::text);
  PERFORM pg_temp.ok('09 no rule → nothing', ops_private.margin_floor('flight', '{}', 2, 'EGP') IS NULL);
  PERFORM pg_temp.ok('12 the floor is kept and price_ok says no',
    (SELECT (details->'margin_floor'->>'floor')::numeric FROM reservation_extras WHERE reservation_id = rid) = 1600
    AND NOT ops_private.price_ok(rid), (ops_private.price_snapshot(rid))::text);
  PERFORM pg_temp.ok('14 the fine one passes price_ok', ops_private.price_ok(current_setting('t.fine')::uuid));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
