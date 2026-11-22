-- Gap 3 (owner test 2026-11-22): a broker / outside hotel is a `reservation_extras` row whose stay dates live only in
-- `details` (check_in, check_out, nights); `hb_detail` returned check_in = check_out = service_date and 0 nights, so the
-- rooming page showed the same day for entry and exit. Now the detail reads the dates from `details` for an outside
-- hotel. The original becomes `hb_detail_base` (rename, no DROP); `public.hotel_booking_detail` keeps calling `hb_detail`.
ALTER FUNCTION ops_private.hb_detail(uuid) RENAME TO hb_detail_base;

CREATE OR REPLACE FUNCTION ops_private.hb_detail(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d jsonb; x jsonb; ci date; co date;
BEGIN
  d := ops_private.hb_detail_base(_reservation);
  IF d->>'kind' = 'service' THEN
    SELECT e.details INTO x FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
     WHERE b.reservation_id = _reservation AND e.service_kind = 'hotel';
    IF x IS NOT NULL
       AND coalesce(x->>'check_in', '') ~ '^\d{4}-\d{2}-\d{2}$' AND coalesce(x->>'check_out', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN
      ci := (x->>'check_in')::date; co := (x->>'check_out')::date;
      IF co >= ci THEN
        d := d || jsonb_build_object('check_in', ci, 'check_out', co, 'nights', co - ci);
      END IF;
    END IF;
  END IF;
  RETURN d;
END $$;
