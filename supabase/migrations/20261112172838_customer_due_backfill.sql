-- Owner's decision 2026-11-12: live bookings still owing money get a customer payment date —
-- the day before arrival (never before today); arrival already passed → the arrival day itself (shows late).
-- Way left '' (unknown). Fully paid / cancelled / already dated bookings are untouched. (50 bookings dated.)
DO $$
DECLARE x record; d date; t date := ops_private.hb_today(); n int := 0;
BEGIN
  FOR x IN
    SELECT h.reservation_id AS id, coalesce(s.check_in, e.service_date) AS start_d
    FROM public.hotel_bookings h
    JOIN public.reservations r ON r.id = h.reservation_id
    LEFT JOIN public.reservation_stays s ON s.id = h.stay_id
    LEFT JOIN public.reservation_extras e ON e.id = h.extra_id
    CROSS JOIN LATERAL ops_private.hb_money(h.reservation_id) m
    WHERE h.stage NOT IN ('cancelled') AND r.customer_due_date IS NULL AND m.due - m.paid > 0
  LOOP
    CONTINUE WHEN x.start_d IS NULL;
    d := CASE WHEN x.start_d >= t THEN greatest(x.start_d - 1, t) ELSE x.start_d END;
    UPDATE public.reservations SET customer_due_date = d WHERE id = x.id;
    PERFORM ops_private.res_event(x.id, 'customer_due_set', NULL, NULL, 'تاريخ دفع مبدئي للحجوزات القديمة',
      jsonb_build_object('date', d, 'way', ''));
    n := n + 1;
  END LOOP;
  RAISE NOTICE 'dated % bookings', n;
END $$;
