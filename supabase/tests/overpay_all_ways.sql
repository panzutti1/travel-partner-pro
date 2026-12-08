-- Rollback-only, on the live bookings of 2026-12-08 (pick other ones if these moved on): paying MORE than what is
-- left, every way money comes in (owner 2026-12-08: «ممكن في أي حالة … يدفع زيادة … بتروح رصيد فعلًا»).
-- The sequences are put back as they were before ROLLBACK (setval is not transactional), so no number is used up.
--   A «سجّل دفعة» on the whole booking, cash, 500 above          (R26-00009)
--   B one booking's payment, cash, 500 above                      (R26-00026)
--   C bank transfer, 500 above (counts once finance confirms it)  (R26-00020)
--   D arrival collection in our cashbox, 500 above                (R26-00004)
--   E collected at the supplier, 500 above what is left           (R26-00024)
--   F already fully paid, 300 more at the supplier                (R26-00019)
--   G «دفع كام هناك» at the room marks, 2,000 above               (R26-00024, alone — E already used it)
-- Every case: what is left on the booking goes to 0, the customer's balance goes down by EVERYTHING he paid
-- (minus = credit), the cash / bank account moves by what was paid, NET-EGP stays 0; at the supplier the supplier
-- owes the extra to us.
BEGIN;
CREATE TEMP TABLE seq_snap AS SELECT schemaname, sequencename, last_value FROM pg_sequences;
CREATE TEMP TABLE r (k text, ok boolean, info text);
CREATE FUNCTION pg_temp.bal(_party uuid, _side text) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->_side) j WHERE j->>'currency' = 'EGP'), 0) $f$;
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;
CREATE FUNCTION pg_temp.rid(_ref text) RETURNS uuid LANGUAGE sql AS $f$ SELECT id FROM reservations WHERE ref = _ref $f$;
CREATE FUNCTION pg_temp.who(_u uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', _u::text, true), set_config('request.jwt.claims',
         json_build_object('sub', _u, 'role', 'authenticated')::text, true) $f$;

DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; emp uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57';
  cash uuid := '3d5e1377-d886-4879-841c-d3aba4ab4177'; bank uuid := 'fb1934a4-eedd-4b9c-8a2e-0b643bbf64d0';
  net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  mcash uuid := '75c7872c-d6f5-44b2-8479-ceefe789d1f3'; mbank uuid := '00c1869c-4fcb-463e-9c97-1395bd3649e8';
  x uuid; c uuid; s uuid; b0 numeric; b1 numeric; s0 numeric; s1 numeric; l0 numeric; a0 numeric; n0 numeric; res jsonb; e text;
