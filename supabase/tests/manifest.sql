-- «كشف الوصول»: the manifest lists bookings by date with names and what is paid at the hotel;
-- «لم يسكن» is a flag only (sent bookings, from the arrival day, with what the hotel said), checking
-- in clears it. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e9111111-1111-4111-8111-111111111111','authenticated','authenticated','mf.sales@test.invalid','{"full_name":"MF Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e9222222-2222-4222-8222-222222222222','authenticated','authenticated','mf.fin@test.invalid','{"full_name":"MF Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e9333333-3333-4333-8333-333333333333','authenticated','authenticated','mf.buy@test.invalid','{"full_name":"MF Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e9111111-1111-4111-8111-111111111111','sales'), ('e9222222-2222-4222-8222-222222222222','finance'),
 ('e9333333-3333-4333-8333-333333333333','purchasing');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.set_stage(_r text, _s text, _d date) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.hotel_bookings SET stage = _s WHERE reservation_id = _r::uuid;
  UPDATE public.reservation_extras SET service_date = _d WHERE id = (SELECT extra_id FROM public.hotel_bookings WHERE reservation_id = _r::uuid) $$;
CREATE FUNCTION pg_temp.row(_r text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.booking_manifest(ops_private.hb_today() - 3, ops_private.hb_today() + 30)) x WHERE x->>'reservation_id' = _r $$;
GRANT EXECUTE ON FUNCTION pg_temp.ok(text, boolean, text), pg_temp.err(text) TO anon;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub','e9333333-3333-4333-8333-333333333333',true);
SELECT set_config('t.s', public.service_supplier_save(NULL, 'MF Bus Co', '0101 777 5555', '', false,
  '[{"kind":"transport","route_from":"القاهرة","route_to":"الغردقة"}]')::text, true);
SELECT set_config('request.jwt.claim.sub','e9111111-1111-4111-8111-111111111111',true);
SELECT set_config('t.v', (public.service_booking_create(current_setting('t.s')::uuid, 'transport', 'نقل القاهرة ← الغردقة', ops_private.hb_today() + 5,
  '{"from":"القاهرة","to":"الغردقة","go_place":"رمسيس","go_time":"07:00"}', 2, '["MONA ALI","AHMED ALI"]', 'EGP', 1000, 1200, NULL,
  '{"name":"MF منى","phone":"01009990011","kind":"individual"}', ''))->>'id', true);

SELECT pg_temp.ok('01 the manifest lists the booking with its company, names and pickup',
  (pg_temp.row(current_setting('t.v'))->>'provider') = 'MF Bus Co'
  AND (pg_temp.row(current_setting('t.v'))->'names') = '["MONA ALI", "AHMED ALI"]'::jsonb
  AND (pg_temp.row(current_setting('t.v'))->'details'->>'go_place') = 'رمسيس');
SELECT pg_temp.ok('02 no-show only after sending',
  pg_temp.err(format('SELECT public.booking_no_show(%L, true, %L)', current_setting('t.v'), 'مجاش')) LIKE '%اتبعت%');
RESET ROLE;
SELECT pg_temp.set_stage(current_setting('t.v'), 'confirmed', ops_private.hb_today() + 5);
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('03 no-show not before the day',
  pg_temp.err(format('SELECT public.booking_no_show(%L, true, %L)', current_setting('t.v'), 'مجاش')) LIKE '%لسه ما جاش%');
RESET ROLE;
SELECT pg_temp.set_stage(current_setting('t.v'), 'confirmed', ops_private.hb_today());
SET LOCAL ROLE authenticated;
SELECT pg_temp.ok('04 no-show needs what the supplier said',
  pg_temp.err(format('SELECT public.booking_no_show(%L, true, %L)', current_setting('t.v'), ' ')) LIKE '%بلّغ%');
SELECT set_config('request.jwt.claim.sub','e9222222-2222-4222-8222-222222222222',true);
SELECT pg_temp.ok('05 finance cannot mark it',
  pg_temp.err(format('SELECT public.booking_no_show(%L, true, %L)', current_setting('t.v'), 'مجاش')) IS NOT NULL);
SELECT set_config('request.jwt.claim.sub','e9111111-1111-4111-8111-111111111111',true);
SELECT public.booking_no_show(current_setting('t.v')::uuid, true, 'الشركة بلغت إن العميل مجاش');
SELECT pg_temp.ok('06 no-show is a flag: stage and money unchanged, shown in the manifest and the file',
  (pg_temp.row(current_setting('t.v'))->>'no_show_at') IS NOT NULL
  AND (pg_temp.row(current_setting('t.v'))->>'stage') = 'confirmed'
  AND (pg_temp.row(current_setting('t.v'))->>'due')::numeric = 1200
  AND (public.hotel_booking_detail(_reservation => current_setting('t.v')::uuid)->>'no_show_note') = 'الشركة بلغت إن العميل مجاش');
SELECT public.hotel_booking_check_in(current_setting('t.v')::uuid, 'وصل متأخر');
SELECT pg_temp.ok('07 checking in clears it',
  (pg_temp.row(current_setting('t.v'))->>'no_show_at') IS NULL AND (pg_temp.row(current_setting('t.v'))->>'stage') = 'checked_in');
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok('08 anon gets nothing',
  pg_temp.err('SELECT public.booking_manifest(NULL, NULL)') IS NOT NULL);
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
