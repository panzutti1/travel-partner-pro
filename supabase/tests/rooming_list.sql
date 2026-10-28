-- Rooming list (شيت المستلمين): group bookings go to the hotel without names, the filled sheet is
-- imported back (names, phones, notes), extra rows add rooms at the agreed price. ROLLBACK-ONLY.
-- Group G: 6 DBL + 6 SGL × 2 nights at RL Palm, list 1000/800 a night, agreed total 24000.
-- Small S: 2 DBL, no names.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','rl.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e4444444-4444-4444-8444-444444444444','authenticated','authenticated','rl.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e1111111-1111-4111-8111-111111111111','sales'), ('e4444444-4444-4444-8444-444444444444','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'RL شركة', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'RL Hotel Own', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'RL Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TRL-1', 'CRRL-1' FROM public.parties p WHERE p.name='RL Hotel Own';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'RL Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'RL Palm';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('RLCB','RL خزينة','cashbox','EGP');
DO $$ DECLARE h record; s uuid; t date := ops_private.hb_today();
BEGIN
  SELECT id, supplier_party_id INTO h FROM public.accommodations WHERE name = 'RL Palm';
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan) VALUES ('cost',h.id,h.supplier_party_id,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 700 ELSE 500 END FROM public.room_types WHERE code IN ('DBL','SGL');
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id) VALUES ('sell',h.id,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, CASE code WHEN 'DBL' THEN 1000 ELSE 800 END FROM public.room_types WHERE code IN ('DBL','SGL');
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='RL Palm'),true);
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='RL شركة'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.sgl',(SELECT id::text FROM public.room_types WHERE code='SGL'),true);
SELECT set_config('t.trp',(SELECT id::text FROM public.room_types WHERE code NOT IN ('DBL','SGL') ORDER BY sort_order LIMIT 1),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='RLCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'e1111111-1111-4111-8111-111111111111'
    ELSE 'e4444444-4444-4444-8444-444444444444' END, true) $$;
CREATE FUNCTION pg_temp.room(_res text, _type text) RETURNS public.reservation_stay_rooms LANGUAGE sql SECURITY DEFINER AS $$
  SELECT rm.* FROM public.reservation_stay_rooms rm JOIN public.hotel_bookings b ON b.stay_id = rm.stay_id
  WHERE b.reservation_id = current_setting(_res)::uuid AND rm.room_type_id = current_setting(_type)::uuid $$;
CREATE FUNCTION pg_temp.events(_e text) RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*) FROM public.reservation_events WHERE reservation_id = current_setting('t.g')::uuid AND event = _e $$;
CREATE FUNCTION pg_temp.names(_n int, _p text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(_p || ' ' || i ORDER BY i) FROM generate_series(1, _n) i $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
DO $$ DECLARE res jsonb; d jsonb; e text;
BEGIN
  res := public.hotel_booking_book(current_setting('t.x')::uuid, ops_private.hb_today(), ops_private.hb_today() + 2, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 6),
                      jsonb_build_object('room_type_id', current_setting('t.sgl'), 'qty', 6)),
    current_setting('t.c')::uuid, NULL, '', 24000);
  PERFORM set_config('t.g', res->>'id', true);
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('01 12 rooms is a group, names missing', (d->>'is_group')::boolean AND NOT (d->>'names_complete')::boolean, d->>'is_group');

  res := public.hotel_booking_book(current_setting('t.x')::uuid, ops_private.hb_today() + 3, ops_private.hb_today() + 4, 'BB', 'EGP',
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2)), current_setting('t.c')::uuid, NULL, '', NULL);
  PERFORM set_config('t.s', res->>'id', true);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'أحمد');
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', res->>'id'));
  PERFORM pg_temp.ok('02 a small booking still needs every name before the hotel', e LIKE '%اسم مستلم كل غرفة%', e);

  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.g')::uuid, 5000, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'أحمد');
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', current_setting('t.g')));
  PERFORM pg_temp.ok('03 a group goes to the hotel without names', e IS NULL, e);
  PERFORM public.hotel_booking_hotel_confirm(current_setting('t.g')::uuid, 'HC-1');
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in(%L)', current_setting('t.g')));
  PERFORM pg_temp.ok('04 check-in still needs every name', e LIKE '%اسم مستلم كل غرفة%', e);
END $$;

