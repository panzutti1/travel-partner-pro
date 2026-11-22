-- End-to-end: book → pay (cash + bank transfer) → finance confirms → hotel → gate → rooming → room date move → early exit
-- → GM decision → refund transfer request → ledgers. ROLLBACK-ONLY. Sell DBL 1000/night, cost 700.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','e2e.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e2222222-2222-4222-8222-222222222222','authenticated','authenticated','e2e.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e3333333-3333-4333-8333-333333333333','authenticated','authenticated','e2e.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e1111111-1111-4111-8111-111111111111','sales'), ('e2222222-2222-4222-8222-222222222222','finance'), ('e3333333-3333-4333-8333-333333333333','general_manager'), ('e3333333-3333-4333-8333-333333333333','system_administrator');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'E2E Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'E2E عميل', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'E2E Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TE2E-1', 'CRE2E-1' FROM public.parties p WHERE p.name='E2E Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'E2E Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'E2E Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('E2BK','E2E بنك','bank','EGP'), ('E2CB','E2E خزينة','cashbox','EGP');
DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='E2E Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='E2E Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='E2E Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='E2E عميل'),true);
SELECT set_config('t.h',(SELECT supplier_party_id::text FROM public.accommodations WHERE name='E2E Palm'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='E2BK'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='E2CB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.trf',(SELECT id::text FROM public.payment_methods WHERE code='bank_transfer'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.doc(_ref text) RETURNS uuid LANGUAGE sql AS $$
  SELECT t.document_id FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id WHERE d.transfer_ref = _ref $$;
CREATE FUNCTION pg_temp.bal(_acc uuid) RETURNS numeric LANGUAGE sql AS $$ SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _acc $$;
SET LOCAL ROLE authenticated;

-- ============ 1. sales books: 3 DBL, today → today+4 (4 nights = 12,000), pays cash + bank transfer
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; d jsonb;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, t, t + 4, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 3, 'guest_names', '["أحمد","بسمة","جلال"]'::jsonb)),
    current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.a', res->>'id', true);
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('01 booking created: due 12000', (d->>'due')::numeric = 12000, d->>'due');
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 2000, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'محمد');
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 5000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'E2-TR1', '');
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('02 paid 7000, outstanding 5000, one transfer waits', (d->>'paid')::numeric = 7000 AND (d->>'outstanding')::numeric = 5000 AND (d->>'pending_transfers')::int = 1,
    format('paid=%s out=%s pend=%s', d->>'paid', d->>'outstanding', d->>'pending_transfers'));
  PERFORM pg_temp.ok('03 cashbox +2000 (cash) and bank +5000 (transfer) recorded', pg_temp.bal(current_setting('t.box')::uuid) = 2000 AND pg_temp.bal(current_setting('t.bank')::uuid) = 5000,
    format('box=%s bank=%s', pg_temp.bal(current_setting('t.box')::uuid), pg_temp.bal(current_setting('t.bank')::uuid)));
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'HC-E2E');
  PERFORM pg_temp.ok('04 sent to hotel and confirmed', (SELECT stage FROM public.hotel_bookings WHERE reservation_id = (res->>'id')::uuid) = 'confirmed');
END $$;

-- ============ 2. check-in money gate (customer still owes 5000)
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format($q$SELECT public.hotel_room_mark(%L, '[{"room_type_id":"%s","unit_idx":0,"status":"in"}]'::jsonb)$q$, current_setting('t.a'), current_setting('t.dbl')));
  PERFORM pg_temp.ok('05 rooming blocked while the customer owes money', e LIKE '%خلّص مدفوعات العميل%', coalesce(e, 'no error'));
END $$;

