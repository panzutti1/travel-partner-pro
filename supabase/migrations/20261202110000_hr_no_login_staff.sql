-- Employees without an account (owner 2026-12-02: «موظفين مالهمش نت زي سواق أو أوفيس بوي … يتسجل أوتوماتيك حضور كل يوم
-- في أيام العمل إلا لو اللي مسؤول عنه سجّله غياب أو طلب له إجازة … ويظهر للمسؤول غياباته وحضوره وطلبات إجازته لكن
-- ميظهرش غير للمدير العام مرتبه»; «مش لازم يكون المدير المباشر»).
--   * hr_employees.no_login + attendance_by (any active employee, not necessarily the manager).
--   * A no-login employee gets an internal auth account with no real e-mail, no password and banned for ever, so the
--     profile / HR / payroll rows work as for anyone else and he can never sign in.
--   * Every workday from his start counts PRESENT unless an absence mark (hr_day_marks) or an approved leave says
--     otherwise. Marks are written by the responsible employee or HR (hr.manage) up to today, logged in
--     hr_day_mark_log (who / when / old → new); a month whose payroll is approved is locked except for the GM
--     (payroll.approve).
--   * Leave on his behalf: same rules as hr_leave_request, requested_by kept; whoever requested it cannot approve it
--     (the GM excepted). Decided by hr.manage as today.
--   * The salary stays where it is (payroll, GM / finance): nothing here shows money to the responsible employee.
-- Employees with an account are untouched: every change below only adds a branch for no_login employees.

-- ------------------------------------------------------------------ columns and tables
ALTER TABLE public.hr_employees ADD COLUMN IF NOT EXISTS no_login boolean NOT NULL DEFAULT false;
ALTER TABLE public.hr_employees ADD COLUMN IF NOT EXISTS attendance_by uuid REFERENCES public.profiles(id);
DO $c$ BEGIN
  ALTER TABLE public.hr_employees ADD CONSTRAINT hr_employees_attendance_by_self CHECK (attendance_by IS DISTINCT FROM user_id);
EXCEPTION WHEN duplicate_object THEN NULL; END $c$;
ALTER TABLE public.hr_leave_requests ADD COLUMN IF NOT EXISTS requested_by uuid REFERENCES public.profiles(id);

CREATE TABLE IF NOT EXISTS public.hr_day_marks (
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  work_date date NOT NULL,
  status text NOT NULL CHECK (status IN ('present', 'absent')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  marked_by uuid REFERENCES public.profiles(id),
  marked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, work_date)
);
ALTER TABLE public.hr_day_marks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.hr_day_mark_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  work_date date NOT NULL,
  old_status text,
  new_status text NOT NULL,
  note text NOT NULL DEFAULT '',
  changed_by uuid REFERENCES public.profiles(id),
  changed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS hr_day_mark_log_user_day ON public.hr_day_mark_log(user_id, work_date);
ALTER TABLE public.hr_day_mark_log ENABLE ROW LEVEL SECURITY;

-- the bell gets its own kind for the daily question
ALTER TABLE public.inbox_items DROP CONSTRAINT IF EXISTS inbox_items_kind_check,
  ADD CONSTRAINT inbox_items_kind_check CHECK (kind = ANY (ARRAY['mention', 'comment', 'booking_update', 'assigned',
    'leave_request', 'leave_decision', 'attendance']));

-- ------------------------------------------------------------------ helpers
CREATE OR REPLACE FUNCTION ops_private.hr_can_mark(_user uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = _user AND e.no_login)
     AND (public.access_can('hr.manage') OR EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = _user AND e.attendance_by = auth.uid()))
$function$;

