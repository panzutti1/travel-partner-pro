-- «اخصم من رصيده» (owner 2026-11-22: «وضّحها وتعملي اختيار خصم من رصيده اللي عندنا ولا لأ»): spend a customer's
-- confirmed balance on his open bookings — the ones picked, or all — oldest service first, up to _amount. Same
-- rights as the per-booking `booking_use_balance` (booking team or finance). Nothing is spent unless asked.
-- (The event insert used wrong column names; fixed in 20261122013348_customer_balance_apply_event.)
CREATE OR REPLACE FUNCTION ops_private.customer_balance_apply(_party uuid, _currency text, _amount numeric, _reservations uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o record; left_ numeric; used numeric := 0; got numeric; items jsonb := '[]';
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'الخصم من الرصيد لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_amount, 0) <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.lock_party(_party, NULL);
  left_ := least(round(_amount, 2), fin_private.confirmed_credit(_party, _currency));
  IF left_ <= 0 THEN RAISE EXCEPTION 'مفيش رصيد متأكد للعميل بالعملة دي' USING ERRCODE = '23514'; END IF;
  FOR o IN SELECT * FROM ops_private.customer_open_dues(_party, _currency) d
            WHERE _reservations IS NULL OR cardinality(_reservations) = 0 OR d.reservation_id = ANY(_reservations) LOOP
    EXIT WHEN left_ <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, o.owed));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      items := items || jsonb_build_object('reservation_id', o.reservation_id, 'ref', o.ref, 'amount', got);
      INSERT INTO public.reservation_events (reservation_id, event_type, notes)
      VALUES (o.reservation_id, 'balance_used', 'اتخصم من رصيد العميل ' || to_char(got, 'FM999,999,990.00') || ' ' || _currency);
    END IF;
  END LOOP;
  IF used <= 0 THEN RAISE EXCEPTION 'مفيش حجوزات مفتوحة يتخصم عليها' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object('used', used, 'items', items);
END $$;
REVOKE ALL ON FUNCTION ops_private.customer_balance_apply(uuid, text, numeric, uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.customer_balance_apply(uuid, text, numeric, uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_balance_apply(_party uuid, _currency text, _amount numeric, _reservations uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.customer_balance_apply(_party, _currency, _amount, _reservations) $$;
REVOKE ALL ON FUNCTION public.customer_balance_apply(uuid, text, numeric, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_balance_apply(uuid, text, numeric, uuid[]) TO authenticated;
