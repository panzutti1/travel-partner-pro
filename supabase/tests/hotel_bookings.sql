-- Hotel bookings pipeline acceptance. ROLLBACK-ONLY (raises RESULTS at the end).
-- Sell (BB/EGP, no weekend price): DBL 1000, TBL 1500 per night. Cost: DBL 700, TBL 1000.
-- Booking A: arrival today+3, 2 nights, 2 DBL + 1 TBL = 7000. Booking B: arrival today, 1 night, 2 DBL = 2000.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','b1111111-1111-4111-8111-111111111111','authenticated','authenticated','hb.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b2222222-2222-4222-8222-222222222222','authenticated','authenticated','hb.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b3333333-3333-4333-8333-333333333333','authenticated','authenticated','hb.view@test.invalid','{"full_name":"Viewer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('b1111111-1111-4111-8111-111111111111','sales'), ('b2222222-2222-4222-8222-222222222222','finance'),
 ('b3333333-3333-4333-8333-333333333333','viewer');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'HB Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration,phone,address)
  SELECT '', 'HB Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'THB-1', 'CRHB-1', '0653000000', 'طريق الكورنيش'
  FROM public.parties p WHERE p.name='HB Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'HB Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'HB Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('HBBK','HB بنك','bank','EGP'), ('HBCB','HB خزينة','cashbox','EGP');
-- seasons (as owner; RLS is tested elsewhere)
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='HB Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='HB Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 700 ELSE 1000 END FROM public.room_types WHERE code IN ('DBL','TBL');
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 1000 ELSE 1500 END FROM public.room_types WHERE code IN ('DBL','TBL');
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='HB Palm'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.sgl',(SELECT id::text FROM public.room_types WHERE code='SGL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='HBBK'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='HBCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$
BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.sec(_r text) RETURNS text LANGUAGE sql AS $$
  SELECT section FROM public.booking_board('hotel', '') WHERE reservation_id = _r::uuid $$;
CREATE FUNCTION pg_temp.room(_t text, _q int, _names text[] DEFAULT '{}') RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_build_object('room_type_id', current_setting(_t), 'qty', _q, 'guest_names', to_jsonb(_names)) $$;
SET LOCAL ROLE authenticated;

-- ---------------- booking team: catalog + create with a new customer
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE c record; res jsonb; e text; t date := ops_private.hb_today();
BEGIN
  SELECT * INTO c FROM public.hotel_booking_catalog() WHERE id = current_setting('t.x')::uuid;
  PERFORM pg_temp.ok('01 card shows from-price 1000 EGP, phone, 2 room types', c.from_price = 1000 AND c.from_currency = 'EGP'
          AND c.phone = '0653000000' AND jsonb_array_length(c.room_types) = 2, c.from_price || ' ' || c.room_types::text);
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 3, t + 5, 'BB', 'EGP',
           jsonb_build_array(pg_temp.room('t.dbl', 2, ARRAY['أحمد علي']), pg_temp.room('t.tbl', 1)),
           NULL, '{"name":"HB عميل جديد","kind":"individual","phone":"0100 123 4567"}', 'حجز تجريبي');
  PERFORM set_config('t.a', res->>'id', true);
  PERFORM set_config('t.c', res->>'customer_id', true);
  PERFORM pg_temp.ok('02 booking A created in «انتظار التأكيد», due 7000, lead guest from names',
    pg_temp.sec(res->>'id') = 'awaiting'
    AND (SELECT due FROM public.booking_board('hotel', '') WHERE reservation_id = (res->>'id')::uuid) = 7000
    AND (SELECT lead_guest FROM public.reservations WHERE id = (res->>'id')::uuid) = 'أحمد علي'
    AND (SELECT created_by_name FROM public.booking_board('hotel', '') WHERE reservation_id = (res->>'id')::uuid) = 'Booker',
    (SELECT due::text FROM public.booking_board('hotel', '') WHERE reservation_id = (res->>'id')::uuid));
  PERFORM pg_temp.ok('03 new customer is an individual with a primary phone',
    EXISTS (SELECT 1 FROM public.parties p JOIN public.party_categories k ON k.id = p.category_id JOIN public.party_contacts ct ON ct.party_id = p.id
            WHERE p.id = (res->>'customer_id')::uuid AND p.is_customer AND k.code_prefix = 'IND' AND ct.phone = '0100 123 4567'));
  e := pg_temp.err(format($q$SELECT public.hotel_booking_book(%L, %L, %L, 'BB', 'EGP', %L, NULL, '{"name":"آخر","kind":"company","phone":"01001234567"}')$q$,
         current_setting('t.x'), t + 3, t + 4, jsonb_build_array(pg_temp.room('t.dbl', 1))));
  PERFORM pg_temp.ok('04 a second new customer with the same phone is refused', e LIKE '%نفس رقم التليفون%', e);
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', current_setting('t.a')));
  PERFORM pg_temp.ok('05 cannot go to the hotel before names + payment', e IS NOT NULL, e);
