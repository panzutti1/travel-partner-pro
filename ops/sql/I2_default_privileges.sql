-- Valley X — I2: new functions are no longer executable by anonymous visitors (or by everyone) by default.
-- ENVIRONMENT: STAGING FIRST. Production only after the owner approves THIS file and a same-day verified backup exists.
-- Facts (production, read-only, 2026-12-07): new functions get EXECUTE for PUBLIC (PostgreSQL's global default) and
-- for anon (the public schema's default ACL, roles postgres and supabase_admin) — repo migration lock_new_functions
-- (run by hand on 17 Oct) tried a per-schema revoke, which PostgreSQL cannot apply against a global default.
-- Today 16 public functions are anon-callable; 8 are SECURITY DEFINER and all intended (supplier link, voucher check,
-- public website). Every migration so far revokes explicitly, so nothing is exposed today.
-- Tested on a throwaway PostgreSQL 16 (ops/tests): after this, a NEW public function is callable by authenticated
-- but not anon; a NEW ops_private / fin_private function is callable by NOBODY until its migration grants it.
-- BEHAVIOUR CHANGE FOR FUTURE MIGRATIONS (owner decision): every new function must say who may run it
-- (REVOKE … FROM PUBLIC, anon; GRANT EXECUTE … TO authenticated) — the repo's usual pattern. Existing functions,
-- screens and the public website are unchanged. Only role postgres's defaults change (migrations run as postgres).
-- Rollback: I2_default_privileges.rollback.sql
DO $guard$
BEGIN
  IF coalesce(current_setting('vx.env', true), '') NOT IN ('staging', 'production-approved') THEN
    RAISE EXCEPTION 'refused: set vx.env=staging (or vx.env=production-approved after the owner approves this exact file)';
  END IF;
END
$guard$;

ALTER DEFAULT PRIVILEGES FOR ROLE postgres REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
ALTER DEFAULT PRIVILEGES FOR ROLE postgres IN SCHEMA public REVOKE EXECUTE ON FUNCTIONS FROM anon;

SELECT pg_get_userbyid(defaclrole) AS owner, coalesce(defaclnamespace::regnamespace::text, '(all schemas)') AS scope,
       defaclacl::text AS functions_default
  FROM pg_default_acl WHERE defaclobjtype = 'f' ORDER BY 1, 2;
