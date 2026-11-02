-- One booking made in «إنشاء حجز» (hotel + visa + flight …) is one row of the booking sheet:
-- the board's rows get their booking group, and the booking file lists the other services of the
-- booking with their title and stage so the page can switch between them.
CREATE OR REPLACE FUNCTION ops_private.booking_group_ids(_ids uuid[])
RETURNS TABLE(reservation_id uuid, group_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT r.id, r.group_id FROM public.reservations r
  WHERE r.id = ANY(coalesce(_ids, '{}')) AND r.group_id IS NOT NULL
    AND (SELECT count(*) FROM public.reservations x WHERE x.group_id = r.group_id) > 1;
END $$;

CREATE OR REPLACE FUNCTION public.booking_group_ids(_ids uuid[]) RETURNS TABLE(reservation_id uuid, group_id uuid)
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT * FROM ops_private.booking_group_ids(_ids) $$;

REVOKE ALL ON FUNCTION ops_private.booking_group_ids(uuid[]), public.booking_group_ids(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_group_ids(uuid[]), public.booking_group_ids(uuid[]) TO authenticated;

DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$jsonb_build_object('reservation_id', x.id, 'ref', x.ref, 'kind', hb.kind)$a$,
                     $a$jsonb_build_object('reservation_id', x.id, 'ref', x.ref, 'kind', hb.kind, 'stage', hb.stage,
                  'service_kind', (SELECT e.service_kind FROM public.reservation_extras e WHERE e.id = hb.extra_id),
                  'title', (SELECT coalesce(h.name, e.description) FROM public.hotel_bookings b2
                              LEFT JOIN public.reservation_stays s ON s.id = b2.stay_id
                              LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
                              LEFT JOIN public.reservation_extras e ON e.id = b2.extra_id
                             WHERE b2.reservation_id = x.id))$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail group patch failed'; END IF;
  EXECUTE nw;
END $patch$;