END $$;

-- ---------------- payments by the booking team
DO $$ DECLARE e text; res jsonb;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_record_payment(gen_random_uuid(), %L, 2000, %L, %L, %L)',
         current_setting('t.a'), current_setting('t.bank'), current_setting('t.trf'), ''));
  PERFORM pg_temp.ok('06 transfer without a transfer number refused', e LIKE '%رقم التحويل%', e);
  e := pg_temp.err(format('SELECT public.hotel_booking_record_payment(gen_random_uuid(), %L, 2000, %L, %L, %L, %L)',
         current_setting('t.a'), current_setting('t.box'), current_setting('t.cash'), '', ''));
  PERFORM pg_temp.ok('07 cashbox without receiver name refused', e LIKE '%مستلم%', e);
  res := public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.a')::uuid, 2000, current_setting('t.box')::uuid,
           current_setting('t.cash')::uuid, '', 'محمد الخزينة');
  PERFORM pg_temp.ok('08 deposit 2000 in cashbox recorded as a posted receipt', (SELECT paid FROM public.booking_board('hotel', '') WHERE reservation_id = current_setting('t.a')::uuid) = 2000
    AND public.hotel_booking_detail(current_setting('t.a')::uuid)->'payments'->0->>'receiver' = 'محمد الخزينة');
  e := pg_temp.err(format('SELECT public.hotel_booking_record_payment(gen_random_uuid(), %L, 6000, %L, %L, %L)',
         current_setting('t.a'), current_setting('t.bank'), current_setting('t.trf'), 'TR-1'));
  PERFORM pg_temp.ok('09 more than the outstanding is refused', e LIKE '%أكبر من%', e);
  e := pg_temp.err(format('SELECT public.hotel_booking_cancel(%L, %L)', current_setting('t.a'), 'x'));
  PERFORM pg_temp.ok('10 cancel after a payment refused', e LIKE '%دفعة%', e);
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', current_setting('t.a')));
  PERFORM pg_temp.ok('11 still missing receiver names blocks sending', e LIKE '%اسم مستلم%', e);
  PERFORM public.hotel_booking_set_rooms(current_setting('t.a')::uuid,
    jsonb_build_array(pg_temp.room('t.dbl', 2, ARRAY['أحمد علي','سارة علي']), pg_temp.room('t.tbl', 1, ARRAY['خالد'])), '');
  PERFORM public.hotel_booking_send_to_hotel(current_setting('t.a')::uuid);
  PERFORM pg_temp.ok('12 names + deposit → «تأكيد من الفندق»', pg_temp.sec(current_setting('t.a')) = 'hotel');
  e := pg_temp.err(format('SELECT public.hotel_booking_hotel_confirm(%L, %L)', current_setting('t.a'), ' '));
  PERFORM pg_temp.ok('13 hotel confirmation number required', e LIKE '%رقم تأكيد%', e);
  PERFORM public.hotel_booking_hotel_confirm(current_setting('t.a')::uuid, 'HC-77');
  PERFORM pg_temp.ok('14 confirmed with a deposit → «حجز مؤكد تحصيل», reservation confirmed',
    pg_temp.sec(current_setting('t.a')) = 'collect'
    AND (SELECT status FROM public.reservations WHERE id = current_setting('t.a')::uuid) = 'confirmed');