CREATE OR REPLACE FUNCTION ops_private.hr_month_locked(_day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT EXISTS (SELECT 1 FROM public.payroll_runs r
                  WHERE r.month = date_trunc('month', _day)::date AND r.status = 'approved' AND r.cancelled_at IS NULL)
$function$;

-- the first day that counts for an employee (as hr_sheet / hr_payroll_calc: hire date, never before the account)
CREATE OR REPLACE FUNCTION ops_private.hr_start_day(_user uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT greatest(e.hire_date, (p.created_at AT TIME ZONE 'Africa/Cairo')::date)
    FROM public.profiles p LEFT JOIN public.hr_employees e ON e.user_id = p.id WHERE p.id = _user
$function$;

CREATE OR REPLACE FUNCTION ops_private.hr_is_workday(_day date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT NOT (extract(isodow FROM _day)::int = ANY (s.weekend_days)) AND NOT EXISTS (SELECT 1 FROM public.hr_holidays h WHERE h.day = _day)
    FROM public.hr_settings s LIMIT 1
$function$;

-- ------------------------------------------------------------------ create a no-login employee (HR / GM)
CREATE OR REPLACE FUNCTION ops_private.hr_staff_nologin_create(_name text, _job_title text, _phone text, _hire_date date,
  _department text, _attendance_by uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE uid uuid := gen_random_uuid(); nm text := btrim(coalesce(_name, ''));
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم الموظف' USING ERRCODE = '22023'; END IF;
  IF length(nm) > 120 THEN RAISE EXCEPTION 'الاسم طويل جدًا' USING ERRCODE = '22023'; END IF;
  IF _attendance_by IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles p JOIN public.hr_employees e ON e.user_id = p.id
                                             WHERE p.id = _attendance_by AND p.is_active AND NOT e.no_login AND e.status = 'active')
     AND NOT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _attendance_by AND p.is_active
                       AND NOT EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = p.id AND (e.no_login OR e.status <> 'active'))) THEN
    RAISE EXCEPTION 'اختار الموظف المسؤول عن غياباته (لازم يكون عنده أكونت)' USING ERRCODE = '22023';
  END IF;
  -- an internal account: no real e-mail, no password, banned — it can never sign in
  INSERT INTO auth.users(instance_id, id, aud, role, email, encrypted_password, raw_app_meta_data, raw_user_meta_data,
                         created_at, updated_at, banned_until, confirmation_token, recovery_token, email_change_token_new, email_change)
  VALUES ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated',
          'nologin-' || replace(uid::text, '-', '') || '@staff.invalid', '',
          jsonb_build_object('provider', 'none', 'providers', '[]'::jsonb, 'no_login', true),
          jsonb_build_object('full_name', nm), now(), now(), '2999-12-31'::timestamptz, '', '', '', '');
  UPDATE public.profiles SET full_name = nm, job_title = left(btrim(coalesce(_job_title, '')), 120) WHERE id = uid;
  INSERT INTO public.hr_employees(user_id, no_login, attendance_by, hire_date, phone, department, updated_by)
  VALUES (uid, true, _attendance_by, _hire_date, left(btrim(coalesce(_phone, '')), 30), left(btrim(coalesce(_department, '')), 80), auth.uid());
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'hr_staff_nologin_create', 'hr_employees', uid,
          jsonb_build_object('name', nm, 'attendance_by', _attendance_by, 'hire_date', _hire_date));
  RETURN uid;
END $function$;

-- hr_employee_save also sets «المسؤول عن غياباته» (only an active employee with an account, never himself)
DO $mig$
DECLARE src text; n int;
  a1 text := $x$  INSERT INTO public.hr_employees(user_id) VALUES (_user) ON CONFLICT DO NOTHING;$x$;
  a2 text := $x$    notes = CASE WHEN _p ? 'notes' THEN left(coalesce(_p->>'notes', ''), 1000) ELSE notes END,$x$;
BEGIN
  src := pg_get_functiondef('ops_private.hr_employee_save(uuid, jsonb)'::regprocedure);
  n := (length(src) - length(replace(src, a1, ''))) / length(a1);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_employee_save: expected 1 insert, found %', n; END IF;
  n := (length(src) - length(replace(src, a2, ''))) / length(a2);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_employee_save: expected 1 notes line, found %', n; END IF;
  src := replace(src, a1, a1 || $x$
  IF nullif(_p->>'attendance_by', '') IS NOT NULL AND (nullif(_p->>'attendance_by', '')::uuid = _user OR NOT EXISTS (
       SELECT 1 FROM public.profiles p WHERE p.id = nullif(_p->>'attendance_by', '')::uuid AND p.is_active
          AND NOT EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = p.id AND (e.no_login OR e.status <> 'active')))) THEN
    RAISE EXCEPTION 'المسؤول عن الغياب لازم يكون موظف شغال عنده أكونت، ومش الموظف نفسه' USING ERRCODE = '22023';
  END IF;$x$);
  src := replace(src, a2, a2 || $x$
    attendance_by = CASE WHEN _p ? 'attendance_by' THEN nullif(_p->>'attendance_by', '')::uuid ELSE attendance_by END,$x$);
  EXECUTE src;
