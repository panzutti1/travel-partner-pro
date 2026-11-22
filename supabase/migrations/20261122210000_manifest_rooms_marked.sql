-- عدّاد «٢ من ٤» على صف كشف الوصول: كام غرفة اتعلّمت من الإجمالي.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  d2 := replace(d, '''kids'', ops_private.manifest_kids(s.id, e.id, r.id)) AS row',
    '''kids'', ops_private.manifest_kids(s.id, e.id, r.id),
      ''rooms_total'', CASE WHEN b.kind = ''hotel'' THEN (SELECT coalesce(sum(rm2.qty), 0) FROM public.reservation_stay_rooms rm2 WHERE rm2.stay_id = s.id) END,
      ''rooms_marked'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id) END) AS row');
  IF d2 = d THEN RAISE EXCEPTION 'manifest patch did not match'; END IF;
  EXECUTE d2;
END $m$;