END $$;

-- ---------------- room changes before check-in
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_set_rooms(%L, %L, %L)', current_setting('t.a'),
         jsonb_build_array(pg_temp.room('t.dbl', 3, ARRAY['أحمد علي','سارة علي','منى'])), ''));
  PERFORM pg_temp.ok('15 changing rooms after sending needs a reason', e LIKE '%سبب%', e);
  e := pg_temp.err(format('SELECT public.hotel_booking_set_rooms(%L, %L, %L)', current_setting('t.a'),
         jsonb_build_array(pg_temp.room('t.sgl', 1, ARRAY['x'])), 'زيادة'));
  PERFORM pg_temp.ok('16 a room type without a sell price is refused', e LIKE '%سعر بيع%', e);
  PERFORM public.hotel_booking_set_rooms(current_setting('t.a')::uuid,
    jsonb_build_array(pg_temp.room('t.dbl', 3, ARRAY['أحمد علي','سارة علي','منى'])), 'العميل طلب غرفة زيادة');
  PERFORM pg_temp.ok('17 +1 DBL keeps the agreed price: due 9000, outstanding 7000',
    (SELECT due FROM public.booking_board('hotel', '') WHERE reservation_id = current_setting('t.a')::uuid) = 9000
    AND (SELECT outstanding FROM public.booking_board('hotel', '') WHERE reservation_id = current_setting('t.a')::uuid) = 7000);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.a')::uuid, 7000, current_setting('t.bank')::uuid,
           current_setting('t.trf')::uuid, 'TRX-123', '');
  PERFORM pg_temp.ok('18 fully paid → «حجز مؤكد»', pg_temp.sec(current_setting('t.a')) = 'confirmed');
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in(%L)', current_setting('t.a')));
  PERFORM pg_temp.ok('19 check-in before the arrival day refused', e LIKE '%يوم الوصول%', e);
  PERFORM pg_temp.ok('20 detail lists both payments with account, method, receiver/ref',
    jsonb_array_length(public.hotel_booking_detail(current_setting('t.a')::uuid)->'payments') = 2
    AND public.hotel_booking_detail(current_setting('t.a')::uuid)->'payments'->1->>'transfer_ref' = 'TRX-123');
END $$;

-- ---------------- booking B: arrives today; reduced after full payment → refund after check-in
DO $$ DECLARE res jsonb; e text; t date := ops_private.hb_today();
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t, t + 1, 'BB', 'EGP',
           jsonb_build_array(pg_temp.room('t.dbl', 2, ARRAY['ضيف 1','ضيف 2'])), current_setting('t.c')::uuid, NULL, '');
  PERFORM set_config('t.b', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 2000, current_setting('t.bank')::uuid,
           current_setting('t.trf')::uuid, 'TRX-B', '');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-B');
  PERFORM pg_temp.ok('21 confirmed on the arrival day → «تسكين»', pg_temp.sec(res->>'id') = 'checkin');
  PERFORM public.hotel_booking_set_rooms((res->>'id')::uuid, jsonb_build_array(pg_temp.room('t.dbl', 1, ARRAY['ضيف 1'])), 'غرفة اتلغت');
  -- since «تأكيد التحويلات»: finance confirms the transfer before check-in
  PERFORM set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
  PERFORM public.transfer_verify((SELECT t.document_id FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                                  WHERE d.transfer_ref = 'TRX-B'), true, '');
  PERFORM set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
  PERFORM public.hotel_booking_check_in((res->>'id')::uuid, 'تم');
  PERFORM pg_temp.ok('22 checked in with 1000 overpaid → «مطلوب رد»', pg_temp.sec(res->>'id') = 'refund'
    AND (SELECT outstanding FROM public.booking_board('hotel', '') WHERE reservation_id = (res->>'id')::uuid) = -1000);
  e := pg_temp.err(format('SELECT public.hotel_booking_set_rooms(%L, %L, %L)', res->>'id', jsonb_build_array(pg_temp.room('t.dbl', 2)), 'x'));
  PERFORM pg_temp.ok('23 no room edits after check-in', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.reservation_update_header(%L, %L, %L, 1, 0, %L, %L)', res->>'id', 'direct', 'x', '', ''));
  PERFORM pg_temp.ok('24 reservation screen edits blocked after check-in too', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.hotel_booking_refund(gen_random_uuid(), %L, %L, %L, %L)', res->>'id',
         current_setting('t.bank'), current_setting('t.trf'), 'RF-1'));
  PERFORM pg_temp.ok('25 booking team cannot pay refunds', e IS NOT NULL, e);
