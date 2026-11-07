
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','hr.manage'), ('system_administrator','hr.manage') ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.hr_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  work_start time NOT NULL DEFAULT '09:00', work_end time NOT NULL DEFAULT '17:00',
  grace_min integer NOT NULL DEFAULT 15 CHECK (grace_min BETWEEN 0 AND 120),
  weekend_days smallint[] NOT NULL DEFAULT '{5}',
  max_accuracy_m integer NOT NULL DEFAULT 150 CHECK (max_accuracy_m BETWEEN 20 AND 1000),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid);
INSERT INTO public.hr_settings(id) VALUES (true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.hr_locations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  lat double precision NOT NULL CHECK (lat BETWEEN -90 AND 90), lng double precision NOT NULL CHECK (lng BETWEEN -180 AND 180),
  radius_m integer NOT NULL DEFAULT 150 CHECK (radius_m BETWEEN 20 AND 2000),
  is_active boolean NOT NULL DEFAULT true, created_at timestamptz NOT NULL DEFAULT now());

CREATE TABLE IF NOT EXISTS public.hr_employees (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  employee_no text NOT NULL DEFAULT '' CHECK (length(employee_no) <= 30),
  hire_date date, manager_id uuid REFERENCES public.profiles(id),
  department text NOT NULL DEFAULT '' CHECK (length(department) <= 80),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 30),
  emergency_name text NOT NULL DEFAULT '' CHECK (length(emergency_name) <= 120),
  emergency_phone text NOT NULL DEFAULT '' CHECK (length(emergency_phone) <= 30),
  contract_type text NOT NULL DEFAULT 'permanent' CHECK (contract_type IN ('permanent','fixed','probation','part_time')),
  probation_end date, status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','terminated')), end_date date,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  CHECK (manager_id IS DISTINCT FROM user_id));

CREATE TABLE IF NOT EXISTS public.hr_attendance (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id), work_date date NOT NULL,
  check_in_at timestamptz, in_lat double precision, in_lng double precision, in_accuracy real, in_distance integer,
  in_location_id uuid REFERENCES public.hr_locations(id), in_state text CHECK (in_state IN ('inside','pending','approved','rejected')),
  in_reason text NOT NULL DEFAULT '' CHECK (length(in_reason) <= 300),
  check_out_at timestamptz, out_lat double precision, out_lng double precision, out_accuracy real, out_distance integer,
  out_location_id uuid REFERENCES public.hr_locations(id), out_state text CHECK (out_state IN ('inside','pending','approved','rejected')),
  out_reason text NOT NULL DEFAULT '' CHECK (length(out_reason) <= 300),
  late_min integer NOT NULL DEFAULT 0, early_min integer NOT NULL DEFAULT 0,
  decided_by uuid, decided_at timestamptz, decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (user_id, work_date));

CREATE TABLE IF NOT EXISTS public.hr_holidays (day date PRIMARY KEY, name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120));

CREATE TABLE IF NOT EXISTS public.hr_leave_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id),
  kind text NOT NULL CHECK (kind IN ('annual','casual','sick','unpaid','maternity','paternity','other')),
  from_date date NOT NULL, to_date date NOT NULL, days integer NOT NULL CHECK (days > 0),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','cancelled')),
  decided_by uuid, decided_at timestamptz, decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(), CHECK (to_date >= from_date));
CREATE INDEX IF NOT EXISTS hr_leave_user_idx ON public.hr_leave_requests(user_id, from_date);

