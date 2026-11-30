-- Attendance counts from the day the employee's account was made (owner 2026-11-30: «من تاريخ عمل أكونت موظف في
-- السيستم يبدأ يحسب الحضور والغياب، مش بأثر رجعي»). Before: with no hire date on `hr_employees` (none has one) every
-- day of the chosen period was «غياب» — an account made on Nov 30 showed absent for all of November, and the payroll
-- link would have deducted those days. Now a day counts only from the later of the hire date and the account's own
-- day (Cairo); days before it are not in the sheet and never deducted. Only that one condition changes in both
-- functions. No DROP, no DELETE.

CREATE OR REPLACE FUNCTION ops_private.hr_sheet(_from date, _to date, _user uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE td date := ops_private.hb_today();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF _to < _from OR _to - _from > 62 THEN RAISE EXCEPTION 'الفترة غير صحيحة (حتى 62 يوم)' USING ERRCODE = '22023'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', x.uid, 'name', x.name, 'job_title', x.job_title, 'department', x.department,
      'day', x.day, 'status', x.status, 'attendance_id', x.aid, 'check_in_at', x.cin, 'check_out_at', x.cout, 'late_min', x.late, 'early_min', x.early,
      'worked_min', CASE WHEN x.cin IS NOT NULL AND x.cout IS NOT NULL THEN floor(extract(epoch FROM (x.cout - x.cin)) / 60)::int END,
      'in_state', x.in_state, 'out_state', x.out_state, 'in_distance', x.in_dist, 'out_distance', x.out_dist,
      'reason', nullif(trim(x.in_reason || ' ' || x.out_reason), ''), 'leave_kind', x.leave_kind) ORDER BY x.name, x.day), '[]')
    FROM (
      SELECT p.id uid, p.full_name name, p.job_title, e.department, g.d::date AS day, a.id aid, a.check_in_at cin, a.check_out_at cout, a.late_min late, a.early_min early,
             a.in_state, a.out_state, a.in_distance in_dist, a.out_distance out_dist, a.in_reason, a.out_reason, lv.kind leave_kind,
        CASE WHEN a.id IS NOT NULL AND a.in_state IN ('inside','approved') THEN CASE WHEN a.late_min > 0 THEN 'late' ELSE 'present' END
             WHEN a.id IS NOT NULL AND a.in_state = 'pending' THEN 'pending'
             WHEN lv.kind IS NOT NULL THEN 'leave'
             WHEN EXISTS (SELECT 1 FROM public.hr_holidays h WHERE h.day = g.d::date) THEN 'holiday'
             WHEN extract(isodow FROM g.d)::int = ANY (s.weekend_days) THEN 'weekend'
             WHEN g.d::date > td THEN 'future'
             WHEN g.d::date = td AND a.id IS NULL THEN 'not_yet'
             ELSE 'absent' END status
      FROM public.profiles p
      CROSS JOIN public.hr_settings s
      LEFT JOIN public.hr_employees e ON e.user_id = p.id
      CROSS JOIN generate_series(_from, _to, interval '1 day') g(d)
      LEFT JOIN public.hr_attendance a ON a.user_id = p.id AND a.work_date = g.d::date
      LEFT JOIN LATERAL (SELECT q.kind FROM public.hr_leave_requests q WHERE q.user_id = p.id AND q.status = 'approved' AND g.d::date BETWEEN q.from_date AND q.to_date LIMIT 1) lv ON true
      WHERE p.is_active AND coalesce(e.status, 'active') = 'active'
        AND g.d::date >= greatest(e.hire_date, (p.created_at AT TIME ZONE 'Africa/Cairo')::date)
        AND (e.end_date IS NULL OR g.d::date <= e.end_date)
        AND (_user IS NULL OR p.id = _user)
        AND (public.access_can('hr.manage') OR p.id = auth.uid() OR e.manager_id = auth.uid())
    ) x);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hr_payroll_calc(_month date)
 RETURNS TABLE(user_id uuid, name text, job_title text, base numeric, absent_days integer, unpaid_days integer, late_min integer, absence_amount numeric, late_amount numeric, applied numeric)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH s AS (SELECT * FROM public.hr_settings),
  p AS (SELECT date_trunc('month', coalesce(_month, ops_private.hb_today()))::date AS m),
  w AS (SELECT p.m, least((p.m + interval '1 month - 1 day')::date, ops_private.hb_today() - 1) AS last FROM p)
  SELECT pr.id, pr.full_name, pr.job_title, coalesce(sp.base_salary, 0),
    coalesce(d.absent, 0)::int, coalesce(d.unpaid, 0)::int, coalesce(l.mins, 0)::int,
    round((coalesce(d.absent, 0) * s.absence_days + coalesce(d.unpaid, 0)) * coalesce(sp.base_salary, 0) / s.payroll_days, 2),
    CASE WHEN s.late_mode = 'minutes' AND extract(epoch FROM (s.work_end - s.work_start)) > 0
         THEN round(coalesce(l.mins, 0) * (coalesce(sp.base_salary, 0) / s.payroll_days) / (extract(epoch FROM (s.work_end - s.work_start)) / 60), 2) ELSE 0 END,
    coalesce((SELECT sum(a.amount) FROM public.payroll_adjustments a WHERE a.user_id = pr.id AND a.month = w.m AND a.kind = 'deduction'
              AND a.reason LIKE 'حضور:%' AND a.cancelled_at IS NULL), 0)
  FROM public.profiles pr CROSS JOIN s CROSS JOIN w
  LEFT JOIN public.staff_pay sp ON sp.user_id = pr.id
  LEFT JOIN public.hr_employees e ON e.user_id = pr.id
  LEFT JOIN LATERAL (
    SELECT count(*) FILTER (WHERE NOT EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = pr.id AND q.status = 'approved' AND g.d::date BETWEEN q.from_date AND q.to_date)) AS absent,
           count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = pr.id AND q.status = 'approved' AND q.kind = 'unpaid' AND g.d::date BETWEEN q.from_date AND q.to_date)) AS unpaid
      FROM generate_series(w.m, w.last, interval '1 day') g(d)
     WHERE NOT (extract(isodow FROM g.d)::int = ANY (s.weekend_days)) AND NOT EXISTS (SELECT 1 FROM public.hr_holidays h WHERE h.day = g.d::date)
       AND g.d::date >= greatest(e.hire_date, (pr.created_at AT TIME ZONE 'Africa/Cairo')::date)
       AND (e.end_date IS NULL OR g.d::date <= e.end_date)
       AND NOT EXISTS (SELECT 1 FROM public.hr_attendance a WHERE a.user_id = pr.id AND a.work_date = g.d::date AND a.in_state IN ('inside','approved','pending'))
  ) d ON true
  LEFT JOIN LATERAL (SELECT sum(a.late_min) AS mins FROM public.hr_attendance a WHERE a.user_id = pr.id AND a.work_date BETWEEN w.m AND w.m + 31
                        AND a.work_date < w.m + interval '1 month' AND a.in_state IN ('inside','approved')) l ON true
  WHERE pr.is_active AND coalesce(e.status, 'active') = 'active'
$function$;