-- purchasing cannot import; unknown room type is refused
SELECT pg_temp.as_('buy');
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_rooming_import(%L, %L)', current_setting('t.g'),
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'names', pg_temp.names(6, 'x')))));
  PERFORM pg_temp.ok('05 only the booking team imports', e IS NOT NULL, e);
END $$;
SELECT pg_temp.as_('sales');
DO $$ DECLARE e text; res jsonb; before numeric; dbl_unit numeric; d jsonb; r public.reservation_stay_rooms;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_rooming_import(%L, %L)', current_setting('t.g'),
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.trp'), 'names', pg_temp.names(2, 'x')))));
  PERFORM pg_temp.ok('06 a room type not in the booking is refused', e LIKE '%غير موجود في الحجز%', e);

  before := (public.hotel_booking_detail(current_setting('t.g')::uuid)->>'due')::numeric;
  r := pg_temp.room('t.g', 't.dbl'); dbl_unit := r.sell_total / r.qty;
  res := public.hotel_booking_rooming_import(current_setting('t.g')::uuid, jsonb_build_array(
    jsonb_build_object('room_type_id', current_setting('t.dbl'), 'names', pg_temp.names(7, 'دبل'),
                       'phones', jsonb_build_array('0100', '', '0102'), 'notes', jsonb_build_array('', 'سرير إضافي')),
    jsonb_build_object('room_type_id', current_setting('t.sgl'), 'names', pg_temp.names(6, 'سنجل'))));
  PERFORM pg_temp.ok('07 a 7th DBL row adds one room', res->'added' = '{"DBL":1}'::jsonb AND (res->>'rooms')::int = 13, res::text);
  PERFORM pg_temp.ok('08 the new room is priced at the agreed DBL price',
    abs((res->>'due')::numeric - (before + dbl_unit)) < 0.01 AND before = 24000, format('%s → %s, unit %s', before, res->>'due', dbl_unit));
  PERFORM pg_temp.ok('09 every name filled', (res->>'names_complete')::boolean AND (res->>'filled')::int = 13, res::text);
  r := pg_temp.room('t.g', 't.dbl');
  PERFORM pg_temp.ok('10 names, phones and notes stored by room order',
    r.qty = 7 AND r.guest_names[7] = 'دبل 7' AND r.guest_phones = ARRAY['0100','','0102'] AND r.guest_notes[2] = 'سرير إضافي', r.guest_phones::text);
  d := public.hotel_booking_detail(current_setting('t.g')::uuid);
  PERFORM pg_temp.ok('11 detail shows phones and notes',
    d->'rooms'->0->'guest_phones'->>0 = '0100' AND d->'rooms'->0->'guest_notes'->>1 = 'سرير إضافي', (d->'rooms'->0)::text);

  res := public.hotel_booking_rooming_import(current_setting('t.g')::uuid, jsonb_build_array(
    jsonb_build_object('room_type_id', current_setting('t.dbl'), 'names', pg_temp.names(3, 'دبل'))));
  r := pg_temp.room('t.g', 't.dbl');
  PERFORM pg_temp.ok('12 fewer rows never remove rooms', r.qty = 7 AND NOT (res->>'names_complete')::boolean, res::text);

  PERFORM public.hotel_booking_set_rooms(current_setting('t.g')::uuid,
    jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2)), 'تقليل');
  r := pg_temp.room('t.g', 't.dbl');
  PERFORM pg_temp.ok('13 removing rooms trims their phones', r.qty = 2 AND cardinality(r.guest_phones) <= 2, r.guest_phones::text);

  PERFORM public.hotel_booking_rooming_import(current_setting('t.g')::uuid, jsonb_build_array(
    jsonb_build_object('room_type_id', current_setting('t.dbl'), 'names', pg_temp.names(2, 'دبل'))));
  e := pg_temp.err(format('SELECT public.hotel_booking_check_in(%L)', current_setting('t.g')));
  PERFORM pg_temp.ok('14 check-in works once the sheet is complete', e IS NULL, e);
  e := pg_temp.err(format('SELECT public.hotel_booking_rooming_import(%L, %L)', current_setting('t.g'),
        jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'names', pg_temp.names(2, 'x')))));
  PERFORM pg_temp.ok('15 no import after check-in', e IS NOT NULL, e);
  PERFORM pg_temp.ok('16 the import is in the booking history',
    pg_temp.events('rooming_list_imported') = 3);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
