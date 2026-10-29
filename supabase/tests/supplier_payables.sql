-- Supplier payables (مستحقات الدفع): what we owe each hotel and by when. ROLLBACK-ONLY.
-- Booking P: 1 DBL × 2 nights at SP Palm, arrival today+10, cost 700/night = 1400 owed. Booking Q stays awaiting.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','sp.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','sp.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','sp.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','finance'),
 ('f4444444-4444-4444-8444-444444444444','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'SP عميل', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'SP Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'SP Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TSP-1', 'CRSP-1' FROM public.parties p WHERE p.name='SP Hotel Own';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SP Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'SP Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('SPCB','SP خزينة','cashbox','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  SELECT id, supplier_party_id INTO h FROM public.accommodations WHERE name = 'SP Palm';
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='SP Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='SP عميل'),true);
SELECT set_config('t.sup',(SELECT id::text FROM public.parties WHERE name='SP Hotel Own'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='SPCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'f1111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'f2222222-2222-4222-8222-222222222222' ELSE 'f4444444-4444-4444-8444-444444444444' END, true) $$;
CREATE FUNCTION pg_temp.events(_e text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM public.reservation_events WHERE reservation_id = current_setting('t.p')::uuid AND event = _e $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; t date := ops_private.hb_today(); e text;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 10, t + 12, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('ضيف'))),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.p', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'أحمد');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-P');
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 20, t + 21, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1)), current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.q', res->>'id', true);
  e := pg_temp.err('SELECT count(*) FROM public.supplier_payables()');
  PERFORM pg_temp.ok('01 the booking team cannot open supplier payables', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.supplier_set_payment_days(%L, 5)', current_setting('t.sup')));
  PERFORM pg_temp.ok('02 the booking team cannot change payment days', e IS NOT NULL, e);
END $$;

SELECT pg_temp.as_('fin');
DO $$ DECLARE p record; t date := ops_private.hb_today();
BEGIN
  SELECT * INTO p FROM public.supplier_payables() WHERE reservation_id = current_setting('t.p')::uuid;
  PERFORM pg_temp.ok('03 a confirmed booking owes the hotel 1400, due 3 days before arrival',
    p.cost = 1400 AND p.paid = 0 AND p.remaining = 1400 AND p.due_date = t + 7 AND p.terms_days = 3 AND NOT p.due_fixed
    AND p.supplier_name = 'SP Hotel Own' AND p.title = 'SP Palm', format('%s %s %s', p.cost, p.due_date, p.terms_days));
  PERFORM pg_temp.ok('04 a booking not sent to the hotel is not owed yet',
    NOT EXISTS (SELECT 1 FROM public.supplier_payables() WHERE reservation_id = current_setting('t.q')::uuid));
END $$;

SELECT pg_temp.as_('buy');
DO $$ DECLARE e text; t date := ops_private.hb_today();
BEGIN
  PERFORM public.supplier_set_payment_days(current_setting('t.sup')::uuid, 7);
  e := pg_temp.err(format('SELECT public.supplier_set_payment_days(%L, 200)', current_setting('t.sup')));
  PERFORM pg_temp.ok('05 payment days are 0–120', e LIKE '%120%', e);
  e := pg_temp.err(format('SELECT public.booking_set_supplier_due(%L, %L)', current_setting('t.p'), t + 1));
  PERFORM pg_temp.ok('06 contracting cannot fix a booking''s payment date', e IS NOT NULL, e);
END $$;

SELECT pg_temp.as_('fin');
DO $$ DECLARE p record; t date := ops_private.hb_today(); e text;
BEGIN
  SELECT * INTO p FROM public.supplier_payables() WHERE reservation_id = current_setting('t.p')::uuid;
  PERFORM pg_temp.ok('07 contracting set 7 days → due 7 days before arrival', p.due_date = t + 3 AND p.terms_days = 7, p.due_date::text);
  PERFORM public.booking_set_supplier_due(current_setting('t.p')::uuid, t + 1, 'الفندق طالب الدفع بدري');
  SELECT * INTO p FROM public.supplier_payables() WHERE reservation_id = current_setting('t.p')::uuid;
  PERFORM pg_temp.ok('08 finance fixes the date for this booking', p.due_date = t + 1 AND p.due_fixed AND pg_temp.events('supplier_due_set') = 1, p.due_date::text);
  PERFORM public.booking_set_supplier_due(current_setting('t.p')::uuid, NULL, '');
  SELECT * INTO p FROM public.supplier_payables() WHERE reservation_id = current_setting('t.p')::uuid;
  PERFORM pg_temp.ok('09 clearing it goes back to the supplier''s days', p.due_date = t + 3 AND NOT p.due_fixed);

  PERFORM public.transfer_request_create('supplier_deposit', 1000, 'جدية للفندق', 'bank', _reservation => current_setting('t.p')::uuid, _payee_account => 'H-1');
  SELECT * INTO p FROM public.supplier_payables() WHERE reservation_id = current_setting('t.p')::uuid;
  PERFORM pg_temp.ok('10 an open transfer request shows as requested, still owed', p.requested = 1000 AND p.remaining = 1400, p.requested::text);
  e := pg_temp.err(format('SELECT public.booking_set_supplier_due(%L, %L)', current_setting('t.q'), t + 1));
  PERFORM pg_temp.ok('11 finance may also fix the date of a booking still awaiting', e IS NULL, e);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
