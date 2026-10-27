-- Hotel bookings: the booking agent types the price agreed with the customer (total for the stay).
-- It may be above the list price, but never below the minimum sell total (sum of the rooms'
-- min_total, i.e. the minimum sell prices set by finance) nor below cost. The agreed total is spread
-- over the room lines in proportion to the list price, so later room changes keep the agreed per-room price.
-- New entry point public.hotel_booking_book (= create + agreed total); hotel_booking_create is revoked.

CREATE FUNCTION ops_private.hb_apply_total(_reservation uuid, _total numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; c public.reservation_stay_costs;
        list numeric; minv numeric; cost numeric; n int; rm public.reservation_stay_rooms; cnt int; i int := 0;
        acc numeric := 0; part numeric;
BEGIN
  IF _total IS NULL THEN RETURN; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  n := st.check_out - st.check_in;
  SELECT sum(sell_total), sum(coalesce(min_total, sell_total)), count(*),
         sum(coalesce((c.room_cost_totals->>room_type_code)::numeric, 0))
    INTO list, minv, cnt, cost
    FROM public.reservation_stay_rooms WHERE stay_id = st.id;
  IF _total <= 0 OR _total <> round(_total, 2) THEN
    RAISE EXCEPTION 'سعر البيع غير صالح' USING ERRCODE = '22023';
  END IF;
  IF _total = list THEN RETURN; END IF;
  IF _total < minv THEN
    RAISE EXCEPTION 'سعر البيع أقل من الحد الأدنى للبيع (% %)', minv, st.currency USING ERRCODE = '23514';
  END IF;
  IF _total < cost THEN
    RAISE EXCEPTION 'سعر البيع أقل من التكلفة' USING ERRCODE = '23514';
  END IF;
  FOR rm IN SELECT * FROM public.reservation_stay_rooms WHERE stay_id = st.id ORDER BY room_type_code FOR UPDATE LOOP
    i := i + 1;
    part := CASE WHEN i = cnt THEN _total - acc ELSE round(_total * rm.sell_total / list, 2) END;
    acc := acc + part;
    UPDATE public.reservation_stay_rooms SET sell_total = part, sell_unit = round(part / rm.qty / n, 2), nightly_sell = '[]'
     WHERE id = rm.id;
  END LOOP;
  UPDATE public.reservation_stays SET price_note = 'سعر البيع المتفق مع العميل' WHERE id = st.id;
  PERFORM ops_private.res_event(_reservation, 'sell_agreed', 'stay', st.id, '',
    jsonb_build_object('list_total', list, 'min_total', minv, 'agreed_total', _total));
END $$;

CREATE FUNCTION ops_private.hb_book(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
                                    _rooms jsonb, _customer uuid, _new_customer jsonb, _notes text, _sell_total numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE res jsonb;
BEGIN
  res := ops_private.hb_create(_hotel, _check_in, _check_out, _meal_plan, _currency, _rooms, _customer, _new_customer, _notes);
  PERFORM ops_private.hb_apply_total((res->>'id')::uuid, _sell_total);
  RETURN res;
END $$;

REVOKE ALL ON FUNCTION ops_private.hb_apply_total(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_apply_total(uuid, numeric) TO authenticated, service_role;
REVOKE ALL ON FUNCTION ops_private.hb_book(uuid, date, date, text, text, jsonb, uuid, jsonb, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_book(uuid, date, date, text, text, jsonb, uuid, jsonb, text, numeric) TO authenticated, service_role;

CREATE FUNCTION public.hotel_booking_book(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
  _rooms jsonb, _customer uuid DEFAULT NULL, _new_customer jsonb DEFAULT NULL, _notes text DEFAULT '', _sell_total numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.hb_book(_hotel, _check_in, _check_out, _meal_plan, _currency, _rooms, _customer, _new_customer, _notes, _sell_total) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_book(uuid, date, date, text, text, jsonb, uuid, jsonb, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_book(uuid, date, date, text, text, jsonb, uuid, jsonb, text, numeric) TO authenticated, service_role;

-- one way in: the old entry point (list price only) is no longer callable from the app
REVOKE EXECUTE ON FUNCTION public.hotel_booking_create(uuid, date, date, text, text, jsonb, uuid, jsonb, text) FROM authenticated;
