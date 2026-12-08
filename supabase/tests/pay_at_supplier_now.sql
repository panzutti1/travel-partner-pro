-- «إنشاء حجز» → «العميل هيدفع دلوقتي»: «عند المورد» recorded at once + paying more than the booking = his balance.
-- Rollback-only on live data (a real customer / supplier of 2026-12-08); the number sequences are put back before
-- ROLLBACK (setval is not transactional), so no booking / receipt number is used up.
--   S1 at the supplier only, 500 above the price            → sent, recorded, nothing left, his balance −500, NET 0
--   S2 cash 1,500 + 1,000 at the supplier on a 2,000 booking  → nothing left, 500 balance from the cash
--   S3 transfer 300 above the price                         → nothing left; the 300 counts once finance confirms it
--   S4 a booking that was waiting (GM): paid at the supplier is recorded the moment it is sent (trigger)
--   S6 500 at the supplier now, 1,500 at the supplier later → 500 recorded, 1,500 still planned there (open), nothing
--      owed to us; recording the 1,500 later closes it
--   S5 the booking agent records it without «تأكيد تحصيل الكاش عند المورد»; the normal call still needs it
BEGIN;
CREATE TEMP TABLE seq_snap AS SELECT schemaname, sequencename, last_value FROM pg_sequences;
CREATE TEMP TABLE r (k text, ok boolean, info text);
-- the balance is read as the GM (the booking agent may not read balances), then back to whoever was acting
CREATE FUNCTION pg_temp.bal(_party uuid) RETURNS numeric LANGUAGE plpgsql AS $f$
DECLARE me text := current_setting('request.jwt.claim.sub', true); gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; v numeric;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', gm, true), set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->'customer') j WHERE j->>'currency' = 'EGP'), 0) INTO v;
  PERFORM set_config('request.jwt.claim.sub', me, true), set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  RETURN v;
