-- Rollback-only: cancelling with a customer fee / lowering the price on a booking paid in two payments
-- (R26-00008 shape: 18,500 + 16,000 = 34,500 paid). Run after 20261205120000_cancel_fee_several_payments.
DO $t$
DECLARE res jsonb; r uuid; kept numeric; n int;
BEGIN
  SELECT a.reservation_id INTO r FROM public.fin_allocations a
   JOIN public.hotel_bookings hb ON hb.reservation_id = a.reservation_id
   WHERE a.status = 'active' AND a.side = 'customer' AND hb.stage IN ('awaiting', 'hotel_confirmation', 'confirmed')
   GROUP BY a.reservation_id HAVING count(*) >= 2 AND min(a.amount) > 600 LIMIT 1;
  IF r IS NULL THEN RAISE NOTICE 'no booking paid in two payments — skipped'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
  res := ops_private.hb_cancel_settle(r, 'اختبار', 500, 0);
  SELECT coalesce(sum(amount), 0), count(*) INTO kept, n FROM public.fin_allocations
   WHERE reservation_id = r AND status = 'active' AND side = 'customer';
  IF kept <> 500 OR n <> 1 THEN RAISE EXCEPTION 'fee kept % on % lines, expected 500 on 1', kept, n; END IF;
  RAISE EXCEPTION 'OK — rolled back';
END $t$;
