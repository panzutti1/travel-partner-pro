-- rollback-only: a customer withholds 3% from us (run after 20261201120000_customer_wht)
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        res uuid; k uuid := gen_random_uuid(); r jsonb; r2 jsonb; st0 record; st1 record; bal numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT b.reservation_id INTO res FROM public.hotel_bookings b JOIN public.reservations rr ON rr.id = b.reservation_id
    CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
   WHERE m.currency = 'EGP' AND m.due - m.paid > 500 AND b.stage <> 'cancelled' AND rr.status <> 'draft'
     AND rr.customer_party_id IS NOT NULL LIMIT 1;
  SELECT * INTO st0 FROM ops_private.cust_wht_state(res);
  r := public.booking_cust_wht_apply(k, res, 3, true);
  r2 := public.booking_cust_wht_apply(k, res, 3, true);
  IF NOT (r2->>'duplicate')::boolean THEN RAISE EXCEPTION 'replay not idempotent'; END IF;
  IF (r->>'amount')::numeric <> ops_private.wht_calc(st0.due, 3, true) THEN RAISE EXCEPTION 'amount'; END IF;
  SELECT * INTO st1 FROM ops_private.cust_wht_state(res);
  IF st1.paid - st0.paid <> (r->>'amount')::numeric THEN RAISE EXCEPTION 'not on booking'; END IF;
  BEGIN PERFORM public.booking_cust_wht_apply(gen_random_uuid(), res, 3, true); RAISE EXCEPTION 'withheld twice';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  SELECT fin_private.account_balance(a.id) INTO bal FROM public.cash_accounts a WHERE code = 'NET-WHT-EGP';
  IF bal <> 0 THEN RAISE EXCEPTION 'internal account not 0'; END IF;
  IF (public.customer_wht((SELECT customer_party_id FROM public.reservations WHERE id = res))->>'total')::numeric
     < (r->>'amount')::numeric THEN RAISE EXCEPTION 'tile'; END IF;
  RAISE NOTICE 'ok %', r;
END $t$;
ROLLBACK;
