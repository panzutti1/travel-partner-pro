-- «إضافة خدمة» → «خارجي»: one service added to one supplier (owner 2026-11-16). ROLLBACK-ONLY.
BEGIN;
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.adm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'system_administrator' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.adm'), true);
DO $$ DECLARE pid uuid; s1 uuid; s2 uuid; n int;
BEGIN
  pid := public.supplier_company_save(NULL, jsonb_build_object('name', 'شركة خدمة اختبار', 'phone', '01011115555',
    'services', jsonb_build_array(jsonb_build_object('kind', 'visa', 'countries', jsonb_build_array('تركيا')))));
  PERFORM set_config('t.pid', pid::text, true);
  s1 := public.supplier_service_add(pid, jsonb_build_object('kind', 'transport', 'route_from', 'القاهرة', 'route_to', 'دهب',
          'stops', jsonb_build_array(jsonb_build_object('side', 'go', 'place', 'رمسيس', 'time', '07:00'))));
  SELECT count(*) INTO n FROM supplier_services WHERE party_id = pid AND is_active;
  PERFORM pg_temp.ok('01 added beside the visa, the visa stays', n = 2
    AND (SELECT 'transport' = ANY(supplier_types) FROM parties WHERE id = pid));
  s2 := public.supplier_service_add(pid, jsonb_build_object('kind', 'transport', 'route_from', 'القاهرة', 'route_to', 'دهب', 'notes', 'كل يوم'));
  PERFORM pg_temp.ok('02 the same route is not duplicated (notes updated, stops kept)', s1 = s2
    AND (SELECT notes = 'كل يوم' AND jsonb_array_length(stops) = 1 FROM supplier_services WHERE id = s1));
  PERFORM pg_temp.ok('03 transport needs a route, visa a country, a day trip its type',
    pg_temp.err(format($q$SELECT public.supplier_service_add(%L, '{"kind":"transport","route_from":"x"}')$q$, pid)) LIKE '%من وإلى%'
    AND pg_temp.err(format($q$SELECT public.supplier_service_add(%L, '{"kind":"visa"}')$q$, pid)) LIKE '%دولة%'
    AND pg_temp.err(format($q$SELECT public.supplier_service_add(%L, '{"kind":"daytrip"}')$q$, pid)) LIKE '%نوع الرحلة%');
END $$;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
DO $$ BEGIN
  PERFORM pg_temp.ok('04 sales cannot add services',
    pg_temp.err(format($q$SELECT public.supplier_service_add(%L, '{"kind":"other","title":"مرشد"}')$q$, current_setting('t.pid'))) LIKE '%للتعاقدات%');
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
