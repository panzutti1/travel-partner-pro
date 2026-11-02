-- «شيت الحجوزات»: the board's text search also finds the supplier's confirmation number and the
-- employee who made the booking.
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.booking_board(text,text)'::regprocedure);
  nw := replace(src, $a$     OR lower(coalesce(x.sub, '')) LIKE '%' || nq || '%'$a$,
                     $a$     OR lower(coalesce(x.sub, '')) LIKE '%' || nq || '%'
     OR lower(coalesce(x.conf, '')) LIKE '%' || nq || '%'
     OR lower(coalesce(pr.full_name, '')) LIKE '%' || nq || '%'$a$);
  IF nw = src THEN RAISE EXCEPTION 'booking_board patch failed'; END IF;
  EXECUTE nw;
END $patch$;
