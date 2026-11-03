-- «جدول الدفع للمورد»: contracting writes when we pay the hotel; every booking sent to it gets its
-- instalments; «مستحقات الدفع» uses the next one. ROLLBACK-ONLY.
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
       'check_in', ops_private.hb_today() + 20, 'check_out', ops_private.hb_today() + 22, 'meal_plan', 'BB',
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


CREATE FUNCTION pg_temp.send(_r text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.hotel_bookings SET stage = 'confirmed', sent_to_hotel_at = now(), hotel_confirmed_at = now() WHERE reservation_id = _r::uuid $$;
CREATE FUNCTION pg_temp.sch(_r text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.sup_schedule(_r::uuid) $$;
GRANT EXECUTE ON FUNCTION pg_temp.ok(text, boolean, text), pg_temp.err(text) TO anon;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('01 sales cannot set the supplier schedule',
  pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","supplier_schedule":[{"anchor":"start","days":-3,"kind":"rest"}]}')$f$, current_setting('t.x'))) IS NOT NULL);
SELECT set_config('t.b0', (pg_temp.book(0, 0, 0)->'bookings'->0->>'id'), true);

SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('02 the schedule is checked: over 100%, two «الباقي», no «الباقي» under 100%',
  pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","supplier_schedule":[{"anchor":"sent","kind":"pct","value":70},{"anchor":"start","kind":"pct","value":40}]}')$f$, current_setting('t.x'))) LIKE '%100%'
  AND pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","supplier_schedule":[{"anchor":"sent","kind":"rest"},{"anchor":"start","kind":"rest"}]}')$f$, current_setting('t.x'))) LIKE '%مرة واحدة%'
  AND pg_temp.err(format($f$SELECT public.payment_terms_save('{"accommodation_id":"%s","supplier_schedule":[{"anchor":"sent","kind":"pct","value":30}]}')$f$, current_setting('t.x'))) LIKE '%الباقي%');
SELECT pg_temp.ok('03 contracting saves: 30% on sending, the rest 7 days before arrival',
  jsonb_array_length(public.payment_terms_save(jsonb_build_object('accommodation_id', current_setting('t.x'),
    'supplier_schedule', '[{"anchor":"sent","days":0,"kind":"pct","value":30},{"anchor":"start","days":-7,"kind":"rest"}]'::jsonb))->'supplier_schedule') = 2);

RESET ROLE;
SELECT pg_temp.send(current_setting('t.b0'));
SELECT pg_temp.ok('04 a booking sent: 420 today, 980 seven days before arrival',
  (pg_temp.sch(current_setting('t.b0'))->'items'->0->>'amount')::numeric = 420
  AND (pg_temp.sch(current_setting('t.b0'))->'items'->0->>'due_date')::date = ops_private.hb_today()
  AND (pg_temp.sch(current_setting('t.b0'))->'items'->1->>'amount')::numeric = 980
  AND (pg_temp.sch(current_setting('t.b0'))->'items'->1->>'due_date')::date = ops_private.hb_today() + 13
  AND (pg_temp.sch(current_setting('t.b0'))->'next'->>'remaining')::numeric = 420,
  pg_temp.sch(current_setting('t.b0'))::text);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('05 «مستحقات الدفع» shows the next instalment date, and finance reads the instalments',
  (SELECT due_date FROM public.supplier_payables() WHERE reservation_id = current_setting('t.b0')::uuid) = ops_private.hb_today()
  AND (public.supplier_schedules(ARRAY[current_setting('t.b0')::uuid])->current_setting('t.b0')->>'remaining')::numeric = 1400);
SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT public.payment_terms_save(jsonb_build_object('accommodation_id', current_setting('t.x'),
    'supplier_schedule', '[{"anchor":"start","days":-30,"kind":"rest"},{"anchor":"start","days":-2,"kind":"pct","value":50}]'::jsonb));
RESET ROLE;
SELECT pg_temp.ok('06 «الباقي» before another instalment takes it (all due 30 days before = already due)',
  jsonb_array_length(pg_temp.sch(current_setting('t.b0'))->'items') = 1
  AND (pg_temp.sch(current_setting('t.b0'))->'items'->0->>'amount')::numeric = 1400);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT public.payment_terms_save(jsonb_build_object('accommodation_id', current_setting('t.x'), 'supplier_schedule', '[]'::jsonb));
RESET ROLE;
SELECT pg_temp.ok('07 no schedule: everything 3 days before arrival (as before)',
  (pg_temp.sch(current_setting('t.b0'))->>'default')::boolean
  AND (pg_temp.sch(current_setting('t.b0'))->'next'->>'due_date')::date = ops_private.hb_today() + 17);
SET LOCAL ROLE anon;
SELECT pg_temp.ok('08 anon gets nothing',
  pg_temp.err(format('SELECT public.supplier_schedules(ARRAY[%L::uuid])', current_setting('t.b0'))) IS NOT NULL);
RESET ROLE;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
