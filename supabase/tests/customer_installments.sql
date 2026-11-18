-- Customer instalments («على كذا دفعة»): booking, payments filling them, edits, late warnings. ROLLBACK-ONLY.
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
    'passengers', jsonb_build_array(jsonb_build_object('name', 'IN أحمد', 'phone', '', 'type', 'adult')));
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'IN Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('installments', jsonb_build_array(
              jsonb_build_object('date', t + 5, 'amount', 800, 'way', 'transfer'),
              jsonb_build_object('date', t + 30, 'amount', 1000, 'way', 'cash'))))));
  PERFORM pg_temp.ok('01 instalments that do not add up are refused', e LIKE '%لازم يساوي%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('installments', jsonb_build_array(
              jsonb_build_object('date', t + 5, 'amount', 1000, 'way', 'arrival'),
              jsonb_build_object('date', t + 30, 'amount', 1000, 'way', 'cash'))))));
  PERFORM pg_temp.ok('02 on arrival without an arrival part is refused', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)',
         base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('installments', jsonb_build_array(
              jsonb_build_object('date', t - 1, 'amount', 1000, 'way', 'transfer'),
              jsonb_build_object('date', t + 30, 'amount', 1000, 'way', 'cash'))))));
  PERFORM pg_temp.ok('03 a date in the past is refused', e LIKE '%النهارده أو بعده%', e);

  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('installments', jsonb_build_array(
              jsonb_build_object('date', t + 30, 'amount', 1200, 'way', 'cash'),
              jsonb_build_object('date', t + 5, 'amount', 800, 'way', 'transfer', 'note', 'أول دفعة')))));
  rid := (res->'bookings'->0->>'id')::uuid;
  x := public.booking_installments(rid);
  PERFORM pg_temp.ok('04 booked with 2 instalments, sorted by date, next = the first',
    jsonb_array_length(x->'items') = 2 AND x->'items'->0->>'way' = 'transfer' AND x->'next'->>'date' = (t + 5)::text
    AND (x->>'left')::numeric = 2000 AND x->>'can_edit' = 'true', x::text);
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('05 the booking''s pay date / way follow the next instalment',
    x->'customer_due'->>'date' = (t + 5)::text AND x->'customer_due'->>'way' = 'transfer', (x->'customer_due')::text);

  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), rid, 800, current_setting('t.acc')::uuid,
    current_setting('t.m')::uuid, '', 'IN');
  x := public.booking_installments(rid);
  PERFORM pg_temp.ok('06 a payment fills the first instalment',
    x->'items'->0->>'status' = 'paid' AND x->'items'->1->>'status' = 'due' AND x->'next'->>'date' = (t + 30)::text, x::text);
  x := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('07 the next date moved by itself', x->'customer_due'->>'date' = (t + 30)::text
    AND x->'customer_due'->>'way' = 'cash', (x->'customer_due')::text);

  e := pg_temp.err(format('SELECT public.booking_set_customer_installments(%L, %L::jsonb, %L)', rid,
         jsonb_build_array(jsonb_build_object('date', t + 10, 'amount', 600, 'way', 'transfer'),
                           jsonb_build_object('date', t + 40, 'amount', 500, 'way', 'cash')), 'x'));
  PERFORM pg_temp.ok('08 an edit must cover what is left', e LIKE '%لازم يساوي%', e);
  x := public.booking_set_customer_installments(rid,
         jsonb_build_array(jsonb_build_object('date', t + 10, 'amount', 600, 'way', 'transfer'),
                           jsonb_build_object('date', t + 40, 'amount', 600, 'way', 'cash')), 'العميل طلب يقسم');
  PERFORM pg_temp.ok('09 edit keeps the paid one and adds the new ones',
    jsonb_array_length(x->'items') = 3 AND x->'items'->0->>'status' = 'paid' AND x->'next'->>'date' = (t + 10)::text, x::text);
  PERFORM pg_temp.ok('10 every change is logged',
    (SELECT count(*) FROM reservation_events WHERE reservation_id = rid AND event = 'installments_set') = 2
    AND EXISTS (SELECT 1 FROM reservation_events WHERE reservation_id = rid AND event = 'installments_set' AND reason = 'العميل طلب يقسم'));
  PERFORM set_config('t.rid', rid::text, true);
  PERFORM set_config('t.anchor', (x->>'anchor'), true);
END $$;
RESET ROLE;
SELECT pg_temp.ok('11 old rows kept, marked replaced',
  (SELECT count(*) FROM customer_installments WHERE current_setting('t.rid')::uuid = ANY(reservation_ids) AND replaced_at IS NOT NULL) = 1);
SELECT pg_temp.ok('12 rows cannot be deleted',
  pg_temp.err(format('DELETE FROM customer_installments WHERE anchor_id = %L', current_setting('t.anchor'))) LIKE '%مابتتمسحش%');
-- a late instalment (written straight in: a past date can't be typed)
UPDATE customer_installments SET replaced_at = now() WHERE anchor_id = current_setting('t.anchor')::uuid AND replaced_at IS NULL AND way = 'transfer';
INSERT INTO customer_installments(anchor_id, reservation_ids, seq, due_date, amount, currency, way)
VALUES (current_setting('t.anchor')::uuid, ARRAY[current_setting('t.rid')::uuid], 9, ops_private.hb_today() - 3, 600, 'EGP', 'transfer');
SET LOCAL ROLE authenticated;
DO $$ DECLARE x jsonb; l jsonb; rid uuid := current_setting('t.rid')::uuid;
BEGIN
  x := public.booking_installments(rid);
  PERFORM pg_temp.ok('13 a past unpaid instalment is late (warning)', (x->>'late_count')::int = 1
    AND (x->>'late_amount')::numeric = 600, x::text);
  l := public.installments_late();
  PERFORM pg_temp.ok('14 it shows in the late list', EXISTS (SELECT 1 FROM jsonb_array_elements(l) e
    WHERE (e->>'reservation_id')::uuid = rid AND (e->>'days')::int = 3), l::text);
  PERFORM public.booking_set_customer_due(rid, ops_private.hb_today() + 9, 'cash');
  PERFORM pg_temp.ok('15 one date set by hand ends the schedule',
    public.booking_installments(rid) IS NULL AND (public.hotel_booking_detail(rid)->'customer_due'->>'date') = (ops_private.hb_today() + 9)::text);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'INSTALMENT RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
