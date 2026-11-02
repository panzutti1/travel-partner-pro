-- Payment terms («شروط الدفع»): minimum to us before sending, collection on arrival in a cashbox
-- (confirmed by its custodian), part paid at the hotel (recorded at check-in). ROLLBACK-ONLY.
-- Hotel: sell DBL 1000/night, cost 700/night → 2 nights: sell 2000, cost 1400.
-- Terms: 20% before sending, rest may be collected on arrival in «UB خزنة الغردقة», at most 50% at the hotel.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','pt.sales@test.invalid','{"full_name":"PT Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5222222-2222-4222-8222-222222222222','authenticated','authenticated','pt.buy@test.invalid','{"full_name":"PT Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5333333-3333-4333-8333-333333333333','authenticated','authenticated','pt.cash@test.invalid','{"full_name":"PT Cashier"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5444444-4444-4444-8444-444444444444','authenticated','authenticated','pt.fin@test.invalid','{"full_name":"PT Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','sales'), ('f5222222-2222-4222-8222-222222222222','purchasing'),
 ('f5333333-3333-4333-8333-333333333333','viewer'), ('f5444444-4444-4444-8444-444444444444','finance');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'PT Sea Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'PT Sea', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TPT-1', 'CRPT-1' FROM public.parties p WHERE p.name='PT Sea Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.cash_accounts(code,name,kind,currency,custodian_id) VALUES
  ('PT-HRG','UB خزنة الغردقة','cashbox','EGP','f5333333-3333-4333-8333-333333333333'),
  ('PT-BK','PT Bank','bank','EGP',NULL);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.money(_r uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('due', m.due, 'paid', m.paid,
    'sup_paid', fin_private.sup_paid(_r, ops_private.pay_supplier(_r), 'EGP'), 'stage', (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _r))
  FROM ops_private.hb_money(_r) m $$;
CREATE FUNCTION pg_temp.book(_arrival numeric, _hotel numeric, _pay numeric) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.unified_booking_create(jsonb_build_object(
    'idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
    'new_customer', jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'kind', 'individual'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'),
       'check_in', ops_private.hb_today(), 'check_out', ops_private.hb_today() + 2, 'meal_plan', 'BB',
       'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[0]]'::jsonb)),
       'payment', jsonb_build_object('arrival', _arrival, 'hotel', _hotel))),
    'payment', jsonb_build_object('payments', CASE WHEN _pay > 0 THEN jsonb_build_array(jsonb_build_object(
       'account_id', current_setting('t.bank'), 'method_id', (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'),
       'amount', _pay, 'transfer_ref', 'TRX-PT-1')) ELSE '[]'::jsonb END))) $$;

DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='PT Sea'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='PT Sea');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='PT Sea'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='PT-HRG'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='PT-BK'),true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('01 sales cannot set payment terms',
  pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","min_prepay_pct":10}')$f$, current_setting('t.x'))) LIKE '%للتعاقدات%');

SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('02 the arrival account must be a cashbox',
  pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","arrival_account_id":"%s"}')$f$, current_setting('t.x'), current_setting('t.bank'))) LIKE '%خزنة%');
SELECT pg_temp.ok('03 contracting saves the hotel terms',
  (public.payment_terms_save(jsonb_build_object('accommodation_id', current_setting('t.x'), 'min_prepay_pct', 20,
     'arrival_account_id', current_setting('t.box'), 'hotel_pay', 'part', 'hotel_max_pct', 50))->>'hotel_max_pct')::numeric = 50);

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('04 the booking page reads the terms',
  (public.payment_terms_lookup(ARRAY[current_setting('t.x')::uuid], '{}')->'hotels'->current_setting('t.x')->>'arrival_account_name') = 'UB خزنة الغردقة');
SELECT pg_temp.ok('05 later parts may not eat the 20% minimum',
  pg_temp.err('SELECT pg_temp.book(1000, 700, 0)') LIKE '%مقدم 20.00 \% على الأقل%', pg_temp.err('SELECT pg_temp.book(1000, 700, 0)'));
SELECT pg_temp.ok('06 at the hotel at most 50%',
  pg_temp.err('SELECT pg_temp.book(0, 1100, 0)') LIKE '%أقصى مبلغ يتدفع في الفندق%');

-- 400 by transfer now, 900 on arrival in the cashbox, 700 at the hotel
SELECT set_config('t.rid', (pg_temp.book(900, 700, 400)->'bookings'->0->>'id'), true);
SELECT pg_temp.ok('07 the plan is stored with the booking',
  (SELECT p->>'prepay_min' = '400.00' AND p->>'arrival_amount' = '900.00' AND p->>'hotel_amount' = '700.00' AND p->>'confirmed' = '0'
     FROM (SELECT public.hotel_booking_detail(current_setting('t.rid')::uuid)->'payment_plan' AS p) x),
  (public.hotel_booking_detail(current_setting('t.rid')::uuid)->'payment_plan')::text);
SELECT pg_temp.ok('08 not sent while the 20% transfer waits for finance',
  pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', current_setting('t.rid'))) LIKE '%المقدم المطلوب%مستني تأكيد الحسابات%');

SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.transfer_verify((SELECT document_id FROM public.transfer_checks('pending', 'TRX-PT-1') LIMIT 1), true, '');
SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('09 sent once the minimum is confirmed',
  pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', current_setting('t.rid'))) IS NULL);
SELECT public.hotel_booking_hotel_confirm(current_setting('t.rid')::uuid, 'PT-CNF');

SELECT public.arrival_collect(gen_random_uuid(), current_setting('t.rid')::uuid, 900, 'PT أحمد', '');
SELECT pg_temp.ok('10 the arrival collection waits for the custodian',
  (SELECT count(*) = 1 FROM jsonb_array_elements(public.arrivals_board(NULL, 'PT')->'rows') r WHERE jsonb_array_length(r->'pending') = 1)
  AND (pg_temp.q(format($q$SELECT count(*) AS n FROM public.fin_transfer_checks WHERE reservation_id = %L AND kind = 'cashbox' AND status = 'pending'$q$, current_setting('t.rid')))->>'n') = '1');
SELECT set_config('t.doc', (SELECT r->'pending'->0->>'document_id' FROM jsonb_array_elements(public.arrivals_board(NULL, 'PT')->'rows') r LIMIT 1), true);
SELECT pg_temp.ok('11 sales cannot confirm the cashbox',
  pg_temp.err(format('SELECT public.cashbox_confirm(%L, true, %L)', current_setting('t.doc'), '')) LIKE '%مسؤول الخزنة%');
SELECT pg_temp.ok('12 check-in is not blocked by the cashbox confirmation; it records the hotel part',
  pg_temp.err(format('SELECT public.hotel_booking_check_in(%L, %L)', current_setting('t.rid'), '')) IS NULL
  AND (pg_temp.money(current_setting('t.rid')::uuid)->>'paid')::numeric = 2000
  AND (pg_temp.money(current_setting('t.rid')::uuid)->>'sup_paid')::numeric = 700,
  pg_temp.money(current_setting('t.rid')::uuid)::text);

SELECT set_config('request.jwt.claim.sub', 'f5333333-3333-4333-8333-333333333333', true);
SELECT pg_temp.ok('13 the custodian sees his cashbox and confirms',
  jsonb_array_length(public.arrivals_board(NULL, '')->'accounts') = 1
  AND pg_temp.err(format('SELECT public.cashbox_confirm(%L, true, %L)', current_setting('t.doc'), '')) IS NULL
  AND (pg_temp.q(format('SELECT status FROM public.fin_transfer_checks WHERE document_id = %L', current_setting('t.doc')))->>'status') = 'confirmed');

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
