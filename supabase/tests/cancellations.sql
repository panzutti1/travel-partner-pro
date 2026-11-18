-- «الإلغاء»: the booking is cancelled at once, the money waits for finance / the GM. ROLLBACK-ONLY.
-- uses cancellation_decide (migrations 20261118150042 + cancellation_decide)
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c5555555-5555-4555-8555-555555555555','authenticated','authenticated','cx.sales@test.invalid','{"full_name":"CX Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c6666666-6666-4666-8666-666666666666','authenticated','authenticated','cx.fin@test.invalid','{"full_name":"CX Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c5555555-5555-4555-8555-555555555555','sales'), ('c6666666-6666-4666-8666-666666666666','finance');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', _u, true) $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true),
       set_config('t.acc',(SELECT id::text FROM cash_accounts WHERE kind='cashbox' AND currency='EGP' AND is_active ORDER BY name LIMIT 1),true),
       set_config('t.m',(SELECT id::text FROM payment_methods WHERE code='cash' LIMIT 1),true),
       set_config('t.gm',(SELECT p.id::text FROM profiles p JOIN access_assignments a ON a.user_id = p.id
                           WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1),true);
-- the customer's old open withdrawals would block a refund request in this test
UPDATE public.transfer_requests SET status = 'cancelled' WHERE party_id = current_setting('t.c')::uuid
   AND purpose = 'customer_withdrawal' AND status IN ('pending', 'approved');
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_user('c5555555-5555-4555-8555-555555555555');
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; rid uuid; rid2 uuid; x jsonb; e text; n int; bal0 numeric; bal numeric;
BEGIN
  FOR n IN 1..2 LOOP
    res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
      'payment', jsonb_build_object('due_date', t + 5, 'rest_way', 'transfer'),
      'customer_id', current_setting('t.c'),
      'passengers', jsonb_build_array(jsonb_build_object('name', 'CX أحمد', 'phone', '', 'type', 'adult')),
      'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'CX Lagoon',
         'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 10, 'check_out', t + 12,
         'meal_plan', 'AI', 'currency', 'EGP',
         'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))))));
    IF n = 1 THEN rid := (res->'bookings'->0->>'id')::uuid; ELSE rid2 := (res->'bookings'->0->>'id')::uuid; END IF;
  END LOOP;
  PERFORM public.hotel_booking_record_payment(_key => gen_random_uuid(), _reservation => rid, _amount => 1500,
          _account => current_setting('t.acc')::uuid, _method => current_setting('t.m')::uuid, _receiver => 'CX');
  PERFORM public.hotel_booking_record_payment(_key => gen_random_uuid(), _reservation => rid2, _amount => 2000,
          _account => current_setting('t.acc')::uuid, _method => current_setting('t.m')::uuid, _receiver => 'CX');

  x := public.hotel_booking_cancel_settle(rid, 'العميل ألغى', 0, 0);
  PERFORM pg_temp.ok('01 a zero fee is accepted and the booking is cancelled at once',
    (pg_temp.q(format('SELECT stage FROM hotel_bookings WHERE reservation_id = %L', rid)))->>'stage' = 'cancelled', x::text);
  x := pg_temp.q(format('SELECT status, sell, cost, paid, proposed_customer_fee f FROM cancellation_settlements WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('02 a pending settlement keeps price, cost and what was paid',
    x->>'status' = 'pending' AND (x->>'sell')::numeric = 2000 AND (x->>'cost')::numeric = 1400 AND (x->>'paid')::numeric = 1500, x::text);
  e := pg_temp.err('SELECT public.cancellations_list()');
  PERFORM pg_temp.ok('03 the booking team cannot open «الإلغاء»', e LIKE '%للحسابات%', e);
  e := pg_temp.err(format($q$SELECT public.cancellation_decide(%L, 0, 0, 'balance')$q$, rid));
  PERFORM pg_temp.ok('04 nor settle it', e LIKE '%للحسابات%', e);

  PERFORM public.hotel_booking_cancel_settle(rid2, 'الفندق اتقفل', 300, 200);

  PERFORM pg_temp.as_user('c6666666-6666-4666-8666-666666666666');
  x := public.cancellations_list();
  PERFORM pg_temp.ok('05 finance sees both pending', jsonb_array_length(x) >= 2
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(x) i WHERE i->>'reservation_id' = rid::text), jsonb_array_length(x)::text);
  e := pg_temp.err(format($q$SELECT public.cancellation_decide(%L, 2500, 0, 'balance')$q$, rid));
  PERFORM pg_temp.ok('06 the fee is at most the price', e LIKE '%أكبر من سعر%', e);
  e := pg_temp.err(format($q$SELECT public.cancellation_decide(%L, 0, 0, 'x')$q$, rid));
  PERFORM pg_temp.ok('07 a way is required', e LIKE '%هتعمل إيه%', e);

  -- booking 1: finance raises the fees to 400 / 250, money stays as balance
  bal0 := fin_private.confirmed_credit(current_setting('t.c')::uuid, 'EGP');
  x := public.cancellation_decide(rid, 400, 250, 'balance', '{}', 'اتفقنا مع العميل');
  PERFORM pg_temp.ok('08 settled: fees changed, status done',
    x->>'status' = 'done' AND (x->>'customer_fee')::numeric = 400 AND (x->>'supplier_fee')::numeric = 250, x::text);
  x := pg_temp.q(format('SELECT t.sell_total, t.cost_total, fin_private.cust_paid(%1$L, ''EGP'') paid FROM reservation_line_totals t WHERE t.reservation_id = %1$L', rid));
  PERFORM pg_temp.ok('09 the line sells 400 / costs 250 and the 400 is taken from his balance',
    (x->>'sell_total')::numeric = 400 AND (x->>'cost_total')::numeric = 250 AND (x->>'paid')::numeric = 400, x::text);
  bal := fin_private.confirmed_credit(current_setting('t.c')::uuid, 'EGP');
  PERFORM pg_temp.ok('10 balance drops by the 400', bal0 - bal = 400, bal0::text || ' → ' || bal::text);
  x := pg_temp.q(format('SELECT count(*) n, max(due_date) d FROM public.supplier_payables() WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('11 the hotel''s 250 is now in «مستحقات الدفع», due today',
    (x->>'n')::int = 1 AND (x->>'d')::date = ops_private.hb_today(), x::text);
  e := pg_temp.err(format($q$SELECT public.cancellation_decide(%L, 0, 0, 'balance')$q$, rid));
  PERFORM pg_temp.ok('12 a done settlement is closed', e LIKE '%اتقفلت%', e);
  e := pg_temp.err(format($q$SELECT public.transfer_request_create(_purpose => 'supplier_deposit', _amount => 250, _description => '', _source_kind => 'bank', _reservation => %L, _currency => 'EGP', _payee_name => 'CX Hotel', _payee_bank => 'CIB', _payee_account => '1234567890')$q$, rid));
  PERFORM pg_temp.ok('13 a supplier deposit may pay the settled fee', e IS NULL, e);

  -- booking 2: finance lowers the customer fee to 100 and refunds 1900 by a transfer request
  x := public.cancellation_decide(rid2, 100, 200, 'refund',
        jsonb_build_object('amount', 1900, 'source_kind', 'bank', 'payee_name', 'CX', 'payee_bank', 'CIB', 'payee_account', '1234567890'), '');
  PERFORM pg_temp.ok('14 refund: a customer withdrawal request is opened', x->>'request_ref' LIKE 'TQ%', x::text);
  x := pg_temp.q(format($q$SELECT amount, purpose, status FROM transfer_requests WHERE party_id = %L AND purpose = 'customer_withdrawal' AND status = 'pending'$q$, current_setting('t.c')));
  PERFORM pg_temp.ok('15 for 1900, pending the GM', (x->>'amount')::numeric = 1900, x::text);
  PERFORM pg_temp.ok('16 the event is logged',
    ((pg_temp.q(format($q$SELECT count(*) n FROM reservation_events WHERE reservation_id = %L AND event = 'cancel_settled'$q$, rid2)))->>'n')::int = 1);

  PERFORM pg_temp.as_user(current_setting('t.gm'));
  PERFORM pg_temp.ok('17 the GM desk lists pending cancellations',
    jsonb_typeof(public.gm_inbox()->'cancels') = 'array'
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.gm_inbox()->'cancels') i WHERE i->>'reservation_id' IN (rid::text, rid2::text)));
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
