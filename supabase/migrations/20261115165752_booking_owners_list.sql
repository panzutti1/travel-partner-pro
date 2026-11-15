-- «نقل حجوزات موظف»: the «from» list = every employee who still owns live bookings, including one
-- who was deactivated (left the company), with how many bookings each has.
CREATE OR REPLACE FUNCTION ops_private.reservation_owners()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT public.access_can('reservations.assign') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title,
                                                      'active', p.is_active, 'bookings', q.n) ORDER BY p.full_name), '[]')
    FROM (SELECT owner_id, count(DISTINCT coalesce(group_id, id)) n FROM public.reservations
           WHERE owner_id IS NOT NULL AND status NOT IN ('cancelled', 'completed') GROUP BY owner_id) q
    JOIN public.profiles p ON p.id = q.owner_id);
END $function$;
CREATE OR REPLACE FUNCTION public.reservation_owners()
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.reservation_owners() $$;
REVOKE ALL ON FUNCTION ops_private.reservation_owners(), public.reservation_owners() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.reservation_owners(), public.reservation_owners() TO authenticated, service_role;
