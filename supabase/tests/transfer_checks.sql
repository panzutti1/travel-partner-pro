-- Transfer verification («تأكيد التحويلات»). ROLLBACK-ONLY.
-- Sell DBL 1000/night. A: arrival today+3, 2 nights, 2 DBL = 4000. B: arrival today, 1 night, 1 DBL = 1000.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','b1111111-1111-4111-8111-111111111111','authenticated','authenticated','tc.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b2222222-2222-4222-8222-222222222222','authenticated','authenticated','tc.fin@test.invalid','{"full_name":"Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('b1111111-1111-4111-8111-111111111111','sales'), ('b2222222-2222-4222-8222-222222222222','finance');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'TC Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'TC عميل', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'TC Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TTC-1', 'CRTC-1' FROM public.parties p WHERE p.name='TC Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TC Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'TC Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('TCBK','TC بنك','bank','EGP'), ('TCCB','TC خزينة','cashbox','EGP');
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='TC Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='TC Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='TC Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='TC عميل'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='TCBK'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='TCCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.doc(_ref text) RETURNS uuid LANGUAGE sql AS $$
  SELECT t.document_id FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id WHERE d.transfer_ref = _ref $$;
SET LOCAL ROLE authenticated;

-- ---------------- booking team records payments
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; e text;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 3, t + 5, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2, 'guest_names', '["أ","ب"]'::jsonb)),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.a', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 1000, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'محمد');
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 3000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-OK', '');
  PERFORM pg_temp.ok('01 only the bank transfer waits for finance (cash does not)',
    (SELECT count(*) FROM public.fin_transfer_checks WHERE reservation_id = (res->>'id')::uuid) = 1
    AND (public.hotel_booking_detail((res->>'id')::uuid)->>'pending_transfers')::int = 1);
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t, t + 1, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', '["ج"]'::jsonb)),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.b', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 1000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-FAKE', '');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-1');
  PERFORM pg_temp.ok('02 unconfirmed transfer does not stop the booking (sent + confirmed by hotel)',
    (SELECT section FROM public.hotel_booking_board('') WHERE reservation_id = (res->>'id')::uuid) = 'checkin');
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in(%L)', res->>'id'));
  PERFORM pg_temp.ok('03 check-in waits for transfer confirmation', e LIKE '%الحسابات%', e);
  e := pg_temp.err('SELECT count(*) FROM public.transfer_checks(''pending'', '''')');
  PERFORM pg_temp.ok('04 booking team cannot open the verification list', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.transfer_verify(%L, true)', pg_temp.doc('TR-OK')));
  PERFORM pg_temp.ok('05 booking team cannot verify', e IS NOT NULL, e);
END $$;

-- ---------------- finance verifies
SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE e text; bal numeric; d jsonb;
BEGIN
  PERFORM pg_temp.ok('06 finance sees 2 pending transfers with booking, hotel, account and recorder',
    (SELECT count(*) FROM public.transfer_checks('pending', '') WHERE hotel_name = 'TC Palm') = 2
    AND EXISTS (SELECT 1 FROM public.transfer_checks('pending', 'TR-OK') WHERE hotel_name = 'TC Palm' AND account_name = 'TC بنك' AND recorded_by = 'Booker' AND NOT own));
  PERFORM public.transfer_verify(pg_temp.doc('TR-OK'), true, '');
  d := public.hotel_booking_detail(current_setting('t.a')::uuid);
  PERFORM pg_temp.ok('07 received → «تم تأكيد التحويل» on the booking, paid unchanged',
    (d->>'pending_transfers')::int = 0 AND (d->>'paid')::numeric = 4000
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(d->'payments') p WHERE p->>'check' = 'confirmed' AND p->>'checked_by' = 'Finance'));
  e := pg_temp.err(format('SELECT public.transfer_verify(%L, false, %L)', pg_temp.doc('TR-OK'), 'x'));
  PERFORM pg_temp.ok('08 a reviewed transfer cannot be reviewed again', e LIKE '%من قبل%', e);
  e := pg_temp.err(format('SELECT public.transfer_verify(%L, false, %L)', pg_temp.doc('TR-FAKE'), ' '));
  PERFORM pg_temp.ok('09 rejecting needs a reason', e LIKE '%سبب%', e);
  PERFORM public.transfer_verify(pg_temp.doc('TR-FAKE'), false, 'الرقم غير موجود في كشف الحساب');
  d := public.hotel_booking_detail(current_setting('t.b')::uuid);
  SELECT sum(direction * amount) INTO bal FROM public.fin_cash_movements WHERE cash_account_id = current_setting('t.bank')::uuid;
  PERFORM pg_temp.ok('10 not received → receipt reversed: booking paid 0, due again, bank +3000 only',
    (d->>'paid')::numeric = 0 AND (d->>'outstanding')::numeric = 1000 AND bal = 3000
    AND (SELECT status FROM public.fin_documents WHERE id = pg_temp.doc('TR-FAKE')) = 'reversed', bal::text);
  PERFORM pg_temp.ok('11 booking shows the rejected transfer with the reason; flags count it',
    d->'rejected_transfers'->0->>'reason' = 'الرقم غير موجود في كشف الحساب'
    AND (SELECT rejected_transfers FROM public.hotel_booking_flags() WHERE reservation_id = current_setting('t.b')::uuid) = 1
    AND EXISTS (SELECT 1 FROM public.reservation_events WHERE reservation_id = current_setting('t.b')::uuid AND event = 'transfer_rejected'));
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.b')::uuid, 1000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'TR-FIN', '');
  PERFORM pg_temp.ok('12 finance sees its own transfer as reviewable', NOT (SELECT own FROM public.transfer_checks('pending', 'TR-FIN')));
END $$;

SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in(%L)', current_setting('t.b')));
  PERFORM pg_temp.ok('13 the new transfer is pending again → check-in still waits', e LIKE '%الحسابات%', e);
END $$;

SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$
BEGIN
  PERFORM public.transfer_verify(pg_temp.doc('TR-FIN'), true, '');
  PERFORM pg_temp.ok('14 finance confirms a transfer it recorded itself (allowed since 2026-10-28)',
    (SELECT status FROM public.fin_transfer_checks WHERE document_id = pg_temp.doc('TR-FIN')) = 'confirmed');
END $$;

SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$
BEGIN
  PERFORM public.hotel_booking_check_in(current_setting('t.b')::uuid, '');
  PERFORM pg_temp.ok('15 all transfers reviewed → check-in allowed',
    (SELECT stage FROM public.hotel_bookings WHERE reservation_id = current_setting('t.b')::uuid) = 'checked_in');
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
