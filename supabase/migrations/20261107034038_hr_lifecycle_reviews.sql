
CREATE TABLE IF NOT EXISTS public.hr_task_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK (kind IN ('onboarding','offboarding')),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 150),
  auto_key text CHECK (auto_key IN ('hire_date','manager','role','salary','end_date','advances_clear','account_closed','no_pending_leave')),
  sort_no integer NOT NULL DEFAULT 0, is_active boolean NOT NULL DEFAULT true, UNIQUE (kind, title));
CREATE TABLE IF NOT EXISTS public.hr_tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id),
  kind text NOT NULL CHECK (kind IN ('onboarding','offboarding')), title text NOT NULL, auto_key text,
  is_done boolean NOT NULL DEFAULT false, done_at timestamptz, done_by uuid, note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  sort_no integer NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, kind, title));
CREATE TABLE IF NOT EXISTS public.hr_review_cycles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  period_from date NOT NULL, period_to date NOT NULL, status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','closed')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid, CHECK (period_to >= period_from));
CREATE TABLE IF NOT EXISTS public.hr_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), cycle_id uuid NOT NULL REFERENCES public.hr_review_cycles(id), user_id uuid NOT NULL REFERENCES public.profiles(id),
  reviewer_id uuid NOT NULL, scores jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(scores) = 'object'),
  comment text NOT NULL DEFAULT '' CHECK (length(comment) <= 1000), strengths text NOT NULL DEFAULT '' CHECK (length(strengths) <= 600), improve text NOT NULL DEFAULT '' CHECK (length(improve) <= 600),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','submitted')), submitted_at timestamptz,
  attendance_rate numeric(5,2), kpi_score numeric(6,2), overall numeric(3,2), created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cycle_id, user_id));
ALTER TABLE public.hr_task_templates ENABLE ROW LEVEL SECURITY; ALTER TABLE public.hr_tasks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_review_cycles ENABLE ROW LEVEL SECURITY; ALTER TABLE public.hr_reviews ENABLE ROW LEVEL SECURITY;
CREATE POLICY hr_templates_read ON public.hr_task_templates FOR SELECT TO authenticated USING (public.access_can('hr.manage'));
CREATE POLICY hr_tasks_read ON public.hr_tasks FOR SELECT TO authenticated USING (public.access_can('hr.manage') OR user_id = auth.uid());
CREATE POLICY hr_cycles_read ON public.hr_review_cycles FOR SELECT TO authenticated USING (true);
CREATE POLICY hr_reviews_read ON public.hr_reviews FOR SELECT TO authenticated USING (public.access_can('hr.manage') OR reviewer_id = auth.uid());

