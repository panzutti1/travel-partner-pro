-- One company, many services (owner 2026-11-16). ROLLBACK-ONLY.
BEGIN;
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
SELECT set_config('t.pur', (SELECT user_id::text FROM access_assignments WHERE role_code = 'system_administrator' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.pur'), true);
DO $$ DECLARE pid uuid; p jsonb; sid text;
BEGIN
  pid := public.supplier_company_save(NULL, jsonb_build_object('name', 'شركة اختبار متعددة', 'phone', '01011112222',
    'agent', true, 'currency', 'SAR', 'deal_mode', 'external', 'confirm_via', 'whatsapp', 'confirm_hours', '6',
    'contact_name', 'أستاذ سامي', 'contact_phone', '01033334444',
    'services', jsonb_build_array(jsonb_build_object('kind', 'transport', 'route_from', 'جدة', 'route_to', 'مكة'),
                                  jsonb_build_object('kind', 'visa', 'countries', jsonb_build_array('السعودية')))));
  PERFORM set_config('t.pid', pid::text, true);
  p := public.supplier_profile(pid);
  PERFORM pg_temp.ok('01 one company: agent + transport + visa, external, SAR, whatsapp 6h, contact',
    'agency' = ANY(ARRAY(SELECT jsonb_array_elements_text(p->'party'->'types'))) AND jsonb_array_length(p->'services') = 2
    AND p->'party'->>'deal_mode' = 'external' AND p->'party'->>'default_currency' = 'SAR'
    AND p->'party'->>'confirm_via' = 'whatsapp' AND (p->'party'->>'confirm_hours')::int = 6
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(p->'contacts') c WHERE c->>'name' = 'أستاذ سامي'));
  PERFORM pg_temp.ok('02 it shows as hotel intermediary and as a transport supplier',
    EXISTS (SELECT 1 FROM jsonb_array_elements(public.hotel_booking_sources()->'companies') c WHERE c->>'id' = pid::text)
    AND EXISTS (SELECT 1 FROM public.service_suppliers(_kind => 'transport') s WHERE s.party_id = pid));
  SELECT s->>'id' INTO sid FROM jsonb_array_elements(p->'services') s WHERE s->>'kind' = 'transport';
  PERFORM public.supplier_company_save(pid, jsonb_build_object('name', 'شركة اختبار متعددة', 'phone', '01011112222',
    'agent', false, 'deal_mode', 'contracted',
    'services', jsonb_build_array(jsonb_build_object('id', sid, 'kind', 'transport', 'route_from', 'جدة', 'route_to', 'المدينة'))));
  p := public.supplier_profile(pid);
  PERFORM pg_temp.ok('03 edit keeps the service id, drops visa and agent',
    jsonb_array_length(p->'services') = 1 AND p->'services'->0->>'id' = sid AND p->'services'->0->>'to' = 'المدينة'
    AND NOT ('agency' = ANY(ARRAY(SELECT jsonb_array_elements_text(p->'party'->'types'))))
    AND p->'party'->>'deal_mode' = 'contracted');
  BEGIN
    PERFORM public.supplier_company_save(NULL, jsonb_build_object('name', 'فاضية', 'phone', '01011119999'));
    PERFORM pg_temp.ok('04 nothing offered is refused', false);
  EXCEPTION WHEN check_violation THEN PERFORM pg_temp.ok('04 nothing offered is refused', true); END;
END $$;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
DO $$ BEGIN
  BEGIN
    PERFORM public.supplier_company_save(NULL, jsonb_build_object('name', 'مبيعات', 'phone', '01011118888', 'agent', true));
    PERFORM pg_temp.ok('05 sales cannot add a company', false);
  EXCEPTION WHEN insufficient_privilege THEN PERFORM pg_temp.ok('05 sales cannot add a company', true); END;
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
