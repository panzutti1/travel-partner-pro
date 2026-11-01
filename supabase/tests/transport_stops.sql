-- Pickup points per transport route on the supplier. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f3333333-3333-4333-8333-333333333333','authenticated','authenticated','ts.buy@test.invalid','{"full_name":"Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','ts.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f3333333-3333-4333-8333-333333333333','purchasing'), ('f4444444-4444-4444-8444-444444444444','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f3333333-3333-4333-8333-333333333333', true);

SELECT pg_temp.ok('01 a wrong time is refused',
  pg_temp.err($$SELECT public.service_supplier_save(NULL, 'TS باص', '01005556677', '', false,
    '[{"kind":"transport","title":"","route_from":"القاهرة","route_to":"الغردقة","stops":[{"side":"go","place":"رمسيس","time":"7:3"}]}]', '')$$) LIKE '%ميعاد التحرك%');

SELECT set_config('t.p', public.service_supplier_save(NULL, 'TS باص', '01005556677', '', false,
  '[{"kind":"transport","title":"","route_from":"القاهرة","route_to":"الغردقة","stops":[
     {"side":"go","place":"مدينة نصر — ميدان الحجاز","time":"07:30"},{"side":"go","place":"  ","time":""},
     {"side":"go","place":"رمسيس","time":"08:15"},{"side":"back","place":"الغردقة — الدهار","time":"15:00"}]}]', '')::text, true);
SELECT pg_temp.ok('02 stops are saved cleaned (blank place dropped)',
  (SELECT jsonb_array_length(s->'stops') = 3 AND s->'stops'->1->>'place' = 'رمسيس' AND s->'stops'->2->>'side' = 'back'
     FROM public.service_suppliers('transport', 'TS', '', 'القاهرة', 'الغردقة') x, jsonb_array_elements(x.services) s));

SELECT public.service_supplier_save(current_setting('t.p')::uuid, 'TS باص', '01005556677', '', false,
  (SELECT jsonb_agg(s - 'stops') FROM public.service_suppliers('transport', 'TS', '', '', '') x, jsonb_array_elements(x.services) s), NULL);
SELECT pg_temp.ok('03 saving without stops keeps them',
  (SELECT jsonb_array_length(s->'stops') = 3 FROM public.service_suppliers('transport', 'TS', '', '', '') x, jsonb_array_elements(x.services) s));

SELECT set_config('request.jwt.claim.sub', 'f4444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('04 the booking team sees the stops',
  (SELECT s->'stops'->0->>'time' = '07:30' FROM public.service_suppliers('transport', '', '', 'القاهرة', '') x, jsonb_array_elements(x.services) s WHERE x.name = 'TS باص'));

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
