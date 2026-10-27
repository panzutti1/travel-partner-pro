-- Supplier payout accounts (where we transfer money to a hotel / supplier). ROLLBACK-ONLY.
-- 5/5 passed live on 2026-10-27: two accounts with single default, required details per kind,
-- only supplier parties, audit of create + change, finance read-only, sales cannot see.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','a3333333-3333-4333-8333-333333333333','authenticated','authenticated','p.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a2222222-2222-4222-8222-222222222222','authenticated','authenticated','p.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a1111111-1111-4111-8111-111111111111','authenticated','authenticated','p.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('a3333333-3333-4333-8333-333333333333','purchasing'),('a2222222-2222-4222-8222-222222222222','finance'),('a1111111-1111-4111-8111-111111111111','sales');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'P Pay Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'P Customer', id, true FROM public.party_categories WHERE code_prefix='TA';
SELECT set_config('t.p',(SELECT id::text FROM public.parties WHERE name='P Pay Hotel'),true);
SELECT set_config('t.cu',(SELECT id::text FROM public.parties WHERE name='P Customer'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE a uuid; b uuid; ok1 boolean := false; ok2 boolean := false; r text := '';
BEGIN
  INSERT INTO public.party_payout_accounts(party_id,kind,holder_name,bank_name,account_number,iban,currency,is_default)
  VALUES (current_setting('t.p')::uuid,'bank','شركة الفندق','البنك الأهلي','100200300','EG380019000500000000263180002','EGP',true) RETURNING id INTO a;
  PERFORM set_config('t.a', a::text, true);
  INSERT INTO public.party_payout_accounts(party_id,kind,holder_name,instapay_address,currency,is_default)
  VALUES (current_setting('t.p')::uuid,'instapay','مدير الفندق','hotel@instapay','EGP',true) RETURNING id INTO b;
  r := r || E'\n' || CASE WHEN NOT (SELECT is_default FROM public.party_payout_accounts WHERE id=a) AND (SELECT is_default FROM public.party_payout_accounts WHERE id=b) THEN 'PASS' ELSE 'FAIL' END || ' 1 two accounts; new default replaces the old one';
  BEGIN INSERT INTO public.party_payout_accounts(party_id,kind,holder_name,currency) VALUES (current_setting('t.p')::uuid,'bank','x','EGP'); EXCEPTION WHEN check_violation THEN ok1 := true; END;
  BEGIN INSERT INTO public.party_payout_accounts(party_id,kind,holder_name,wallet_number) VALUES (current_setting('t.cu')::uuid,'wallet','x','010'); EXCEPTION WHEN insufficient_privilege THEN ok2 := true; END;
  r := r || E'\n' || CASE WHEN ok1 AND ok2 THEN 'PASS' ELSE 'FAIL' END || ' 2 bank needs bank + number; only supplier parties';
  UPDATE public.party_payout_accounts SET iban = 'EG000' WHERE id = a;
  PERFORM set_config('t.r', r, true);
END $$;
RESET ROLE;
DO $$ BEGIN PERFORM set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN (SELECT count(*) FROM public.audit_log WHERE entity_id::text = current_setting('t.a')) >= 2 THEN 'PASS' ELSE 'FAIL' END || ' 3 create + change audited', true); END $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE n int; m int; r text := current_setting('t.r');
BEGIN
  SELECT count(*) INTO n FROM public.party_payout_accounts;
  UPDATE public.party_payout_accounts SET holder_name = 'hack'; GET DIAGNOSTICS m = ROW_COUNT;
  r := r || E'\n' || CASE WHEN n = 2 AND m = 0 THEN 'PASS' ELSE 'FAIL' END || ' 4 finance reads accounts but cannot change them (' || n || '/' || m || ')';
  PERFORM set_config('t.r', r, true);
END $$;
SELECT set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.party_payout_accounts;
  RAISE EXCEPTION 'RESULTS:%', current_setting('t.r') || E'\n' || CASE WHEN n = 0 THEN 'PASS' ELSE 'FAIL' END || ' 5 sales cannot see bank details';
END $$;
ROLLBACK;
