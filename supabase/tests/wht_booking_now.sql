-- rollback-only: «طبّق الخصم 3%» on a booking now (run after 20261201110000_wht_booking_now)
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
        res uuid := 'd72e373a-02e1-46f2-aae8-a33d2f76bc08';
        sup uuid; k uuid := gen_random_uuid(); r jsonb; r2 jsonb; paid0 numeric; b jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  sup := ops_private.pay_supplier(res);
  paid0 := fin_private.sup_paid(res, sup, 'EGP');
  r := public.booking_wht_apply(k, res);
  r2 := public.booking_wht_apply(k, res);
  IF NOT (r2->>'duplicate')::boolean THEN RAISE EXCEPTION 'replay not idempotent'; END IF;
  IF fin_private.sup_paid(res, sup, 'EGP') - paid0 <> (r->>'amount')::numeric THEN RAISE EXCEPTION 'tax not on booking'; END IF;
  IF (r->>'net')::numeric + (r->>'amount')::numeric <> (r->>'gross')::numeric THEN RAISE EXCEPTION 'net'; END IF;
  BEGIN PERFORM public.booking_wht_apply(gen_random_uuid(), res); RAISE EXCEPTION 'withheld twice';
  EXCEPTION WHEN sqlstate '23514' THEN NULL; END;
  b := public.booking_wht(res);
  IF (b->>'can_now')::boolean IS NOT TRUE THEN RAISE EXCEPTION 'can_now'; END IF;
  IF ((public.supplier_wht(sup))->'remit'->>'total') IS NULL THEN RAISE EXCEPTION 'remit missing'; END IF;
  RAISE NOTICE 'ok %', r;
END $t$;
ROLLBACK;
