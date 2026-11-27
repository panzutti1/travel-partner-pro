-- «فندق جديد» (typed by name, owner 2026-11-27) while booking an outside hotel bought direct: registered with its basic data AND as a supplier, and a
-- booking of it reaches the supplier's account, his statement and «كشف الوصول» like any hotel. ROLLBACK-ONLY.
-- Expected: every line «PASS».
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','qa.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c3333333-3333-4333-8333-333333333333','authenticated','authenticated','qa.gm@test.invalid','{"full_name":"GM"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c4444444-4444-4444-8444-444444444444','authenticated','authenticated','qa.hr@test.invalid','{"full_name":"HR"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('c1111111-1111-4111-8111-111111111111','sales'),('c3333333-3333-4333-8333-333333333333','system_administrator');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'QA عميل', id, true FROM public.party_categories WHERE code_prefix='CRP';
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='QA عميل'),true), set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c4444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('01 an employee with no booking / contracting right cannot',
  pg_temp.err($$SELECT public.hotel_quick_add('QA Nile View', 'الأقصر', '', '', '', NULL, '')$$) LIKE '%فريق الحجز%');

SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE h jsonb; h2 jsonb; res jsonb; rid uuid; t date := ops_private.hb_today(); x jsonb; st jsonb; m jsonb;
BEGIN
  PERFORM pg_temp.ok('02 the name is needed', pg_temp.err($q$SELECT public.hotel_quick_add(' ', '', '', '', '', NULL, '')$q$) LIKE '%اسم الفندق%');
  PERFORM pg_temp.ok('03 a wrong phone is refused', pg_temp.err($q$SELECT public.hotel_quick_add('QA Nile View', '', '', '12', '', NULL, '')$q$) LIKE '%تليفون%');

  h := public.hotel_quick_add('QA Nile View', 'الأقصر', 'الكورنيش', '0100 765 4321', 'Res@QA-Nile.test', 4, 'أستاذ كريم');
  PERFORM pg_temp.ok('04 the booking team registers the hotel with its city, address, phone and stars',
    (SELECT a.contract_mode = 'on_request' AND a.status = 'active' AND a.stars = 4 AND a.phone = '0100 765 4321'
            AND a.email = 'res@qa-nile.test' AND a.address = 'الكورنيش' AND d.name = 'الأقصر'
       FROM public.accommodations a JOIN public.destinations d ON d.id = a.destination_id WHERE a.id = (h->>'id')::uuid), h::text);
  PERFORM pg_temp.ok('06 it is offered at once for «مباشر»',
    EXISTS (SELECT 1 FROM jsonb_array_elements(public.hotel_booking_sources()->'hotels') z WHERE z->>'id' = h->>'id' AND z->>'city' = 'الأقصر'));
  h2 := public.hotel_quick_add('qa  nile view', 'الأقصر', '', '', '', NULL, '');
  PERFORM pg_temp.ok('07 the same name again gives the same hotel, not a second one',
    h2->>'id' = h->>'id' AND (h2->>'existing')::boolean
    AND (SELECT count(*) FROM public.accommodations WHERE name_key = public.md_name_key('QA Nile View')) = 1);
  h2 := public.hotel_quick_add('QA New Town Inn', 'مدينة جديدة', 'شارع 9', '', '', NULL, '');
  PERFORM pg_temp.ok('08 a city we don''t know stays in the address',
    (SELECT a.destination_id IS NULL AND a.address = 'مدينة جديدة — شارع 9' FROM public.accommodations a
      WHERE a.id = (h2->>'id')::uuid));
  -- booked as an outside hotel bought direct: 2 rooms × 3 nights, cost 800 / sell 1100 a night
  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
           'customer_id', current_setting('t.c'),
           'payment', jsonb_build_object('due_date', t + 5),
           'passengers', jsonb_build_array(jsonb_build_object('name', 'QA أحمد', 'phone', '', 'type', 'adult')),
           'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'direct', 'hotel_id', h->>'id',
             'hotel_name', '', 'city', 'الأقصر', 'address', '', 'check_in', t + 10, 'check_out', t + 13, 'meal_plan', 'BB',
             'currency', 'EGP', 'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 2, 'cost_night', 800, 'sell_night', 1100))))));
  rid := (res->'bookings'->0->>'id')::uuid;
  SELECT to_jsonb(z) INTO x FROM (SELECT lt.supplier_party_id, lt.cost_total, lt.sell_total FROM public.reservation_line_totals lt
                                   WHERE lt.reservation_id = rid) z;
  PERFORM pg_temp.ok('09 the booking''s supplier is the new hotel''s account (cost 4800, sell 6600)',
    x->>'supplier_party_id' = h->>'supplier_id' AND (x->>'cost_total')::numeric = 4800 AND (x->>'sell_total')::numeric = 6600, x::text);
  m := (SELECT z FROM jsonb_array_elements(public.booking_manifest(t + 10, t + 10)) z WHERE (z->>'reservation_id')::uuid = rid);
  PERFORM pg_temp.ok('10 «كشف الوصول» lists it under the hotel', m->>'provider_id' = h->>'id', coalesce(m::text, 'not in the manifest'));

  PERFORM set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
  PERFORM pg_temp.ok('05 the hotel is a supplier of kind hotel, its phone the reservations contact',
    (SELECT p.is_supplier AND 'hotel' = ANY(p.supplier_types)
            AND EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id AND c.department = 'reservations' AND c.phone = '0100 765 4321' AND c.name = 'أستاذ كريم')
       FROM public.parties p WHERE p.id = (h->>'supplier_id')::uuid
        AND p.id = (SELECT supplier_party_id FROM public.accommodations WHERE id = (h->>'id')::uuid)));
  st := public.party_statement_detail((h->>'supplier_id')::uuid, 'supplier', 'EGP', NULL, NULL);
  PERFORM pg_temp.ok('11 the supplier''s statement shows the booking at its cost', st::text LIKE '%4800%' AND st::text LIKE '%QA Nile View%', left(st::text, 300));
END $$;
RESET ROLE;
SELECT current_setting('t.r');
ROLLBACK;
