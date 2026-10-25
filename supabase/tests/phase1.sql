-- Rollback-only security verification. Never run against financial records.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
DO $$ BEGIN
  IF NOT public.access_can('users.roles') THEN RAISE EXCEPTION 'Approved administrator missing'; END IF;
  IF public.access_can_approve('transactions.approve',1,'EGP') THEN RAISE EXCEPTION 'Unconfigured approval allowed'; END IF;
  BEGIN
    PERFORM public.access_set_roles('bb05656c-e8fd-46cb-ad56-10e4164d2dc2',ARRAY['general_manager']);
    RAISE EXCEPTION 'Self role change allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    PERFORM 1 FROM public.bookings LIMIT 1;
    RAISE EXCEPTION 'Legacy financial records exposed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN
    INSERT INTO public.access_assignments(user_id,role_code) VALUES('bb05656c-e8fd-46cb-ad56-10e4164d2dc2','finance');
    RAISE EXCEPTION 'Direct privilege escalation allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000001',true);
DO $$ BEGIN
  IF public.access_can('workspace.view') THEN RAISE EXCEPTION 'Unassigned user allowed'; END IF;
  IF EXISTS(SELECT 1 FROM public.profiles) THEN RAISE EXCEPTION 'RLS exposes another user profile'; END IF;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
  BEGIN
    PERFORM 1 FROM public.profiles LIMIT 1;
    RAISE EXCEPTION 'Anonymous profile access allowed';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
ROLLBACK;