ALTER TABLE public.hr_settings ENABLE ROW LEVEL SECURITY; ALTER TABLE public.hr_locations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_employees ENABLE ROW LEVEL SECURITY; ALTER TABLE public.hr_attendance ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.hr_holidays ENABLE ROW LEVEL SECURITY; ALTER TABLE public.hr_leave_requests ENABLE ROW LEVEL SECURITY;
-- Reads/writes only through the SECURITY DEFINER functions below; the tables themselves are readable by HR admins only.
CREATE POLICY hr_settings_read ON public.hr_settings FOR SELECT TO authenticated USING (public.access_can('hr.manage'));
CREATE POLICY hr_locations_read ON public.hr_locations FOR SELECT TO authenticated USING (public.access_can('hr.manage'));
CREATE POLICY hr_employees_read ON public.hr_employees FOR SELECT TO authenticated USING (public.access_can('hr.manage') OR user_id = auth.uid());
CREATE POLICY hr_attendance_read ON public.hr_attendance FOR SELECT TO authenticated USING (public.access_can('hr.manage') OR user_id = auth.uid());
CREATE POLICY hr_holidays_read ON public.hr_holidays FOR SELECT TO authenticated USING (true);
CREATE POLICY hr_leave_read ON public.hr_leave_requests FOR SELECT TO authenticated USING (public.access_can('hr.manage') OR user_id = auth.uid());

-- helpers
CREATE OR REPLACE FUNCTION ops_private.hr_dist_m(a_lat double precision, a_lng double precision, b_lat double precision, b_lng double precision)
RETURNS double precision LANGUAGE sql IMMUTABLE AS $$
  SELECT 2 * 6371000 * asin(sqrt(least(1, power(sin(radians(b_lat - a_lat) / 2), 2) +
    cos(radians(a_lat)) * cos(radians(b_lat)) * power(sin(radians(b_lng - a_lng) / 2), 2)))) $$;

