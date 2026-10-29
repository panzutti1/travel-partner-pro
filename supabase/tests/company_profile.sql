-- Company profile (إعدادات الشركة): everyone reads, only settings.edit saves. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','cp.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','cp.admin@test.invalid','{"full_name":"Admin"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'), ('c2222222-2222-4222-8222-222222222222','system_administrator');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'c1111111-1111-4111-8111-111111111111'
    ELSE 'c2222222-2222-4222-8222-222222222222' END, true) $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
SELECT pg_temp.ok('01 any employee reads the one profile row', (SELECT count(*) FROM public.company_profile) = 1);
SELECT pg_temp.ok('02 sales cannot save', pg_temp.err($$SELECT public.company_profile_save('{"name":"X"}')$$) LIKE '%مدير النظام%');
SELECT pg_temp.ok('03 no direct table writes', pg_temp.err($$UPDATE public.company_profile SET name = 'X'$$) LIKE '%permission denied%');

SELECT pg_temp.as_('admin');
SELECT pg_temp.ok('04 name is required', pg_temp.err($$SELECT public.company_profile_save('{"name":"  "}')$$) LIKE '%اسم الشركة%');
SELECT pg_temp.ok('05 colour must be #RRGGBB', pg_temp.err($$SELECT public.company_profile_save('{"name":"A","brand_color":"green"}')$$) LIKE '%#RRGGBB%');
SELECT pg_temp.ok('06 logo path must live under company/', pg_temp.err($$SELECT public.company_profile_save('{"name":"A","logo_path":"../x.png"}')$$) LIKE '%اللوجو%');
DO $$ DECLARE r public.company_profile;
BEGIN
  r := public.company_profile_save(jsonb_build_object(
    'name', ' النيل للسياحة ', 'brand_color', '#0e6b73', 'phone', '0225551234', 'whatsapp', '01001234567',
    'logo_path', 'company/logo-1.png', 'tourism_license', 'فئة أ — 1234',
    'bank_details', jsonb_build_array(
      jsonb_build_object('bank', 'CIB', 'holder', 'النيل', 'number', '1000', 'iban', 'EG00', 'currency', 'egp', 'extra', 'x'),
      jsonb_build_object('bank', '', 'number', '', 'iban', '')),
    'voucher_notes', 'الدخول من 2 ظهرًا'));
  PERFORM pg_temp.ok('07 saved and trimmed, colour upper-cased', r.name = 'النيل للسياحة' AND r.brand_color = '#0E6B73' AND r.logo_path = 'company/logo-1.png');
  PERFORM pg_temp.ok('08 bank lines keep known keys, drop empty lines, currency upper-cased',
    jsonb_array_length(r.bank_details) = 1 AND r.bank_details->0->>'currency' = 'EGP' AND NOT (r.bank_details->0 ? 'extra'), r.bank_details::text);
  r := public.company_profile_save('{"name":"النيل للسياحة","phone":"0225550000"}');
  PERFORM pg_temp.ok('09 keys left out stay as they were', r.voucher_notes = 'الدخول من 2 ظهرًا' AND jsonb_array_length(r.bank_details) = 1 AND r.logo_path = 'company/logo-1.png' AND r.phone = '0225550000');
  r := public.company_profile_save('{"name":"النيل للسياحة","logo_path":null}');
  PERFORM pg_temp.ok('10 logo can be removed', r.logo_path IS NULL);
END $$;
RESET ROLE;
SELECT pg_temp.ok('11 changes are audited', (SELECT count(*) FROM public.audit_log WHERE entity = 'company_profile' AND actor_id = 'c2222222-2222-4222-8222-222222222222') >= 3);

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