END $mig$;

-- ------------------------------------------------------------------ marks
CREATE OR REPLACE FUNCTION ops_private.hr_day_mark(_user uuid, _day date, _status text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE td date := ops_private.hb_today(); old text; st date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF _status NOT IN ('present', 'absent') THEN RAISE EXCEPTION 'الحالة لازم تكون حاضر أو غايب' USING ERRCODE = '22023'; END IF;
  IF NOT ops_private.hr_can_mark(_user) THEN RAISE EXCEPTION 'مش من صلاحيتك تسجّل حضور الموظف ده' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hr_employees e JOIN public.profiles p ON p.id = e.user_id
                  WHERE e.user_id = _user AND e.status = 'active' AND p.is_active) THEN
    RAISE EXCEPTION 'الموظف ده مش على رأس العمل' USING ERRCODE = '23514'; END IF;
  IF _day IS NULL OR _day > td THEN RAISE EXCEPTION 'مينفعش تسجّل يوم لسه ماجاش' USING ERRCODE = '23514'; END IF;
  st := ops_private.hr_start_day(_user);
  IF st IS NOT NULL AND _day < st THEN RAISE EXCEPTION 'اليوم ده قبل ما يبدأ شغل (%)', st USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = _user AND e.end_date IS NOT NULL AND _day > e.end_date) THEN
    RAISE EXCEPTION 'اليوم ده بعد نهاية خدمته' USING ERRCODE = '23514'; END IF;
  IF NOT ops_private.hr_is_workday(_day) THEN RAISE EXCEPTION 'اليوم ده راحة أو إجازة رسمية' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = _user AND q.status = 'approved' AND _day BETWEEN q.from_date AND q.to_date) THEN
    RAISE EXCEPTION 'الموظف عنده إجازة متوافق عليها في اليوم ده' USING ERRCODE = '23514'; END IF;
  IF ops_private.hr_month_locked(_day) AND NOT public.access_can('payroll.approve') THEN
    RAISE EXCEPTION 'مرتب الشهر ده اتعتمد — التعديل للمدير العام بس' USING ERRCODE = '42501'; END IF;
  SELECT m.status INTO old FROM public.hr_day_marks m WHERE m.user_id = _user AND m.work_date = _day FOR UPDATE;
  INSERT INTO public.hr_day_marks(user_id, work_date, status, note, marked_by, marked_at)
  VALUES (_user, _day, _status, left(btrim(coalesce(_note, '')), 300), auth.uid(), now())
  ON CONFLICT (user_id, work_date) DO UPDATE SET status = EXCLUDED.status, note = EXCLUDED.note,
    marked_by = EXCLUDED.marked_by, marked_at = EXCLUDED.marked_at;
  INSERT INTO public.hr_day_mark_log(user_id, work_date, old_status, new_status, note, changed_by)
  VALUES (_user, _day, coalesce(old, 'auto'), _status, left(btrim(coalesce(_note, '')), 300), auth.uid());
  RETURN jsonb_build_object('user_id', _user, 'day', _day, 'status', _status, 'was', coalesce(old, 'auto'));
END $function$;

