-- «مغادرة» in «الإقامة الحالية» for an outside hotel (owner 2026-12-05: «صلحه»): `ops_private.hb_check_out` looked
-- only at `kind = 'hotel'`, so an outside hotel (a service line with `service_kind = 'hotel'`) answered «الحجز غير
-- موجود». Same rules for both now (checked in, not checked out yet); the event names the line it closed
-- ('stay' or 'extra'). Only `checked_out_at / checked_out_by` are written, as before.
CREATE OR REPLACE FUNCTION ops_private.hb_check_out(_reservation uuid, _note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT h.* INTO b FROM public.hotel_bookings h
   WHERE h.reservation_id = _reservation
     AND (h.kind = 'hotel'
          OR (h.kind = 'service' AND EXISTS (SELECT 1 FROM public.reservation_extras e
                                              WHERE e.id = h.extra_id AND e.service_kind = 'hotel')))
   FOR UPDATE OF h;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF b.stage <> 'checked_in' THEN RAISE EXCEPTION 'تسجيل المغادرة بعد التسكين فقط' USING ERRCODE = '23514'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'تم تسجيل المغادرة قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET checked_out_at = now(), checked_out_by = auth.uid() WHERE reservation_id = _reservation;
  IF b.kind = 'hotel' THEN
    PERFORM ops_private.res_event(_reservation, 'checked_out', 'stay', b.stay_id, coalesce(_note, ''), '{}');
  ELSE
    PERFORM ops_private.res_event(_reservation, 'checked_out', 'extra', b.extra_id, coalesce(_note, ''), '{}');
  END IF;
END $$;
