-- Phase 2 master-data acceptance checks. ROLLBACK-ONLY: temporary accounts and records
-- are created inside a transaction; the final RAISE carries the report and rolls back.
-- Run as the database owner. Sequences (party category counters are rows, so they roll
-- back; the hotel code sequence advances) — reset with:
--   select setval('md_private.accommodation_code_seq', coalesce((select max(substr(code,3)::int) from public.accommodations),0)+1, false);
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','a1111111-1111-4111-8111-111111111111','authenticated','authenticated','p2.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a2222222-2222-4222-8222-222222222222','authenticated','authenticated','p2.purch@test.invalid','{"full_name":"Purchasing"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a3333333-3333-4333-8333-333333333333','authenticated','authenticated','p2.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a4444444-4444-4444-8444-444444444444','authenticated','authenticated','p2.view@test.invalid','{"full_name":"Viewer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('a1111111-1111-4111-8111-111111111111','sales'),
 ('a2222222-2222-4222-8222-222222222222','purchasing'),
 ('a3333333-3333-4333-8333-333333333333','finance'),
 ('a4444444-4444-4444-8444-444444444444','viewer');
SELECT set_config('t.r','',true);

-- ---------------- Sales
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; n int; v text; pid uuid; cat uuid;
BEGIN
  SELECT count(*) INTO n FROM public.currencies;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n>=2 THEN 'PASS' ELSE 'FAIL' END)||' 01 sales reads reference data',true);
  ok:=false; BEGIN INSERT INTO public.currencies(code,name_ar) VALUES('SAR','ريال'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 02 sales cannot edit reference data',true);
  SELECT id INTO cat FROM public.party_categories WHERE code_prefix='TA';
  INSERT INTO public.parties(name,category_id,is_customer) VALUES('شركة النور للسياحة',cat,true) RETURNING id, code INTO pid, v;
  PERFORM set_config('t.customer',pid::text,true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v='TA-0001' THEN 'PASS' ELSE 'FAIL' END)||' 03 customer code generated from category ('||v||')',true);
  ok:=false; BEGIN INSERT INTO public.parties(name,category_id,is_supplier,supplier_types) VALUES('مورد ممنوع',cat,true,'{agency}'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 04 sales cannot create supplier',true);
  INSERT INTO public.party_contacts(party_id,department,name,phone) VALUES(pid,'reservations','أحمد','+20 100 123 4567');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||'PASS 05 sales adds contact to customer',true);
  ok:=false; BEGIN INSERT INTO public.parties(name,category_id,is_customer) VALUES('  شركه  النور للسياحه ',cat,true); EXCEPTION WHEN unique_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 06 duplicate name (Arabic spelling/space variant) rejected',true);
  ok:=false; BEGIN UPDATE public.parties SET code='X-1' WHERE id=pid; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 07 party code immutable',true);
  ok:=false; BEGIN DELETE FROM public.parties WHERE id=pid; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 08 hard delete blocked',true);
  UPDATE public.parties SET notes='عميل مهم', created_by='a4444444-4444-4444-8444-444444444444' WHERE id=pid;
  SELECT created_by::text INTO v FROM public.parties WHERE id=pid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v='a1111111-1111-4111-8111-111111111111' THEN 'PASS' ELSE 'FAIL' END)||' 09 created_by cannot be spoofed',true);
  SELECT count(*) INTO n FROM public.cash_accounts;
  ok:=false; BEGIN INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES('X','x','cashbox','EGP'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok AND n=0 THEN 'PASS' ELSE 'FAIL' END)||' 10 sales has no cash-account access',true);
  ok:=false; BEGIN INSERT INTO public.accommodations(name) VALUES('فندق ممنوع'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 11 sales cannot manage hotels',true);
END $$;

-- ---------------- Purchasing (contracting)
SELECT set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE ok boolean; n int; v text; hp uuid; acc uuid; dbl uuid;
BEGIN
  INSERT INTO public.parties(name,category_id,is_supplier,supplier_types)
    VALUES('فندق تيوليب طابا', (SELECT id FROM public.party_categories WHERE code_prefix='HTL'), true, '{hotel,hotel}') RETURNING id, code INTO hp, v;
  PERFORM set_config('t.hotelparty',hp::text,true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v='HTL-0001' THEN 'PASS' ELSE 'FAIL' END)||' 12 supplier code generated ('||v||')',true);
  SELECT supplier_types::text INTO v FROM public.parties WHERE id=hp;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v='{hotel}' THEN 'PASS' ELSE 'FAIL' END)||' 13 supplier types de-duplicated',true);
  SELECT count(*) INTO n FROM public.parties WHERE id=current_setting('t.customer')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 14 purchasing cannot see customer-only party',true);
  INSERT INTO public.accommodations(name,contract_mode,supplier_party_id,tax_id,commercial_registration) VALUES('Tolip Taba','contracted',hp,'T2-901','CR2-901') RETURNING id, code INTO acc, v;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v ~ '^H-[0-9]{4}$' THEN 'PASS' ELSE 'FAIL' END)||' 15 hotel created with code '||v,true);
  ok:=false; BEGIN INSERT INTO public.accommodations(name,supplier_party_id,tax_id,commercial_registration) VALUES('Bad link',current_setting('t.customer')::uuid,'T2-902','CR2-902'); EXCEPTION WHEN check_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 16 hotel cannot link to a non-supplier party',true);
  SELECT id INTO dbl FROM public.room_types WHERE code='DBL';
  INSERT INTO public.accommodation_room_types(accommodation_id,room_type_id,max_adults) VALUES(acc,dbl,2);
  ok:=false; BEGIN INSERT INTO public.accommodation_room_types(accommodation_id,room_type_id) VALUES(acc,dbl); EXCEPTION WHEN unique_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 17 room type added once per hotel',true);
  ok:=false; BEGIN UPDATE public.parties SET supplier_types='{transport}' WHERE id=hp; EXCEPTION WHEN check_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 18 linked hotel supplier keeps its role',true);
