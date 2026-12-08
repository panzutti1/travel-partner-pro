-- Every way a customer pays, on the LIVE database, rollback-only (owner 2026-12-08: «تيست لكل الحالات … من غير ما تأثر
-- على السيستم والأرقام»). Each case runs in its own sub-transaction that is undone right after it is measured, so the
-- cases never see each other; the whole run ends with ROLLBACK and the number sequences are put back as they were.
--   Paying more on bookings that exist (live bookings of 2026-12-08):
--     A «سجّل دفعة» cash +500 · B one booking cash +500 · C bank transfer +500 (counts after finance confirms)
--     D on arrival +500 · E at the supplier +500 · F fully paid, +300 at the supplier · G «دفع كام هناك» +2,000
--   New bookings from «إنشاء حجز» (a sales agent, an outside hotel of 2,000 bought for 1,400):
--     N1 cash exactly · N2 cash +500 · N3 transfer +300 · N4 at the supplier only +500 · N5 cash 1,500 + supplier 1,000
--     N6 supplier 500 now + 1,500 at the supplier later (then recorded) · N7 nothing now, a date
--     N8 transfer 1,000 + cash 600 + supplier 800 (+400) · N9 waiting for the GM, paid at the supplier → recorded on send
--     N10 the agent still can't record a supplier collection the normal way
--   Z the internal netting account NET-EGP never moves
BEGIN;
CREATE TEMP TABLE seq_snap AS SELECT schemaname, sequencename, last_value FROM pg_sequences;
CREATE TEMP TABLE r (k text, ok boolean, info text);
CREATE FUNCTION pg_temp.who(_u uuid) RETURNS void LANGUAGE sql AS $f$
  SELECT set_config('request.jwt.claim.sub', _u::text, true), set_config('request.jwt.claims',
         json_build_object('sub', _u, 'role', 'authenticated')::text, true) $f$;
-- the customer's net (+ owes us, − his balance), read as the GM, then back to whoever was acting
CREATE FUNCTION pg_temp.bal(_party uuid) RETURNS numeric LANGUAGE plpgsql AS $f$
DECLARE me text := current_setting('request.jwt.claim.sub', true); v numeric;
BEGIN
  PERFORM pg_temp.who('bb05656c-e8fd-46cb-ad56-10e4164d2dc2');
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->'customer') j WHERE j->>'currency' = 'EGP'), 0) INTO v;
  IF me IS NOT NULL AND me <> '' THEN PERFORM pg_temp.who(me::uuid); END IF;
  RETURN v;
END $f$;
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;
CREATE FUNCTION pg_temp.rid(_ref text) RETURNS uuid LANGUAGE sql AS $f$ SELECT id FROM reservations WHERE ref = _ref $f$;
CREATE FUNCTION pg_temp.cust(_r uuid) RETURNS uuid LANGUAGE sql AS $f$ SELECT customer_party_id FROM reservations WHERE id = _r $f$;
-- confirm every transfer of a booking, as the GM
CREATE FUNCTION pg_temp.confirm_all(_r uuid) RETURNS void LANGUAGE plpgsql AS $f$
DECLARE me text := current_setting('request.jwt.claim.sub', true); x uuid;
BEGIN
  PERFORM pg_temp.who('bb05656c-e8fd-46cb-ad56-10e4164d2dc2');
  FOR x IN SELECT document_id FROM fin_transfer_checks WHERE reservation_id = _r AND status = 'pending' LOOP
    PERFORM public.transfer_verify(x, true, 'اختبار');
  END LOOP;
  PERFORM pg_temp.who(me::uuid);
END $f$;

DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  ops uuid := '1487e249-16a8-4f8b-a0d9-50df4d2e7a57';     -- operations / reservations manager
  sales uuid := 'ee115521-5bb9-473b-a97c-9de212895aa1';   -- a sales agent (no supplier-cash permission)
  cust uuid := '5033e81b-af69-49d9-a8cd-40d0f82b39de'; sup uuid := 'c0d9a5bb-bf1b-43b1-bad5-f4f05f1c709a';
  cash uuid := '3d5e1377-d886-4879-841c-d3aba4ab4177'; bank uuid := 'fb1934a4-eedd-4b9c-8a2e-0b643bbf64d0';
  net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  mcash uuid := '75c7872c-d6f5-44b2-8479-ceefe789d1f3'; mbank uuid := '00c1869c-4fcb-463e-9c97-1395bd3649e8';
  t date := ops_private.hb_today(); base jsonb; ln jsonb; res jsonb;
  x uuid; c uuid; s uuid; b0 numeric; s0 numeric; l0 numeric; a0 numeric; n0 numeric; st text;
  k_ text; ok_ boolean; info_ text;
