-- «العميل دفع عند المورد» at any time after the booking was sent (owner 2026-11-22): record what the customer
-- paid the hotel / supplier directly on any service, contracted or outside, without waiting for check-in.
-- Same posting as at check-in (ops_private.pay_hotel_part): up to the supplier's remaining cost = a direct
-- payment; above it = our money with him, taken off what we owe him on his other bookings, the rest stays
-- «رصيدنا عنده». Check-in no longer re-plans a collection that was already recorded.
CREATE OR REPLACE FUNCTION ops_private.supplier_collect_now(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text; pl public.reservation_payment_plans; amt numeric := round(coalesce(_amount, 0), 2);
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تسجيل التحصيل عند المورد لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL THEN RAISE EXCEPTION 'الحجز مش موجود' USING ERRCODE = '23503'; END IF;
  IF st NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN
    RAISE EXCEPTION 'سجّل اللي اتدفع عند المورد بعد ما الحجز يتبعت للمورد' USING ERRCODE = '23514';
  END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي العميل دفعه عند المورد' USING ERRCODE = '23514'; END IF;
  PERFORM ops_private.supplier_collect_set(_reservation, amt);
  PERFORM ops_private.pay_hotel_part(_reservation);
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  RETURN jsonb_build_object('recorded', pl.hotel_document_id IS NOT NULL, 'amount', amt);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_collect_now(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_collect_now(uuid, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_supplier_collected(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_collect_now(_reservation, _amount) $$;
REVOKE ALL ON FUNCTION public.booking_supplier_collected(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_supplier_collected(uuid, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION ops_private.hb_check_in_collect(_reservation uuid, _note text, _collected numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _collected IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.reservation_payment_plans WHERE reservation_id = _reservation AND hotel_document_id IS NOT NULL) THEN
    PERFORM ops_private.supplier_collect_set(_reservation, _collected);
  END IF;
  PERFORM ops_private.hb_check_in(_reservation, _note);
END $$;
