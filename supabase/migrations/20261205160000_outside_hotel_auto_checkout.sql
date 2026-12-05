-- Outside hotels leave by themselves on their check-out day too (owner 2026-12-05: «يوم الخروج ييجي يتسجل خروج
-- أوتوماتيك من غير ما موظف يعمل خروج»). `ops_private.inhouse_close` (cron vx-inhouse-close, every hour) closed only
-- contracted hotels (`kind = 'hotel'`); an outside hotel (`kind = 'service'`, line `service_kind = 'hotel'`) stayed
-- «checked in» for ever, so «كشف الحجوزات» never counted it executed. Same rule for both now: checked in, no
-- check-out yet, check-out day (outside: `ops_private.svc_end_date(service_date, details)`) ≤ today (Cairo) →
-- `checked_out_at` = that day 12:00 Cairo + event 'checked_out' «تلقائي يوم المغادرة». Only `checked_out_at` is
-- written (no stage change, no money, no trigger on it).
CREATE OR REPLACE FUNCTION ops_private.inhouse_close()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE n integer := 0; x record;
BEGIN
  FOR x IN
    UPDATE public.hotel_bookings b
       SET checked_out_at = ((s.check_out + time '12:00') AT TIME ZONE 'Africa/Cairo')
      FROM public.reservation_stays s
     WHERE s.id = b.stay_id AND b.kind = 'hotel' AND b.stage = 'checked_in' AND b.checked_out_at IS NULL
       AND s.check_out <= ops_private.hb_today()
    RETURNING b.reservation_id, b.stay_id
  LOOP
    PERFORM ops_private.res_event(x.reservation_id, 'checked_out', 'stay', x.stay_id, 'تلقائي يوم المغادرة', '{"auto":true}');
    n := n + 1;
  END LOOP;
  FOR x IN
    UPDATE public.hotel_bookings b
       SET checked_out_at = ((ops_private.svc_end_date(e.service_date, e.details) + time '12:00') AT TIME ZONE 'Africa/Cairo')
      FROM public.reservation_extras e
     WHERE e.id = b.extra_id AND b.kind = 'service' AND e.service_kind = 'hotel'
       AND b.stage = 'checked_in' AND b.checked_out_at IS NULL
       AND ops_private.svc_end_date(e.service_date, e.details) <= ops_private.hb_today()
    RETURNING b.reservation_id, b.extra_id
  LOOP
    PERFORM ops_private.res_event(x.reservation_id, 'checked_out', 'extra', x.extra_id, 'تلقائي يوم المغادرة', '{"auto":true}');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;
