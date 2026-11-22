-- «قيد التنفيذ» / «المكتملة»: كام غرفة اتسكنت فعلًا من الحجز.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  d2 := replace(d, '''rooms_marked'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id) END) AS row',
    '''rooms_marked'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id) END,
      ''rooms_in'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id AND ra.status = ''in'') END) AS row');
  IF d2 = d THEN RAISE EXCEPTION 'manifest patch did not match'; END IF;
  EXECUTE d2;
END $m$;