BEGIN
  n0 := pg_temp.acc(net);
  base := jsonb_build_object('currency', 'EGP', 'notes', 'اختبار', 'customer_id', cust,
    'passengers', jsonb_build_array(jsonb_build_object('name', 'اختبار', 'phone', '', 'type', 'adult')));
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'TEST All Cases',
      'supplier_id', sup, 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22, 'meal_plan', 'AI',
      'currency', 'EGP', 'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));

  ------------------------------------------------------------------ existing bookings
  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00009'); c := pg_temp.cust(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x); a0 := pg_temp.acc(cash);
    PERFORM pg_temp.who(ops);
    res := public.booking_group_pay(gen_random_uuid(), x, jsonb_build_object('payments', jsonb_build_array(
             jsonb_build_object('amount', l0 + 500, 'account_id', cash, 'method_id', mcash, 'receiver', 'اختبار'))));
    k_ := 'A «سجّل دفعة» كاش +500 (R26-00009)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 500) AND pg_temp.acc(cash) - a0 = l0 + 500;
    info_ := format('باقي %s ← دفع %s → باقي %s · رصيده اتغير %s · الخزنة +%s', l0, l0 + 500, pg_temp.left_(x), pg_temp.bal(c) - b0, pg_temp.acc(cash) - a0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'A'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00026'); c := pg_temp.cust(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(ops);
    res := public.hotel_booking_record_payment(gen_random_uuid(), x, l0 + 500, cash, mcash, '', 'اختبار', NULL, 'اختبار');
    k_ := 'B دفعة على حجز واحد كاش +500 (R26-00026)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 500);
    info_ := format('باقي %s ← دفع %s → باقي %s · رصيده اتغير %s', l0, l0 + 500, pg_temp.left_(x), pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'B'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00020'); c := pg_temp.cust(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(ops);
    res := public.hotel_booking_record_payment(gen_random_uuid(), x, l0 + 500, bank, mbank, 'TEST-ALL', '', NULL, 'اختبار');
    PERFORM pg_temp.confirm_all(x);
    k_ := 'C تحويل بنكي +500 بعد تأكيد الحسابات (R26-00020)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 500);
    info_ := format('باقي %s ← حوّل %s → باقي %s · رصيده اتغير %s', l0, l0 + 500, pg_temp.left_(x), pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'C'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00004'); c := pg_temp.cust(x);
    INSERT INTO reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, arrival_account_id)
    VALUES (x, 'EGP', fin_private.cust_due(x, 'EGP'), 0, 0, fin_private.cust_due(x, 'EGP'), cash)
    ON CONFLICT (reservation_id) DO UPDATE SET arrival_account_id = cash, arrival_amount = greatest(reservation_payment_plans.arrival_amount, 1);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    PERFORM pg_temp.who(ops);
    res := public.arrival_collect(gen_random_uuid(), x, l0 + 500, 'اختبار', 'اختبار');
    k_ := 'D تحصيل عند الوصول +500 (R26-00004)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 500);
    info_ := format('باقي %s ← دفع %s → باقي %s · رصيده اتغير %s', l0, l0 + 500, pg_temp.left_(x), pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'D'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00024'); c := pg_temp.cust(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    res := public.booking_supplier_collect_record(x, l0 + 500, 'اختبار');
    k_ := 'E عند المورد +500 (R26-00024)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 500) AND pg_temp.acc(net) = n0;
    info_ := format('باقي %s ← اتحصّل %s → باقي %s · رصيده اتغير %s', l0, l0 + 500, pg_temp.left_(x), pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'E'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00019'); c := pg_temp.cust(x); s := ops_private.pay_supplier(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    res := public.booking_supplier_collect_record(x, 300, 'اختبار');
    k_ := 'F متسدد كامل + 300 عند المورد (R26-00019)';
    ok_ := l0 = 0 AND pg_temp.bal(c) - b0 = -300 AND pg_temp.acc(net) = n0;
    info_ := format('باقي %s · رصيده اتغير %s (والمورد عليه الـ 300 لينا)', l0, pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'F'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(gm); x := pg_temp.rid('R26-00024'); c := pg_temp.cust(x);
    b0 := pg_temp.bal(c); l0 := pg_temp.left_(x);
    res := ops_private.pay_hotel_amount(x, l0 + 2000, '[]', 'اختبار');
    k_ := 'G «دفع كام هناك» +2,000 (R26-00024)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(c) - b0 = -(l0 + 2000) AND coalesce((res->>'to_balance')::numeric, 0) = 2000
           AND pg_temp.acc(net) = n0;
    info_ := format('باقي %s ← اتحصّل %s → باقي %s · رصيده اتغير %s', l0, l0 + 2000, pg_temp.left_(x), pg_temp.bal(c) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'G'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  ------------------------------------------------------------------ new bookings («إنشاء حجز», a sales agent)
  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', cash, 'method_id', mcash, 'amount', 2000, 'receiver', 'اختبار')))));
    x := (res->'bookings'->0->>'id')::uuid; SELECT stage INTO st FROM hotel_bookings WHERE reservation_id = x;
    k_ := 'N1 حجز جديد · كاش بالظبط 2,000';
    ok_ := st = 'hotel_confirmation' AND pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = 0;
    info_ := format('المرحلة %s · باقي %s · رصيده اتغير %s', st, pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N1'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', cash, 'method_id', mcash, 'amount', 2500, 'receiver', 'اختبار')))));
    x := (res->'bookings'->0->>'id')::uuid;
    k_ := 'N2 حجز جديد · كاش 2,500 (500 زيادة)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = -500;
    info_ := format('باقي %s · رصيده اتغير %s', pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N2'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', bank, 'method_id', mbank, 'amount', 2300, 'transfer_ref', 'TEST-ALL-N3')))));
    x := (res->'bookings'->0->>'id')::uuid;
    PERFORM pg_temp.confirm_all(x);
    k_ := 'N3 حجز جديد · تحويل 2,300 (300 زيادة) بعد التأكيد';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = -300;
    info_ := format('باقي %s · رصيده اتغير %s', pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N3'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000, 'supplier_now', 2500))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', '', 'rest_way', '')));
    x := (res->'bookings'->0->>'id')::uuid; SELECT stage INTO st FROM hotel_bookings WHERE reservation_id = x;
    k_ := 'N4 حجز جديد · عند المورد بس 2,500 (500 زيادة)';
    ok_ := st = 'hotel_confirmation' AND pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = -500 AND pg_temp.acc(net) = n0;
    info_ := format('المرحلة %s · باقي %s · رصيده اتغير %s', st, pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N4'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 1000, 'supplier_now', 1000))),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', cash, 'method_id', mcash, 'amount', 1500, 'receiver', 'اختبار')))));
    x := (res->'bookings'->0->>'id')::uuid;
    k_ := 'N5 حجز جديد · كاش 1,500 + عند المورد 1,000 (500 زيادة)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = -500 AND ops_private.sup_collect_recorded(x) = 1000 AND pg_temp.acc(net) = n0;
    info_ := format('باقي %s · رصيده اتغير %s · اتسجل عند المورد %s', pg_temp.left_(x), pg_temp.bal(cust) - b0, ops_private.sup_collect_recorded(x));
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N5'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000, 'supplier_now', 500))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', (t + 20)::text, 'rest_way', 'hotel')));
    x := (res->'bookings'->0->>'id')::uuid;
    info_ := format('بعد الحجز: اتسجل %s · لسه عند المورد %s · عليه %s', ops_private.sup_collect_recorded(x),
                    ops_private.sup_collect_planned(x), pg_temp.left_(x));
    ok_ := ops_private.sup_collect_recorded(x) = 500 AND ops_private.sup_collect_planned(x) = 1500 AND pg_temp.left_(x) = 1500
           AND pg_temp.bal(cust) - b0 = 1500;
    PERFORM pg_temp.who(gm);
    PERFORM ops_private.supplier_collect_record(x, 1500, 'اختبار');
    k_ := 'N6 حجز جديد · 500 عند المورد دلوقتي + 1,500 عند المورد بعدين';
    ok_ := ok_ AND ops_private.sup_collect_recorded(x) = 2000 AND pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = 0 AND pg_temp.acc(net) = n0;
    info_ := info_ || format(' · بعد تسجيل الـ 1,500: اتسجل %s · عليه %s · رصيده اتغير %s', ops_private.sup_collect_recorded(x),
                             pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N6'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', (t + 5)::text, 'rest_way', 'transfer')));
    x := (res->'bookings'->0->>'id')::uuid; SELECT stage INTO st FROM hotel_bookings WHERE reservation_id = x;
    k_ := 'N7 حجز جديد · ما دفعش حاجة، بتاريخ';
    ok_ := st = 'hotel_confirmation' AND pg_temp.left_(x) = 2000 AND pg_temp.bal(cust) - b0 = 2000;
    info_ := format('المرحلة %s · عليه %s · رصيده اتغير %s', st, pg_temp.left_(x), pg_temp.bal(cust) - b0);
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N7'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales); b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 800, 'supplier_now', 800))),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', bank, 'method_id', mbank, 'amount', 1000, 'transfer_ref', 'TEST-ALL-N8'),
                jsonb_build_object('account_id', cash, 'method_id', mcash, 'amount', 600, 'receiver', 'اختبار')))));
    x := (res->'bookings'->0->>'id')::uuid;
    PERFORM pg_temp.confirm_all(x);
    k_ := 'N8 حجز جديد · تحويل 1,000 + كاش 600 + عند المورد 800 (400 زيادة)';
    ok_ := pg_temp.left_(x) = 0 AND pg_temp.bal(cust) - b0 = -400 AND ops_private.sup_collect_recorded(x) = 800 AND pg_temp.acc(net) = n0;
    info_ := format('باقي %s · رصيده اتغير %s · اتسجل عند المورد %s', pg_temp.left_(x), pg_temp.bal(cust) - b0, ops_private.sup_collect_recorded(x));
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N8'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', '', 'rest_way', '')));
    x := (res->'bookings'->0->>'id')::uuid;
    -- as if it waited for the GM's price approval, with 1,200 paid at the supplier
    UPDATE hotel_bookings SET stage = 'awaiting' WHERE reservation_id = x;
    UPDATE reservation_payment_plans SET hotel_amount = 1200, hotel_paid_now = 1200 WHERE reservation_id = x;
    ok_ := ops_private.hb_payment_block(x) IS NULL;
    PERFORM ops_private.hb_direct_send(x, '');
    k_ := 'N9 حجز مستني المدير + دفع 1,200 عند المورد → اتسجل أول ما اتبعت';
    ok_ := ok_ AND ops_private.sup_collect_recorded(x) = 1200 AND pg_temp.left_(x) = 800
           AND (SELECT hotel_paid_now FROM reservation_payment_plans WHERE reservation_id = x) = 0;
    info_ := format('اتسجل عند المورد %s · عليه %s', ops_private.sup_collect_recorded(x), pg_temp.left_(x));
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N9'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  BEGIN
    PERFORM pg_temp.who(sales);
    k_ := 'N10 موظف المبيعات ما يقدرش يسجل تحصيل مورد بالطريقة العادية';
    BEGIN
      PERFORM ops_private.supplier_collect_record(pg_temp.rid('R26-00024'), 100, 'اختبار');
      ok_ := false; info_ := 'اتسجل من غير صلاحية';
    EXCEPTION WHEN others THEN
      ok_ := SQLERRM LIKE '%صلاحية%'; info_ := SQLERRM;
    END;
    RAISE EXCEPTION '__undo__';
  EXCEPTION WHEN others THEN
    IF SQLERRM <> '__undo__' THEN k_ := 'N10'; ok_ := false; info_ := SQLERRM; END IF;
    INSERT INTO r VALUES (k_, ok_, info_);
  END;

  INSERT INTO r VALUES ('Z حساب المقاصة الداخلي NET-EGP', pg_temp.acc(net) = n0, format('%s → %s', n0, pg_temp.acc(net)));
END $$;

-- give every number back
DO $$ DECLARE q record; BEGIN
  FOR q IN SELECT s.schemaname, s.sequencename, s.last_value AS was FROM seq_snap s JOIN pg_sequences p USING (schemaname, sequencename)
            WHERE p.last_value IS DISTINCT FROM s.last_value LOOP
    IF q.was IS NULL THEN PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), 1, false);
    ELSE PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), q.was, true); END IF;
  END LOOP;
END $$;
SELECT k, ok, info FROM r ORDER BY k;
ROLLBACK;
