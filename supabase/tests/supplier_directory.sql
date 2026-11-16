-- «الموردين» (owner 2026-11-16). ROLLBACK-ONLY. Run against the demo data:
BEGIN;
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
SELECT set_config('t.sup', (SELECT id::text FROM parties WHERE name = 'Tolip El Galala Demo (مورد)'), true);
SELECT set_config('t.gm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.gm'), true);
DO $$ DECLARE d jsonb := public.supplier_directory(); p jsonb := public.supplier_profile(current_setting('t.sup')::uuid);
BEGIN
  PERFORM pg_temp.ok('01 every supplier is listed', jsonb_array_length(d) >= 30, jsonb_array_length(d)::text);
  PERFORM pg_temp.ok('02 GM sees costs, payables and balances',
    (p->'can'->>'money')::boolean AND p->'payables' IS NOT NULL AND p->'balances' IS NOT NULL
    AND p->'bookings'->0->'cost' <> 'null'::jsonb);
  PERFORM pg_temp.ok('03 stats count the bookings', (p->'stats'->>'total')::int > 0);
END $$;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
DO $$ DECLARE p jsonb := public.supplier_profile(current_setting('t.sup')::uuid);
BEGIN
  PERFORM pg_temp.ok('04 sales: no cost, payables, balances or owed; no edit',
    p->'bookings'->0->'cost' = 'null'::jsonb AND p->'payables' = 'null'::jsonb AND p->'balances' = 'null'::jsonb
    AND NOT (p->'can'->>'edit')::boolean
    AND (SELECT bool_and(x->'owed' = 'null'::jsonb) FROM jsonb_array_elements(public.supplier_directory()) x));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
