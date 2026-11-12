-- «إنشاء حجز»: when the rest is paid «في الفندق», the page spreads it by the hotel's max % only (sales
-- never see the cost). The part paid at the hotel can't exceed what the hotel is owed (pay_plan_set
-- refuses that), so ub_pay caps it at the supplier's due; what is over stays owed to us (the customer's
-- payment date covers it). Booking-file plans (booking_payment_plan_set) keep the strict check.
CREATE OR REPLACE FUNCTION ops_private.ub_hotel_cap(_reservation uuid, _hotel numeric)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d numeric;
BEGIN
  IF _hotel IS NULL OR _hotel <= 0 THEN RETURN _hotel; END IF;
  d := fin_private.sup_due(_reservation, ops_private.pay_supplier(_reservation),
                           (ops_private.hb_money(_reservation)).currency);
  RETURN least(_hotel, greatest(coalesce(d, 0), 0));
END $$;
REVOKE ALL ON FUNCTION ops_private.ub_hotel_cap(uuid, numeric) FROM PUBLIC, anon, authenticated;
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_pay'::regproc);
  out := replace(src,
    $o$nullif(_lines->(i - 1)->'payment'->>'hotel', '')::numeric);$o$,
    $n$ops_private.ub_hotel_cap(_rids[i], nullif(_lines->(i - 1)->'payment'->>'hotel', '')::numeric));$n$);
  IF out = src THEN RAISE EXCEPTION 'ub_pay: pattern not found'; END IF;
  EXECUTE out;
END $mig$;
