-- Rollback-only: employees without an account — present by default, absence marks by the responsible employee,
-- leave on their behalf, payroll counts only marked absences, everyone else unchanged. Raises R:<results>.
BEGIN;
CREATE TEMP TABLE pay_before ON COMMIT DROP AS
  SELECT * FROM ops_private.hr_payroll_calc(date_trunc('month', ops_private.hb_today())::date);
-- (the migration 20261202110000_hr_no_login_staff must be applied before the block below)
DO $t$
DECLARE gm uuid; resp uuid; other uuid; u uuid; td date := ops_private.hb_today(); d1 date; d2 date; lv uuid;
  r text := ''; e text; j jsonb; n int;
BEGIN
  SELECT a.user_id INTO gm FROM access_assignments a WHERE a.role_code = 'general_manager' LIMIT 1;
  SELECT a.user_id INTO resp FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'sales' AND p.is_active AND NOT p.is_demo AND a.user_id <> gm
     AND NOT EXISTS (SELECT 1 FROM access_assignments x WHERE x.user_id = a.user_id AND x.role_code IN ('general_manager','system_administrator','hr_manager')) LIMIT 1;
  SELECT a.user_id INTO other FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE p.is_active AND NOT p.is_demo AND a.user_id NOT IN (gm, resp)
     AND NOT EXISTS (SELECT 1 FROM access_assignments x WHERE x.user_id = a.user_id AND x.role_code IN ('general_manager','system_administrator','hr_manager')) LIMIT 1;

  -- 1) only HR / GM create him; then he exists with an internal, banned account
  PERFORM set_config('request.jwt.claims', json_build_object('sub', resp, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.hr_staff_nologin_create('اختبار', gm); r := r || ' FAIL1a'; EXCEPTION WHEN insufficient_privilege THEN r := r || ' ok1a'; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  u := public.hr_staff_nologin_create('أوفيس بوي اختبار', resp, 'أوفيس بوي', '01000000000');
  r := r || CASE WHEN (SELECT banned_until > now() + interval '100 years' AND email LIKE '%@staff.invalid' FROM auth.users WHERE id = u)
                  AND (SELECT no_login AND attendance_by = resp FROM hr_employees WHERE user_id = u) THEN ' ok1b' ELSE ' FAIL1b' END;
  -- let him have started 20 days ago (inside this rolled-back test only)
  UPDATE profiles SET created_at = now() - interval '20 days' WHERE id = u;
  d1 := (SELECT g::date FROM generate_series(td - 6, td - 1, interval '1 day') g WHERE ops_private.hr_is_workday(g::date) ORDER BY g DESC LIMIT 1);
  d2 := (SELECT g::date FROM generate_series(td + 1, td + 7, interval '1 day') g WHERE ops_private.hr_is_workday(g::date) ORDER BY g LIMIT 1);

  -- 2) the responsible employee sees him, present by default, no e-mail shown
  PERFORM set_config('request.jwt.claims', json_build_object('sub', resp, 'role', 'authenticated')::text, true);
  j := (SELECT x FROM jsonb_array_elements(public.hr_employees_list()) x WHERE x->>'user_id' = u::text);
  r := r || CASE WHEN j IS NOT NULL AND j->>'email' = '' AND (j->>'no_login')::boolean THEN ' ok2a' ELSE ' FAIL2a' END;
  j := (SELECT x FROM jsonb_array_elements(public.hr_sheet(d1, d1, u)) x LIMIT 1);
  r := r || CASE WHEN j->>'status' = 'present' AND (j->>'auto')::boolean AND (j->>'can_mark')::boolean THEN ' ok2b' ELSE ' FAIL2b:' || coalesce(j::text, 'null') END;
  j := public.hr_marks_due();
  r := r || CASE WHEN (SELECT count(*) FROM jsonb_array_elements(j->'staff') x WHERE x->>'user_id' = u::text AND NOT (x->>'answered')::boolean) = 1
                   OR NOT (j->>'workday')::boolean THEN ' ok2c' ELSE ' FAIL2c' END;

  -- 3) marks: absent on d1, then the sheet / payroll / rate follow; future and strangers refused
  -- a month whose payroll is approved: the responsible employee is refused, the GM goes on
  IF ops_private.hr_month_locked(d1) THEN
    BEGIN PERFORM public.hr_day_mark(u, d1, 'absent', ''); r := r || ' FAIL3L'; EXCEPTION WHEN insufficient_privilege THEN r := r || ' ok3L(locked)'; END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  END IF;
  PERFORM public.hr_day_mark(u, d1, 'absent', 'ما جاش');
  j := (SELECT x FROM jsonb_array_elements(public.hr_sheet(d1, d1, u)) x LIMIT 1);
  r := r || CASE WHEN j->>'status' = 'absent' AND j->>'marked_by' IS NOT NULL THEN ' ok3a' ELSE ' FAIL3a' END;
  BEGIN PERFORM public.hr_day_mark(u, td + 1, 'absent', ''); r := r || ' FAIL3b'; EXCEPTION WHEN check_violation THEN r := r || ' ok3b'; END;
  IF other IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', other, 'role', 'authenticated')::text, true);
    BEGIN PERFORM public.hr_day_mark(u, d1, 'present', ''); r := r || ' FAIL3c'; EXCEPTION WHEN insufficient_privilege THEN r := r || ' ok3c'; END;
    r := r || CASE WHEN NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.hr_employees_list()) x WHERE x->>'user_id' = u::text) THEN ' ok3d' ELSE ' FAIL3d' END;
    PERFORM set_config('request.jwt.claims', json_build_object('sub',
      CASE WHEN ops_private.hr_month_locked(d1) THEN gm ELSE resp END, 'role', 'authenticated')::text, true);
  END IF;
  SELECT absent_days INTO n FROM ops_private.hr_payroll_calc(date_trunc('month', d1)::date) WHERE user_id = u;
  r := r || CASE WHEN n = 1 THEN ' ok3e' ELSE ' FAIL3e:' || coalesce(n::text, 'null') END;
  -- changing it back to present is logged too
  PERFORM public.hr_day_mark(u, d1, 'present', 'كان في مأمورية');
  SELECT absent_days INTO n FROM ops_private.hr_payroll_calc(date_trunc('month', d1)::date) WHERE user_id = u;
  r := r || CASE WHEN n = 0 AND jsonb_array_length(public.hr_day_mark_history(u)) = 2 THEN ' ok3f' ELSE ' FAIL3f' END;

  -- 4) leave on his behalf: the requester cannot approve; HR / GM can; then the day is leave and cannot be marked
  PERFORM set_config('request.jwt.claims', json_build_object('sub', resp, 'role', 'authenticated')::text, true);
  lv := public.hr_leave_request_for(u, 'sick', d2, d2, 'تعبان');
  r := r || CASE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(public.hr_leaves('team')) x WHERE x->>'id' = lv::text AND (x->>'on_behalf')::boolean
                                 AND NOT (x->>'can_decide')::boolean) THEN ' ok4a' ELSE ' FAIL4a' END;
  BEGIN PERFORM public.hr_leave_decide(lv, true, ''); r := r || ' FAIL4b'; EXCEPTION WHEN insufficient_privilege THEN r := r || ' ok4b'; END;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.hr_leave_decide(lv, true, '');
  r := r || CASE WHEN (SELECT status FROM hr_leave_requests WHERE id = lv) = 'approved' THEN ' ok4c' ELSE ' FAIL4c' END;

  -- 5) every employee with an account: payroll unchanged
  SELECT count(*) INTO n FROM ops_private.hr_payroll_calc(date_trunc('month', td)::date) a JOIN pay_before b USING (user_id)
   WHERE (a.absent_days, a.unpaid_days, a.late_min, a.absence_amount, a.late_amount) IS DISTINCT FROM (b.absent_days, b.unpaid_days, b.late_min, b.absence_amount, b.late_amount);
  r := r || CASE WHEN n = 0 THEN ' ok5' ELSE ' FAIL5:' || n END;

  RAISE EXCEPTION 'R:%', r;
END $t$;
ROLLBACK;