INSERT INTO public.hr_task_templates(kind, title, auto_key, sort_no) VALUES
 ('onboarding','توقيع العقد',NULL,1), ('onboarding','تسجيل تاريخ التعيين','hire_date',2), ('onboarding','تحديد المدير المباشر','manager',3),
 ('onboarding','إنشاء الحساب وتحديد الصلاحيات','role',4), ('onboarding','تسجيل المرتب الأساسي','salary',5),
 ('onboarding','تسليم الجهاز والعهدة',NULL,6), ('onboarding','التعريف بالشغل والفريق',NULL,7), ('onboarding','شرح سياسة الحضور والإجازات',NULL,8),
 ('offboarding','تسجيل تاريخ ترك العمل','end_date',1), ('offboarding','تسليم العهدة والأجهزة',NULL,2), ('offboarding','تسليم الشغل والملفات',NULL,3),
 ('offboarding','تصفية السلف','advances_clear',4), ('offboarding','تصفية المرتب والإجازات',NULL,5),
 ('offboarding','مراجعة طلبات الإجازة المفتوحة','no_pending_leave',6), ('offboarding','إغلاق الحساب على النظام','account_closed',7)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.hr_task_auto(_user uuid, _key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE _key
    WHEN 'hire_date' THEN EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = _user AND hire_date IS NOT NULL)
    WHEN 'manager' THEN EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = _user AND manager_id IS NOT NULL)
    WHEN 'role' THEN EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = _user)
    WHEN 'salary' THEN EXISTS (SELECT 1 FROM public.staff_pay WHERE user_id = _user AND base_salary > 0)
    WHEN 'end_date' THEN EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = _user AND end_date IS NOT NULL)
    WHEN 'advances_clear' THEN coalesce((SELECT sum(ops_private.advance_left(a.id)) FROM public.staff_advances a WHERE a.user_id = _user), 0) = 0
    WHEN 'account_closed' THEN EXISTS (SELECT 1 FROM public.profiles WHERE id = _user AND NOT is_active)
    WHEN 'no_pending_leave' THEN NOT EXISTS (SELECT 1 FROM public.hr_leave_requests WHERE user_id = _user AND status = 'pending')
    ELSE false END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_process_start(_user uuid, _kind text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n integer;
BEGIN
  INSERT INTO public.hr_tasks(user_id, kind, title, auto_key, sort_no)
  SELECT _user, t.kind, t.title, t.auto_key, t.sort_no FROM public.hr_task_templates t WHERE t.kind = _kind AND t.is_active
  ON CONFLICT (user_id, kind, title) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT; RETURN n;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_profile_onboarding() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  BEGIN PERFORM ops_private.hr_process_start(NEW.id, 'onboarding'); EXCEPTION WHEN OTHERS THEN NULL; END;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hr_profile_onboarding ON public.profiles;
CREATE TRIGGER hr_profile_onboarding AFTER INSERT ON public.profiles FOR EACH ROW EXECUTE FUNCTION ops_private.hr_profile_onboarding();

-- employee save: terminating starts the exit checklist
CREATE OR REPLACE FUNCTION ops_private.hr_employee_save(_user uuid, _p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user) THEN RAISE EXCEPTION 'الموظف غير موجود' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.hr_employees(user_id) VALUES (_user) ON CONFLICT DO NOTHING;
  UPDATE public.hr_employees SET
    employee_no = CASE WHEN _p ? 'employee_no' THEN left(coalesce(_p->>'employee_no', ''), 30) ELSE employee_no END,
    hire_date = CASE WHEN _p ? 'hire_date' THEN nullif(_p->>'hire_date', '')::date ELSE hire_date END,
    manager_id = CASE WHEN _p ? 'manager_id' THEN nullif(_p->>'manager_id', '')::uuid ELSE manager_id END,
    department = CASE WHEN _p ? 'department' THEN left(coalesce(_p->>'department', ''), 80) ELSE department END,
    phone = CASE WHEN _p ? 'phone' THEN left(coalesce(_p->>'phone', ''), 30) ELSE phone END,
    emergency_name = CASE WHEN _p ? 'emergency_name' THEN left(coalesce(_p->>'emergency_name', ''), 120) ELSE emergency_name END,
    emergency_phone = CASE WHEN _p ? 'emergency_phone' THEN left(coalesce(_p->>'emergency_phone', ''), 30) ELSE emergency_phone END,
    contract_type = CASE WHEN _p ? 'contract_type' THEN _p->>'contract_type' ELSE contract_type END,
    probation_end = CASE WHEN _p ? 'probation_end' THEN nullif(_p->>'probation_end', '')::date ELSE probation_end END,
    status = CASE WHEN _p ? 'status' THEN _p->>'status' ELSE status END,
    end_date = CASE WHEN _p ? 'end_date' THEN nullif(_p->>'end_date', '')::date ELSE end_date END,
    notes = CASE WHEN _p ? 'notes' THEN left(coalesce(_p->>'notes', ''), 1000) ELSE notes END,
    updated_at = now(), updated_by = auth.uid()
  WHERE user_id = _user;
  IF EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = _user AND status = 'terminated') THEN
    PERFORM ops_private.hr_process_start(_user, 'offboarding'); END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_tasks_of(_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT (public.access_can('hr.manage') OR _user = auth.uid()) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'kind', t.kind, 'title', t.title, 'auto', t.auto_key IS NOT NULL, 'auto_key', t.auto_key,
      'done', t.is_done OR (t.auto_key IS NOT NULL AND ops_private.hr_task_auto(t.user_id, t.auto_key)), 'done_at', t.done_at, 'note', t.note)
      ORDER BY t.kind, t.sort_no, t.title), '[]') FROM public.hr_tasks t WHERE t.user_id = _user);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_task_set(_id uuid, _done boolean, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  UPDATE public.hr_tasks SET is_done = _done, done_at = CASE WHEN _done THEN now() END, done_by = CASE WHEN _done THEN auth.uid() END,
    note = left(coalesce(_note, note), 300) WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'المهمة غير موجودة' USING ERRCODE = 'P0002'; END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_process_begin(_user uuid, _kind text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('onboarding','offboarding') THEN RAISE EXCEPTION 'نوع غير صحيح' USING ERRCODE = '22023'; END IF;
  RETURN ops_private.hr_process_start(_user, _kind);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_processes() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', x.user_id, 'name', x.name, 'job_title', x.job_title, 'kind', x.kind, 'total', x.total, 'done', x.done)
      ORDER BY x.kind, x.name), '[]')
    FROM (SELECT t.user_id, p.full_name AS name, p.job_title, t.kind, count(*) AS total,
                 count(*) FILTER (WHERE t.is_done OR (t.auto_key IS NOT NULL AND ops_private.hr_task_auto(t.user_id, t.auto_key))) AS done
            FROM public.hr_tasks t JOIN public.profiles p ON p.id = t.user_id GROUP BY t.user_id, p.full_name, p.job_title, t.kind) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_template_save(_p jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF nullif(_p->>'id', '') IS NULL THEN
    INSERT INTO public.hr_task_templates(kind, title, sort_no) VALUES (_p->>'kind', btrim(_p->>'title'),
      coalesce((SELECT max(sort_no) + 1 FROM public.hr_task_templates WHERE kind = _p->>'kind'), 1));
  ELSE
    UPDATE public.hr_task_templates SET is_active = coalesce((_p->>'is_active')::boolean, is_active), title = coalesce(nullif(btrim(_p->>'title'), ''), title) WHERE id = (_p->>'id')::uuid;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_config() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('settings', (SELECT to_jsonb(s) FROM public.hr_settings s),
    'locations', (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.created_at), '[]') FROM public.hr_locations l),
    'holidays', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.day), '[]') FROM public.hr_holidays h WHERE h.day >= ops_private.hb_today() - 365),
    'templates', (SELECT coalesce(jsonb_agg(to_jsonb(t) ORDER BY t.kind, t.sort_no), '[]') FROM public.hr_task_templates t));