-- ============ 3. finance confirms the transfer; customer pays the rest by transfer; finance confirms
SELECT set_config('request.jwt.claim.sub','e2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.transfer_verify(pg_temp.doc('E2-TR1'), true, ''); END $$;
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE d jsonb; e text;
BEGIN
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.a')::uuid, 5000, current_setting('t.bank')::uuid, current_setting('t.trf')::uuid, 'E2-TR2', '');
  d := public.hotel_booking_detail(current_setting('t.a')::uuid);
  PERFORM pg_temp.ok('06 fully paid, one transfer still pending', (d->>'outstanding')::numeric = 0 AND (d->>'pending_transfers')::int = 1, d->>'outstanding');
END $$;
SELECT set_config('request.jwt.claim.sub','e2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.transfer_verify(pg_temp.doc('E2-TR2'), true, ''); END $$;

-- ============ 4. rooming: info, rooms 0 and 1 in (room 2 stays waiting)
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE r jsonb;
BEGIN
  PERFORM public.hotel_room_info_set(current_setting('t.a')::uuid, current_setting('t.dbl')::uuid, 0, 'أحمد', '01000000001', '101');
  PERFORM public.hotel_room_mark(current_setting('t.a')::uuid, format('[{"room_type_id":"%s","unit_idx":0,"status":"in"},{"room_type_id":"%s","unit_idx":1,"status":"in"}]', current_setting('t.dbl'), current_setting('t.dbl'))::jsonb);
  PERFORM pg_temp.ok('07 two rooms marked in after paying', (SELECT count(*) FROM public.hotel_room_arrivals WHERE reservation_id = current_setting('t.a')::uuid AND status = 'in') = 2);
  PERFORM pg_temp.ok('08 room number saved', (SELECT room_no FROM public.hotel_room_info WHERE reservation_id = current_setting('t.a')::uuid AND unit_idx = 0) = '101');
  r := (SELECT x FROM jsonb_array_elements(public.booking_manifest(ops_private.hb_today(), ops_private.hb_today() + 1)) x WHERE x->>'reservation_id' = current_setting('t.a'));
  PERFORM pg_temp.ok('09 manifest: rooms_in=2 of 3 (appears in running + arrivals)', (r->>'rooms_in')::int = 2 AND (r->>'rooms_total')::int = 3, r->>'rooms_in');
END $$;

-- ============ 5. the waiting room moves to later dates (new period on the same group); an in-house room cannot be moved
DO $$ DECLARE t date := ops_private.hb_today(); mv jsonb; q jsonb; g1 uuid; g2 uuid; nb uuid; e text;
BEGIN
  e := pg_temp.err(format($q$SELECT public.hotel_room_move(%L,%L,1,%L,%L,NULL,0,0,'x y z','transfer',%L)$q$, current_setting('t.a'), current_setting('t.dbl'), t + 5, t + 7, t + 2));
  PERFORM pg_temp.ok('10 a room already in cannot be moved', e LIKE '%اتسكنت%', coalesce(e, 'no error'));
  q := public.hotel_room_move_quote(current_setting('t.a')::uuid, current_setting('t.dbl')::uuid, 2, t + 5, t + 7);
  PERFORM pg_temp.ok('11 move quote returns nights and price', (q->>'nights')::int = 2 AND coalesce((q->>'list_sell')::numeric, 0) = 2000, q::text);
  mv := public.hotel_room_move(current_setting('t.a')::uuid, current_setting('t.dbl')::uuid, 2, t + 5, t + 7, NULL, 0, 0, 'تأجيل الغرفة', 'transfer', t + 2);
  PERFORM pg_temp.ok('12 move split into a new booking on the same group', mv->>'mode' = 'split' AND mv->>'new_booking' IS NOT NULL, mv::text);
  SELECT group_id INTO g1 FROM public.reservations WHERE id = current_setting('t.a')::uuid;
  SELECT r.group_id, r.id INTO g2, nb FROM public.reservations r WHERE r.ref = mv->>'new_booking';
  PERFORM pg_temp.ok('13 same booking group', g1 IS NOT NULL AND g1 = g2);
  PERFORM pg_temp.ok('14 original now 2 rooms / due 8000', (public.hotel_booking_detail(current_setting('t.a')::uuid)->>'due')::numeric = 8000, public.hotel_booking_detail(current_setting('t.a')::uuid)->>'due');
  PERFORM pg_temp.ok('14b arrivals of the original still consistent (no orphan rows)', (SELECT count(*) FROM public.hotel_room_arrivals WHERE reservation_id = current_setting('t.a')::uuid) <= 2,
    (SELECT count(*) FROM public.hotel_room_arrivals WHERE reservation_id = current_setting('t.a')::uuid)::text);
  PERFORM set_config('t.nb', nb::text, true);
END $$;

-- ============ 6. early exit of room 0 (4 nights → leaves after 3 = 1 night cut): fees, GM decision, refund
DO $$ DECLARE t date := ops_private.hb_today(); q jsonb; r jsonb; e text; d jsonb;
BEGIN
  q := public.hotel_early_exit_quote(current_setting('t.a')::uuid, current_setting('t.dbl')::uuid, 0, t + 3);
  PERFORM pg_temp.ok('15 early-exit quote: 3 nights used, 1 cut, 1000 sell', (q->>'nights_used')::int = 3 AND (q->>'nights_cut')::int = 1 AND (q->>'cut_sell')::numeric = 1000, q::text);
  e := pg_temp.err(format($q$SELECT public.hotel_early_exit_request(%L,%L,0,%L,0,0,'  ',NULL)$q$, current_setting('t.a'), current_setting('t.dbl'), t + 3));
  PERFORM pg_temp.ok('16 reason required', e LIKE '%سبب%', e);
  e := pg_temp.err(format($q$SELECT public.hotel_early_exit_request(%L,%L,0,%L,0,0,'ظرف',NULL)$q$, current_setting('t.a'), current_setting('t.dbl'), t + 3));
  PERFORM pg_temp.ok('17 refund account required when customer is owed', e LIKE '%حساب رد%', e);
  r := public.hotel_early_exit_request(current_setting('t.a')::uuid, current_setting('t.dbl')::uuid, 0, t + 3, 100, 50,
        'ظرف طارئ', '{"pledge":"true","kind":"bank","holder":"أحمد","bank":"البنك الأهلي","number":"123456"}'::jsonb);
  PERFORM set_config('t.ee', r->>'id', true);
  PERFORM pg_temp.ok('18 request created with the refund amount', (r->>'refund_amount')::numeric = 950, r::text);
  PERFORM pg_temp.ok('19 booking unchanged before approval', (public.hotel_booking_detail(current_setting('t.a')::uuid)->>'due')::numeric = 8000);
  e := pg_temp.err(format('SELECT public.hotel_early_exit_decide(%L, true, NULL, NULL, %L)', r->>'id', 'x'));
  PERFORM pg_temp.ok('20 booking employee cannot decide', e LIKE '%للمدير العام%', coalesce(e, 'no error'));
END $$;
SELECT set_config('request.jwt.claim.sub','e3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE d jsonb; l jsonb; refs int; before_cost numeric; after_cost numeric; before_sell numeric; after_sell numeric; stid uuid;
BEGIN
  l := public.hotel_early_exit_list('pending', NULL);
  PERFORM pg_temp.ok('21 GM sees the request', jsonb_array_length(l) = 1 AND l->0->>'ref' IS NOT NULL, l::text);
  SELECT stay_id INTO stid FROM public.hotel_bookings WHERE reservation_id = current_setting('t.a')::uuid;
  SELECT sell_total, cost_total INTO before_sell, before_cost FROM public.reservation_line_totals WHERE line_id = stid;
  d := public.hotel_early_exit_decide(current_setting('t.ee')::uuid, true, NULL, NULL, 'تمام');
  SELECT sell_total, cost_total INTO after_sell, after_cost FROM public.reservation_line_totals WHERE line_id = stid;
  PERFORM pg_temp.ok('22 sell −1000 +50 fee', after_sell = before_sell - 950, format('%s → %s', before_sell, after_sell));
  PERFORM pg_temp.ok('23 hotel cost −700 +100 fee', after_cost = before_cost - 600, format('%s → %s', before_cost, after_cost));
  PERFORM pg_temp.ok('24 decision returned approved', d->>'status' = 'approved', d::text);
  SELECT count(*) INTO refs FROM public.transfer_requests WHERE reservation_id = current_setting('t.a')::uuid AND purpose = 'customer_withdrawal' AND amount = 950;
  PERFORM pg_temp.ok('25 automatic refund transfer request of 950 to the customer', refs = 1, d::text);
  PERFORM pg_temp.ok('26 request cannot be decided twice', pg_temp.err(format('SELECT public.hotel_early_exit_decide(%L, true, NULL, NULL, %L)', current_setting('t.ee'), 'x')) LIKE '%قبل كده%');
END $$;

-- ============ 7. ledgers: customer owes 0 + refund; hotel payable lower; replies for the booker
SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE rep jsonb; it jsonb;
BEGIN
  SELECT x INTO it FROM jsonb_array_elements(public.my_request_replies()->'items') x WHERE x->>'kind' = 'early_exit';
  PERFORM pg_temp.ok('27 booker gets the early-exit reply', it IS NOT NULL AND it->>'status' = 'done', coalesce(it::text, 'none'));
  PERFORM pg_temp.ok('28 reply mentions the hotel fee', it->>'detail' LIKE '%غرامة الفندق 100%', it->>'detail');
END $$;
SELECT set_config('request.jwt.claim.sub','e2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE c jsonb; s jsonb; rc jsonb;
BEGIN
  c := (SELECT jsonb_agg(to_jsonb(x)) FROM public.fin_party_statement(current_setting('t.c')::uuid, 'customer', 'EGP', NULL, NULL) x);
  s := (SELECT jsonb_agg(to_jsonb(x)) FROM public.fin_party_statement(current_setting('t.h')::uuid, 'supplier', 'EGP', NULL, NULL) x);
  PERFORM pg_temp.ok('29 customer statement and hotel statement both render', c IS NOT NULL AND s IS NOT NULL, left(c::text, 120));
  PERFORM pg_temp.ok('30 customer sees no hotel cost in his statement', c::text NOT LIKE '%cost_adjustment%');
END $$;

SELECT set_config('request.jwt.claim.sub','e1111111-1111-4111-8111-111111111111',true);
-- ============ 5b. confirm check-in, then try the things a running booking needs
DO $$ DECLARE e text; t date := ops_private.hb_today();
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in_collect(%L, %L, NULL)', current_setting('t.a'), 'تم'));
  PERFORM pg_temp.ok('15a confirm check-in', e IS NULL AND (SELECT stage FROM public.hotel_bookings WHERE reservation_id = current_setting('t.a')::uuid) = 'checked_in', coalesce(e, ''));
  e := pg_temp.err(format($q$SELECT public.hotel_booking_amend(%L, jsonb_build_object('check_out', %L::date + 5), 'تمديد')$q$, current_setting('t.a'), t));
  PERFORM pg_temp.ok('15b FINDING: extending a checked-in booking (amend) is allowed', e IS NULL, coalesce(e, 'ok'));
  e := pg_temp.err(format($q$SELECT public.hotel_room_move(%L,%L,0,%L,%L,NULL,0,0,'تمديد الغرفة','transfer',%L)$q$, current_setting('t.a'), current_setting('t.dbl'), t + 4, t + 6, t + 2));
  PERFORM pg_temp.ok('15c FINDING: extension period for an in-house room (starts at old check-out)', e IS NULL, coalesce(e, 'ok'));
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
