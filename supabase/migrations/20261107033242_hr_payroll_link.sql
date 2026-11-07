
ALTER TABLE public.hr_settings
  ADD COLUMN IF NOT EXISTS payroll_days integer NOT NULL DEFAULT 30 CHECK (payroll_days BETWEEN 20 AND 31),
  ADD COLUMN IF NOT EXISTS absence_days numeric(4,2) NOT NULL DEFAULT 1 CHECK (absence_days BETWEEN 0 AND 5),
  ADD COLUMN IF NOT EXISTS late_mode text NOT NULL DEFAULT 'minutes' CHECK (late_mode IN ('minutes','off'));

-- Deductions of a month from the attendance sheet: absent working days (+ approved unpaid leave) and late minutes.
CREATE OR REPLACE FUNCTION ops_private.hr_payroll_calc(_month date)
RETURNS TABLE(user_id uuid, name text, job_title text, base numeric, absent_days integer, unpaid_days integer, late_min integer,
              absence_amount numeric, late_amount numeric, applied numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
       AND (e.hire_date IS NULL OR g.d::date >= e.hire_date) AND (e.end_date IS NULL OR g.d::date <= e.end_date)
       AND NOT EXISTS (SELECT 1 FROM public.hr_attendance a WHERE a.user_id = pr.id AND a.work_date = g.d::date AND a.in_state IN ('inside','approved','pending'))
  ) d ON true
  LEFT JOIN LATERAL (SELECT sum(a.late_min) AS mins FROM public.hr_attendance a WHERE a.user_id = pr.id AND a.work_date BETWEEN w.m AND w.m + 31
                        AND a.work_date < w.m + interval '1 month' AND a.in_state IN ('inside','approved')) l ON true
  WHERE pr.is_active AND coalesce(e.status, 'active') = 'active'
$$;

CREATE OR REPLACE FUNCTION ops_private.hr_payroll_preview(_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('hr.manage') OR public.access_can('payroll.manage')) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('month', date_trunc('month', coalesce(_month, ops_private.hb_today()))::date,
    'closed', (date_trunc('month', coalesce(_month, ops_private.hb_today()))::date + interval '1 month')::date <= ops_private.hb_today() + 0,
    'approved', EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.month = date_trunc('month', coalesce(_month, ops_private.hb_today()))::date AND r.status <> 'cancelled'),
    'rows', (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', c.user_id, 'name', c.name, 'job_title', c.job_title, 'base', c.base,
        'absent_days', c.absent_days, 'unpaid_days', c.unpaid_days, 'late_min', c.late_min, 'absence_amount', c.absence_amount,
        'late_amount', c.late_amount, 'applied', c.applied) ORDER BY c.name), '[]') FROM ops_private.hr_payroll_calc(_month) c));
END $$;

-- Writes the month's attendance deductions as payroll deductions (finance reviews them before approving the month).
CREATE OR REPLACE FUNCTION ops_private.hr_payroll_apply(_month date) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', coalesce(_month, ops_private.hb_today()))::date; c record; n integer := 0; tag text := to_char(m, 'YYYY-MM');
BEGIN
  PERFORM ops_private.payroll_require();
  IF (m + interval '1 month')::date > ops_private.hb_today() THEN RAISE EXCEPTION 'التحويل للمرتبات بعد نهاية الشهر' USING ERRCODE = '22023'; END IF;
  FOR c IN SELECT * FROM ops_private.hr_payroll_calc(m) WHERE applied = 0 AND (absence_amount > 0 OR late_amount > 0) LOOP
    IF c.absence_amount > 0 THEN
      PERFORM ops_private.payroll_adjust(c.user_id, m, 'deduction', c.absence_amount, format('حضور: غياب %s يوم (%s)', c.absent_days + c.unpaid_days, tag)); n := n + 1; END IF;
    IF c.late_amount > 0 THEN
      PERFORM ops_private.payroll_adjust(c.user_id, m, 'deduction', c.late_amount, format('حضور: تأخير %s دقيقة (%s)', c.late_min, tag)); n := n + 1; END IF;
  END LOOP;
  RETURN n;
END $$;

-- settings: accept the payroll rules too
CREATE OR REPLACE FUNCTION ops_private.hr_config_save(_settings jsonb, _location jsonb, _holiday jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF _settings IS NOT NULL THEN
    UPDATE public.hr_settings SET work_start = coalesce((_settings->>'work_start')::time, work_start), work_end = coalesce((_settings->>'work_end')::time, work_end),
      grace_min = coalesce((_settings->>'grace_min')::int, grace_min), max_accuracy_m = coalesce((_settings->>'max_accuracy_m')::int, max_accuracy_m),
      payroll_days = coalesce((_settings->>'payroll_days')::int, payroll_days), absence_days = coalesce((_settings->>'absence_days')::numeric, absence_days),
      late_mode = coalesce(_settings->>'late_mode', late_mode),
      weekend_days = CASE WHEN _settings ? 'weekend_days' THEN ARRAY(SELECT jsonb_array_elements_text(_settings->'weekend_days')::smallint) ELSE weekend_days END,
      updated_at = now(), updated_by = auth.uid();
  END IF;
  IF _location IS NOT NULL THEN
    IF nullif(_location->>'id', '') IS NULL THEN
      INSERT INTO public.hr_locations(name, lat, lng, radius_m) VALUES (_location->>'name', (_location->>'lat')::float8, (_location->>'lng')::float8, coalesce((_location->>'radius_m')::int, 150));
    ELSE
      UPDATE public.hr_locations SET name = coalesce(_location->>'name', name), lat = coalesce((_location->>'lat')::float8, lat), lng = coalesce((_location->>'lng')::float8, lng),
        radius_m = coalesce((_location->>'radius_m')::int, radius_m), is_active = coalesce((_location->>'is_active')::boolean, is_active) WHERE id = (_location->>'id')::uuid;
    END IF;
  END IF;
  IF _holiday IS NOT NULL THEN
    IF coalesce((_holiday->>'remove')::boolean, false) THEN DELETE FROM public.hr_holidays WHERE day = (_holiday->>'day')::date;
    ELSE INSERT INTO public.hr_holidays(day, name) VALUES ((_holiday->>'day')::date, _holiday->>'name') ON CONFLICT (day) DO UPDATE SET name = excluded.name; END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.hr_payroll_preview(_month date DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_payroll_preview(_month) $$;
CREATE OR REPLACE FUNCTION public.hr_payroll_apply(_month date) RETURNS integer LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_payroll_apply(_month) $$;
REVOKE ALL ON FUNCTION ops_private.hr_payroll_calc(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.hr_payroll_preview(date), ops_private.hr_payroll_apply(date), public.hr_payroll_preview(date), public.hr_payroll_apply(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hr_payroll_preview(date), ops_private.hr_payroll_apply(date), public.hr_payroll_preview(date), public.hr_payroll_apply(date) TO authenticated;