END $$;

-- ── performance reviews ──
CREATE OR REPLACE FUNCTION ops_private.hr_attendance_rate(_user uuid, _from date, _to date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH s AS (SELECT * FROM public.hr_settings), d AS (
    SELECT g.d::date AS day FROM generate_series(_from, least(_to, ops_private.hb_today() - 1), interval '1 day') g(d), s
     WHERE NOT (extract(isodow FROM g.d)::int = ANY (s.weekend_days)) AND NOT EXISTS (SELECT 1 FROM public.hr_holidays h WHERE h.day = g.d::date)
       AND NOT EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = _user AND q.status = 'approved' AND g.d::date BETWEEN q.from_date AND q.to_date))
  SELECT CASE WHEN count(*) = 0 THEN NULL ELSE round(100.0 * count(*) FILTER (WHERE EXISTS (SELECT 1 FROM public.hr_attendance a WHERE a.user_id = _user AND a.work_date = d.day AND a.in_state IN ('inside','approved'))) / count(*), 1) END FROM d $$;

CREATE OR REPLACE FUNCTION ops_private.hr_cycle_save(_id uuid, _name text, _from date, _to date, _status text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE nid uuid;
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF _id IS NULL THEN
    INSERT INTO public.hr_review_cycles(name, period_from, period_to, created_by) VALUES (btrim(_name), _from, _to, auth.uid()) RETURNING id INTO nid; RETURN nid;
  END IF;
  UPDATE public.hr_review_cycles SET status = coalesce(_status, status), name = coalesce(nullif(btrim(_name), ''), name) WHERE id = _id;
  RETURN _id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_cycles() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(c) ORDER BY c.period_to DESC), '[]') FROM public.hr_review_cycles c WHERE auth.uid() IS NOT NULL $$;

