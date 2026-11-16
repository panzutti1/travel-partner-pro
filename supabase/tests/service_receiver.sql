-- «مستلم الخدمة» + unnamed companions, optional rooming per room, supplier confirmation at booking, discount reasons
-- (owner 2026-11-16). ROLLBACK-ONLY.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','ub.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','ub.buy@test.invalid','{"full_name":"Buyer"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','purchasing');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'UB Palm Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'UB Air Agency', id, true, '{agency}' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'UB Palm', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TUB-1', 'CRUB-1' FROM public.parties p WHERE p.name='UB Palm Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'UB Palm';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'UB Palm';
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.cost(_res uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cost_total FROM public.reservation_line_totals WHERE reservation_id = _res $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='UB Palm'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='UB Palm');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan,child_bands)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB','[{"child_no":1,"age_from":0,"age_to":11.99,"price":200}]') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id,child_bands)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s,'[{"child_no":1,"age_from":0,"age_to":11.99,"price":350}]') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='UB Palm'),true);
SELECT set_config('t.air',(SELECT id::text FROM public.parties WHERE name='UB Air Agency'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'UB شركة النيل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.co',(SELECT id::text FROM public.parties WHERE name='UB شركة النيل'),true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE res jsonb; t date := ops_private.hb_today();
BEGIN
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.co'),
    'idem_key', gen_random_uuid(), 'payment', jsonb_build_object('due_date', t + 3),
    'receiver', jsonb_build_object('name', 'UB أحمد المستلم', 'phone', '01001112223'),
    'passengers', jsonb_build_array(
      jsonb_build_object('name', 'UB أحمد المستلم', 'phone', '01001112223', 'type', 'adult'),
      jsonb_build_object('name', '', 'phone', '', 'type', 'adult'),
      jsonb_build_object('name', '', 'phone', '', 'type', 'adult'),
      jsonb_build_object('name', '', 'phone', '', 'type', 'child', 'age', 5)),
    'lines', jsonb_build_array(
      jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'), 'check_in', t + 3, 'check_out', t + 5, 'meal_plan', 'BB',
        'currency', 'EGP', 'supplier_confirmed', true, 'confirmation_no', '',
        'addons', jsonb_build_object('extras', '[]'::jsonb, 'customer_discount', 100, 'customer_discount_reason', 'عميل دايم',
                                     'supplier_discount', 50, 'supplier_discount_reason', 'عرض الفندق'),
        'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2,
          'guests', '[[0,1,3],[2]]'::jsonb,
          'info', jsonb_build_array(jsonb_build_object('name', '', 'phone', '', 'notes', 'دور عالي'),
                                    jsonb_build_object('name', 'UB ضيف تاني', 'phone', '01009998887', 'notes', ''))))),
      jsonb_build_object('type', 'service', 'kind', 'flight', 'supplier_id', current_setting('t.air'), 'title', 'UB طيران',
        'service_date', t + 3, 'currency', 'EGP', 'cost', 1000, 'sell', 1500, 'details', '{}'::jsonb, 'confirmation_no', 'PNR77'),
      jsonb_build_object('type', 'service', 'kind', 'visa', 'supplier_id', current_setting('t.air'), 'title', 'UB تأشيرة',
        'service_date', t + 3, 'currency', 'EGP', 'cost', 100, 'sell', 150, 'details', '{}'::jsonb))));
  PERFORM set_config('t.h', res->'bookings'->0->>'id', true);
  PERFORM set_config('t.f', res->'bookings'->1->>'id', true);
  PERFORM set_config('t.v', res->'bookings'->2->>'id', true);
END $$;
SELECT pg_temp.ok('01 a room-phone that is too short is refused',
  pg_temp.err(format($f$SELECT public.unified_booking_create(%L)$f$, jsonb_build_object('currency', 'EGP', 'customer_id', current_setting('t.co'),
    'idem_key', gen_random_uuid(), 'passengers', '[]'::jsonb,
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'), 'check_in', ops_private.hb_today() + 3,
      'check_out', ops_private.hb_today() + 5, 'meal_plan', 'BB', 'currency', 'EGP',
      'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[]]'::jsonb,
        'info', '[{"name":"x y","phone":"123"}]'::jsonb))))))) LIKE '%تليفون الغرفة 1%');
