
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS owner_id uuid REFERENCES public.profiles(id);
UPDATE public.reservations SET owner_id = created_by WHERE owner_id IS NULL;
CREATE INDEX IF NOT EXISTS reservations_owner_idx ON public.reservations(owner_id);

CREATE OR REPLACE FUNCTION ops_private.reservation_owner_default() RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN NEW.owner_id := coalesce(NEW.owner_id, NEW.created_by, auth.uid()); RETURN NEW; END $$;
DROP TRIGGER IF EXISTS reservation_owner_default ON public.reservations;
CREATE TRIGGER reservation_owner_default BEFORE INSERT ON public.reservations FOR EACH ROW EXECUTE FUNCTION ops_private.reservation_owner_default();

-- role + permissions
INSERT INTO public.access_roles(code, label_ar) VALUES ('reservations_manager', 'مدير الحجوزات') ON CONFLICT DO NOTHING;
INSERT INTO public.access_permissions(role_code, permission)
  SELECT 'reservations_manager', permission FROM public.access_permissions WHERE role_code = 'operations' ON CONFLICT DO NOTHING;
INSERT INTO public.access_permissions(role_code, permission)
  SELECT r, p FROM (VALUES ('reservations_manager','reservations.view_all'), ('reservations_manager','reservations.assign'),
    ('general_manager','reservations.view_all'), ('general_manager','reservations.assign'),
    ('system_administrator','reservations.view_all'), ('system_administrator','reservations.assign'),
    ('finance','reservations.view_all'), ('purchasing','reservations.view_all')) v(r, p) ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.res_can_see(_owner uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT public.access_can('reservations.view_all') OR (_owner IS NOT NULL AND _owner = auth.uid()) $$;
CREATE OR REPLACE FUNCTION ops_private.res_visible(_reservation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('reservations.view_all') OR EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND r.owner_id = auth.uid()) $$;
GRANT EXECUTE ON FUNCTION ops_private.res_can_see(uuid), ops_private.res_visible(uuid) TO authenticated;

-- RLS: a booking employee reads only their own reservations (child tables follow through EXISTS)
DROP POLICY IF EXISTS ops_read ON public.reservations;
CREATE POLICY ops_read ON public.reservations FOR SELECT TO authenticated
  USING (public.access_can('reservations.view') AND ops_private.res_can_see(owner_id));
DROP POLICY IF EXISTS hb_read ON public.hotel_bookings;
CREATE POLICY hb_read ON public.hotel_bookings FOR SELECT TO authenticated
  USING ((public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') OR public.access_can('reservations.view'))
         AND ops_private.res_visible(reservation_id));

-- boards and detail: patch the existing bodies
DO $$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.booking_board(text,text)'::regprocedure);
  d2 := replace(d, 'WHERE _kind IS NULL OR _kind = '''' OR b.kind = _kind', 'WHERE (_kind IS NULL OR _kind = '''' OR b.kind = _kind) AND ops_private.res_visible(r.id)');
  d2 := replace(d2, 'r.created_by AS rcreator', 'coalesce(r.owner_id, r.created_by) AS rcreator');
  IF d2 = d OR position('res_visible' in d2) = 0 OR position('r.owner_id' in d2) = 0 THEN RAISE EXCEPTION 'booking_board patch failed'; END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.hb_board(text)'::regprocedure);
  d2 := replace(d, 'JOIN public.reservation_stays s ON s.id = b.stay_id
  )', 'JOIN public.reservation_stays s ON s.id = b.stay_id
    WHERE ops_private.res_visible(r.id)
  )');
  d2 := replace(d2, 'r.created_by AS rcreator', 'coalesce(r.owner_id, r.created_by) AS rcreator');
  IF d2 = d OR position('res_visible' in d2) = 0 OR position('r.owner_id' in d2) = 0 THEN RAISE EXCEPTION 'hb_board patch failed'; END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  d2 := replace(d, 'SELECT * INTO r FROM public.reservations WHERE id = _reservation;', 'SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT ops_private.res_visible(_reservation) THEN RAISE EXCEPTION ''الحجز ده مش من حجوزاتك'' USING ERRCODE = ''42501''; END IF;');
  d2 := replace(d2, '''created_by_name'', (SELECT full_name FROM public.profiles WHERE id = r.created_by),', '''created_by_name'', (SELECT full_name FROM public.profiles WHERE id = coalesce(r.owner_id, r.created_by)),
    ''creator_name'', (SELECT full_name FROM public.profiles WHERE id = r.created_by), ''owner_id'', r.owner_id,
    ''can_assign'', (r.owner_id = auth.uid() OR public.access_can(''reservations.assign'')),');
  IF d2 = d OR position('res_visible' in d2) = 0 OR position('can_assign' in d2) = 0 THEN RAISE EXCEPTION 'hb_detail patch failed'; END IF;
  EXECUTE d2;
END $$;

-- hand a booking (and the rest of its group) to another employee
CREATE OR REPLACE FUNCTION ops_private.reservation_assign(_reservation uuid, _to uuid, _note text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; n integer; x record;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF NOT (r.owner_id = auth.uid() OR public.access_can('reservations.assign')) THEN
    RAISE EXCEPTION 'نقل الحجز لصاحبه أو لمدير الحجوزات' USING ERRCODE = '42501'; END IF;
  IF _to IS NULL OR _to = r.owner_id THEN RAISE EXCEPTION 'اختار موظف تاني' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.profiles p JOIN public.access_assignments a ON a.user_id = p.id
                   JOIN public.access_permissions ap ON ap.role_code = a.role_code
                  WHERE p.id = _to AND p.is_active AND ap.permission IN ('reservations.create', 'hotel_bookings.manage')) THEN
    RAISE EXCEPTION 'الموظف ده مش بيشتغل في الحجوزات' USING ERRCODE = '22023'; END IF;
  FOR x IN SELECT id, owner_id FROM public.reservations WHERE id = _reservation OR (r.group_id IS NOT NULL AND group_id = r.group_id) LOOP
    UPDATE public.reservations SET owner_id = _to WHERE id = x.id;
    INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
      VALUES (x.id, 'reassigned', left(coalesce(_note, ''), 300), jsonb_build_object('from', x.owner_id, 'to', _to), auth.uid());
    n := coalesce(n, 0) + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION ops_private.reservation_assignees() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('reservations.view') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title) ORDER BY p.full_name), '[]')
    FROM public.profiles p WHERE p.is_active AND EXISTS (SELECT 1 FROM public.access_assignments a JOIN public.access_permissions ap ON ap.role_code = a.role_code
          WHERE a.user_id = p.id AND ap.permission IN ('reservations.create', 'hotel_bookings.manage')));
END $$;

CREATE OR REPLACE FUNCTION public.reservation_assign(_reservation uuid, _to uuid, _note text DEFAULT '') RETURNS integer LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.reservation_assign(_reservation, _to, _note) $$;
CREATE OR REPLACE FUNCTION public.reservation_assignees() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.reservation_assignees() $$;
DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, 'ops_private'::regnamespace) AND p.proname IN ('reservation_assign','reservation_assignees') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END LOOP;
  REVOKE ALL ON FUNCTION ops_private.reservation_owner_default() FROM PUBLIC, anon, authenticated;
END $$;
