-- Service suppliers and «حجوزات أخرى». ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','d1111111-1111-4111-8111-111111111111','authenticated','authenticated','sv.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d2222222-2222-4222-8222-222222222222','authenticated','authenticated','sv.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','d3333333-3333-4333-8333-333333333333','authenticated','authenticated','sv.purch@test.invalid','{"full_name":"Contracting"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('d1111111-1111-4111-8111-111111111111','sales'), ('d2222222-2222-4222-8222-222222222222','finance'),
 ('d3333333-3333-4333-8333-333333333333','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'SV عميل', id, true FROM public.party_categories WHERE code_prefix='IND';
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'SV شركة كريديت', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('SVCB','SV خزينة','cashbox','EGP');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='SV عميل'),true);
SELECT set_config('t.cc',(SELECT id::text FROM public.parties WHERE name='SV شركة كريديت'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='SVCB'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.payment_methods WHERE code='cash'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.sec(_r text) RETURNS text LANGUAGE sql AS $$ SELECT section FROM public.booking_board('service', '') WHERE reservation_id = _r::uuid $$;
CREATE FUNCTION pg_temp.due(_r text) RETURNS numeric LANGUAGE sql AS $$ SELECT due FROM public.booking_board('service', '') WHERE reservation_id = _r::uuid $$;
SET LOCAL ROLE authenticated;

-- ---------------- contracting registers a service supplier
SELECT set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE e text;
BEGIN
  e := pg_temp.err($q$SELECT public.service_supplier_save(NULL, 'X', '01000000000', '', false, '[{"kind":"visa","countries":["السعودية"]}]')$q$);
  PERFORM pg_temp.ok('01 booking team cannot register suppliers', e IS NOT NULL, e);
END $$;
SELECT set_config('request.jwt.claim.sub','d3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE pid uuid; e text;
BEGIN
  e := pg_temp.err($q$SELECT public.service_supplier_save(NULL, 'SV Bad', '01000000000', '', false, '[{"kind":"visa","countries":[]}]')$q$);
  PERFORM pg_temp.ok('02 a visa service needs at least one country', e IS NOT NULL, e);
  e := pg_temp.err($q$SELECT public.service_supplier_save(NULL, 'SV Bad', '01000000000', '', false, '[{"kind":"transport","route_from":"القاهرة"}]')$q$);
  PERFORM pg_temp.ok('03 transport needs from and to', e IS NOT NULL, e);
  pid := public.service_supplier_save(NULL, 'SV Travel Co', '0101 222 3333', 'ops@sv.test', true,
    '[{"kind":"visa","countries":["السعودية","الإمارات"],"title":"تأشيرات سياحية"},
      {"kind":"transport","route_from":"القاهرة","route_to":"الغردقة","title":"باص سياحي"},
      {"kind":"umrah","title":"برامج عمرة اقتصادية"}]'::jsonb);
  PERFORM set_config('t.s', pid::text, true);
  PERFORM pg_temp.ok('04 supplier saved: supplier + customer, types visa/transport/umrah, phone',
    (SELECT is_supplier AND is_customer AND supplier_types @> ARRAY['visa','transport','umrah'] FROM public.parties WHERE id = pid)
    AND (SELECT phone FROM public.service_suppliers(NULL, '') WHERE party_id = pid) = '0101 222 3333');
END $$;

-- ---------------- booking team searches
SELECT set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
DO $$
BEGIN
  PERFORM pg_temp.ok('05 visa search by country finds the company',
    EXISTS (SELECT 1 FROM public.service_suppliers('visa', '', 'السعود') WHERE party_id = current_setting('t.s')::uuid));
  PERFORM pg_temp.ok('06 transport search by route finds it; another route does not',
    EXISTS (SELECT 1 FROM public.service_suppliers('transport', '', '', 'القاهرة', 'الغردقة') WHERE party_id = current_setting('t.s')::uuid)
    AND NOT EXISTS (SELECT 1 FROM public.service_suppliers('transport', '', '', 'أسوان', '') WHERE party_id = current_setting('t.s')::uuid));
  PERFORM pg_temp.ok('07 a kind it does not offer finds nothing',
    NOT EXISTS (SELECT 1 FROM public.service_suppliers('flight', '') WHERE party_id = current_setting('t.s')::uuid));
END $$;

-- ---------------- booking a transport service
DO $$ DECLARE e text; res jsonb; d jsonb; t date := ops_private.hb_today();
BEGIN
  e := pg_temp.err(format($q$SELECT public.service_booking_create(%L, 'transport', 'نقل القاهرة ← الغردقة', %L,
        '{"from":"القاهرة","to":"الغردقة","time":"08:00"}', 4, '["أ","ب"]', 'EGP', 1500, 1200, %L)$q$,
        current_setting('t.s'), t + 2, current_setting('t.c')));
  PERFORM pg_temp.ok('08 sell below cost is refused', e LIKE '%أقل من التكلفة%', e);
  res := public.service_booking_create(current_setting('t.s')::uuid, 'transport', 'نقل القاهرة ← الغردقة', t,
        '{"from":"القاهرة","to":"الغردقة","time":"08:00","vehicle":"باص 50 راكب"}', 4, '["أ","ب"]', 'EGP', 1500, 2000,
        current_setting('t.c')::uuid, NULL, '');
  PERFORM set_config('t.a', res->>'id', true);
  d := public.hotel_booking_detail((res->>'id')::uuid);
  PERFORM pg_temp.ok('09 booked: «انتظار التأكيد», due 2000, details/persons/phone kept, cost 1500 visible to the booker',
    pg_temp.sec(res->>'id') = 'awaiting' AND pg_temp.due(res->>'id') = 2000
    AND d->'service'->'details'->>'time' = '08:00' AND (d->'service'->>'persons')::int = 4
    AND d->'service'->'supplier'->>'phone' = '0101 222 3333' AND (d->'service'->>'cost')::numeric = 1500 AND d->>'kind' = 'service');
  PERFORM pg_temp.ok('10 not on the hotel board', NOT EXISTS (SELECT 1 FROM public.booking_board('hotel', '') WHERE reservation_id = (res->>'id')::uuid));
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', res->>'id'));
  PERFORM pg_temp.ok('11 cash customer needs a payment before going to the supplier', e LIKE '%للمورد%', e);
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), (res->>'id')::uuid, 500, current_setting('t.box')::uuid, current_setting('t.cash')::uuid, '', 'محمد');
  PERFORM public.hotel_booking_send_to_hotel((res->>'id')::uuid);
  PERFORM pg_temp.ok('12 deposit → «تأكيد من المورد»', pg_temp.sec(res->>'id') = 'hotel');
  e := pg_temp.err(format('SELECT public.hotel_booking_hotel_confirm(%L, %L)', res->>'id', ''));
  PERFORM pg_temp.ok('13 supplier confirmation reference required', e LIKE '%المورد%', e);
  PERFORM public.hotel_booking_hotel_confirm((res->>'id')::uuid, 'BUS-77');
  PERFORM pg_temp.ok('14 service day is today → «تنفيذ الخدمة»', pg_temp.sec(res->>'id') = 'checkin');
  e := pg_temp.err(format('SELECT public.service_booking_update(%L, NULL, NULL, NULL, NULL, NULL, 1400, %L)', res->>'id', 'خصم'));
  PERFORM pg_temp.ok('15 repricing below cost is refused', e LIKE '%أقل من التكلفة%', e);
  e := pg_temp.err(format('SELECT public.service_booking_update(%L, NULL, NULL, 5, NULL, NULL, 2500, %L)', res->>'id', ''));
  PERFORM pg_temp.ok('16 repricing after sending needs a reason', e LIKE '%سبب%', e);
  PERFORM public.service_booking_update((res->>'id')::uuid, NULL, NULL, 5, NULL, NULL, 2500, 'راكب زيادة');
  PERFORM pg_temp.ok('17 +1 person, sell 2500 → due 2500', pg_temp.due(res->>'id') = 2500);
  PERFORM public.hotel_booking_check_in((res->>'id')::uuid, 'تم النقل');
  PERFORM pg_temp.ok('18 service carried out; 2000 still due → «تحصيل», no more edits',
    pg_temp.sec(res->>'id') = 'collect'
    AND pg_temp.err(format('SELECT public.service_booking_update(%L, NULL, NULL, NULL, NULL, NULL, 3000, %L)', res->>'id', 'x')) IS NOT NULL);
END $$;

-- ---------------- credit customer: a service goes straight to the supplier
SELECT set_config('request.jwt.claim.sub','d2222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.customer_set_credit(current_setting('t.cc')::uuid, 'credit', 10000); END $$;
SELECT set_config('request.jwt.claim.sub','d1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE res jsonb;
BEGIN
  res := public.service_booking_create(current_setting('t.s')::uuid, 'visa', 'تأشيرة السعودية سياحية', ops_private.hb_today() + 10,
        '{"country":"السعودية","visa_type":"سياحية"}', 2, '[]', 'EGP', 3000, 3600, current_setting('t.cc')::uuid, NULL, '');
  PERFORM pg_temp.ok('19 credit customer: visa booking sent to the supplier automatically',
    (res->>'auto_sent')::boolean AND pg_temp.sec(res->>'id') = 'hotel'
    AND (SELECT used FROM public.customer_accounts('', current_setting('t.cc')::uuid)) = 3600);
END $$;

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