RESET ROLE;
DO $$ DECLARE h uuid := current_setting('t.h')::uuid; f uuid := current_setting('t.f')::uuid; v uuid := current_setting('t.v')::uuid;
  sid uuid := (SELECT stay_id FROM hotel_bookings WHERE reservation_id = current_setting('t.h')::uuid); rm record; vd jsonb;
BEGIN
  SELECT * INTO rm FROM reservation_stay_rooms WHERE stay_id = sid;
  PERFORM pg_temp.ok('02 room 1 named after the receiver, room 2 from the rooming',
    rm.guest_names = ARRAY['UB أحمد المستلم', 'UB ضيف تاني'], rm.guest_names::text);
  PERFORM pg_temp.ok('03 phones and notes per room', rm.guest_phones = ARRAY['01001112223', '01009998887']
    AND rm.guest_notes = ARRAY['دور عالي', ''], rm.guest_phones::text || rm.guest_notes::text);
  PERFORM pg_temp.ok('04 the unnamed child is priced in room 1', rm.child_ages->0 = '[5]'::jsonb, rm.child_ages::text);
  PERFORM pg_temp.ok('05 the receiver is the lead guest of every line',
    (SELECT bool_and(lead_guest = 'UB أحمد المستلم') FROM reservations WHERE id IN (h, f, v)));
  PERFORM pg_temp.ok('06 confirmed by the hotel without a number',
    (SELECT stage FROM hotel_bookings WHERE reservation_id = h) = 'confirmed'
    AND (SELECT status FROM reservation_stays WHERE id = sid) = 'confirmed');
  PERFORM pg_temp.ok('07 a confirmation number confirms the flight',
    (SELECT stage FROM hotel_bookings WHERE reservation_id = f) = 'confirmed'
    AND (SELECT confirmation_no FROM reservation_extras x JOIN hotel_bookings b ON b.extra_id = x.id WHERE b.reservation_id = f) = 'PNR77');
  PERFORM pg_temp.ok('08 a line without confirmation waits for the supplier',
    (SELECT stage FROM hotel_bookings WHERE reservation_id = v) = 'hotel_confirmation');
  PERFORM pg_temp.ok('09 discount reasons are kept (customer side / cost side)',
    (SELECT addons->>'customer_discount_reason' FROM reservation_stays WHERE id = sid) = 'عميل دايم'
    AND (SELECT addons->>'supplier_discount_reason' FROM reservation_stay_costs WHERE stay_id = sid) = 'عرض الفندق'
    AND NOT (SELECT addons ? 'supplier_discount_reason' FROM reservation_stays WHERE id = sid));
  vd := ops_private.voucher_data(h);
  PERFORM pg_temp.ok('10 hotel voucher: receiver, 3 adults, 1 child, the company',
    vd->>'lead_guest' = 'UB أحمد المستلم' AND (vd->>'adults')::int = 3 AND (vd->>'children')::int = 1
    AND vd->'customer'->>'name' = 'UB شركة النيل', vd::text);
  vd := ops_private.voucher_data(f);
  PERFORM pg_temp.ok('11 flight: 4 people, only typed names listed',
    (vd->'service'->>'persons')::int = 4 AND vd->'service'->'names' = '["UB أحمد المستلم"]'::jsonb
    AND (vd->>'adults')::int = 3 AND (vd->>'children')::int = 1, vd->'service'::text);
  PERFORM pg_temp.ok('12 unnamed companions are counted, not listed as guests',
    (SELECT count(*) FROM reservation_guests WHERE reservation_id = f) = 1
    AND (SELECT party_size FROM reservations WHERE id = f) = '{"adults": 3, "children": 1, "ages": [5]}'::jsonb);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;

-- Rooming sheet children (owner 2026-11-16), run on its own (ROLLBACK-ONLY), same setup as above:
--   hotel_booking_rooming_import(rid, [{room_type_id, names, phones, notes, children: [[5],[]]}])
--   → the child is priced (DBL 2 nights: due 4000 → 4700), child_ages [[5]], still 2 rooms;
--   importing again without «children» keeps them. (Checked 2026-11-16: 3/3 PASS.)
