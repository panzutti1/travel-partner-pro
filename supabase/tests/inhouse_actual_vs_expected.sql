-- Rollback-only: «الإقامة الحالية» actual vs expected rooms + outside hotels matched to the registered hotel by name.
BEGIN;
DO $t$
DECLARE gm uuid; hid uuid; ext record; days jsonb; d jsonb;
BEGIN
  SELECT user_id INTO gm FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  -- 1) an outside hotel with no hotel id but a registered hotel of that exact name gets its id
  SELECT e.id, e.details->>'hotel_name' AS hn INTO ext
    FROM public.reservation_extras e JOIN public.hotel_bookings b ON b.extra_id = e.id
   WHERE e.service_kind = 'hotel' AND coalesce(e.details->>'hotel_id', '') = ''
     AND ops_private.inhouse_hotel_by_name(e.details->>'hotel_name') IS NOT NULL LIMIT 1;
  IF ext.id IS NOT NULL THEN
    hid := ops_private.inhouse_hotel_by_name(ext.hn);
    IF NOT EXISTS (SELECT 1 FROM ops_private.inhouse_base() x JOIN public.hotel_bookings b ON b.reservation_id = x.reservation_id
                    WHERE b.extra_id = ext.id AND x.hotel_id = hid) THEN
      RAISE EXCEPTION 'outside hotel not matched to registered hotel %', ext.hn;
    END IF;
  END IF;
  IF ops_private.inhouse_hotel_by_name('') IS NOT NULL OR ops_private.inhouse_hotel_by_name('لا يوجد فندق بالاسم ده xyz') IS NOT NULL THEN
    RAISE EXCEPTION 'empty / unknown name must not match';
  END IF;

  -- 2) actual rooms never exceed expected, and only stayed bookings count as actual
  days := public.inhouse_overview(ops_private.hb_today() - 30, ops_private.hb_today() + 30, NULL)->'days';
  FOR d IN SELECT * FROM jsonb_array_elements(days) LOOP
    IF (d->>'rooms')::int > (d->>'exp_rooms')::int THEN RAISE EXCEPTION 'actual > expected on %', d->>'day'; END IF;
  END LOOP;
  IF (SELECT coalesce(sum((x->>'rooms')::int), 0) FROM jsonb_array_elements(days) x)
     <> (SELECT coalesce(sum(r.rooms * greatest(0, least(coalesce(r.out_date, r.check_out), ops_private.hb_today() + 31) - greatest(r.in_date, ops_private.hb_today() - 30))), 0)
           FROM ops_private.inhouse_base() r WHERE r.op_status <> 'cancelled' AND r.in_date IS NOT NULL) THEN
    RAISE EXCEPTION 'actual room-nights differ from stayed bookings';
  END IF;

  -- 3) checked-out stays stay in the list
  IF EXISTS (SELECT 1 FROM ops_private.inhouse_base() r WHERE r.op_status = 'checked_out'
              AND r.check_in BETWEEN ops_private.hb_today() - 30 AND ops_private.hb_today())
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.inhouse_bookings(ops_private.hb_today() - 30, ops_private.hb_today(), NULL, NULL)) x
                      WHERE x->>'op_status' = 'checked_out') THEN
    RAISE EXCEPTION 'checked-out stay left the list';
  END IF;
  RAISE NOTICE 'inhouse_actual_vs_expected: ok';
END $t$;
ROLLBACK;