CREATE OR REPLACE FUNCTION ops_private.hr_is_boss(_user uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('hr.manage') OR EXISTS (SELECT 1 FROM public.hr_employees e WHERE e.user_id = _user AND e.manager_id = auth.uid()) $$;

CREATE OR REPLACE FUNCTION ops_private.hr_workdays(_from date, _to date) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT count(*)::int FROM generate_series(_from, _to, interval '1 day') g(d), public.hr_settings s
   WHERE NOT (extract(isodow FROM g.d)::int = ANY (s.weekend_days)) AND NOT EXISTS (SELECT 1 FROM public.hr_holidays h WHERE h.day = g.d::date) $$;

-- Check in / out with the phone's location, verified on the server against the company locations.
CREATE OR REPLACE FUNCTION ops_private.hr_punch(_kind text, _lat double precision, _lng double precision, _accuracy double precision, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); s public.hr_settings; loc public.hr_locations; dist double precision; d date := ops_private.hb_today();
  st text; nowt time := (now() AT TIME ZONE 'Africa/Cairo')::time; a public.hr_attendance; mins integer; r text := trim(coalesce(_reason, ''));
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = uid AND is_active) THEN RAISE EXCEPTION 'الحساب غير نشط' USING ERRCODE = '42501'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = uid AND status = 'terminated') THEN RAISE EXCEPTION 'الموظف منتهي خدمته' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('in','out') THEN RAISE EXCEPTION 'نوع التسجيل غير صحيح' USING ERRCODE = '22023'; END IF;
  IF _lat IS NULL OR _lng IS NULL OR _lat NOT BETWEEN -90 AND 90 OR _lng NOT BETWEEN -180 AND 180 THEN
    RAISE EXCEPTION 'مقدرناش نحدد موقعك. شغّل الموقع (GPS) وجرّب تاني' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.hr_settings;
  IF _accuracy IS NULL OR _accuracy > s.max_accuracy_m THEN
    RAISE EXCEPTION 'إشارة الموقع ضعيفة (دقة %). اطلع مكان مفتوح أو شغّل الـ GPS وجرّب تاني', coalesce(round(_accuracy)::text || ' متر', 'غير معروفة') USING ERRCODE = '22023'; END IF;
  SELECT l.* INTO loc FROM public.hr_locations l WHERE l.is_active ORDER BY ops_private.hr_dist_m(_lat, _lng, l.lat, l.lng) LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'لسه ما اتحددش موقع الشركة. اطلب من الإدارة تضيفه' USING ERRCODE = '23514'; END IF;
  dist := ops_private.hr_dist_m(_lat, _lng, loc.lat, loc.lng);
  st := CASE WHEN dist <= loc.radius_m THEN 'inside' ELSE 'pending' END;
  IF st = 'pending' AND length(r) < 3 THEN
    RAISE EXCEPTION 'انت برّه موقع الشركة (على بعد % متر). اكتب سبب التسجيل عشان يتبعت لمديرك للموافقة', round(dist) USING ERRCODE = '23514'; END IF;
  SELECT * INTO a FROM public.hr_attendance WHERE user_id = uid AND work_date = d FOR UPDATE;
  IF _kind = 'in' THEN
    IF FOUND THEN RAISE EXCEPTION 'سجّلت حضور النهارده قبل كده' USING ERRCODE = '23505'; END IF;
    mins := floor(extract(epoch FROM (nowt - s.work_start)) / 60)::int;
    INSERT INTO public.hr_attendance(user_id, work_date, check_in_at, in_lat, in_lng, in_accuracy, in_distance, in_location_id, in_state, in_reason, late_min)
    VALUES (uid, d, now(), _lat, _lng, _accuracy, round(dist)::int, loc.id, st, CASE WHEN st = 'pending' THEN left(r, 300) ELSE '' END,
            CASE WHEN mins > s.grace_min THEN mins ELSE 0 END);
  ELSE
    IF NOT FOUND OR a.check_in_at IS NULL THEN RAISE EXCEPTION 'سجّل حضورك الأول' USING ERRCODE = '23514'; END IF;
    IF a.check_out_at IS NOT NULL THEN RAISE EXCEPTION 'سجّلت انصراف النهارده قبل كده' USING ERRCODE = '23505'; END IF;
    mins := floor(extract(epoch FROM (s.work_end - nowt)) / 60)::int;
    UPDATE public.hr_attendance SET check_out_at = now(), out_lat = _lat, out_lng = _lng, out_accuracy = _accuracy, out_distance = round(dist)::int,
      out_location_id = loc.id, out_state = st, out_reason = CASE WHEN st = 'pending' THEN left(r, 300) ELSE '' END, early_min = greatest(0, mins)
     WHERE id = a.id;
  END IF;
  RETURN jsonb_build_object('kind', _kind, 'state', st, 'distance', round(dist), 'location', loc.name);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_today() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); d date := ops_private.hb_today(); a public.hr_attendance; s public.hr_settings;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  SELECT * INTO s FROM public.hr_settings; SELECT * INTO a FROM public.hr_attendance WHERE user_id = uid AND work_date = d;
  RETURN jsonb_build_object('today', d, 'configured', EXISTS (SELECT 1 FROM public.hr_locations WHERE is_active),
    'work_start', s.work_start, 'work_end', s.work_end, 'grace_min', s.grace_min,
    'on_leave', EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = uid AND q.status = 'approved' AND d BETWEEN q.from_date AND q.to_date),
    'record', CASE WHEN a.id IS NULL THEN NULL ELSE jsonb_build_object('id', a.id, 'check_in_at', a.check_in_at, 'check_out_at', a.check_out_at,
      'in_state', a.in_state, 'out_state', a.out_state, 'late_min', a.late_min, 'early_min', a.early_min) END);
END $$;

