-- Owner 2026-11-15: hand bookings between employees.
--  • «موظف زيادة» on a booking: sees it and works on it like its owner (visibility, chat), nothing
--    else — the commission stays with whoever made the booking (commission_targets uses created_by).
--  • move every live booking of an employee to another at once (leave / resignation).
-- Both by the booking's owner or whoever has reservations.assign, like the single transfer.

CREATE TABLE public.reservation_helpers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  added_by uuid REFERENCES public.profiles(id),
  added_at timestamptz NOT NULL DEFAULT now(),
  removed_by uuid REFERENCES public.profiles(id),
  removed_at timestamptz
);
CREATE UNIQUE INDEX reservation_helpers_live_uq ON public.reservation_helpers(reservation_id, user_id) WHERE removed_at IS NULL;
CREATE INDEX reservation_helpers_user_idx ON public.reservation_helpers(user_id) WHERE removed_at IS NULL;
ALTER TABLE public.reservation_helpers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.reservation_helpers FROM anon, authenticated;

-- a helper sees the booking everywhere res_visible is checked (boards, file, chat, vouchers…)
CREATE OR REPLACE FUNCTION ops_private.res_visible(_reservation uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT public.access_can('reservations.view_all')
      OR EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND r.owner_id = auth.uid())
      OR EXISTS (SELECT 1 FROM public.reservation_helpers h
                  WHERE h.reservation_id = _reservation AND h.user_id = auth.uid() AND h.removed_at IS NULL) $function$;

CREATE OR REPLACE FUNCTION ops_private.chat_user_sees(_user uuid, _reservation uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.is_active) AND (
    EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND r.owner_id = _user)
    OR EXISTS (SELECT 1 FROM public.reservation_helpers h
                WHERE h.reservation_id = _reservation AND h.user_id = _user AND h.removed_at IS NULL)
    OR EXISTS (SELECT 1 FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code = a.role_code
                WHERE a.user_id = _user AND g.permission = 'reservations.view_all')) $function$;

CREATE OR REPLACE FUNCTION ops_private.chat_audience(_reservation uuid)
 RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT DISTINCT u FROM (SELECT owner_id AS u FROM public.reservations WHERE id = _reservation
                          UNION SELECT user_id FROM public.reservation_helpers WHERE reservation_id = _reservation AND removed_at IS NULL
                          UNION SELECT user_id FROM public.booking_followers WHERE reservation_id = _reservation) x
   WHERE u IS NOT NULL AND ops_private.chat_user_sees(u, _reservation) $function$;

