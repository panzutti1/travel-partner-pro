-- «العملاء» sheet and customer page: who may read, sales never see profit, the GM does. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','cp.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c3333333-3333-4333-8333-333333333333','authenticated','authenticated','cp.none@test.invalid','{"full_name":"None"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c2222222-2222-4222-8222-222222222222','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c', (SELECT customer_party_id::text FROM reservations WHERE status <> 'draft' GROUP BY 1 ORDER BY count(*) DESC LIMIT 1), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
SELECT pg_temp.ok('01 no rights → refused', pg_temp.err('SELECT public.customer_directory()') LIKE '%صفحة العملاء%');
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
DO $$ DECLARE d jsonb := public.customer_directory(); p jsonb := public.customer_profile(current_setting('t.c')::uuid);
BEGIN
  PERFORM pg_temp.ok('02 sales sees every customer', jsonb_array_length(d) >= 1);
  PERFORM pg_temp.ok('03 sales: no profit', p->'can'->>'money' = 'false'
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p->'stats'->'money') m WHERE m->>'profit' IS NOT NULL), (p->'stats'->'money')::text);
  PERFORM pg_temp.ok('04 bookings, money and activity are there', jsonb_array_length(p->'bookings') > 0
    AND jsonb_array_length(p->'activity') > 0 AND (p->'stats'->>'total')::int >= 0);
  PERFORM pg_temp.ok('05 sales can book and add a deposit', p->'can'->>'book' = 'true' AND p->'can'->>'deposit' = 'true');
END $$;
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE p jsonb := public.customer_profile(current_setting('t.c')::uuid);
BEGIN
  PERFORM pg_temp.ok('06 GM sees the profit', EXISTS (SELECT 1 FROM jsonb_array_elements(p->'stats'->'money') m WHERE m->>'profit' IS NOT NULL));
  PERFORM pg_temp.ok('07 a supplier-only party is not a customer page',
    pg_temp.err(format('SELECT public.customer_profile(%L)', (SELECT id FROM parties WHERE is_supplier AND NOT is_customer LIMIT 1))) LIKE '%مش موجود%');
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