END $f$;
CREATE FUNCTION pg_temp.left_(_r uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT round(fin_private.cust_due(_r, 'EGP') - fin_private.cust_paid(_r, 'EGP'), 2) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;

DO $$
DECLARE emp uuid := 'ee115521-5bb9-473b-a97c-9de212895aa1';  -- a sales agent (hotel_bookings.manage, no supplier-cash permission)
  cust uuid := '5033e81b-af69-49d9-a8cd-40d0f82b39de'; sup uuid := 'c0d9a5bb-bf1b-43b1-bad5-f4f05f1c709a';
  cash uuid := '3d5e1377-d886-4879-841c-d3aba4ab4177'; bank uuid := 'fb1934a4-eedd-4b9c-8a2e-0b643bbf64d0';
  net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  mcash uuid := '75c7872c-d6f5-44b2-8479-ceefe789d1f3'; mbank uuid := '00c1869c-4fcb-463e-9c97-1395bd3649e8';
  t date := ops_private.hb_today(); base jsonb; ln jsonb; res jsonb; rid uuid; b0 numeric; n0 numeric; e text; x uuid; st text;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', emp::text, true),
          set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  base := jsonb_build_object('currency', 'EGP', 'notes', 'اختبار', 'customer_id', cust,
    'passengers', jsonb_build_array(jsonb_build_object('name', 'اختبار مورد', 'phone', '', 'type', 'adult')));
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'TEST Supplier Now',
      'supplier_id', sup, 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22, 'meal_plan', 'AI',
      'currency', 'EGP', 'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));
  n0 := pg_temp.acc(net);

  -- S5a: the agent has no supplier-cash permission (the normal call refuses)
  INSERT INTO r VALUES ('S5a الموظف من غير صلاحية تأكيد تحصيل المورد', NOT public.access_can('checkin.supplier_cash_confirm'), '');

  -- S1
  BEGIN
    b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000, 'supplier_now', 2500))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', '', 'rest_way', '')));
    rid := (res->'bookings'->0->>'id')::uuid;
    SELECT stage INTO st FROM hotel_bookings WHERE reservation_id = rid;
    INSERT INTO r VALUES ('S1 عند المورد بس +500', st = 'hotel_confirmation' AND pg_temp.left_(rid) = 0 AND pg_temp.bal(cust) - b0 = -500
        AND (res->'supplier_now'->0->>'recorded')::boolean AND pg_temp.acc(net) = n0
        AND (SELECT hotel_paid_now FROM reservation_payment_plans WHERE reservation_id = rid) = 0,
      format('المرحلة %s · الباقي %s · رصيده اتغير %s · %s', st, pg_temp.left_(rid), pg_temp.bal(cust) - b0, res->'supplier_now'));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('S1', false, e); END;

  -- S2
  BEGIN
    b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 1000, 'supplier_now', 1000))),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', cash, 'method_id', mcash, 'amount', 1500, 'receiver', 'اختبار')))));
    rid := (res->'bookings'->0->>'id')::uuid;
    INSERT INTO r VALUES ('S2 كاش 1,500 + 1,000 عند المورد على 2,000', pg_temp.left_(rid) = 0 AND pg_temp.bal(cust) - b0 = -500
        AND pg_temp.acc(net) = n0 AND ops_private.sup_collect_recorded(rid) = 1000,
      format('الباقي %s · رصيده اتغير %s · اتسجل عند المورد %s · NET %s', pg_temp.left_(rid), pg_temp.bal(cust) - b0,
             ops_private.sup_collect_recorded(rid), pg_temp.acc(net) - n0));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('S2', false, e); END;

  -- S3
  BEGIN
    b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln),
             'payment', jsonb_build_object('due_date', '', 'rest_way', '', 'payments', jsonb_build_array(
                jsonb_build_object('account_id', bank, 'method_id', mbank, 'amount', 2300, 'transfer_ref', 'TEST-NOW')))));
    rid := (res->'bookings'->0->>'id')::uuid;
    -- finance confirms the transfer(s)
    PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true),
            set_config('request.jwt.claims', json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
    FOR x IN SELECT c.document_id FROM fin_transfer_checks c WHERE c.reservation_id = rid LOOP
      PERFORM public.transfer_verify(x, true, 'اختبار');
    END LOOP;
    PERFORM set_config('request.jwt.claim.sub', emp::text, true),
            set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
    INSERT INTO r VALUES ('S3 تحويل +300', pg_temp.left_(rid) = 0 AND pg_temp.bal(cust) - b0 = -300,
      format('الباقي %s · رصيده اتغير %s بعد التأكيد · إيصالات %s', pg_temp.left_(rid), pg_temp.bal(cust) - b0,
             (SELECT count(*) FROM fin_transfer_checks WHERE reservation_id = rid)));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('S3', false, e); END;

  -- S4: a booking that waited (as if for the GM), paid at the supplier; sending it records the money
  BEGIN
    b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', '', 'rest_way', '')));
    rid := (res->'bookings'->0->>'id')::uuid;
    UPDATE hotel_bookings SET stage = 'awaiting' WHERE reservation_id = rid;
    UPDATE reservation_payment_plans SET hotel_amount = 1200, hotel_paid_now = 1200 WHERE reservation_id = rid;
    INSERT INTO r VALUES ('S4a وهو مستني: الدفع عند المورد بيتحسب دفعة للإرسال', ops_private.hb_payment_block(rid) IS NULL,
      coalesce(ops_private.hb_payment_block(rid), ''));
    PERFORM ops_private.hb_direct_send(rid, '');
    INSERT INTO r VALUES ('S4 اتسجل أول ما اتبعت', pg_temp.left_(rid) = 800
        AND (SELECT hotel_paid_now FROM reservation_payment_plans WHERE reservation_id = rid) = 0
        AND ops_private.sup_collect_recorded(rid) = 1200,
      format('الباقي %s · اتسجل عند المورد %s', pg_temp.left_(rid), ops_private.sup_collect_recorded(rid)));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('S4', false, e); END;

  -- S5b: the normal recording still needs the permission
  -- S6
  BEGIN
    b0 := pg_temp.bal(cust);
    res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(),
             'lines', jsonb_build_array(ln || jsonb_build_object('payment', jsonb_build_object('arrival', 0, 'hotel', 2000, 'supplier_now', 500))),
             'payment', jsonb_build_object('payments', '[]'::jsonb, 'due_date', (t + 20)::text, 'rest_way', 'hotel')));
    x := (res->'bookings'->0->>'id')::uuid;
    INSERT INTO r VALUES ('S6 500 دلوقتي + 1,500 عند المورد بعدين', ops_private.sup_collect_recorded(x) = 500
        AND ops_private.sup_collect_planned(x) = 1500 AND pg_temp.left_(x) = 1500
        AND (SELECT hotel_document_id IS NULL AND hotel_amount = 2000 FROM reservation_payment_plans WHERE reservation_id = x)
        -- he still owes the 1,500 he'll pay at the supplier
        AND pg_temp.bal(cust) - b0 = 1500 AND pg_temp.acc(net) = n0,
      format('اتسجل %s · لسه عند المورد %s · الباقي على الحجز %s · رصيده اتغير %s', ops_private.sup_collect_recorded(x),
             ops_private.sup_collect_planned(x), pg_temp.left_(x), pg_temp.bal(cust) - b0));
    -- later the 1,500 is collected there (by someone with the permission)
    PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true),
            set_config('request.jwt.claims', json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
    PERFORM ops_private.supplier_collect_record(x, 1500, 'اختبار');
    PERFORM set_config('request.jwt.claim.sub', emp::text, true),
            set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
    INSERT INTO r VALUES ('S6b الـ 1,500 اتسجلوا بعدين', ops_private.sup_collect_recorded(x) = 2000 AND pg_temp.left_(x) = 0
        AND ops_private.sup_collect_planned(x) = 0 AND pg_temp.bal(cust) = b0 AND pg_temp.acc(net) = n0,
      format('اتسجل %s · الباقي %s · رصيده اتغير %s', ops_private.sup_collect_recorded(x), pg_temp.left_(x), pg_temp.bal(cust) - b0));
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; INSERT INTO r VALUES ('S6', false, e); END;

  BEGIN
    PERFORM ops_private.supplier_collect_record(rid, 100, 'اختبار');
    INSERT INTO r VALUES ('S5b التسجيل العادي لسه محتاج الصلاحية', false, 'اتسجل من غير صلاحية');
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT;
    INSERT INTO r VALUES ('S5b التسجيل العادي لسه محتاج الصلاحية', e LIKE '%صلاحية%', e); END;

  INSERT INTO r VALUES ('Z NET-EGP', pg_temp.acc(net) = n0, format('%s → %s', n0, pg_temp.acc(net)));
END $$;

DO $$ DECLARE q record; BEGIN
  FOR q IN SELECT s.schemaname, s.sequencename, s.last_value AS was FROM seq_snap s JOIN pg_sequences p USING (schemaname, sequencename)
            WHERE p.last_value IS DISTINCT FROM s.last_value LOOP
    IF q.was IS NULL THEN PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), 1, false);
    ELSE PERFORM setval(format('%I.%I', q.schemaname, q.sequencename), q.was, true); END IF;
  END LOOP;
END $$;
SELECT k, ok, info FROM r ORDER BY k;
ROLLBACK;
