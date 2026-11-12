-- «الدفع» in «إنشاء حجز»: nothing now needs a date; any amount now; the rest needs a date. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','pd.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true),
       set_config('t.acc',(SELECT id::text FROM cash_accounts WHERE kind='cashbox' AND currency='EGP' AND is_active ORDER BY name LIMIT 1),true),
       set_config('t.m',(SELECT id::text FROM payment_methods WHERE kind='cash' LIMIT 1),true),
       set_config('t.bank',(SELECT id::text FROM cash_accounts WHERE kind<>'cashbox' AND currency='EGP' AND is_active ORDER BY name LIMIT 1),true),
       set_config('t.tm',(SELECT id::text FROM payment_methods WHERE kind NOT IN ('cash','hotel_direct','other') LIMIT 1),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE base jsonb; ln jsonb; res jsonb; rid uuid; e text; x jsonb; t date := ops_private.hb_today();
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PD أحمد', 'phone', '', 'type', 'adult')));
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'PD Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln))));
  PERFORM pg_temp.ok('01 nothing paid and no date → refused', e LIKE '%هيدفع الباقي إمتى%', e);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('due_date', t + 5)));
  rid := (res->'bookings'->0->>'id')::uuid;
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('02 pay later with a date: booked and sent, the date on the booking',
    x->>'stage' = 'hotel_confirmation' AND x->'customer_due'->>'date' = (t + 5)::text, (x->'customer_due')::text);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('due_date', t + 3, 'rest_way', 'transfer',
              'payments', jsonb_build_array(jsonb_build_object('account_id', current_setting('t.acc'), 'method_id', current_setting('t.m'),
                                                               'amount', 100, 'receiver', 'PD')))));
  rid := (res->'bookings'->0->>'id')::uuid;
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('03 only 100 now is fine; the rest by transfer on a date',
    (x->>'paid')::numeric = 100 AND x->'customer_due'->>'way' = 'transfer', format('paid %s %s', x->>'paid', x->'customer_due'));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('due_date', t - 1))));
  PERFORM pg_temp.ok('04 a date in the past is refused', e LIKE '%النهارده أو بعده%', e);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('payments', jsonb_build_array(jsonb_build_object('account_id', current_setting('t.bank'),
              'method_id', current_setting('t.tm'), 'amount', 2000, 'transfer_ref', 'PD-1')))));
  x := public.hotel_booking_detail((res->'bookings'->0->>'id')::uuid);
  PERFORM pg_temp.ok('07 paid in full by a transfer (waiting for finance) needs no date',
    x->'customer_due'->>'date' IS NULL, format('paid %s', x->>'paid'));
  PERFORM public.booking_set_customer_due(rid, t + 7, 'cash');
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('05 the date / way change later', x->'customer_due'->>'date' = (t + 7)::text AND x->'customer_due'->>'way' = 'cash');
END $$;
RESET ROLE;
SELECT pg_temp.ok('06 no minimum prepayment check left in pay_plan_set',
  position('min_prepay_pct' in pg_get_functiondef('ops_private.pay_plan_set'::regproc)) = 0);
DO $$ BEGIN RAISE EXCEPTION 'PAY DATE RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
