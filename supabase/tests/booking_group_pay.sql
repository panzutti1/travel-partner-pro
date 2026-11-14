-- «سجّل دفعة» on the booking page: public.booking_group_pay. Run inside BEGIN … ROLLBACK.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','gp.sales@test.invalid','{"full_name":"Booker"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true),
       set_config('t.box',(SELECT id::text FROM cash_accounts WHERE kind='cashbox' AND currency='EGP' AND is_active ORDER BY name LIMIT 1),true),
       set_config('t.cm',(SELECT id::text FROM payment_methods WHERE kind='cash' LIMIT 1),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE ln jsonb; res jsonb; k uuid := gen_random_uuid(); x jsonb; y jsonb; t date := ops_private.hb_today(); e text; pay jsonb;
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'GP Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'GP أحمد', 'phone', '', 'type', 'adult')), 'idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln, ln || jsonb_build_object('hotel_name', 'GP Second', 'check_in', t + 25, 'check_out', t + 27)),
    'payment', jsonb_build_object('due_date', t + 5)));
  pay := jsonb_build_object('payments', jsonb_build_array(jsonb_build_object('account_id', current_setting('t.box'),
    'method_id', current_setting('t.cm'), 'amount', 2500, 'receiver', 'أحمد')));
  -- from the second service's page: still the whole booking, earliest first
  PERFORM public.booking_group_pay(k, (res->'bookings'->1->>'id')::uuid, pay);
  x := public.hotel_booking_detail((res->'bookings'->0->>'id')::uuid);
  y := public.hotel_booking_detail((res->'bookings'->1->>'id')::uuid);
  PERFORM pg_temp.ok('01 first service paid in full', (x->>'paid')::numeric = 2000, x->>'paid');
  PERFORM pg_temp.ok('02 the rest on the second', (y->>'paid')::numeric = 500, y->>'paid');
  PERFORM public.booking_group_pay(k, (res->'bookings'->1->>'id')::uuid, pay);
  y := public.hotel_booking_detail((res->'bookings'->1->>'id')::uuid);
  PERFORM pg_temp.ok('03 same key does not pay twice', (y->>'paid')::numeric = 500, y->>'paid');
  e := pg_temp.err(format('SELECT public.booking_group_pay(%L, %L, %L::jsonb)', gen_random_uuid(), res->'bookings'->0->>'id',
    jsonb_set(pay, '{payments,0,amount}', '2000')));
  PERFORM pg_temp.ok('04 more than what is left refused', e LIKE '%أكبر من الباقي%', e);
  e := pg_temp.err(format('SELECT public.booking_group_pay(%L, %L, %L::jsonb)', gen_random_uuid(), res->'bookings'->0->>'id',
    jsonb_set(pay, '{payments,0,amount}', '0')));
  PERFORM pg_temp.ok('05 nothing typed refused', e LIKE '%اكتب المبلغ%', e);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