END $$;

-- ---------------- Owner creates a party that is both customer and supplier
SELECT set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
DO $$ DECLARE v text; pid uuid;
BEGIN
  INSERT INTO public.parties(name,category_id,is_customer,is_supplier,supplier_types)
    VALUES('ماركيز', (SELECT id FROM public.party_categories WHERE code_prefix='TA'), true, true, '{agency}') RETURNING id, code INTO pid, v;
  PERFORM set_config('t.dual',pid::text,true);
  INSERT INTO public.party_contacts(party_id,department,phone) VALUES(pid,'accounts','01229998877');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v='TA-0002' THEN 'PASS' ELSE 'FAIL' END)||' 19 category counter continues ('||v||')',true);
END $$;

-- ---------------- Sales vs the dual party
SELECT set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; n int;
BEGIN
  SELECT count(*) INTO n FROM public.parties WHERE id=current_setting('t.dual')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 20 sales sees dual party (customer side)',true);
  ok:=false; BEGIN UPDATE public.parties SET notes='x' WHERE id=current_setting('t.dual')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 21 editing a dual party needs supplier rights too',true);
  ok:=false; BEGIN UPDATE public.parties SET is_supplier=true, supplier_types='{agency}' WHERE id=current_setting('t.customer')::uuid; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 22 sales cannot turn a customer into a supplier',true);
END $$;

-- ---------------- Finance
SELECT set_config('request.jwt.claim.sub','a3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE n int; ok boolean; acc uuid;
BEGIN
  INSERT INTO public.cash_accounts(code,name,kind,currency,bank_name) VALUES('CIB-924','حساب CIB','bank','EGP','CIB') RETURNING id INTO acc;
  SELECT count(*) INTO n FROM public.cash_accounts;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 23 finance manages cash accounts',true);
  ok:=false; BEGIN UPDATE public.cash_accounts SET currency='USD' WHERE id=acc; EXCEPTION WHEN check_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 23b cash account currency locked after creation',true);
  SELECT count(*) INTO n FROM public.parties;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=3 THEN 'PASS' ELSE 'FAIL' END)||' 24 finance sees customers and suppliers (got '||n||')',true);
END $$;

-- ---------------- Viewer
SELECT set_config('request.jwt.claim.sub','a4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE ok boolean; n int;
BEGIN
  SELECT count(*) INTO n FROM public.parties;
  ok:=false; BEGIN INSERT INTO public.parties(name,category_id,is_customer) VALUES('عرض فقط',(SELECT id FROM public.party_categories LIMIT 1),true); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok AND n=3 THEN 'PASS' ELSE 'FAIL' END)||' 25 viewer reads but cannot write',true);
  SELECT count(*) INTO n FROM public.cash_accounts;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 26 viewer cannot see bank details',true);
END $$;

-- ---------------- Search
SELECT set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
DO $$ DECLARE n int; v text;
BEGIN
  SELECT count(*), max(code) INTO n, v FROM public.search_parties('شركه النور','all',NULL,'active',25,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 AND v='TA-0001' THEN 'PASS' ELSE 'FAIL' END)||' 27 search tolerant to Arabic spelling',true);
  SELECT count(*), max(code) INTO n, v FROM public.search_parties('0100 123 4567','all',NULL,'active',25,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 AND v='TA-0001' THEN 'PASS' ELSE 'FAIL' END)||' 28 search by phone digits',true);
  SELECT count(*) INTO n FROM public.search_parties('','hotel',NULL,'active',25,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 29 filter by supplier type',true);
  SELECT max(total_count) INTO n FROM public.search_parties('','all',NULL,'all',1,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=3 THEN 'PASS' ELSE 'FAIL' END)||' 30 total count independent of page size',true);
  SELECT count(*) INTO n FROM public.search_parties('%','all',NULL,'all',25,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 31 wildcard input treated literally',true);
END $$;
SELECT set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.search_parties('','all',NULL,'all',25,0);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=2 THEN 'PASS' ELSE 'FAIL' END)||' 32 search respects visibility (purchasing got '||n||')',true);
END $$;

-- ---------------- Audit and anonymous
RESET ROLE;
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.audit_log WHERE entity='parties' AND action='md_update'
    AND actor_id='a1111111-1111-4111-8111-111111111111' AND details->'changes' ? 'notes' AND NOT (details->'changes' ? 'created_by');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 33 audit keeps actor and before/after values',true);
END $$;
SET LOCAL ROLE anon;
DO $$ DECLARE ok boolean;
BEGIN
  ok:=false; BEGIN PERFORM 1 FROM public.parties; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 34 anon cannot read parties',true);
  ok:=false; BEGIN PERFORM public.search_parties(); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 35 anon cannot search',true);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'PHASE2 RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
