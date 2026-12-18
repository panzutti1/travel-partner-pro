-- Rollback-only, on the live bookings of 2026-12-18 (pick other ones if these moved on). Run AFTER the text of the
-- migrations 20261218162432_auto_offset_skips_supplier_part, 20261218162511_price_hold_money,
-- 20261218162535_supplier_short_to_customer and 20261218162546_room_mark_means_paid in the same transaction. Nothing is committed: the last statement raises
-- with the results, and the sequences are put back before it (setval is not transactional).
--   A1 auto-offset, our share 10,525 + 12,850 at the hotel, balance 12,000 → only 10,525 spent    (R26-00024)
--   A2 auto-offset, everything planned at the hotel, balance 5,000 → nothing spent               (R26-00097)
--   B1 price held → paid 5,000 → held for the booking, not his balance → GM approves → on it      (R26-00009)
--   B2 price held → paid 5,000 → GM refuses → his balance                                         (R26-00009)
--   B3 price held → paid 5,000 → booking cancelled → his balance                                  (R26-00009)
--   C1 agreed 10,080 at the hotel, recorded 7,000 → 3,080 owed to us, nothing «at the hotel»     (R26-00097-1)
--   C2 room by room: 5,000 of 12,850 recorded, then every room in → 7,850 owed to us              (R26-00024)
--   D1 «سكن» with nothing typed = he paid the 12,850 agreed at the hotel (recorded once)           (R26-00024)
--   D2 «سكن» after answering «لأ، مادفعش» (0) → the 12,850 is owed to us                           (R26-00024)
--   D3 after D1 the whole check-in records nothing more (no double)                               (R26-00024)
-- D moves R26-00024's dates to today inside its sub-block (a room can't be marked before its day) and pays our
-- share first (10,525) so the room is covered.
-- Each case runs in its own sub-block that is undone before the next one.
CREATE TEMP TABLE seq_snap AS SELECT schemaname, sequencename, last_value FROM pg_sequences;
CREATE TEMP TABLE r (k text, ok boolean, info text);
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.rid(_ref text) RETURNS uuid LANGUAGE sql AS $f$ SELECT id FROM reservations WHERE ref = _ref $f$;
CREATE FUNCTION pg_temp.party(_r uuid) RETURNS uuid LANGUAGE sql AS $f$ SELECT customer_party_id FROM reservations WHERE id = _r $f$;
CREATE FUNCTION pg_temp.credit(_p uuid) RETURNS numeric LANGUAGE sql AS $f$ SELECT round(fin_private.confirmed_credit(_p, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.who(_u uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', _u::text, true), set_config('request.jwt.claims',
         json_build_object('sub', _u, 'role', 'authenticated')::text, true) $f$;
-- a cash receipt left unallocated = a balance for the customer
CREATE FUNCTION pg_temp.deposit(_p uuid, _amt numeric) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE acc public.cash_accounts; d public.fin_documents;
BEGIN
  SELECT * INTO acc FROM public.cash_accounts WHERE id = '3d5e1377-d886-4879-841c-d3aba4ab4177';
  d := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', _p, NULL, acc.id, NULL,
         '75c7872c-d6f5-44b2-8479-ceefe789d1f3'::uuid, 'EGP', _amt, ops_private.hb_today(), '', 'اختبار', 'اختبار', '', '[]', NULL);
  PERFORM fin_private.move(d.id, acc, 1::smallint, _amt, d.doc_date);
END $f$;
CREATE FUNCTION pg_temp.pay(_r uuid, _amt numeric) RETURNS jsonb LANGUAGE sql AS $f$
  SELECT public.booking_group_pay(gen_random_uuid(), _r, jsonb_build_object('payments', jsonb_build_array(
           jsonb_build_object('amount', _amt, 'account_id', '3d5e1377-d886-4879-841c-d3aba4ab4177',
                              'method_id', '75c7872c-d6f5-44b2-8479-ceefe789d1f3', 'receiver', 'اختبار')))) $f$;
-- the price of a service booking held for the GM, as `price_hold_lines` does it
CREATE FUNCTION pg_temp.hold(_r uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE e public.reservation_extras;
BEGIN
  SELECT * INTO e FROM public.reservation_extras WHERE reservation_id = _r AND status <> 'cancelled' LIMIT 1;
  INSERT INTO public.price_held_sells(reservation_id, extra_id, asked_unit, held_unit, status) VALUES (_r, e.id, e.sell_unit, 0, 'held');
  UPDATE public.reservation_extras SET sell_unit = 0 WHERE id = e.id;
END $f$;

DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; emp uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57';
  x uuid; y uuid; p uuid; c0 numeric; used numeric; l0 numeric; pl0 numeric; res jsonb; h text; ap uuid;
  k text; ok boolean; info text; e text; i integer;
BEGIN
  PERFORM pg_temp.who(gm);

  -- A1
  BEGIN
    x := pg_temp.rid('R26-00024'); p := pg_temp.party(x); l0 := pg_temp.left_(x); pl0 := ops_private.sup_collect_planned(x);
    PERFORM pg_temp.deposit(p, 12000);
    c0 := pg_temp.credit(p);
    used := ops_private.customer_auto_offset(p, 'EGP');
    k := 'A1 مقاصة: حصتنا بس'; ok := used = l0 - pl0 AND pg_temp.credit(p) = c0 - used AND ops_private.sup_collect_planned(x) = pl0;
    info := format('رصيد %s · اتصرف %s (حصتنا %s) · فضل رصيد %s · عند الفندق %s → %s', c0, used, l0 - pl0, pg_temp.credit(p), pl0, ops_private.sup_collect_planned(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'A1'; ok := false; info := e; END IF; END;
  INSERT INTO r VALUES (k, ok, info);

  -- A2
  BEGIN
    x := pg_temp.rid('R26-00097-1'); p := pg_temp.party(x);
    PERFORM pg_temp.deposit(p, 5000);
    c0 := pg_temp.credit(p);
    used := ops_private.customer_auto_offset(p, 'EGP');
    k := 'A2 مقاصة: كله عند الفندق'; ok := used = 0 AND pg_temp.credit(p) = c0;
    info := format('رصيد %s · اتصرف %s · فضل رصيد %s', c0, used, pg_temp.credit(p));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'A2'; ok := false; info := e; END IF; END;
  INSERT INTO r VALUES (k, ok, info);

  -- B1
  BEGIN
    x := pg_temp.rid('R26-00009'); p := pg_temp.party(x); c0 := pg_temp.credit(p);
    PERFORM pg_temp.hold(x);
    l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, 5000);
    PERFORM pg_temp.who(gm);
    h := format('بعد الدفع: باقي %s · رصيده %s → %s · محجوز %s', l0, c0, pg_temp.credit(p),
                (SELECT sum(amount) FROM price_hold_money WHERE reservation_id = x AND status = 'held'));
    ok := l0 = 0 AND pg_temp.credit(p) = c0
          AND (SELECT sum(amount) FROM price_hold_money WHERE reservation_id = x AND status = 'held') = 5000;
    PERFORM ops_private.price_hold_restore(x);
    k := 'B1 سعر مستني المدير ← وافق';
    ok := ok AND pg_temp.left_(x) = 14800 - 5000 AND pg_temp.credit(p) = c0
          AND (SELECT status FROM price_hold_money WHERE reservation_id = x) = 'applied';
    info := h || format(' · بعد الموافقة: باقي %s · رصيده %s', pg_temp.left_(x), pg_temp.credit(p));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'B1'; ok := false; info := e; END IF; PERFORM pg_temp.who(gm); END;
  INSERT INTO r VALUES (k, ok, info);

  -- B2
  BEGIN
    x := pg_temp.rid('R26-00009'); p := pg_temp.party(x); c0 := pg_temp.credit(p);
    PERFORM pg_temp.hold(x);
    INSERT INTO public.price_approvals(reservation_id, reason, status, kind) VALUES (x, 'اختبار', 'pending', 'booking') RETURNING id INTO ap;
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, 5000);
    PERFORM pg_temp.who(gm);
    ok := pg_temp.credit(p) = c0;
    UPDATE public.price_approvals SET status = 'rejected', note = 'اختبار' WHERE id = ap;
    k := 'B2 سعر مستني المدير ← رفض';
    ok := ok AND pg_temp.credit(p) = c0 + 5000 AND (SELECT status FROM price_hold_money WHERE reservation_id = x) = 'released';
    info := format('رصيده قبل الرفض %s · بعد الرفض %s', c0, pg_temp.credit(p));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'B2'; ok := false; info := e; END IF; PERFORM pg_temp.who(gm); END;
  INSERT INTO r VALUES (k, ok, info);

  -- B3
  BEGIN
    x := pg_temp.rid('R26-00009'); p := pg_temp.party(x); c0 := pg_temp.credit(p);
    PERFORM pg_temp.hold(x);
    PERFORM pg_temp.who(emp);
    res := pg_temp.pay(x, 5000);
    PERFORM pg_temp.who(gm);
    UPDATE public.hotel_bookings SET stage = 'cancelled' WHERE reservation_id = x;
    k := 'B3 سعر مستني المدير ← الحجز اتلغى';
    ok := pg_temp.credit(p) = c0 + 5000 AND (SELECT status FROM price_hold_money WHERE reservation_id = x) = 'released';
    info := format('رصيده %s → %s', c0, pg_temp.credit(p));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'B3'; ok := false; info := e; END IF; PERFORM pg_temp.who(gm); END;
  INSERT INTO r VALUES (k, ok, info);

  -- C1
  BEGIN
    x := pg_temp.rid('R26-00097-1'); l0 := pg_temp.left_(x); pl0 := ops_private.sup_collect_planned(x);
    res := ops_private.supplier_collect_record(x, 7000, 'اختبار');
    k := 'C1 دفع في الفندق أقل من المتفق';
    ok := pg_temp.left_(x) = l0 - 7000 AND ops_private.sup_collect_planned(x) = 0
          AND NOT EXISTS (SELECT 1 FROM fin_allocations a JOIN fin_documents d ON d.id = a.document_id
                           JOIN payment_methods m ON m.id = d.payment_method_id
                          WHERE a.reservation_id = x AND a.status = 'active' AND m.code = 'hotel_assign');
    info := format('متفق %s · اتدفع 7000 · عليه لينا %s → %s · عند الفندق %s → %s', pl0, l0, pg_temp.left_(x), pl0, ops_private.sup_collect_planned(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'C1'; ok := false; info := e; END IF; END;
  INSERT INTO r VALUES (k, ok, info);

  -- C2
  BEGIN
    x := pg_temp.rid('R26-00024'); l0 := pg_temp.left_(x); pl0 := ops_private.sup_collect_planned(x);
    res := ops_private.pay_hotel_amount(x, 5000, '[]', 'اختبار');
    used := ops_private.hotel_short_close(x, 'اختبار');
    k := 'C2 غرفة غرفة: آخر غرفة سكنت';
    ok := used = pl0 - 5000 AND pg_temp.left_(x) = l0 - 5000 AND ops_private.sup_collect_planned(x) = 0;
    info := format('متفق %s · اتدفع 5000 · بقى عليه لينا من جزء الفندق %s · عليه كله %s → %s', pl0, used, l0, pg_temp.left_(x));
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'C2'; ok := false; info := e; END IF; END;
  INSERT INTO r VALUES (k, ok, info);

  -- D1 / D2 / D3
  FOR i IN 1 .. 3 LOOP
  BEGIN
    x := pg_temp.rid('R26-00024'); pl0 := ops_private.sup_collect_planned(x);
    UPDATE public.reservation_extras SET service_date = ops_private.hb_today(),
           details = details || jsonb_build_object('check_in', ops_private.hb_today()::text)
     WHERE reservation_id = x AND status <> 'cancelled';
    PERFORM pg_temp.pay(x, pg_temp.left_(x) - pl0);
    l0 := pg_temp.left_(x);
    res := ops_private.ext_units((SELECT e2 FROM reservation_extras e2 WHERE e2.reservation_id = x AND e2.status <> 'cancelled' LIMIT 1));
    IF i = 2 THEN
      PERFORM public.hotel_room_mark_collect(x, jsonb_build_array(jsonb_build_object('room_type_id', res->0->>'room_type_id',
                'unit_idx', 0, 'status', 'in')), 0, 'اختبار');
      k := 'D2 سكن بعد «لأ، مادفعش»';
      ok := ops_private.sup_collect_recorded(x) = 0 AND ops_private.sup_collect_planned(x) = 0 AND pg_temp.left_(x) = l0;
      info := format('عند الفندق %s · اتسجل %s · عليه لينا %s', pl0, ops_private.sup_collect_recorded(x), pg_temp.left_(x));
    ELSE
      PERFORM public.hotel_room_mark(x, jsonb_build_array(jsonb_build_object('room_type_id', res->0->>'room_type_id',
                'unit_idx', 0, 'status', 'in')));
      IF i = 1 THEN
        k := 'D1 سكن من غير مبلغ = دفع المتفق';
        ok := ops_private.sup_collect_recorded(x) = pl0 AND ops_private.sup_collect_planned(x) = 0 AND pg_temp.left_(x) = l0 - pl0;
        info := format('عند الفندق %s · اتسجل %s · عليه لينا %s → %s', pl0, ops_private.sup_collect_recorded(x), l0, pg_temp.left_(x));
      ELSE
        PERFORM ops_private.pay_hotel_part(x);
        k := 'D3 تسكين الحجز كله بعدها مايسجلش تاني';
        ok := ops_private.sup_collect_recorded(x) = pl0
              AND (SELECT count(*) FROM supplier_collect_parts WHERE reservation_id = x) = 1;
        info := format('اتسجل %s · مرات التسجيل %s', ops_private.sup_collect_recorded(x),
                       (SELECT count(*) FROM supplier_collect_parts WHERE reservation_id = x));
      END IF;
    END IF;
    RAISE EXCEPTION 'undo';
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; IF e <> 'undo' THEN k := 'D' || i; ok := false; info := e; END IF; END;
  INSERT INTO r VALUES (k, ok, info);
  END LOOP;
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
