-- Editing a booked hotel showed its extras without their cost and without the hotel's discount (owner 2026-11-19:
-- «بيحذف الإضافات والخصم»). The booking file now returns the cost side too, to whoever books / edits hotels or
-- sees supplier costs (the booking team typed those figures themselves). Customer documents never read this key.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_detail'::regproc); n text;
  a text := $x$    'addons', CASE WHEN s.id IS NULL THEN e.details->'addons' ELSE nullif(s.addons, '{}'::jsonb) END,$x$;
BEGIN
  IF (length(s) - length(replace(s, a, ''))) / length(a) <> 1 THEN RAISE EXCEPTION 'hb_detail anchor'; END IF;
  n := replace(s, a, a || $x$
    'addons_cost', CASE WHEN public.access_can('hotel_bookings.manage') OR public.access_can('supplier_costs.view') THEN
                     CASE WHEN s.id IS NULL THEN e.details->'addons_cost'
                          ELSE (SELECT nullif(c.addons, '{}'::jsonb) FROM public.reservation_stay_costs c WHERE c.stay_id = s.id) END
                   END,$x$);
  EXECUTE n;
END $do$;