CREATE OR REPLACE FUNCTION ops_private.hr_reviews_list(_cycle uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.hr_review_cycles;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  SELECT * INTO c FROM public.hr_review_cycles WHERE id = _cycle;
  IF NOT FOUND THEN RAISE EXCEPTION 'الدورة غير موجودة' USING ERRCODE = 'P0002'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'job_title', p.job_title,
      'can_edit', c.status = 'open' AND p.id <> auth.uid() AND ops_private.hr_is_boss(p.id),
      'review', CASE WHEN r.id IS NULL THEN NULL ELSE jsonb_build_object('id', r.id, 'scores', r.scores, 'comment', r.comment, 'strengths', r.strengths,
          'improve', r.improve, 'status', r.status, 'overall', r.overall, 'attendance_rate', r.attendance_rate, 'kpi_score', r.kpi_score, 'submitted_at', r.submitted_at) END,
      'auto', jsonb_build_object('attendance_rate', ops_private.hr_attendance_rate(p.id, c.period_from, c.period_to),
                                 'kpi_score', (SELECT (ops_private.kpi_card(p.id, date_trunc('month', c.period_to)::date)).score))
      ) ORDER BY p.full_name), '[]')
    FROM public.profiles p LEFT JOIN public.hr_employees e ON e.user_id = p.id LEFT JOIN public.hr_reviews r ON r.cycle_id = _cycle AND r.user_id = p.id
   WHERE p.is_active AND coalesce(e.status, 'active') = 'active'
     AND ((p.id <> auth.uid() AND ops_private.hr_is_boss(p.id))
          OR (p.id = auth.uid() AND r.status = 'submitted' AND c.status = 'closed')));
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_review_save(_cycle uuid, _user uuid, _scores jsonb, _comment text, _strengths text, _improve text, _submit boolean) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.hr_review_cycles; keys text[] := ARRAY['quality','productivity','teamwork','initiative','communication','discipline']; k text; v numeric; ov numeric; ar numeric; ks numeric;
BEGIN
  SELECT * INTO c FROM public.hr_review_cycles WHERE id = _cycle;
  IF NOT FOUND OR c.status <> 'open' THEN RAISE EXCEPTION 'الدورة مقفولة' USING ERRCODE = '23514'; END IF;
  IF _user = auth.uid() OR NOT ops_private.hr_is_boss(_user) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  FOR k, v IN SELECT key, value::numeric FROM jsonb_each_text(coalesce(_scores, '{}')) LOOP
    IF NOT k = ANY (keys) OR v < 1 OR v > 5 OR v <> round(v) THEN RAISE EXCEPTION 'درجة غير صحيحة (من 1 إلى 5)' USING ERRCODE = '22023'; END IF;
  END LOOP;
  IF _submit THEN
    IF (SELECT count(*) FROM jsonb_object_keys(coalesce(_scores, '{}'))) < array_length(keys, 1) THEN RAISE EXCEPTION 'قيّم كل البنود قبل التسليم' USING ERRCODE = '23514'; END IF;
    SELECT avg(value::numeric) INTO ov FROM jsonb_each_text(_scores);
    ar := ops_private.hr_attendance_rate(_user, c.period_from, c.period_to);
    ks := (SELECT (ops_private.kpi_card(_user, date_trunc('month', c.period_to)::date)).score);
  END IF;
  INSERT INTO public.hr_reviews(cycle_id, user_id, reviewer_id, scores, comment, strengths, improve, status, submitted_at, attendance_rate, kpi_score, overall)
  VALUES (_cycle, _user, auth.uid(), coalesce(_scores, '{}'), left(coalesce(_comment, ''), 1000), left(coalesce(_strengths, ''), 600), left(coalesce(_improve, ''), 600),
          CASE WHEN _submit THEN 'submitted' ELSE 'draft' END, CASE WHEN _submit THEN now() END, ar, ks, round(ov, 2))
  ON CONFLICT (cycle_id, user_id) DO UPDATE SET reviewer_id = auth.uid(), scores = excluded.scores, comment = excluded.comment, strengths = excluded.strengths, improve = excluded.improve,
    status = excluded.status, submitted_at = excluded.submitted_at, attendance_rate = excluded.attendance_rate, kpi_score = excluded.kpi_score, overall = excluded.overall, updated_at = now();
END $$;

CREATE OR REPLACE FUNCTION public.hr_tasks_of(_user uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_tasks_of(_user) $$;
CREATE OR REPLACE FUNCTION public.hr_task_set(_id uuid, _done boolean, _note text DEFAULT NULL) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_task_set(_id, _done, _note) $$;
CREATE OR REPLACE FUNCTION public.hr_process_begin(_user uuid, _kind text) RETURNS integer LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_process_begin(_user, _kind) $$;
CREATE OR REPLACE FUNCTION public.hr_processes() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_processes() $$;
CREATE OR REPLACE FUNCTION public.hr_template_save(_p jsonb) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_template_save(_p) $$;
CREATE OR REPLACE FUNCTION public.hr_cycle_save(_name text, _from date, _to date, _id uuid DEFAULT NULL, _status text DEFAULT NULL) RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_cycle_save(_id, _name, _from, _to, _status) $$;
CREATE OR REPLACE FUNCTION public.hr_cycles() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_cycles() $$;
CREATE OR REPLACE FUNCTION public.hr_reviews_list(_cycle uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_reviews_list(_cycle) $$;
CREATE OR REPLACE FUNCTION public.hr_review_save(_cycle uuid, _user uuid, _scores jsonb, _submit boolean DEFAULT false, _comment text DEFAULT '', _strengths text DEFAULT '', _improve text DEFAULT '') RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_review_save(_cycle, _user, _scores, _comment, _strengths, _improve, _submit) $$;

DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, 'ops_private'::regnamespace)
     AND p.proname IN ('hr_tasks_of','hr_task_set','hr_process_begin','hr_processes','hr_template_save','hr_cycle_save','hr_cycles','hr_reviews_list','hr_review_save','hr_config','hr_employee_save') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'ops_private'::regnamespace AND p.proname IN ('hr_task_auto','hr_process_start','hr_profile_onboarding','hr_attendance_rate') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP; END $$;