END $$;

-- ---------------- viewer has no access
SELECT set_config('request.jwt.claim.sub','b3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err('SELECT count(*) FROM public.hotel_booking_board('''')');
  PERFORM pg_temp.ok('26 viewer cannot open the booking board', e IS NOT NULL, e);
  e := pg_temp.err(format('SELECT public.hotel_booking_book(%L, current_date, current_date + 1, %L, %L, %L)',
         current_setting('t.x'), 'BB', 'EGP', jsonb_build_array(pg_temp.room('t.dbl', 1))));
  PERFORM pg_temp.ok('27 viewer cannot book', e IS NOT NULL, e);
END $$;

-- ---------------- finance pays the refund
SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE res jsonb; bal numeric;
BEGIN
  PERFORM pg_temp.ok('28 finance sees the refund queue', pg_temp.sec(current_setting('t.b')) = 'refund');
  res := public.hotel_booking_refund(gen_random_uuid(), current_setting('t.b')::uuid, current_setting('t.bank')::uuid,
           current_setting('t.trf')::uuid, 'RF-1', 'HB عميل جديد');
  PERFORM pg_temp.ok('29 refund 1000 posted; booking closed (paid = due)',
    (SELECT amount FROM public.fin_documents WHERE id = (res->>'id')::uuid) = 1000
    AND pg_temp.sec(current_setting('t.b')) = 'done'
    AND (SELECT paid FROM public.booking_board('hotel', '') WHERE reservation_id = current_setting('t.b')::uuid) = 1000);
  SELECT sum(direction * amount) INTO bal FROM public.fin_cash_movements WHERE cash_account_id = current_setting('t.bank')::uuid;
  PERFORM pg_temp.ok('30 bank: +7000 +2000 −1000 = 8000; no customer credit left',
    bal = 8000 AND (SELECT sum(CASE kind WHEN 'receipt' THEN amount ELSE -amount END) FROM public.fin_documents
                     WHERE party_id = current_setting('t.c')::uuid AND kind IN ('receipt','customer_refund'))
                 - (SELECT sum(amount) FROM public.fin_allocations WHERE status = 'active'
                     AND reservation_id IN (current_setting('t.a')::uuid, current_setting('t.b')::uuid)) = 0, bal::text);
  PERFORM pg_temp.ok('31 finance can open the booking detail (paid 9000)',
    (public.hotel_booking_detail(current_setting('t.a')::uuid)->>'paid')::numeric = 9000);
  PERFORM pg_temp.ok('33 cost of booking A follows the rooms: 3 DBL × 2 nights × 700 = 4200',
    (SELECT (room_cost_totals->>'DBL')::numeric FROM public.reservation_stay_costs c JOIN public.hotel_bookings b ON b.stay_id = c.stay_id
      WHERE b.reservation_id = current_setting('t.a')::uuid) = 4200);
END $$;

-- ---------------- cancel an unpaid awaiting booking
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb; t date := ops_private.hb_today();
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t + 10, t + 11, 'BB', 'EGP',
           jsonb_build_array(pg_temp.room('t.dbl', 1)), current_setting('t.c')::uuid, NULL, '');
  PERFORM public.hotel_booking_cancel((res->>'id')::uuid, 'العميل اعتذر');
  PERFORM pg_temp.ok('32 unpaid awaiting booking cancelled', pg_temp.sec(res->>'id') = 'cancelled'
    AND (SELECT status FROM public.reservations WHERE id = (res->>'id')::uuid) = 'cancelled');
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
