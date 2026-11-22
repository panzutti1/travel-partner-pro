-- customer_balance_apply: spend the confirmed balance on open bookings (picked or all, oldest service first, up to
-- _amount) and log `balance_used` on each booking with the real reservation_events columns.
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
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'خصم من رصيد العميل',
              jsonb_build_object('amount', got, 'currency', _currency), auth.uid());
    END IF;
  END LOOP;
  IF used <= 0 THEN RAISE EXCEPTION 'مفيش حجوزات مفتوحة يتخصم عليها' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object('used', used, 'items', items);
END $$;
