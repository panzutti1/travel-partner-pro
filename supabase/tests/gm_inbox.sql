-- Rollback-only: the general manager sees the desk's parts, an employee without those rights sees none.
BEGIN;
DO $$ DECLARE gm uuid; emp uuid; r jsonb; s jsonb; BEGIN
  SELECT a.user_id INTO gm FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1;
  SELECT a.user_id INTO emp FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'sales' AND p.is_active
     AND NOT EXISTS (SELECT 1 FROM access_assignments g WHERE g.user_id = a.user_id
                     AND g.role_code IN ('general_manager', 'system_administrator', 'finance', 'hr_manager')) LIMIT 1;
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.gm_inbox();
  RESET ROLE;
  IF NOT (r ? 'transfers' AND r ? 'checks' AND r ? 'credit' AND r ? 'bills' AND r ? 'budgets' AND r ? 'payroll' AND r ? 'year_close') THEN
    RAISE 'gm parts missing %', r; END IF;
  PERFORM set_config('request.jwt.claim.sub', emp::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  s := public.gm_inbox();
  RESET ROLE;
  IF s ? 'transfers' OR s ? 'checks' OR s ? 'credit' OR s ? 'bills' OR s ? 'budgets' OR s ? 'payroll' THEN RAISE 'employee sees %', s; END IF;
  RAISE 'R:2 passed';
END $$;
ROLLBACK;
