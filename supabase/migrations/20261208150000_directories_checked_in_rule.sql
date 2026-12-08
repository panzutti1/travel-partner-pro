-- «اكتملت / اتسكنت» on «كل العملاء / الموردين / العملاء والموردين» follows the supplier page's rule (owner 2026-12-08:
-- «الأرقام دي فيها حاجات غلط»): a booking counts as checked in when its stage is checked_in / completed OR a room was
-- marked «سكن» (`hotel_room_arrivals.status = 'in'`) — the directories looked at the stage only, so 9 bookings
-- checked in by room marks (sales 405,170 / cost 357,170) sat in «لسه». Read-only; guarded text replaces.
DO $mig$
DECLARE d text; n text;
  arr_x text := $a$CASE WHEN coalesce(hb.stage, x.status) IN ('hotel_confirmation', 'confirmed')
                   AND EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = x.id AND ra.status = 'in')
                  THEN 'checked_in' ELSE coalesce(hb.stage, x.status) END stage,$a$;
BEGIN
  d := pg_get_functiondef('ops_private.customer_directory()'::regprocedure);
  n := replace(d, $o$coalesce(hb.stage, x.status) stage,$o$, arr_x);
  IF n = d THEN RAISE EXCEPTION 'customer_directory: anchor not found'; END IF;
  EXECUTE n;

  d := pg_get_functiondef('ops_private.supplier_directory()'::regprocedure);
  n := replace(d, $o$           hb.stage
      FROM public.reservation_line_totals t$o$, $r$           CASE WHEN hb.stage IN ('hotel_confirmation', 'confirmed')
                 AND EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in')
                THEN 'checked_in' ELSE hb.stage END stage
      FROM public.reservation_line_totals t$r$);
  IF n = d THEN RAISE EXCEPTION 'supplier_directory lines: anchor not found'; END IF;
  d := n;
  n := replace(d, $o$SELECT u.supplier_id, u.currency, u.remaining, u.stage FROM ops_private.supplier_payables() u$o$,
    $r$SELECT u.supplier_id, u.currency, u.remaining,
           CASE WHEN u.stage IN ('hotel_confirmation', 'confirmed')
                 AND EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = u.reservation_id AND ra.status = 'in')
                THEN 'checked_in' ELSE u.stage END stage
      FROM ops_private.supplier_payables() u$r$);
  IF n = d THEN RAISE EXCEPTION 'supplier_directory pay: anchor not found'; END IF;
  EXECUTE n;
END $mig$;