-- Attendance sheet: one row per employee per day with a derived status (present / late / absent / leave / weekend / holiday).
CREATE OR REPLACE FUNCTION ops_private.hr_sheet(_from date, _to date, _user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
        AND (e.hire_date IS NULL OR g.d::date >= e.hire_date) AND (e.end_date IS NULL OR g.d::date <= e.end_date)
        AND (_user IS NULL OR p.id = _user)
        AND (public.access_can('hr.manage') OR p.id = auth.uid() OR e.manager_id = auth.uid())
    ) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_attendance_decide(_id uuid, _approve boolean, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.hr_attendance;
BEGIN
  SELECT * INTO a FROM public.hr_attendance WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'التسجيل غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF NOT ops_private.hr_is_boss(a.user_id) OR a.user_id = auth.uid() AND NOT public.access_can('hr.manage') THEN
    RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF a.in_state IS DISTINCT FROM 'pending' AND a.out_state IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'التسجيل ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.hr_attendance SET
    in_state = CASE WHEN in_state = 'pending' THEN CASE WHEN _approve THEN 'approved' ELSE 'rejected' END ELSE in_state END,
    out_state = CASE WHEN out_state = 'pending' THEN CASE WHEN _approve THEN 'approved' ELSE 'rejected' END ELSE out_state END,
    decided_by = auth.uid(), decided_at = now(), decision_note = left(coalesce(_note, ''), 300) WHERE id = _id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_leave_balance(_user uuid, _year integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH e AS (SELECT hire_date FROM public.hr_employees WHERE user_id = _user),
  ent AS (SELECT CASE WHEN (SELECT hire_date FROM e) IS NULL THEN 21
                      WHEN age(make_date(_year, 12, 31), (SELECT hire_date FROM e)) >= interval '10 years' THEN 30
                      WHEN age(make_date(_year, 12, 31), (SELECT hire_date FROM e)) >= interval '1 year' THEN 21 ELSE 15 END AS annual)
  SELECT jsonb_build_object('annual_total', (SELECT annual FROM ent), 'casual_total', 7,
    'annual_used', coalesce((SELECT sum(days) FROM public.hr_leave_requests WHERE user_id = _user AND kind = 'annual' AND status IN ('approved','pending') AND extract(year FROM from_date) = _year), 0),
    'casual_used', coalesce((SELECT sum(days) FROM public.hr_leave_requests WHERE user_id = _user AND kind = 'casual' AND status IN ('approved','pending') AND extract(year FROM from_date) = _year), 0),
    'sick_used', coalesce((SELECT sum(days) FROM public.hr_leave_requests WHERE user_id = _user AND kind = 'sick' AND status = 'approved' AND extract(year FROM from_date) = _year), 0),
    'unpaid_used', coalesce((SELECT sum(days) FROM public.hr_leave_requests WHERE user_id = _user AND kind = 'unpaid' AND status = 'approved' AND extract(year FROM from_date) = _year), 0),
    'hire_known', (SELECT hire_date IS NOT NULL FROM e)) $$;

CREATE OR REPLACE FUNCTION ops_private.hr_leave_request(_kind text, _from date, _to date, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE uid uuid := auth.uid(); n integer; bal jsonb; hd date; id uuid;
BEGIN
  IF uid IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF _to < _from THEN RAISE EXCEPTION 'تاريخ النهاية قبل البداية' USING ERRCODE = '22023'; END IF;
  IF _to - _from > 180 THEN RAISE EXCEPTION 'الفترة طويلة جدًا' USING ERRCODE = '22023'; END IF;
  IF _from < ops_private.hb_today() - 7 THEN RAISE EXCEPTION 'مينفعش طلب إجازة لتاريخ قبل أكتر من 7 أيام' USING ERRCODE = '23514'; END IF;
  n := CASE WHEN _kind IN ('maternity','paternity') THEN _to - _from + 1 ELSE ops_private.hr_workdays(_from, _to) END;
  IF n < 1 THEN RAISE EXCEPTION 'الفترة دي كلها إجازة أو عطلة رسمية' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.hr_leave_requests q WHERE q.user_id = uid AND q.status IN ('pending','approved') AND q.from_date <= _to AND q.to_date >= _from) THEN
    RAISE EXCEPTION 'عندك طلب إجازة تاني في نفس الفترة' USING ERRCODE = '23505'; END IF;
  bal := ops_private.hr_leave_balance(uid, extract(year FROM _from)::int);
  IF _kind = 'annual' THEN
    SELECT hire_date INTO hd FROM public.hr_employees WHERE user_id = uid;
    IF hd IS NOT NULL AND _from < hd + interval '6 months' THEN RAISE EXCEPTION 'الإجازة السنوية بتبدأ بعد 6 شهور من التعيين' USING ERRCODE = '23514'; END IF;
    IF (bal->>'annual_used')::int + n > (bal->>'annual_total')::int THEN
      RAISE EXCEPTION 'رصيدك من الإجازة السنوية مش كفاية (المتبقي % يوم)', (bal->>'annual_total')::int - (bal->>'annual_used')::int USING ERRCODE = '23514'; END IF;
  ELSIF _kind = 'casual' THEN
    IF n > 2 THEN RAISE EXCEPTION 'العارضة بحد أقصى يومين في المرة' USING ERRCODE = '23514'; END IF;
    IF (bal->>'casual_used')::int + n > 7 THEN RAISE EXCEPTION 'رصيدك من العارضة (7 أيام في السنة) مش كفاية' USING ERRCODE = '23514'; END IF;
  ELSIF _kind NOT IN ('sick','unpaid','maternity','paternity','other') THEN RAISE EXCEPTION 'نوع الإجازة غير صحيح' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.hr_leave_requests(user_id, kind, from_date, to_date, days, reason) VALUES (uid, _kind, _from, _to, n, left(coalesce(_reason, ''), 500)) RETURNING hr_leave_requests.id INTO id;
  RETURN id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_leave_decide(_id uuid, _approve boolean, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.hr_leave_requests;
BEGIN
  SELECT * INTO q FROM public.hr_leave_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT ops_private.hr_is_boss(q.user_id) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF q.user_id = auth.uid() AND (NOT public.access_can('hr.manage') OR EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = q.user_id AND manager_id IS NOT NULL)) THEN
    RAISE EXCEPTION 'مينفعش توافق على إجازتك بنفسك' USING ERRCODE = '42501'; END IF;
  IF NOT _approve AND length(trim(coalesce(_note, ''))) < 2 THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '22023'; END IF;
  UPDATE public.hr_leave_requests SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, decided_by = auth.uid(), decided_at = now(),
    decision_note = left(coalesce(_note, ''), 300) WHERE id = _id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_leave_cancel(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.hr_leave_requests;
BEGIN
  SELECT * INTO q FROM public.hr_leave_requests WHERE id = _id FOR UPDATE;
  IF NOT FOUND OR q.user_id <> auth.uid() THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF q.status NOT IN ('pending','approved') OR q.from_date <= ops_private.hb_today() AND q.status = 'approved' THEN
    RAISE EXCEPTION 'مينفعش تلغي الطلب ده' USING ERRCODE = '23514'; END IF;
  UPDATE public.hr_leave_requests SET status = 'cancelled' WHERE id = _id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_leaves(_scope text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'user_id', q.user_id, 'name', p.full_name, 'kind', q.kind, 'from_date', q.from_date,
      'to_date', q.to_date, 'days', q.days, 'reason', q.reason, 'status', q.status, 'decision_note', q.decision_note, 'decided_at', q.decided_at,
      'created_at', q.created_at, 'can_decide', q.status = 'pending' AND ops_private.hr_is_boss(q.user_id)
         AND (q.user_id <> auth.uid() OR (public.access_can('hr.manage') AND NOT EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = q.user_id AND manager_id IS NOT NULL))))
      ORDER BY (q.status = 'pending') DESC, q.from_date DESC), '[]')
    FROM public.hr_leave_requests q JOIN public.profiles p ON p.id = q.user_id
   WHERE CASE WHEN _scope = 'mine' THEN q.user_id = auth.uid()
              WHEN _scope = 'all' THEN public.access_can('hr.manage')
              ELSE ops_private.hr_is_boss(q.user_id) AND q.user_id <> auth.uid() END);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_employees_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', p.id, 'name', p.full_name, 'email', p.email, 'job_title', p.job_title, 'avatar_path', p.avatar_path,
      'is_active', p.is_active, 'employee_no', e.employee_no, 'hire_date', e.hire_date, 'manager_id', e.manager_id, 'manager', m.full_name,
      'department', coalesce(e.department, ''), 'phone', coalesce(e.phone, ''), 'emergency_name', coalesce(e.emergency_name, ''),
      'emergency_phone', coalesce(e.emergency_phone, ''), 'contract_type', coalesce(e.contract_type, 'permanent'), 'probation_end', e.probation_end,
      'status', coalesce(e.status, 'active'), 'end_date', e.end_date, 'notes', coalesce(e.notes, ''),
      'balance', ops_private.hr_leave_balance(p.id, extract(year FROM ops_private.hb_today())::int)) ORDER BY p.full_name), '[]')
    FROM public.profiles p LEFT JOIN public.hr_employees e ON e.user_id = p.id LEFT JOIN public.profiles m ON m.id = e.manager_id
   WHERE public.access_can('hr.manage') OR p.id = auth.uid() OR e.manager_id = auth.uid());
