-- A paid booking whose price or rooms go DOWN releases the extra money to the customer's balance
-- (and what we paid the supplier above the new cost back to «رصيدنا عنده»), like «تعديل الفندق» already did.
-- Before: «تعديل الغرف» (hotel_booking_set_rooms) and the old «تعديل السعر» (reservation_amend_sell) left it
-- stuck on the booking as «overpaid»: not in his balance, not on his page, not refundable until check-in.
DO $$
DECLARE src text := pg_get_functiondef('ops_private.hb_set_rooms(uuid,jsonb,text)'::regprocedure);
        a text := $a$  RETURN jsonb_build_object('changed', changed, 'due', (ops_private.hb_money(_reservation)).due);
END$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'hb_set_rooms anchor'; END IF;
  src := replace(src, a, $b$  IF changed THEN PERFORM ops_private.hb_release_over(_reservation, coalesce(nullif(btrim(_reason), ''), 'تعديل الغرف')); END IF;
  RETURN jsonb_build_object('changed', changed, 'due', (ops_private.hb_money(_reservation)).due);
END$b$);
  EXECUTE src;
END $$;

DO $$
DECLARE src text := pg_get_functiondef('ops_private.reservation_amend_sell(text,uuid,jsonb,text)'::regprocedure);
        a text := $a$  PERFORM ops_private.res_event(rid, 'sell_amended', _kind, _line, _reason, jsonb_build_object('before', before, 'after', after));$a$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'reservation_amend_sell anchor'; END IF;
  src := replace(src, a, a || $b$
  IF EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = rid) THEN
    PERFORM ops_private.hb_release_over(rid, _reason);
  END IF;$b$);
  EXECUTE src;
END $$;