-- what the responsible employee has to answer today (the card on «الرئيسية»)
CREATE OR REPLACE FUNCTION ops_private.hr_marks_due()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE td date := ops_private.hb_today();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  RETURN jsonb_build_object('day', td, 'workday', ops_private.hr_is_workday(td), 'staff', coalesce((
    SELECT jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'job_title', p.job_title, 'avatar_path', p.avatar_path,
        'status', CASE WHEN lv.kind IS NOT NULL THEN 'leave' ELSE m.status END, 'leave_kind', lv.kind,
        'answered', m.status IS NOT NULL OR lv.kind IS NOT NULL) ORDER BY p.full_name)
      FROM public.hr_employees e JOIN public.profiles p ON p.id = e.user_id
      LEFT JOIN public.hr_day_marks m ON m.user_id = e.user_id AND m.work_date = td
      LEFT JOIN LATERAL (SELECT q.kind FROM public.hr_leave_requests q WHERE q.user_id = e.user_id AND q.status = 'approved'
                           AND td BETWEEN q.from_date AND q.to_date LIMIT 1) lv ON true
     WHERE e.no_login AND e.attendance_by = auth.uid() AND e.status = 'active' AND p.is_active
       AND td >= coalesce(ops_private.hr_start_day(e.user_id), td) AND (e.end_date IS NULL OR td <= e.end_date)), '[]'));
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hr_day_mark_history(_user uuid, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.hr_can_mark(_user) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('day', l.work_date, 'old', l.old_status, 'new', l.new_status, 'note', l.note,
            'by', p.full_name, 'at', l.changed_at) ORDER BY l.changed_at DESC), '[]')
            FROM public.hr_day_mark_log l LEFT JOIN public.profiles p ON p.id = l.changed_by
           WHERE l.user_id = _user AND l.work_date BETWEEN coalesce(_from, '2000-01-01') AND coalesce(_to, '2999-12-31'));
END $function$;

-- the daily question in the bell (once a day, only on a workday, only for what is not answered yet)
CREATE OR REPLACE FUNCTION ops_private.hr_marks_notify()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE td date := ops_private.hb_today(); r record; n int := 0;
BEGIN
  IF NOT ops_private.hr_is_workday(td) THEN RETURN 0; END IF;
  FOR r IN
    SELECT e.attendance_by AS boss, string_agg(p.full_name, '، ' ORDER BY p.full_name) AS names, count(*) AS k
      FROM public.hr_employees e JOIN public.profiles p ON p.id = e.user_id
     WHERE e.no_login AND e.attendance_by IS NOT NULL AND e.status = 'active' AND p.is_active
       AND td >= coalesce(ops_private.hr_start_day(e.user_id), td) AND (e.end_date IS NULL OR td <= e.end_date)
       AND NOT EXISTS (SELECT 1 FROM public.hr_day_marks m WHERE m.user_id = e.user_id AND m.work_date = td)
       AND NOT EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = e.user_id AND q.status = 'approved' AND td BETWEEN q.from_date AND q.to_date)
     GROUP BY e.attendance_by
  LOOP
    IF EXISTS (SELECT 1 FROM public.inbox_items i WHERE i.user_id = r.boss AND i.kind = 'attendance'
                AND (i.created_at AT TIME ZONE 'Africa/Cairo')::date = td) THEN CONTINUE; END IF;
    PERFORM ops_private.notify(ARRAY[r.boss], NULL, 'attendance',
      CASE WHEN r.k = 1 THEN 'حاضر النهارده؟' ELSE r.k || ' موظفين — حاضرين النهارده؟' END,
      r.names || ' — لو حد غايب سجّله، ولو ما سجّلتش هيتحسب حاضر', '/workspace', NULL);
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

DO $$ BEGIN
  PERFORM cron.schedule('vx-hr-marks-notify', '35 7 * * *', 'SELECT ops_private.hr_marks_notify()');
EXCEPTION WHEN others THEN RAISE NOTICE 'cron not scheduled: %', SQLERRM;
END $$;

