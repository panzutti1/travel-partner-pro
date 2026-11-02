-- hb_detail: the group members' title/kind lookups use their own aliases (e/s/h are variables there).
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$'service_kind', (SELECT e.service_kind FROM public.reservation_extras e WHERE e.id = hb.extra_id),
                  'title', (SELECT coalesce(h.name, e.description) FROM public.hotel_bookings b2
                              LEFT JOIN public.reservation_stays s ON s.id = b2.stay_id
                              LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
                              LEFT JOIN public.reservation_extras e ON e.id = b2.extra_id
                             WHERE b2.reservation_id = x.id)$a$,
                     $a$'service_kind', (SELECT ge.service_kind FROM public.reservation_extras ge WHERE ge.id = hb.extra_id),
                  'title', (SELECT coalesce(gh.name, ge.description) FROM public.hotel_bookings gb
                              LEFT JOIN public.reservation_stays gs ON gs.id = gb.stay_id
                              LEFT JOIN public.accommodations gh ON gh.id = gs.accommodation_id
                              LEFT JOIN public.reservation_extras ge ON ge.id = gb.extra_id
                             WHERE gb.reservation_id = x.id)$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail group fix failed'; END IF;
  EXECUTE nw;
END $patch$;
