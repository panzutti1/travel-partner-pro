-- «إضافات وخصومات» on contracted and outside hotels. ROLLBACK-ONLY. Needs the «(تجربة)» data.
-- Contracted: DBL 3 nights (sell 5000 / cost 4500 a night) = 15000 / 13500
--   + extra «عشاء رأس السنة» cost 800 sell 1200, customer discount 500, hotel discount 300
--   → sell 15700, cost 14000.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','ad.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true),
       set_config('t.h',(SELECT id::text FROM accommodations WHERE name='فندق تجربة مباشر - الغردقة'),true),
       set_config('t.dbl',(SELECT id::text FROM room_types WHERE code='DBL' LIMIT 1),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE base jsonb; res jsonb; rid uuid; x jsonb; e text; ad jsonb;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'AD أحمد', 'phone', '', 'type', 'adult')));
  ad := jsonb_build_object('extras', jsonb_build_array(jsonb_build_object('name', 'عشاء رأس السنة', 'cost', 800, 'sell', 1200)),
          'customer_discount', 500, 'supplier_discount', 300);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.h'), 'check_in', '2026-12-10', 'check_out', '2026-12-13',
      'meal_plan', 'AI', 'currency', 'EGP', 'addons', ad,
      'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', jsonb_build_array(jsonb_build_array(0))))))));
  rid := (res->'bookings'->0->>'id')::uuid;
  x := pg_temp.q(format('SELECT sell_total, cost_total FROM reservation_line_totals WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('01 contracted: sell 15000 + 1200 − 500 = 15700, cost 13500 + 800 − 300 = 14000',
    (x->>'sell_total')::numeric = 15700 AND (x->>'cost_total')::numeric = 14000, x::text);
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('02 the booking file shows the extra and the customer discount, no cost',
    x->'addons'->'extras'->0->>'name' = 'عشاء رأس السنة' AND (x->'addons'->>'customer_discount')::numeric = 500
    AND (x->'addons')::text NOT LIKE '%cost%' AND (x->>'due')::numeric = 15700, (x->'addons')::text);

  -- outside hotel: 1 دبل × 2 nights × (700 / 1000) = 1400 / 2000; + extra 100/250, customer −150, hotel −50
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'AD Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', '2026-12-10', 'check_out', '2026-12-12',
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)),
      'addons', jsonb_build_object('extras', jsonb_build_array(jsonb_build_object('name', 'ترانسفير', 'cost', 100, 'sell', 250)),
                                   'customer_discount', 150, 'supplier_discount', 50)))));
  rid := (res->'bookings'->0->>'id')::uuid;
  x := pg_temp.q(format('SELECT sell_total, cost_total FROM reservation_line_totals WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('03 outside: sell 2000 + 250 − 150 = 2100, cost 1400 + 100 − 50 = 1450',
    (x->>'sell_total')::numeric = 2100 AND (x->>'cost_total')::numeric = 1450, x::text);

  -- selling below cost after discounts needs approval
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.h'), 'check_in', '2026-12-10', 'check_out', '2026-12-13',
      'meal_plan', 'AI', 'currency', 'EGP', 'addons', jsonb_build_object('customer_discount', 2000),
      'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', jsonb_build_array(jsonb_build_array(0)))))))));
  PERFORM pg_temp.ok('04 a discount that sells below cost is refused without approval', e LIKE '%أقل من التكلفة%', e);
END $$;
RESET ROLE;
SELECT pg_temp.ok('05 an extra needs a name',
  pg_temp.err($q$SELECT ops_private.ub_addons('{"extras":[{"name":"","cost":10,"sell":20}]}')$q$) LIKE '%اسم كل إضافة%');
DO $$ BEGIN RAISE EXCEPTION 'ADDONS RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
