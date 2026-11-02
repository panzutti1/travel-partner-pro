-- «الدفع بعدين»: a booking is made as a provisional booking without any payment details; the
-- payment plan (part on arrival in our cashbox / part at the hotel) and the customer's balance
-- are set later from the booking file, while the booking has not been sent yet.

-- the plan of a booking can be set again (upsert) — still checked against the hotel's/supplier's terms
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.pay_plan_set(uuid,numeric,numeric)'::regprocedure);
  nw := replace(src, $a$CASE WHEN arr > 0 OR t.arrival_account_id IS NOT NULL THEN t.arrival_account_id END, htl);$a$,
                     $a$CASE WHEN arr > 0 OR t.arrival_account_id IS NOT NULL THEN t.arrival_account_id END, htl)
  ON CONFLICT (reservation_id) DO UPDATE SET currency = EXCLUDED.currency, total = EXCLUDED.total,
    prepay_pct = EXCLUDED.prepay_pct, prepay_min = EXCLUDED.prepay_min, arrival_amount = EXCLUDED.arrival_amount,
    arrival_account_id = EXCLUDED.arrival_account_id, hotel_amount = EXCLUDED.hotel_amount;$a$);
  IF nw = src THEN RAISE EXCEPTION 'pay_plan_set patch failed'; END IF;
  EXECUTE nw;
END $patch$;

/** Can the plan still change? Only before sending, and before anything was collected under it. */
CREATE OR REPLACE FUNCTION ops_private.pay_plan_editable(_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.hotel_bookings b WHERE b.reservation_id = _reservation AND b.stage = 'awaiting')
     AND NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id = _reservation AND p.hotel_document_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                      WHERE t.reservation_id = _reservation AND t.kind = 'cashbox' AND t.status <> 'rejected' AND d.status = 'posted')
$$;

-- the plan in the booking file also carries the terms (what may change) and whether it may change
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.pay_plan_json(uuid)'::regprocedure);
  nw := replace(src, $a$    'hotel_amount', pl.hotel_amount,$a$,
                     $a$    'hotel_amount', pl.hotel_amount,
    'terms', ops_private.pay_terms_json(ops_private.pay_terms_for(_reservation)),
    'editable', public.access_can('hotel_bookings.manage') AND ops_private.pay_plan_editable(_reservation),$a$);
  IF nw = src THEN RAISE EXCEPTION 'pay_plan_json patch failed'; END IF;
  EXECUTE nw;
END $patch$;

/** «طريقة الدفع» from the booking file: how much is left for arrival and how much is paid at the hotel. */
CREATE OR REPLACE FUNCTION ops_private.pay_plan_change(_reservation uuid, _arrival numeric, _hotel numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; mon record; arr numeric := round(coalesce(_arrival, 0), 2); htl numeric := round(coalesce(_hotel, 0), 2);
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM 1 FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF NOT ops_private.pay_plan_editable(_reservation) THEN
    RAISE EXCEPTION 'طريقة الدفع بتتغير قبل ما الحجز يتبعت وقبل أي تحصيل عند الوصول' USING ERRCODE = '23514';
  END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  IF arr + htl > round(mon.due - mon.paid, 2) THEN
    RAISE EXCEPTION 'عند الوصول + في الفندق أكبر من المتبقي على العميل (% %)', round(mon.due - mon.paid, 2), mon.currency
      USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.pay_plan_set(_reservation, arr, htl);
  RETURN ops_private.pay_plan_json(_reservation);
END $$;

/** «خصم من رصيد العميل» from the booking file. */
CREATE OR REPLACE FUNCTION ops_private.booking_use_balance(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; st text; used numeric;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'الخصم من الرصيد لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغي' USING ERRCODE = '23514'; END IF;
  IF coalesce(_amount, 0) <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  used := ops_private.pay_use_balance(_reservation, round(_amount, 2));
  IF used <= 0 THEN RAISE EXCEPTION 'مفيش رصيد متأكد للعميل يتخصم منه' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object('used', used);
END $$;

CREATE OR REPLACE FUNCTION public.booking_payment_plan_set(_reservation uuid, _arrival numeric, _hotel numeric) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.pay_plan_change(_reservation, _arrival, _hotel) $$;
CREATE OR REPLACE FUNCTION public.booking_use_balance(_reservation uuid, _amount numeric) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.booking_use_balance(_reservation, _amount) $$;

REVOKE ALL ON FUNCTION ops_private.pay_plan_editable(uuid), ops_private.pay_plan_change(uuid, numeric, numeric),
  ops_private.booking_use_balance(uuid, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.pay_plan_editable(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION ops_private.pay_plan_change(uuid, numeric, numeric), ops_private.booking_use_balance(uuid, numeric) TO authenticated;
REVOKE ALL ON FUNCTION public.booking_payment_plan_set(uuid, numeric, numeric), public.booking_use_balance(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_payment_plan_set(uuid, numeric, numeric), public.booking_use_balance(uuid, numeric) TO authenticated;
