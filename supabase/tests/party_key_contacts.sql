-- «المدير العام · مسؤول الحجوزات · المحاسب» (owner 2026-11-30): optional name + phone of each on a company / authority customer,
-- a supplier and a hotel; individuals never. ROLLBACK-ONLY. Expected: every line «PASS».
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','qa.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','qa.buy@test.invalid','{"full_name":"Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c4444444-4444-4444-8444-444444444444','authenticated','authenticated','qa.hr@test.invalid','{"full_name":"HR"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c5555555-5555-4555-8555-555555555555','authenticated','authenticated','qa.ops@test.invalid','{"full_name":"Ops"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'),('c2222222-2222-4222-8222-222222222222','purchasing'),
 ('c5555555-5555-4555-8555-555555555555','operations');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'QA شركة عميل', id, true FROM public.party_categories WHERE code_prefix='CRP';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'QA شركة مورد', id, true, ARRAY['agency'] FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='QA شركة عميل'),true),
       set_config('t.s',(SELECT id::text FROM public.parties WHERE name='QA شركة مورد'),true), set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c4444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('01 an employee with no customer / supplier right cannot save',
  pg_temp.err(format($q$SELECT public.party_key_contacts_save(%L, '{"gm":{"name":"x","phone":"01001234567"}}')$q$, current_setting('t.c'))) LIKE '%مش مسموحلك%');

SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE r jsonb; c uuid := current_setting('t.c')::uuid;
BEGIN
  PERFORM pg_temp.ok('02 a short phone is refused with the person''s name',
    pg_temp.err(format($q$SELECT public.party_key_contacts_save(%L, '{"accountant":{"name":"م. سامي","phone":"123"}}')$q$, c)) LIKE '%المحاسب%');
  r := public.party_key_contacts_save(c, '{"gm":{"name":"أ. هشام","phone":"0100 111 2222"},"reservations_head":{"name":"منى","phone":"01222333444"},"accountant":{"name":"","phone":""}}');
  PERFORM pg_temp.ok('03 the three come back as typed (empty one = empty)',
    r->'gm'->>'name' = 'أ. هشام' AND r->'reservations_head'->>'phone' = '01222333444' AND r->'accountant'->>'name' = '', r::text);
  PERFORM pg_temp.ok('04 stored as contacts of the right department, labelled',
    (SELECT count(*) FROM public.party_contacts WHERE party_id = c AND is_active AND role IS NOT NULL) = 2
    AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = c AND role = 'gm' AND department = 'management' AND notes = 'المدير العام')
    AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = c AND role = 'reservations_head' AND department = 'reservations'));
  r := public.party_key_contacts_save(c, '{"gm":{"name":"أ. هشام علي","phone":"01001112222"}}');
  PERFORM pg_temp.ok('05 editing updates the same row; keys left out stay',
    r->'gm'->>'name' = 'أ. هشام علي' AND r->'reservations_head'->>'name' = 'منى'
    AND (SELECT count(*) FROM public.party_contacts WHERE party_id = c AND role = 'gm') = 1);
  r := public.party_key_contacts_save(c, '{"reservations_head":{"name":"","phone":""}}');
  PERFORM pg_temp.ok('06 clearing deactivates (nothing deleted)',
    r->'reservations_head'->>'name' = ''
    AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = c AND role = 'reservations_head' AND NOT is_active));
  r := public.party_key_contacts_save(c, '{"reservations_head":{"name":"كريم","phone":"01555666777"}}');
  PERFORM pg_temp.ok('07 setting it again after clearing works', r->'reservations_head'->>'name' = 'كريم');
  PERFORM pg_temp.ok('08 the sales team cannot touch a supplier',
    pg_temp.err(format($q$SELECT public.party_key_contacts_save(%L, '{"gm":{"name":"x","phone":"01001234567"}}')$q$, current_setting('t.s'))) LIKE '%مش مسموحلك%');
END $$;

SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
DO $$ DECLARE r jsonb; s uuid := current_setting('t.s')::uuid; h uuid; hp uuid;
BEGIN
  r := public.party_key_contacts_save(s, '{"accountant":{"name":"م. سامي","phone":"01099988877"}}');
  PERFORM pg_temp.ok('09 contracting saves a supplier''s accountant', r->'accountant'->>'name' = 'م. سامي'
    AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = s AND role = 'accountant' AND department = 'accounts'));
  INSERT INTO public.accommodations(code, name, status) VALUES ('', 'QA فندق المورد', 'active') RETURNING id INTO h;
  r := public.party_key_contacts_save(NULL, '{"gm":{"name":"مدير الفندق","phone":"0653334444"}}', h);
  SELECT supplier_party_id INTO hp FROM public.accommodations WHERE id = h;
  PERFORM pg_temp.ok('10 a hotel: its supplier account is made and holds the person',
    hp IS NOT NULL AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = hp AND role = 'gm' AND name = 'مدير الفندق'));
  PERFORM pg_temp.ok('11 read by hotel', public.party_key_contacts(NULL, h)->'gm'->>'phone' = '0653334444');
END $$;

SELECT set_config('request.jwt.claim.sub', 'c5555555-5555-4555-8555-555555555555', true);
SELECT pg_temp.ok('12 a viewer reads them', public.party_key_contacts(current_setting('t.c')::uuid)->'gm'->>'name' = 'أ. هشام علي');

RESET ROLE;
DO $$ DECLARE ind uuid; BEGIN
  SELECT id INTO ind FROM public.parties WHERE is_individual LIMIT 1;
  IF ind IS NOT NULL THEN
    PERFORM set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
    PERFORM pg_temp.ok('13 an individual customer is refused',
      pg_temp.err(format($q$SELECT ops_private.key_contacts_save(%L, NULL, '{"gm":{"name":"x","phone":"01001234567"}}')$q$, ind)) LIKE '%للشركات والهيئات%');
  END IF;
END $$;

SELECT current_setting('t.r') AS result;
ROLLBACK;
