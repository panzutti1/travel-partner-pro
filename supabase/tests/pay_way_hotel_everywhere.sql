-- «عند المورد» from any path plans the supplier collection (migration 20261211045909_pay_way_hotel_everywhere).
-- Rollback-only: ends with RAISE 'R:…' so nothing is kept. Run as one statement batch.
BEGIN;
SET CONSTRAINTS ALL IMMEDIATE;  -- the sync runs at commit; make it run now inside the test
DO $t$
DECLARE r uuid; mon record; left_ numeric; ok text := ''; plain uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
  -- a live booking the customer still owes on, not «عند المورد», nothing recorded at the supplier
  SELECT x.id INTO r FROM public.reservations x JOIN public.hotel_bookings hb ON hb.reservation_id = x.id
    LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x.id
   WHERE hb.stage NOT IN ('cancelled') AND coalesce(x.customer_pay_way, '') <> 'hotel' AND p.hotel_document_id IS NULL
     AND coalesce(p.hotel_amount, 0) = 0 AND ops_private.sup_collect_recorded(x.id) = 0
     AND fin_private.cust_due(x.id, (ops_private.hb_money(x.id)).currency)
       - fin_private.cust_paid(x.id, (ops_private.hb_money(x.id)).currency) > 0
   LIMIT 1;
  IF r IS NULL THEN RAISE EXCEPTION 'R:skip — no booking to test on'; END IF;
  SELECT * INTO mon FROM ops_private.hb_money(r);
  left_ := fin_private.cust_due(r, mon.currency) - fin_private.cust_paid(r, mon.currency);

  -- 1) a plain write (like create-booking) sets «عند المورد» → the whole rest is planned at the supplier
  UPDATE public.reservations SET customer_pay_way = 'hotel' WHERE id = r;
  IF ops_private.sup_collect_planned(r) <> left_ THEN RAISE EXCEPTION 'F1 % <> %', ops_private.sup_collect_planned(r), left_; END IF;
  ok := ok || ' 1';
  -- 2) moving away clears it
  UPDATE public.reservations SET customer_pay_way = 'transfer' WHERE id = r;
  IF ops_private.sup_collect_planned(r) <> 0 THEN RAISE EXCEPTION 'F2'; END IF;
  ok := ok || ' 2';
  -- 3) a later change on the service (e.g. a held price released) re-plans
  UPDATE public.reservations SET customer_pay_way = 'hotel' WHERE id = r;
  UPDATE public.reservation_payment_plans SET hotel_amount = 0 WHERE reservation_id = r;
  UPDATE public.hotel_bookings SET stage = stage WHERE reservation_id = r;
  IF ops_private.sup_collect_planned(r) <> left_ THEN RAISE EXCEPTION 'F3'; END IF;
  ok := ok || ' 3';
  -- 4) a user without booking/receipt rights still gets it through the server sync, but cannot call it directly
  SELECT pr.id INTO plain FROM public.profiles pr LIMIT 0;
  FOR plain IN SELECT pr.id FROM public.profiles pr LOOP
    PERFORM set_config('request.jwt.claims', json_build_object('sub', plain, 'role', 'authenticated')::text, true);
    PERFORM set_config('request.jwt.claim.sub', plain::text, true);
    EXIT WHEN NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create'));
  END LOOP;
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    UPDATE public.reservations SET customer_pay_way = 'transfer' WHERE id = r;
    IF ops_private.sup_collect_planned(r) <> 0 THEN RAISE EXCEPTION 'F4 sync'; END IF;
    BEGIN
      PERFORM set_config('vx.collect_sync', 'on', true);
      PERFORM ops_private.supplier_collect_set(r, 1);
      RAISE EXCEPTION 'F4 direct call allowed';
    EXCEPTION WHEN insufficient_privilege THEN NULL;
    END;
    ok := ok || ' 4';
  END IF;
  RAISE EXCEPTION 'R:%', ok;
END $t$;
ROLLBACK;
