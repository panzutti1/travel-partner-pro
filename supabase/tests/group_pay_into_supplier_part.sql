-- Rollback-only, on the live bookings of 2026-12-18 (pick other ones if these moved on). Run AFTER the text of
-- migration 20261218155443_group_pay_into_supplier_part in the same transaction. Nothing is committed: the last
-- statement raises with the results, and the sequences are put back before it (setval is not transactional).
--   A «الدفع» = what is left on a booking whose rest is planned at the hotel          (R26-00024: 12,850 at the hotel)
--   B «الدفع» = our share + 2,000 → 2,000 come off the hotel part, nothing extra    (R26-00024)
--   C «الدفع» = everything left + 500 → only 500 extra (the customer's balance)      (R26-00024)
--   D «الدفع» below our share → the hotel part is untouched                          (R26-00024)
--   E group of two periods, all planned at the hotel, pay 5,000 → earliest period first (R26-00097)
-- Each case runs in its own sub-block that is undone before the next one.
CREATE TEMP TABLE seq_snap AS SELECT schemaname, sequencename, last_value FROM pg_sequences;
CREATE TEMP TABLE r (k text, ok boolean, info text);
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.hotel(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT hotel_amount FROM reservation_payment_plans WHERE reservation_id = _r), 0) $f$;
CREATE FUNCTION pg_temp.rid(_ref text) RETURNS uuid LANGUAGE sql AS $f$ SELECT id FROM reservations WHERE ref = _ref $f$;
CREATE FUNCTION pg_temp.who(_u uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', _u::text, true), set_config('request.jwt.claims',
         json_build_object('sub', _u, 'role', 'authenticated')::text, true) $f$;
CREATE FUNCTION pg_temp.pay(_r uuid, _amt numeric) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT public.booking_group_pay(gen_random_uuid(), _r, jsonb_build_object('payments', jsonb_build_array(
           jsonb_build_object('amount', _amt, 'account_id', '3d5e1377-d886-4879-841c-d3aba4ab4177',
                              'method_id', '75c7872c-d6f5-44b2-8479-ceefe789d1f3', 'receiver', 'اختبار')))) $f$;

DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; emp uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57';
  x uuid; y uuid; l0 numeric; h0 numeric; h1 numeric; ours numeric; res jsonb; ex numeric; sp numeric;
  k text; ok boolean; info text; e text;
BEGIN
  x := pg_temp.rid('R26-00024');
  l0 := pg_temp.left_(x); h0 := pg_temp.hotel(x); ours := l0 - ops_private.sup_collect_planned(x);

  -- A
  BEGIN
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, l0);
    ex := (res->'receipts'->0->>'extra')::numeric; sp := (res->'receipts'->0->>'supplier_part')::numeric;
    k := 'A الباقي كله لينا'; ok := pg_temp.left_(x) = 0 AND ex = 0 AND sp = h0 AND pg_temp.hotel(x) = 0
        AND ops_private.sup_collect_planned(x) = 0;
    info := format('باقي %s → %s · زيادة %s · من جزء المورد %s · عند المورد %s → %s', l0, pg_temp.left_(x), ex, sp, h0, pg_temp.hotel(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    IF e <> 'undo' THEN k := 'A'; ok := false; info := e; END IF;
  END;
  INSERT INTO r VALUES (k, ok, info);

  -- B
  BEGIN
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, ours + 2000);
    ex := (res->'receipts'->0->>'extra')::numeric; sp := (res->'receipts'->0->>'supplier_part')::numeric;
    k := 'B حصتنا + 2,000'; ok := pg_temp.left_(x) = l0 - ours - 2000 AND ex = 0 AND sp = 2000 AND pg_temp.hotel(x) = h0 - 2000;
    info := format('حصتنا %s · زيادة %s · من جزء المورد %s · عند المورد %s → %s', ours, ex, sp, h0, pg_temp.hotel(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    IF e <> 'undo' THEN k := 'B'; ok := false; info := e; END IF;
  END;
  INSERT INTO r VALUES (k, ok, info);

  -- C
  BEGIN
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, l0 + 500);
    ex := (res->'receipts'->0->>'extra')::numeric; sp := (res->'receipts'->0->>'supplier_part')::numeric;
    k := 'C الباقي كله + 500'; ok := pg_temp.left_(x) = 0 AND ex = 500 AND sp = h0 AND pg_temp.hotel(x) = 0
        AND (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->'receipts'->0->>'id')::uuid) = l0;
    info := format('زيادة %s (رصيد) · من جزء المورد %s · عند المورد %s → %s', ex, sp, h0, pg_temp.hotel(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    IF e <> 'undo' THEN k := 'C'; ok := false; info := e; END IF;
  END;
  INSERT INTO r VALUES (k, ok, info);

  -- D
  BEGIN
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, 1000);
    ex := (res->'receipts'->0->>'extra')::numeric; sp := (res->'receipts'->0->>'supplier_part')::numeric;
    k := 'D أقل من حصتنا (1,000)'; ok := pg_temp.left_(x) = l0 - 1000 AND ex = 0 AND sp = 0 AND pg_temp.hotel(x) = h0;
    info := format('زيادة %s · من جزء المورد %s · عند المورد %s → %s', ex, sp, h0, pg_temp.hotel(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    IF e <> 'undo' THEN k := 'D'; ok := false; info := e; END IF;
  END;
  INSERT INTO r VALUES (k, ok, info);

  -- E
  BEGIN
    x := pg_temp.rid('R26-00097-1'); y := pg_temp.rid('R26-00097-2');
    h0 := pg_temp.hotel(x); h1 := pg_temp.hotel(y); l0 := pg_temp.left_(x) + pg_temp.left_(y);
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, 5000);
    ex := (res->'receipts'->0->>'extra')::numeric; sp := (res->'receipts'->0->>'supplier_part')::numeric;
    k := 'E فترتين كلهم عند الفندق، دفع 5,000';
    ok := ex = 0 AND sp = 5000 AND pg_temp.left_(x) + pg_temp.left_(y) = l0 - 5000
      AND pg_temp.hotel(x) + pg_temp.hotel(y) = h0 + h1 - 5000
      AND (SELECT extra_planned FROM reservation_payment_plans WHERE reservation_id = y) = 2520;
    info := format('باقي %s → %s · زيادة %s · عند الفندق %s + %s → %s + %s', l0, pg_temp.left_(x) + pg_temp.left_(y), ex,
                   h0, h1, pg_temp.hotel(x), pg_temp.hotel(y));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    IF e <> 'undo' THEN k := 'E'; ok := false; info := e; END IF;
  END;
  INSERT INTO r VALUES (k, ok, info);
  PERFORM pg_temp.who(gm);
END $$;

-- give every number back, then undo everything by raising with the results
DO $$ DECLARE q record; out_ text; BEGIN
  FOR q IN SELECT s.schemaname, s.sequencename, s.last_value AS was, p.last_value AS now
             FROM seq_snap s JOIN pg_sequences p USING (schemaname, sequencename)
            WHERE p.last_value IS DISTINCT FROM s.last_value LOOP
    IF q.was IS NULL THEN PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), 1, false);
    ELSE PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), q.was, true); END IF;
  END LOOP;
  SELECT string_agg(CASE WHEN ok THEN '✓ ' ELSE '✗ ' END || k || ' — ' || info, E'\n' ORDER BY k) INTO out_ FROM r;
  RAISE EXCEPTION 'R:%', E'\n' || out_;
END $$;
