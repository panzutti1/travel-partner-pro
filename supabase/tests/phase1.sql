-- Phase 1 access-control acceptance checks. ROLLBACK-ONLY: creates temporary test
-- accounts inside a transaction and always finishes by raising an exception whose
-- message is the report ("PHASE1 RESULTS ..."), so nothing is ever committed.
-- Run as the database owner (SQL editor or MCP execute_sql). Never run against a
-- session that has uncommitted work.
BEGIN;

-- Fixed test identities (never real accounts).
-- T1 finance employee, T2 unassigned, T3 inactive administrator.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','11111111-1111-4111-8111-111111111111','authenticated','authenticated','phase1.t1@test.invalid','{"full_name":"T1"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','22222222-2222-4222-8222-222222222222','authenticated','authenticated','phase1.t2@test.invalid','{"full_name":"T2"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','33333333-3333-4333-8333-333333333333','authenticated','authenticated','phase1.t3@test.invalid','{"full_name":"T3"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('11111111-1111-4111-8111-111111111111','finance'),
 ('33333333-3333-4333-8333-333333333333','system_administrator');
UPDATE public.profiles SET is_active=false WHERE id='33333333-3333-4333-8333-333333333333';
-- A leftover legacy role must never grant access in the new model.
INSERT INTO public.user_roles(user_id,role) VALUES ('22222222-2222-4222-8222-222222222222','owner');

SELECT set_config('t.r','',true);

-- ---------- Owner / CEO ----------
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
DO $$ DECLARE ok boolean; n int;
BEGIN
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN public.access_can('users.roles') THEN 'PASS' ELSE 'FAIL' END)||' 01 owner has users.roles',true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN public.access_can_approve('transactions.approve',1000000000,'EGP') THEN 'PASS' ELSE 'FAIL' END)||' 02 owner approval uncapped',true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN NOT public.access_can_approve('transactions.approve',-1,'EGP') AND NOT public.access_can_approve('transactions.approve',1,'') THEN 'PASS' ELSE 'FAIL' END)||' 03 owner approval still validates amount/currency',true);
  ok:=false; BEGIN PERFORM public.access_set_roles('bb05656c-e8fd-46cb-ad56-10e4164d2dc2',ARRAY['viewer']); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 04 owner cannot change own roles',true);
  ok:=false; BEGIN PERFORM public.access_set_active('bb05656c-e8fd-46cb-ad56-10e4164d2dc2',false); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 05 owner cannot deactivate self',true);
  SELECT count(*) INTO n FROM public.profiles WHERE id IN ('11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=2 THEN 'PASS' ELSE 'FAIL' END)||' 06 owner (users.view) reads staff profiles',true);
  ok:=true; BEGIN PERFORM public.access_set_roles('22222222-2222-4222-8222-222222222222',ARRAY['viewer']); EXCEPTION WHEN OTHERS THEN ok:=false; END;
  SELECT count(*) INTO n FROM public.access_assignments WHERE user_id='22222222-2222-4222-8222-222222222222' AND role_code='viewer';
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok AND n=1 THEN 'PASS' ELSE 'FAIL' END)||' 07 owner assigns role to another user',true);
  SELECT count(*) INTO n FROM public.audit_log WHERE action='access_roles_changed' AND entity_id='22222222-2222-4222-8222-222222222222';
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 08 role change written to audit log',true);
  ok:=false; BEGIN PERFORM public.access_set_roles('22222222-2222-4222-8222-222222222222',ARRAY['not_a_role']); EXCEPTION WHEN OTHERS THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 09 invalid role rejected',true);
  -- undo the viewer grant so T2 is unassigned again for the next checks
  PERFORM public.access_set_roles('22222222-2222-4222-8222-222222222222',ARRAY[]::text[]);
END $$;

