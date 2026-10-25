-- Phase 1 close-out: legacy roles must never authorize anything in the new access model.
--
-- Findings (supabase/tests/phase1.sql, checks 24, 25, 30):
--  * Legacy permissive policies on profiles/audit_log still OR-ed with the Phase 1
--    policies, so a legacy user_roles row (e.g. 'owner') exposed every profile and the
--    whole audit log even with no new-model role.
--  * public.has_role / has_any_role / is_staff (SECURITY DEFINER) were executable by
--    signed-in users through /rest/v1/rpc (Supabase advisor 0029). They were only kept
--    executable because those legacy policies call them.
--
-- Change: drop the legacy policies on the objects signed-in users can reach today and
-- replace the storage ones with new-model equivalents, then revoke API execution of the
-- legacy helpers. No table, row, file, or legacy function is dropped. Legacy policies on
-- quarantined tables (no table privileges for API roles) are left untouched; each later
-- phase replaces them when it reopens that table.

-- 1. profiles / audit_log: the Phase 1 policies (phase1_profile_read, phase1_audit_read) remain.
DROP POLICY IF EXISTS "profiles read" ON public.profiles;
DROP POLICY IF EXISTS "audit read" ON public.audit_log;
DROP POLICY IF EXISTS "accountant audit" ON public.audit_log;

-- 2. storage: same intent, expressed with new-model permissions.
--    documents.* is not granted to any role yet, so documents stay closed until their phase.
DROP POLICY IF EXISTS "staff read documents" ON storage.objects;
DROP POLICY IF EXISTS "staff upload documents" ON storage.objects;
DROP POLICY IF EXISTS "owner uploads branding" ON storage.objects;
DROP POLICY IF EXISTS phase1_documents_read ON storage.objects;
DROP POLICY IF EXISTS phase1_documents_upload ON storage.objects;
DROP POLICY IF EXISTS phase1_branding_upload ON storage.objects;
CREATE POLICY phase1_documents_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'documents' AND public.access_can('documents.view'));
CREATE POLICY phase1_documents_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'documents' AND public.access_can('documents.create'));
CREATE POLICY phase1_branding_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'branding' AND public.access_can('settings.edit'));

-- 3. Legacy helpers: no longer callable by API roles.
REVOKE EXECUTE ON FUNCTION public.has_role(public.app_role) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.has_any_role(public.app_role[]) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_staff() FROM PUBLIC, anon, authenticated;

-- 4. Guard: fail the migration if any policy still reachable by API roles depends on a legacy helper.
DO $$
DECLARE bad text;
BEGIN
  SELECT string_agg(p.schemaname||'.'||p.tablename||' :: '||p.policyname, ', ') INTO bad
  FROM pg_policies p
  JOIN pg_class c ON c.relname = p.tablename
  JOIN pg_namespace n ON n.oid = c.relnamespace AND n.nspname = p.schemaname
  WHERE coalesce(p.qual,'')||coalesce(p.with_check,'') ~ '(has_role|has_any_role|is_staff)\('
    AND (has_table_privilege('authenticated', c.oid, 'SELECT,INSERT,UPDATE,DELETE')
         OR has_table_privilege('anon', c.oid, 'SELECT,INSERT,UPDATE,DELETE'));
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'Reachable policies still depend on legacy helpers: %', bad;
  END IF;
END $$;