-- ------------------------------------------------------------------ leave on his behalf
CREATE OR REPLACE FUNCTION ops_private.hr_leave_request_for(_user uuid, _kind text, _from date, _to date, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE n integer; bal jsonb; hd date; id uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.hr_can_mark(_user) THEN RAISE EXCEPTION 'مش من صلاحيتك تطلب إجازة للموظف ده' USING ERRCODE = '42501'; END IF;
  IF _to < _from THEN RAISE EXCEPTION 'تاريخ النهاية قبل البداية' USING ERRCODE = '22023'; END IF;
  IF _to - _from > 180 THEN RAISE EXCEPTION 'الفترة طويلة جدًا' USING ERRCODE = '22023'; END IF;
  IF _from < ops_private.hb_today() - 7 THEN RAISE EXCEPTION 'مينفعش طلب إجازة لتاريخ قبل أكتر من 7 أيام' USING ERRCODE = '23514'; END IF;
  n := CASE WHEN _kind IN ('maternity','paternity') THEN _to - _from + 1 ELSE ops_private.hr_workdays(_from, _to) END;
  IF n < 1 THEN RAISE EXCEPTION 'الفترة دي كلها إجازة أو عطلة رسمية' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = _user AND q.status IN ('pending','approved') AND q.from_date <= _to AND q.to_date >= _from) THEN
    RAISE EXCEPTION 'الموظف عنده طلب إجازة تاني في نفس الفترة' USING ERRCODE = '23505'; END IF;
  bal := ops_private.hr_leave_balance(_user, extract(year FROM _from)::int);
  IF _kind = 'annual' THEN
    SELECT hire_date INTO hd FROM public.hr_employees WHERE user_id = _user;
    IF hd IS NOT NULL AND _from < hd + interval '6 months' THEN RAISE EXCEPTION 'الإجازة السنوية بتبدأ بعد 6 شهور من التعيين' USING ERRCODE = '23514'; END IF;
    IF (bal->>'annual_used')::int + n > (bal->>'annual_total')::int THEN
      RAISE EXCEPTION 'رصيده من الإجازة السنوية مش كفاية (المتبقي % يوم)', (bal->>'annual_total')::int - (bal->>'annual_used')::int USING ERRCODE = '23514'; END IF;
  ELSIF _kind = 'casual' THEN
    IF n > 2 THEN RAISE EXCEPTION 'العارضة بحد أقصى يومين في المرة' USING ERRCODE = '23514'; END IF;
    IF (bal->>'casual_used')::int + n > 7 THEN RAISE EXCEPTION 'رصيده من العارضة (7 أيام في السنة) مش كفاية' USING ERRCODE = '23514'; END IF;
  ELSIF _kind NOT IN ('sick','unpaid','maternity','paternity','other') THEN RAISE EXCEPTION 'نوع الإجازة غير صحيح' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.hr_leave_requests(user_id, kind, from_date, to_date, days, reason, requested_by)
  VALUES (_user, _kind, _from, _to, n, left(coalesce(_reason, ''), 500), auth.uid()) RETURNING hr_leave_requests.id INTO id;
  RETURN id;
END $function$;