-- ---------- T1: finance employee ----------
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; n int;
BEGIN
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN public.access_can('finance.view') AND NOT public.access_can('users.roles') THEN 'PASS' ELSE 'FAIL' END)||' 10 finance has finance.view only',true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN NOT public.access_can_approve('transactions.approve',1,'EGP') THEN 'PASS' ELSE 'FAIL' END)||' 11 finance without limit cannot approve',true);
  SELECT count(*) INTO n FROM public.profiles;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 12 finance sees only own profile (got '||n||')',true);
  SELECT count(*) INTO n FROM public.audit_log;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 13 finance cannot read audit log',true);
  ok:=false; BEGIN PERFORM public.access_set_roles('22222222-2222-4222-8222-222222222222',ARRAY['general_manager']); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 14 finance cannot assign roles',true);
  ok:=false; BEGIN INSERT INTO public.access_assignments(user_id,role_code) VALUES('11111111-1111-4111-8111-111111111111','system_administrator'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 15 direct self-escalation blocked',true);
  ok:=false; BEGIN INSERT INTO public.access_permissions(role_code,permission) VALUES('finance','users.roles'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 16 direct permission grant blocked',true);
  ok:=false; BEGIN INSERT INTO public.access_approval_limits(user_id,permission,currency,maximum_amount) VALUES('11111111-1111-4111-8111-111111111111','transactions.approve','EGP',1e12); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 17 self approval-limit blocked',true);
  ok:=false; BEGIN UPDATE public.profiles SET is_active=true WHERE id='33333333-3333-4333-8333-333333333333'; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 18 direct profile update blocked',true);
  ok:=false; BEGIN PERFORM 1 FROM public.bookings LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 19 legacy bookings table blocked',true);
  ok:=false; BEGIN PERFORM 1 FROM public.hotel_rates LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 20 legacy supplier rates blocked',true);
  ok:=false; BEGIN PERFORM 1 FROM public.journal_entries LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 21 legacy journal blocked',true);
  ok:=false; BEGIN PERFORM access_private.access_can('users.roles'); ok:=true; EXCEPTION WHEN insufficient_privilege THEN ok:=false; END;
  -- private helper is reachable only through invoker wrappers; direct call is allowed by design (schema not exposed via API)
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||'INFO 22 access_private callable in SQL session: '||ok,true);
END $$;

-- ---------- T2: unassigned user that still holds a legacy "owner" role ----------
SELECT set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE n int;
BEGIN
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN NOT public.access_can('workspace.view') THEN 'PASS' ELSE 'FAIL' END)||' 23 unassigned user has no workspace access',true);
  SELECT count(*) INTO n FROM public.profiles;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 24 legacy role grants no extra profiles (got '||n||')',true);
  SELECT count(*) INTO n FROM public.audit_log;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 25 legacy role grants no audit log (got '||n||')',true);
END $$;

-- ---------- T3: inactive administrator ----------
SELECT set_config('request.jwt.claim.sub','33333333-3333-4333-8333-333333333333',true);
DO $$ BEGIN
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN NOT public.access_can('users.roles') AND NOT public.access_can('workspace.view') THEN 'PASS' ELSE 'FAIL' END)||' 26 inactive admin has no permissions',true);
END $$;

-- ---------- Anonymous ----------
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub','',true);
DO $$ DECLARE ok boolean;
BEGIN
  ok:=false; BEGIN PERFORM 1 FROM public.profiles LIMIT 1; EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 27 anon cannot read profiles',true);
  ok:=false; BEGIN PERFORM public.access_can('users.view'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 28 anon cannot call access helpers',true);
  ok:=false; BEGIN PERFORM public.is_staff(); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 29 anon cannot call legacy helpers',true);
END $$;

-- ---------- Legacy helper exposure (advisor warning 0029) ----------
RESET ROLE;
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM information_schema.routine_privileges
   WHERE routine_schema='public' AND routine_name IN ('has_role','has_any_role','is_staff') AND grantee IN ('authenticated','anon','PUBLIC');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 30 legacy SECURITY DEFINER helpers not executable by API roles (grants: '||n||')',true);
  RAISE EXCEPTION 'PHASE1 RESULTS (rolled back):%', current_setting('t.r');
END $$;
ROLLBACK;