/** Works in bookings (same check as the transfer). */
CREATE OR REPLACE FUNCTION ops_private.res_staff_ok(_user uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT EXISTS (SELECT 1 FROM public.profiles p JOIN public.access_assignments a ON a.user_id = p.id
                   JOIN public.access_permissions ap ON ap.role_code = a.role_code
                  WHERE p.id = _user AND p.is_active AND ap.permission IN ('reservations.create', 'hotel_bookings.manage')) $function$;

/** Adds (_on = true) or removes an extra employee on a booking and every service booked with it. */
CREATE OR REPLACE FUNCTION ops_private.reservation_helper_set(_reservation uuid, _user uuid, _on boolean)
 RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.reservations; x record; n int := 0;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF NOT (r.owner_id = auth.uid() OR public.access_can('reservations.assign')) THEN
    RAISE EXCEPTION 'إضافة موظف على الحجز لصاحبه أو لمدير الحجوزات' USING ERRCODE = '42501';
  END IF;
  IF _user IS NULL THEN RAISE EXCEPTION 'اختار الموظف' USING ERRCODE = '22023'; END IF;
  IF _on AND _user = r.owner_id THEN RAISE EXCEPTION 'ده صاحب الحجز أصلًا' USING ERRCODE = '22023'; END IF;
  IF _on AND NOT ops_private.res_staff_ok(_user) THEN
    RAISE EXCEPTION 'الموظف ده مش بيشتغل في الحجوزات' USING ERRCODE = '22023';
  END IF;
  FOR x IN SELECT id FROM public.reservations WHERE id = _reservation OR (r.group_id IS NOT NULL AND group_id = r.group_id) LOOP
    IF _on THEN
      INSERT INTO public.reservation_helpers(reservation_id, user_id, added_by)
      SELECT x.id, _user, auth.uid()
       WHERE NOT EXISTS (SELECT 1 FROM public.reservation_helpers WHERE reservation_id = x.id AND user_id = _user AND removed_at IS NULL);
    ELSE
      UPDATE public.reservation_helpers SET removed_at = now(), removed_by = auth.uid()
       WHERE reservation_id = x.id AND user_id = _user AND removed_at IS NULL;
    END IF;
    IF FOUND THEN
      n := n + 1;
      INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
      VALUES (x.id, CASE WHEN _on THEN 'helper_added' ELSE 'helper_removed' END, '', jsonb_build_object('user', _user), auth.uid());
    END IF;
  END LOOP;
  RETURN n;
END $function$;

/** Moves every live booking (not cancelled / completed) of _from to _to, each with its group.
    _dry = true only counts. By _from himself or whoever has reservations.assign. */
CREATE OR REPLACE FUNCTION ops_private.reservation_assign_all(_from uuid, _to uuid, _note text, _dry boolean)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE x record; n int := 0; ids uuid[];
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF _from IS NULL THEN RAISE EXCEPTION 'اختار الموظف اللي هتنقل حجوزاته' USING ERRCODE = '22023'; END IF;
  IF NOT (_from = auth.uid() OR public.access_can('reservations.assign')) THEN
    RAISE EXCEPTION 'نقل حجوزات موظف لصاحبها أو لمدير الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT array_agg(DISTINCT r2.id) INTO ids
    FROM public.reservations r
    JOIN public.reservations r2 ON r2.id = r.id OR (r.group_id IS NOT NULL AND r2.group_id = r.group_id)
   WHERE r.owner_id = _from AND r.status NOT IN ('cancelled', 'completed') AND r2.owner_id = _from;
  ids := coalesce(ids, '{}');
  IF _dry THEN
    RETURN jsonb_build_object('count', cardinality(ids),
      'bookings', (SELECT count(DISTINCT coalesce(group_id, id)) FROM public.reservations WHERE id = ANY (ids)));
  END IF;
  IF _to IS NULL OR _to = _from THEN RAISE EXCEPTION 'اختار موظف تاني' USING ERRCODE = '22023'; END IF;
  IF NOT ops_private.res_staff_ok(_to) THEN RAISE EXCEPTION 'الموظف ده مش بيشتغل في الحجوزات' USING ERRCODE = '22023'; END IF;
  FOR x IN SELECT id FROM public.reservations WHERE id = ANY (ids) FOR UPDATE LOOP
    UPDATE public.reservations SET owner_id = _to WHERE id = x.id;
    -- the new owner no longer needs to be an extra employee on it
    UPDATE public.reservation_helpers SET removed_at = now(), removed_by = auth.uid()
     WHERE reservation_id = x.id AND user_id = _to AND removed_at IS NULL;
    INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
    VALUES (x.id, 'reassigned', left(coalesce(_note, ''), 300), jsonb_build_object('from', _from, 'to', _to, 'all', true), auth.uid());
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('count', n);
END $function$;

CREATE OR REPLACE FUNCTION public.reservation_helper_set(_reservation uuid, _user uuid, _on boolean)
 RETURNS integer LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.reservation_helper_set(_reservation, _user, _on) $$;
CREATE OR REPLACE FUNCTION public.reservation_assign_all(_from uuid, _to uuid, _note text DEFAULT '', _dry boolean DEFAULT false)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.reservation_assign_all(_from, _to, _note, _dry) $$;
REVOKE ALL ON FUNCTION ops_private.reservation_helper_set(uuid, uuid, boolean), ops_private.reservation_assign_all(uuid, uuid, text, boolean),
  ops_private.res_staff_ok(uuid), public.reservation_helper_set(uuid, uuid, boolean), public.reservation_assign_all(uuid, uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.reservation_helper_set(uuid, uuid, boolean), ops_private.reservation_assign_all(uuid, uuid, text, boolean),
  ops_private.res_staff_ok(uuid), public.reservation_helper_set(uuid, uuid, boolean), public.reservation_assign_all(uuid, uuid, text, boolean) TO authenticated, service_role;

-- the single transfer drops the new owner from the extras too
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.reservation_assign(uuid,uuid,text)'::regprocedure);
  patched := replace(src, $q$    UPDATE public.reservations SET owner_id = _to WHERE id = x.id;$q$,
    $q$    UPDATE public.reservations SET owner_id = _to WHERE id = x.id;
    UPDATE public.reservation_helpers SET removed_at = now(), removed_by = auth.uid()
     WHERE reservation_id = x.id AND user_id = _to AND removed_at IS NULL;$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: reservation_assign'; END IF;
  EXECUTE patched;

  -- the booking file lists the extra employees and whether the user may change them
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  patched := replace(src, $q$    'can_assign', (r.owner_id = auth.uid() OR public.access_can('reservations.assign')),$q$,
    $q$    'can_assign', (r.owner_id = auth.uid() OR public.access_can('reservations.assign')),
    'owner_name', (SELECT full_name FROM public.profiles WHERE id = r.owner_id),
    'helpers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', h.user_id, 'name', p.full_name) ORDER BY h.added_at)
                           FROM public.reservation_helpers h JOIN public.profiles p ON p.id = h.user_id
                          WHERE h.reservation_id = r.id AND h.removed_at IS NULL), '[]'),$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: hb_detail'; END IF;
  EXECUTE patched;
END $$;
