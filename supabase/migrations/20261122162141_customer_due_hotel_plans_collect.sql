-- Picking «عند المورد» as the way the customer pays the rest (booking page «ميعاد الدفع», `booking_set_customer_due`)
-- now plans it as a collection at the supplier, like at booking (owner 2026-11-22: «دفع عند المورد … مش ظاهر»;
-- R26-00755 had the way «عند المورد» but no planned part, so nothing showed on the statements, the supplier's profile
-- or «مستحقات الدفع»). Switching away from «عند المورد» clears a planned part that was not recorded yet.
ALTER FUNCTION ops_private.booking_set_customer_due(uuid, date, text) RENAME TO booking_set_customer_due_base;
REVOKE ALL ON FUNCTION ops_private.booking_set_customer_due_base(uuid, date, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.booking_set_customer_due(_reservation uuid, _date date, _way text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE before_ text; w text := coalesce(_way, ''); st text; pl public.reservation_payment_plans; owes numeric;
BEGIN
  SELECT coalesce(customer_pay_way, '') INTO before_ FROM public.reservations WHERE id = _reservation;
  PERFORM ops_private.booking_set_customer_due_base(_reservation, _date, _way);
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st = 'cancelled' THEN RETURN; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  IF pl.hotel_document_id IS NOT NULL THEN RETURN; END IF;   -- already recorded at the supplier
  IF w = 'hotel' THEN
    SELECT m.due - m.paid INTO owes FROM ops_private.hb_money(_reservation) m;
    IF owes > 0.005 THEN
      PERFORM ops_private.supplier_collect_set(_reservation, owes);
      -- the whole rest goes to the supplier: nothing is left to collect on arrival
      UPDATE public.reservation_payment_plans SET arrival_amount = 0 WHERE reservation_id = _reservation AND arrival_amount > 0;
    END IF;
  ELSIF before_ = 'hotel' AND coalesce(pl.hotel_amount, 0) > 0 THEN
    PERFORM ops_private.supplier_collect_set(_reservation, 0);
  END IF;
END $$;
REVOKE ALL ON FUNCTION ops_private.booking_set_customer_due(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_set_customer_due(uuid, date, text) TO authenticated;
