-- The booking file lists the other bookings made with it in «حجز جديد» (same booking_groups row),
-- so the quote and the invoice can cover the whole booking.
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$    'payment_plan', ops_private.pay_plan_json(r.id),$a$,
                     $a$    'payment_plan', ops_private.pay_plan_json(r.id),
    'group', (SELECT CASE WHEN count(*) > 1 THEN jsonb_build_object('id', r.group_id,
                'members', jsonb_agg(jsonb_build_object('reservation_id', x.id, 'ref', x.ref, 'kind', hb.kind) ORDER BY x.created_at, x.ref)) END
              FROM public.reservations x JOIN public.hotel_bookings hb ON hb.reservation_id = x.id
              WHERE r.group_id IS NOT NULL AND x.group_id = r.group_id AND hb.stage <> 'cancelled'),$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail patch failed'; END IF;
  EXECUTE nw;
END $patch$;