BEGIN
  PERFORM pg_temp.who(gm);
  n0 := pg_temp.acc(net);

  -- A
  BEGIN
    x := pg_temp.rid('R26-00009'); c := (SELECT customer_party_id FROM reservations WHERE id = x);
    b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(x); a0 := pg_temp.acc(cash);
    PERFORM pg_temp.who(emp);
    res := public.booking_group_pay(gen_random_uuid(), x, jsonb_build_object('payments', jsonb_build_array(
             jsonb_build_object('amount', l0 + 500, 'account_id', cash, 'method_id', mcash, 'receiver', 'اختبار'))));
    PERFORM pg_temp.who(gm);
    b1 := pg_temp.bal(c, 'customer');
    INSERT INTO r VALUES ('A «سجّل دفعة» كاش +500',
      pg_temp.left_(x) = 0 AND b1 - b0 = -(l0 + 500) AND pg_temp.acc(cash) - a0 = l0 + 500,
      format('باقي %s → %s · دفع %s · رصيده %s → %s · الخزنة +%s', l0, pg_temp.left_(x), l0 + 500, b0, b1, pg_temp.acc(cash) - a0));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('A', false, e); PERFORM pg_temp.who(gm); END;

  -- B
  BEGIN
    x := pg_temp.rid('R26-00026'); c := (SELECT customer_party_id FROM reservations WHERE id = x);
    b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(x); a0 := pg_temp.acc(cash);
    PERFORM pg_temp.who(emp);
    res := public.hotel_booking_record_payment(gen_random_uuid(), x, l0 + 500, cash, mcash, '', 'اختبار', NULL, 'اختبار');
    PERFORM pg_temp.who(gm);
    b1 := pg_temp.bal(c, 'customer');
    INSERT INTO r VALUES ('B دفعة حجز واحد كاش +500',
      pg_temp.left_(x) = 0 AND b1 - b0 = -(l0 + 500) AND pg_temp.acc(cash) - a0 = l0 + 500
        AND (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->>'id')::uuid) = l0,
      format('باقي %s → %s · دفع %s · رصيده %s → %s · اتخصص على الحجز %s', l0, pg_temp.left_(x), l0 + 500, b0, b1,
             (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->>'id')::uuid)));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('B', false, e); PERFORM pg_temp.who(gm); END;

  -- C
  BEGIN
    x := pg_temp.rid('R26-00020'); c := (SELECT customer_party_id FROM reservations WHERE id = x);
    b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(emp);
    res := public.hotel_booking_record_payment(gen_random_uuid(), x, l0 + 500, bank, mbank, 'TEST-OVERPAY', '', NULL, 'اختبار');
    PERFORM pg_temp.who(gm);
    b1 := pg_temp.bal(c, 'customer');
    -- finance confirms it → it counts
    PERFORM public.transfer_verify((res->>'id')::uuid, true, 'اختبار');
    INSERT INTO r VALUES ('C تحويل بنكي +500',
      pg_temp.left_(x) = 0 AND pg_temp.bal(c, 'customer') - b0 = -(l0 + 500)
        AND (SELECT sum(amount) FROM fin_allocations WHERE document_id = (res->>'id')::uuid) = l0,
      format('باقي %s → %s · حوّل %s · رصيده قبل التأكيد %s ← بعد %s', l0, pg_temp.left_(x), l0 + 500, b1, pg_temp.bal(c, 'customer')));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('C', false, e); PERFORM pg_temp.who(gm); END;

  -- D
  BEGIN
    x := pg_temp.rid('R26-00004');
    INSERT INTO reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, arrival_account_id)
    VALUES (x, 'EGP', fin_private.cust_due(x, 'EGP'), 0, 0, fin_private.cust_due(x, 'EGP'), cash)
    ON CONFLICT (reservation_id) DO UPDATE SET arrival_account_id = cash, arrival_amount = greatest(reservation_payment_plans.arrival_amount, 1);
    c := (SELECT customer_party_id FROM reservations WHERE id = x); b0 := pg_temp.bal(c, 'customer'); l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(emp);
    res := public.arrival_collect(gen_random_uuid(), x, l0 + 500, 'اختبار', 'اختبار');
    PERFORM pg_temp.who(gm);
    b1 := pg_temp.bal(c, 'customer');
    INSERT INTO r VALUES ('D تحصيل عند الوصول +500', pg_temp.left_(x) = 0 AND b1 - b0 = -(l0 + 500),
      format('باقي %s → %s · دفع %s · رصيده %s → %s', l0, pg_temp.left_(x), l0 + 500, b0, b1));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('D', false, e); PERFORM pg_temp.who(gm); END;

  -- E
  BEGIN
    x := pg_temp.rid('R26-00024'); c := (SELECT customer_party_id FROM reservations WHERE id = x); s := ops_private.pay_supplier(x);
    b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); l0 := pg_temp.left_(x);
    res := public.booking_supplier_collect_record(x, l0 + 500, 'اختبار');
    b1 := pg_temp.bal(c, 'customer'); s1 := pg_temp.bal(s, 'supplier');
    INSERT INTO r VALUES ('E عند المورد +500', pg_temp.left_(x) = 0 AND b1 - b0 = -(l0 + 500) AND pg_temp.acc(net) = n0,
      format('باقي %s → %s · اتحصّل %s · رصيد العميل %s → %s · المورد %s → %s', l0, pg_temp.left_(x), l0 + 500, b0, b1, s0, s1));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('E', false, e); PERFORM pg_temp.who(gm); END;

  -- F
  BEGIN
    x := pg_temp.rid('R26-00019'); c := (SELECT customer_party_id FROM reservations WHERE id = x); s := ops_private.pay_supplier(x);
    b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); l0 := pg_temp.left_(x);
    res := public.booking_supplier_collect_record(x, 300, 'اختبار');
    b1 := pg_temp.bal(c, 'customer'); s1 := pg_temp.bal(s, 'supplier');
    INSERT INTO r VALUES ('F متسدد كامل + 300 عند المورد', b1 - b0 = -300 AND s1 - s0 = -300 AND pg_temp.acc(net) = n0,
      format('باقي %s · رصيد العميل %s → %s · المورد %s → %s (عليه لينا)', l0, b0, b1, s0, s1));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('F', false, e); PERFORM pg_temp.who(gm); END;

  -- G
  BEGIN
    x := pg_temp.rid('R26-00024'); c := (SELECT customer_party_id FROM reservations WHERE id = x); s := ops_private.pay_supplier(x);
    b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); l0 := pg_temp.left_(x);
    res := ops_private.pay_hotel_amount(x, l0 + 2000, '[]', 'اختبار');
    b1 := pg_temp.bal(c, 'customer'); s1 := pg_temp.bal(s, 'supplier');
    INSERT INTO r VALUES ('G «دفع كام هناك» +2,000', pg_temp.left_(x) = 0 AND b1 - b0 = -(l0 + 2000)
        AND coalesce((res->>'to_balance')::numeric, 0) = 2000 AND pg_temp.acc(net) = n0,
      format('باقي %s → %s · اتحصّل %s · رصيد العميل %s → %s · المورد %s → %s', l0, pg_temp.left_(x), l0 + 2000, b0, b1, s0, s1));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('G', false, e); PERFORM pg_temp.who(gm); END;

  INSERT INTO r VALUES ('Z حساب المقاصة الداخلي NET-EGP', pg_temp.acc(net) = n0, format('%s → %s', n0, pg_temp.acc(net)));
END $$;

-- give every number back
DO $$ DECLARE q record; BEGIN
  FOR q IN SELECT s.schemaname, s.sequencename, s.last_value AS was, p.last_value AS now
             FROM seq_snap s JOIN pg_sequences p USING (schemaname, sequencename)
            WHERE p.last_value IS DISTINCT FROM s.last_value LOOP
    IF q.was IS NULL THEN PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), 1, false);
    ELSE PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), q.was, true); END IF;
  END LOOP;
END $$;
SELECT k, ok, info FROM r ORDER BY k;
ROLLBACK;
