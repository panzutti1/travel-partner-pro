-- Owner 2026-11-22: no check-in («التسكين / التنفيذ») until the customer has paid, except (1) credit customers and
-- (2) the part he pays the supplier directly (recorded with the check-in itself). What is left for us =
-- due − paid − planned collection at the supplier. `hb_check_in` becomes a wrapper (original renamed `hb_check_in_base`,
-- no DROP); `hb_check_in_collect` still records the supplier's collection first, so that part is covered.
ALTER FUNCTION ops_private.hb_check_in(uuid, text) RENAME TO hb_check_in_base;

CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; p public.parties; b public.hotel_bookings; mon record; left_amt numeric;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO p FROM public.parties WHERE id = r.customer_party_id;
  IF coalesce(p.payment_mode, '') <> 'credit' THEN
    SELECT * INTO mon FROM ops_private.hb_money(_reservation);
    left_amt := round(mon.due - mon.paid - ops_private.sup_collect_planned(_reservation), 2);
    IF left_amt > 0.005 THEN
      RAISE EXCEPTION '%', format('العميل لسه عليه %s %s — سجّل الدفع قبل %s (أو سجّل اللي بيدفعه عند المورد)',
        left_amt, mon.currency, CASE WHEN b.kind = 'service' THEN 'التنفيذ' ELSE 'التسكين' END)
        USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM ops_private.hb_check_in_base(_reservation, _note);
END $$;
