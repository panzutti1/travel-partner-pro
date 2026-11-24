-- Batch 3 (owner 2026-11-24): cross-currency coverage at check-in. The customer of R26-00771/72/73 (EGP) gets a
-- confirmed USD 100 balance inside the test (a test USD cashbox). Rollback-only: ends with 'R:ok'.
DO $$
DECLARE r771 uuid := '78e22eb1-19c1-4a89-abcf-db7ab2add350'; r772 uuid := '34d38366-9eee-4116-8208-e2f7d4fb53db';
  r773 uuid := '392daf3b-bf74-4f6d-92c6-e471d6f3edeb'; gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  cust uuid; box public.cash_accounts; d public.fin_documents; q jsonb; res jsonb; ok boolean; rate numeric; b numeric;
  usd_before numeric; netx numeric; nety numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE reservation_id IN (r771, r772, r773))
     OR EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id IN (r771, r772, r773) AND stage <> 'confirmed') THEN
    RAISE EXCEPTION 'R:ok (booking has moved on, nothing to test)';
  END IF;
  IF ops_private.fx_today_rate('USD') IS NULL THEN RAISE EXCEPTION 'R:ok (no USD rate today, nothing to test)'; END IF;
  SELECT customer_party_id INTO cust FROM public.reservations WHERE id = r771;

  -- a confirmed USD 100 balance for the customer, not tied to this booking
  INSERT INTO public.cash_accounts(code, name, kind, currency) VALUES ('TEST-USD-FX', 'خزنة اختبار دولار', 'cashbox', 'USD') RETURNING * INTO box;
  d := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', cust, NULL, box.id, NULL,
                              (SELECT id FROM public.payment_methods WHERE code = 'cash'), 'USD', 100, ops_private.hb_today(),
                              '', '', 'test', '', '[]', NULL);
  PERFORM fin_private.move(d.id, box, 1::smallint, 100, d.doc_date);
  usd_before := fin_private.confirmed_credit(cust, 'USD');
  IF usd_before < 100 THEN RAISE EXCEPTION 'USD balance %', usd_before; END IF;

  -- 1. automatic at check-in only takes money of THIS booking: this balance is not
  IF ops_private.fx_source_room(r773, 'USD', false) <> 0 THEN RAISE EXCEPTION 'auto must not take a balance of another booking'; END IF;
  IF ops_private.fx_source_room(r773, 'USD', true) < 100 THEN RAISE EXCEPTION 'explicit should see the balance'; END IF;
  IF jsonb_array_length(ops_private.fx_autocover(r773)->'converted') <> 0 THEN RAISE EXCEPTION 'auto converted a foreign balance'; END IF;

  -- 2. explicit «حوّلها للحجز ده»: USD 100 at today's rate onto 00773
  q := public.booking_fx_quote(r773, 'USD');
  rate := (q->>'rate')::numeric;
  IF rate IS NULL THEN RAISE EXCEPTION 'quote %', q; END IF;
  res := public.booking_fx_cover(r773, 'USD', NULL, 'test');
  b := round(100 * rate, 2);
  IF (res->>'from_amount')::numeric <> 100 OR (res->>'converted')::numeric <> b THEN RAISE EXCEPTION 'cover % (expected %)', res, b; END IF;
  IF fin_private.cust_paid(r773, 'EGP') <> b THEN RAISE EXCEPTION '00773 paid %', fin_private.cust_paid(r773, 'EGP'); END IF;
  IF fin_private.confirmed_credit(cust, 'USD') <> usd_before - 100 THEN
    RAISE EXCEPTION 'USD balance after % (before %)', fin_private.confirmed_credit(cust, 'USD'), usd_before;
  END IF;
  -- the internal accounts end at zero; the books take it
  SELECT fin_private.account_balance_all(id) INTO netx FROM public.cash_accounts WHERE code = 'NET-EGP';
  SELECT fin_private.account_balance_all(id) INTO nety FROM public.cash_accounts WHERE code = 'NET-USD';
  IF coalesce(nety, 0) <> 0 THEN RAISE EXCEPTION 'NET-USD left %', nety; END IF;
  PERFORM ops_private.ledger_sync();
  IF NOT EXISTS (SELECT 1 FROM public.ledger_entries e JOIN public.fin_documents fd ON fd.id = e.document_id
                  WHERE fd.ref = res->>'exchange') THEN
    RAISE EXCEPTION 'the exchange has no ledger entry';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reservation_events WHERE reservation_id = r773 AND event = 'fx_converted') THEN
    RAISE EXCEPTION 'conversion not on the booking log';
  END IF;

  -- 3. no rate for today = no conversion, with the reason
  UPDATE public.fx_rates SET rate_date = rate_date - 400 WHERE currency = 'USD' AND rate_date = ops_private.hb_today();
  ok := false;
  BEGIN PERFORM public.booking_fx_cover(r772, 'USD', NULL, 'test');
  EXCEPTION WHEN check_violation THEN ok := SQLERRM LIKE '%سعر صرف%'; END;
  IF NOT ok THEN RAISE EXCEPTION 'no rate for today must refuse with the reason'; END IF;

  -- 4. only with customer_credit.apply: an operations-only user is refused (simulated: no such grant for a nobody)
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', (current_setting('request.jwt.claims')::jsonb->>'sub'), true);
  ok := false;
  BEGIN PERFORM public.booking_fx_cover(r773, 'USD', 1, 'test');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'a user without customer_credit.apply must be refused'; END IF;

  RAISE EXCEPTION 'R:ok converted % EGP at %', b, rate;
END $$;