DO $mig$
DECLARE src text; n int; a text;
BEGIN
  -- whoever requested a leave on someone's behalf cannot approve it (the GM excepted)
  src := pg_get_functiondef('ops_private.hr_leave_decide(uuid, boolean, text)'::regprocedure);
  a := $x$  IF NOT _approve AND length(trim(coalesce(_note, ''))) < 2 THEN$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_leave_decide: expected 1 anchor, found %', n; END IF;
  EXECUTE replace(src, a, $x$  IF q.requested_by = auth.uid() AND NOT public.access_can('payroll.approve') THEN
    RAISE EXCEPTION 'مينفعش توافق على إجازة إنت اللي طلبتها' USING ERRCODE = '42501'; END IF;
$x$ || a);

  -- whoever requested it may cancel it too
  src := pg_get_functiondef('ops_private.hr_leave_cancel(uuid)'::regprocedure);
  a := 'IF NOT FOUND OR q.user_id <> auth.uid() THEN';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_leave_cancel: expected 1 anchor, found %', n; END IF;
  EXECUTE replace(src, a, 'IF NOT FOUND OR (q.user_id <> auth.uid() AND q.requested_by IS DISTINCT FROM auth.uid()) THEN');

  -- the leave list: the responsible employee sees what he asked for them; can_decide never for your own request
  src := pg_get_functiondef('ops_private.hr_leaves(text)'::regprocedure);
  a := $x$'can_decide', q.status = 'pending' AND ops_private.hr_is_boss(q.user_id)$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_leaves: expected 1 can_decide, found %', n; END IF;
  src := replace(src, a, $x$'requested_by', rb.full_name, 'on_behalf', q.requested_by IS NOT NULL,
      'can_decide', q.status = 'pending' AND ops_private.hr_is_boss(q.user_id)
         AND (q.requested_by IS DISTINCT FROM auth.uid() OR public.access_can('payroll.approve'))$x$);
  a := 'FROM public.hr_leave_requests q JOIN public.profiles p ON p.id = q.user_id';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_leaves: expected 1 FROM, found %', n; END IF;
  src := replace(src, a, a || ' LEFT JOIN public.profiles rb ON rb.id = q.requested_by');
  a := 'ELSE ops_private.hr_is_boss(q.user_id) AND q.user_id <> auth.uid() END';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_leaves: expected 1 team scope, found %', n; END IF;
  src := replace(src, a, 'ELSE (ops_private.hr_is_boss(q.user_id) OR ops_private.hr_can_mark(q.user_id)) AND q.user_id <> auth.uid() END');
  EXECUTE src;

  -- ---------------------------------------------------------------- the employees list
  src := pg_get_functiondef('ops_private.hr_employees_list()'::regprocedure);
  a := $x$'email', p.email,$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_employees_list: expected 1 email, found %', n; END IF;
  src := replace(src, a, $x$'email', CASE WHEN coalesce(e.no_login, false) THEN '' ELSE p.email END,
      'no_login', coalesce(e.no_login, false), 'attendance_by', e.attendance_by, 'attendance_by_name', ab.full_name,$x$);
  a := 'LEFT JOIN public.profiles m ON m.id = e.manager_id';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_employees_list: expected 1 manager join, found %', n; END IF;
  src := replace(src, a, a || ' LEFT JOIN public.profiles ab ON ab.id = e.attendance_by');
  a := 'OR e.manager_id = auth.uid());';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_employees_list: expected 1 visibility, found %', n; END IF;
  src := replace(src, a, 'OR e.manager_id = auth.uid() OR e.attendance_by = auth.uid());');
  EXECUTE src;

  -- ---------------------------------------------------------------- the attendance sheet
  src := pg_get_functiondef('ops_private.hr_sheet(date, date, uuid)'::regprocedure);
  a := $x$'leave_kind', x.leave_kind)$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_sheet: expected 1 leave_kind, found %', n; END IF;
  src := replace(src, a, $x$'leave_kind', x.leave_kind, 'auto', x.auto, 'mark', x.mark, 'mark_note', x.mark_note,
      'marked_by', x.marked_by, 'marked_at', x.marked_at,
      'can_mark', x.auto AND (public.access_can('hr.manage') OR x.attendance_by = auth.uid()))$x$);
  a := 'lv.kind leave_kind,';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_sheet: expected 1 lv.kind, found %', n; END IF;
  src := replace(src, a, a || ' coalesce(e.no_login, false) auto, e.attendance_by, mk.status mark, mk.note mark_note, mk.marked_at, mp.full_name marked_by,');
  a := $x$WHEN g.d::date > td THEN 'future'$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_sheet: expected 1 future, found %', n; END IF;
  src := replace(src, a, a || $x$
             WHEN coalesce(e.no_login, false) THEN CASE WHEN mk.status = 'absent' THEN 'absent' ELSE 'present' END$x$);
  a := 'g.d::date BETWEEN q.from_date AND q.to_date LIMIT 1) lv ON true';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_sheet: expected 1 leave join, found %', n; END IF;
  src := replace(src, a, a || $x$
      LEFT JOIN public.hr_day_marks mk ON mk.user_id = p.id AND mk.work_date = g.d::date
      LEFT JOIN public.profiles mp ON mp.id = mk.marked_by$x$);
  a := 'OR p.id = auth.uid() OR e.manager_id = auth.uid())';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_sheet: expected 1 visibility, found %', n; END IF;
  src := replace(src, a, 'OR p.id = auth.uid() OR e.manager_id = auth.uid() OR e.attendance_by = auth.uid())');
  EXECUTE src;

  -- ---------------------------------------------------------------- payroll: a no-login employee is absent only when marked
  src := pg_get_functiondef('ops_private.hr_payroll_calc(date)'::regprocedure);
  a := 'g.d::date BETWEEN q.from_date AND q.to_date)) AS absent';
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_payroll_calc: expected 1 absent, found %', n; END IF;
  src := replace(src, a, $x$g.d::date BETWEEN q.from_date AND q.to_date)
             AND (NOT coalesce(e.no_login, false) OR EXISTS (SELECT 1 FROM public.hr_day_marks mk WHERE mk.user_id = pr.id
                    AND mk.work_date = g.d::date AND mk.status = 'absent'))) AS absent$x$);
  EXECUTE src;

  -- ---------------------------------------------------------------- reviews: the same rule for the attendance rate
  src := pg_get_functiondef('ops_private.hr_attendance_rate(uuid, date, date)'::regprocedure);
  a := $x$a.work_date = d.day AND a.in_state IN ('inside','approved')))$x$;
  n := (length(src) - length(replace(src, a, ''))) / length(a);
  IF n <> 1 THEN RAISE EXCEPTION 'hr_attendance_rate: expected 1 anchor, found %', n; END IF;
  src := replace(src, a, $x$a.work_date = d.day AND a.in_state IN ('inside','approved'))
      OR (EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = _user AND e.no_login)
          AND NOT EXISTS (SELECT 1 FROM public.hr_day_marks mk WHERE mk.user_id = _user AND mk.work_date = d.day AND mk.status = 'absent')))$x$);
  EXECUTE src;