END $$;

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
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_config() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object('settings', (SELECT to_jsonb(s) FROM public.hr_settings s),
    'locations', (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.created_at), '[]') FROM public.hr_locations l),
    'holidays', (SELECT coalesce(jsonb_agg(to_jsonb(h) ORDER BY h.day), '[]') FROM public.hr_holidays h WHERE h.day >= ops_private.hb_today() - 365));
END $$;

CREATE OR REPLACE FUNCTION ops_private.hr_config_save(_settings jsonb, _location jsonb, _holiday jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('hr.manage') THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF _settings IS NOT NULL THEN
    UPDATE public.hr_settings SET work_start = coalesce((_settings->>'work_start')::time, work_start), work_end = coalesce((_settings->>'work_end')::time, work_end),
      grace_min = coalesce((_settings->>'grace_min')::int, grace_min), max_accuracy_m = coalesce((_settings->>'max_accuracy_m')::int, max_accuracy_m),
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

-- public wrappers
CREATE OR REPLACE FUNCTION public.hr_punch(_kind text, _lat double precision, _lng double precision, _accuracy double precision, _reason text DEFAULT '') RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_punch(_kind, _lat, _lng, _accuracy, _reason) $$;
CREATE OR REPLACE FUNCTION public.hr_today() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_today() $$;
CREATE OR REPLACE FUNCTION public.hr_sheet(_from date, _to date, _user uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_sheet(_from, _to, _user) $$;
CREATE OR REPLACE FUNCTION public.hr_attendance_decide(_id uuid, _approve boolean, _note text DEFAULT '') RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_attendance_decide(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.hr_leave_request(_kind text, _from date, _to date, _reason text DEFAULT '') RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_leave_request(_kind, _from, _to, _reason) $$;
CREATE OR REPLACE FUNCTION public.hr_leave_decide(_id uuid, _approve boolean, _note text DEFAULT '') RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_leave_decide(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.hr_leave_cancel(_id uuid) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_leave_cancel(_id) $$;
CREATE OR REPLACE FUNCTION public.hr_leaves(_scope text DEFAULT 'mine') RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_leaves(_scope) $$;
CREATE OR REPLACE FUNCTION public.hr_employees_list() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_employees_list() $$;
CREATE OR REPLACE FUNCTION public.hr_employee_save(_user uuid, _p jsonb) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_employee_save(_user, _p) $$;
CREATE OR REPLACE FUNCTION public.hr_config() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_config() $$;
CREATE OR REPLACE FUNCTION public.hr_config_save(_settings jsonb DEFAULT NULL, _location jsonb DEFAULT NULL, _holiday jsonb DEFAULT NULL) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hr_config_save(_settings, _location, _holiday) $$;

DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.proname LIKE 'hr\_%' AND p.pronamespace IN ('public'::regnamespace, 'ops_private'::regnamespace) LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP; END $$;
