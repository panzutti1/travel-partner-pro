-- No «حجز مبدئي», optional confirmation, cancel with fees. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','dc.sales@test.invalid','{"full_name":"Booker"}',now(),now());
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
       set_config('t.m',(SELECT id::text FROM payment_methods WHERE code='cash' LIMIT 1),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; rid uuid; st text; x jsonb; e text;
BEGIN
  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
    'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'DC أحمد', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'DC Lagoon',
       'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 10, 'check_out', t + 12,
       'meal_plan', 'AI', 'currency', 'EGP',
       'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))))));
  rid := (res->'bookings'->0->>'id')::uuid;
  st := (pg_temp.q(format('SELECT stage FROM hotel_bookings WHERE reservation_id = %L', rid)))->>'stage';
  PERFORM pg_temp.ok('01 a new booking goes straight to the supplier, no payment', st = 'hotel_confirmation', st);
  PERFORM public.hotel_booking_hotel_confirm(rid, '');
  st := (pg_temp.q(format('SELECT stage FROM hotel_bookings WHERE reservation_id = %L', rid)))->>'stage';
  PERFORM pg_temp.ok('02 confirmed with no number and no papers', st = 'confirmed', st);
  PERFORM public.hotel_booking_set_confirmation(rid, 'CNF-77');
  PERFORM pg_temp.ok('03 the number is added later',
    (pg_temp.q(format('SELECT confirmation_no FROM reservation_extras e JOIN hotel_bookings b ON b.extra_id = e.id WHERE b.reservation_id = %L', rid)))->>'confirmation_no' = 'CNF-77');
  -- customer pays 1500 of 2000
  e := pg_temp.err(format($q$SELECT public.hotel_booking_record_payment(_key => gen_random_uuid(), _reservation => %L, _amount => 1500, _account => %L, _method => %L, _receiver => 'DC')$q$,
        rid, current_setting('t.acc'), current_setting('t.m')));
  PERFORM pg_temp.ok('03b customer pays 1500', e IS NULL, e);
  e := pg_temp.err(format($q$SELECT public.hotel_booking_cancel_settle(%L, '', 500, 300)$q$, rid));
  PERFORM pg_temp.ok('04 a reason is required', e LIKE '%سبب%', e);
  e := pg_temp.err(format($q$SELECT public.hotel_booking_cancel_settle(%L, 'x', 2500, 0)$q$, rid));
  PERFORM pg_temp.ok('05 the customer fee is at most the booking price', e LIKE '%أكبر من سعر%', e);
  x := public.hotel_booking_cancel_settle(rid, 'العميل ألغى قبل السفر', 500, 300);
  PERFORM pg_temp.ok('06 paid 1500, fee 500 → 1000 back to the customer', (x->>'back_to_customer')::numeric = 1000, x::text);
  x := pg_temp.q(format('SELECT t.sell_total, t.cost_total, b.stage, fin_private.cust_paid(%1$L, ''EGP'') paid
                          FROM reservation_line_totals t JOIN hotel_bookings b ON b.reservation_id = t.reservation_id
                         WHERE t.reservation_id = %1$L', rid));
  PERFORM pg_temp.ok('07 the line now sells 500 and costs 300; booking cancelled; 500 stays paid on it',
    (x->>'sell_total')::numeric = 500 AND (x->>'cost_total')::numeric = 300 AND x->>'stage' = 'cancelled' AND (x->>'paid')::numeric = 500, x::text);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'DIRECT + CANCEL RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