END $mig$;

-- ------------------------------------------------------------------ grants + public wrappers
REVOKE ALL ON FUNCTION ops_private.hr_can_mark(uuid), ops_private.hr_month_locked(date), ops_private.hr_start_day(uuid),
  ops_private.hr_is_workday(date), ops_private.hr_marks_notify(),
  ops_private.hr_staff_nologin_create(text, text, text, date, text, uuid), ops_private.hr_day_mark(uuid, date, text, text),
  ops_private.hr_marks_due(), ops_private.hr_day_mark_history(uuid, date, date),
  ops_private.hr_leave_request_for(uuid, text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hr_can_mark(uuid), ops_private.hr_month_locked(date), ops_private.hr_start_day(uuid),
  ops_private.hr_is_workday(date),
  ops_private.hr_staff_nologin_create(text, text, text, date, text, uuid), ops_private.hr_day_mark(uuid, date, text, text),
  ops_private.hr_marks_due(), ops_private.hr_day_mark_history(uuid, date, date),
  ops_private.hr_leave_request_for(uuid, text, date, date, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.hr_staff_nologin_create(_name text, _attendance_by uuid, _job_title text DEFAULT '',
  _phone text DEFAULT '', _hire_date date DEFAULT NULL, _department text DEFAULT '')
RETURNS uuid LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.hr_staff_nologin_create(_name, _job_title, _phone, _hire_date, _department, _attendance_by) $function$;
CREATE OR REPLACE FUNCTION public.hr_day_mark(_user uuid, _day date, _status text, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.hr_day_mark(_user, _day, _status, _note) $function$;
CREATE OR REPLACE FUNCTION public.hr_marks_due()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.hr_marks_due() $function$;
CREATE OR REPLACE FUNCTION public.hr_day_mark_history(_user uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.hr_day_mark_history(_user, _from, _to) $function$;
CREATE OR REPLACE FUNCTION public.hr_leave_request_for(_user uuid, _kind text, _from date, _to date, _reason text DEFAULT '')
RETURNS uuid LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.hr_leave_request_for(_user, _kind, _from, _to, _reason) $function$;
REVOKE ALL ON FUNCTION public.hr_staff_nologin_create(text, uuid, text, text, date, text), public.hr_day_mark(uuid, date, text, text),
  public.hr_marks_due(), public.hr_day_mark_history(uuid, date, date), public.hr_leave_request_for(uuid, text, date, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hr_staff_nologin_create(text, uuid, text, text, date, text), public.hr_day_mark(uuid, date, text, text),
  public.hr_marks_due(), public.hr_day_mark_history(uuid, date, date), public.hr_leave_request_for(uuid, text, date, date, text) TO authenticated;
