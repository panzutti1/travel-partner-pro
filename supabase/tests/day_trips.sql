-- Day trips («رحلات اليوم», owner 2026-11-15). ROLLBACK-ONLY. Needs the «(تجربة)» data.
-- Contracting saves a trip program (options per adult / child / infant or per booking, run days, seats
-- per day); the booking team books it from «إنشاء حجز»: priced on the server, a full day is refused
-- unless the user has daytrips.overbook (GM, admin, reservations manager), names optional; an outside trip books as a service.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change) VALUES
 ('00000000-0000-0000-0000-000000000000','d4444444-4444-4444-8444-444444444441','authenticated','authenticated','dt.buyer@test.invalid','{"full_name":"Trip Buyer"}',now(),now(),'','','',''),
 ('00000000-0000-0000-0000-000000000000','d4444444-4444-4444-8444-444444444442','authenticated','authenticated','dt.sales@test.invalid','{"full_name":"Trip Seller"}',now(),now(),'','','',''),
 ('00000000-0000-0000-0000-000000000000','d4444444-4444-4444-8444-444444444443','authenticated','authenticated','dt.gm@test.invalid','{"full_name":"Trip GM"}',now(),now(),'','','','');
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('d4444444-4444-4444-8444-444444444441','purchasing'),
 ('d4444444-4444-4444-8444-444444444442','sales'),
 ('d4444444-4444-4444-8444-444444444443','general_manager'),
 ('d4444444-4444-4444-8444-444444444443','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.s',(SELECT id::text FROM parties WHERE is_supplier AND status='active' ORDER BY created_at LIMIT 1),true);
-- next Saturday (ISO 6) and the Sunday after it
SELECT set_config('t.sat', (ops_private.hb_today() + ((6 - extract(isodow FROM ops_private.hb_today())::int + 7) % 7) + 7)::text, true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'd4444444-4444-4444-8444-444444444441', true);
DO $$ DECLARE oid uuid; o jsonb; e text;
BEGIN
  e := pg_temp.err(format('SELECT public.service_offer_save(%L::jsonb)', jsonb_build_object('kind', 'daytrip', 'title', 'يخت الغردقة',
    'supplier_id', current_setting('t.s'), 'currency', 'EGP', 'sell', 1, 'cost', 0,
    'program', jsonb_build_object('options', jsonb_build_array(jsonb_build_object('name', 'بدون نقل', 'prices', '{}'::jsonb))))));
  PERFORM pg_temp.ok('01 an option needs an adult price', e LIKE '%سعر الفرد الكبير%', e);
  e := pg_temp.err(format('SELECT public.service_offer_save(%L::jsonb)', jsonb_build_object('kind', 'daytrip', 'title', 'يخت الغردقة',
    'supplier_id', current_setting('t.s'), 'currency', 'EGP', 'sell', 1, 'cost', 0,
    'program', jsonb_build_object('options', jsonb_build_array(jsonb_build_object('name', 'x', 'prices', jsonb_build_object('adult', 1000)))),
    'program_cost', jsonb_build_object('options', jsonb_build_array(jsonb_build_object('adult', 1200))))));
  PERFORM pg_temp.ok('02 cost above the price is refused', e LIKE '%أعلى من سعر البيع%', e);

  oid := public.service_offer_save(jsonb_build_object('kind', 'daytrip', 'title', 'يخت الغردقة', 'supplier_id', current_setting('t.s'),
    'currency', 'EGP', 'sell', 1, 'cost', 0,
    'program', jsonb_build_object('category', 'رحلات يخت', 'destination', 'الغردقة', 'start_time', '09:00', 'end_time', '16:00',
       'meeting_point', 'مارينا الغردقة', 'days', jsonb_build_array(6, 6, 9, 1), 'capacity', 5, 'child_age', '6–11',
       'includes', jsonb_build_array('غدا', 'سنوركل'), 'excludes', jsonb_build_array('رسوم المارينا'),
       'pickups', jsonb_build_array(jsonb_build_object('name', 'فندق الشيراتون', 'time', '08:00'), jsonb_build_object('name', '', 'time', '')),
       'options', jsonb_build_array(
         jsonb_build_object('name', 'بدون نقل', 'prices', jsonb_build_object('adult', 1000, 'child', 500, 'infant', 0)),
         jsonb_build_object('name', 'يخت خاص', 'per', 'booking', 'prices', jsonb_build_object('group', 15000)))),
    'program_cost', jsonb_build_object('options', jsonb_build_array(jsonb_build_object('adult', 700, 'child', 300),
                                                                    jsonb_build_object('group', 11000)))));
  PERFORM set_config('t.o', oid::text, true);
  o := pg_temp.q(format('SELECT o.kind, o.sell_price, o.program, c.cost, c.program_cost FROM service_offers o JOIN service_offer_costs c ON c.offer_id = o.id WHERE o.id = %L', oid));
  PERFORM pg_temp.ok('03 saved: from-price 1000, cost 700', (o->>'sell_price')::numeric = 1000 AND (o->>'cost')::numeric = 700, o::text);
  PERFORM pg_temp.ok('04 run days cleaned, empty pickup dropped', o->'program'->'days' = '[1, 6]'::jsonb
    AND jsonb_array_length(o->'program'->'pickups') = 1 AND o->'program'->>'capacity' = '5', (o->'program')::text);
  PERFORM pg_temp.ok('05 infant free kept, its cost 0', (o->'program'->'options'->0->'prices'->>'infant')::numeric = 0
    AND (o->'program_cost'->'options'->0->>'infant')::numeric = 0, (o->'program_cost')::text);
END $$;

SELECT set_config('request.jwt.claim.sub', 'd4444444-4444-4444-8444-444444444442', true);
DO $$ DECLARE base jsonb; res jsonb; rid uuid; e text; v jsonb; d date := current_setting('t.sat')::date; ln jsonb;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'), 'passengers', '[]'::jsonb,
    'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3));
  PERFORM pg_temp.ok('06 sales see no cost', (SELECT bool_and(x->'cost' = 'null'::jsonb AND x->'program_cost' = 'null'::jsonb)
    FROM jsonb_array_elements(public.service_offers_list('daytrip', '', NULL, false)) x));
  ln := jsonb_build_object('type', 'service', 'offer_id', current_setting('t.o'), 'service_date', d, 'details', '{}'::jsonb,
          'trip', jsonb_build_object('option', 0, 'adults', 2, 'children', 1, 'infants', 1, 'pickup', 'فندق الشيراتون'),
          'seat_names', jsonb_build_array('حسن علي', '', '', ''));
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln)));
  rid := (res->'bookings'->0->>'id')::uuid;
  v := pg_temp.q(format('SELECT t.sell_total, t.cost_total, e.persons, e.service_kind, e.details, e.guest_names FROM reservation_extras e JOIN reservation_line_totals t ON t.line_id = e.id WHERE e.reservation_id = %L', rid));
  PERFORM pg_temp.ok('07 priced on the server: 2×1000 + 500 + 0 = 2500, cost 1700', (v->>'sell_total')::numeric = 2500
    AND (v->>'cost_total')::numeric = 1700 AND (v->>'persons')::int = 4 AND v->>'service_kind' = 'daytrip', v::text);
  PERFORM pg_temp.ok('08 details: option, people, pickup + time; one name is enough', v->'details'->>'option' = 'بدون نقل'
    AND v->'details'->>'pickup_time' = '08:00' AND v->'details'->>'pax' LIKE '2 كبار%' AND v->'guest_names'->>0 = 'حسن علي'
    AND v->'details'->>'includes' = 'غدا، سنوركل' AND v->'details'->>'end_time' = '16:00', v::text);
  PERFORM pg_temp.ok('09 seats of the day: 4 of 5', (public.daytrip_seats(current_setting('t.o')::uuid, d)->>'left')::int = 1);

  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln || jsonb_build_object('trip', jsonb_build_object('option', 0, 'adults', 2))))));
  PERFORM pg_temp.ok('10 a full day is refused for sales', e LIKE '%كاملة%فاضل 1 من 5%موافقة%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln || jsonb_build_object('service_date', d + 1, 'trip', jsonb_build_object('option', 0, 'adults', 1))))));
  PERFORM pg_temp.ok('11 not on a day it does not run', e LIKE '%مش بتطلع يوم%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln || jsonb_build_object('service_date', d + 2, 'trip', jsonb_build_object('option', 0, 'adults', 1, 'pickup', 'مكان تاني'))))));
  PERFORM pg_temp.ok('12 an unknown pickup is refused', e LIKE '%نقطة التجمع%', e);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln || jsonb_build_object('service_date', d + 2, 'sell', 100, 'trip', jsonb_build_object('option', 0, 'adults', 1))))));
  PERFORM pg_temp.ok('13 below cost is refused', e LIKE '%أقل من%', e);

  -- private yacht on Monday: one price for the booking
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    ln || jsonb_build_object('service_date', d + 2, 'seat_names', '[]'::jsonb, 'trip', jsonb_build_object('option', 1, 'adults', 3, 'children', 2)))));
  v := pg_temp.q(format('SELECT t.sell_total, t.cost_total, e.persons FROM reservation_extras e JOIN reservation_line_totals t ON t.line_id = e.id WHERE e.reservation_id = %L', (res->'bookings'->0->>'id')));
  PERFORM pg_temp.ok('14 private: 15000 / 11000 for 5 people', (v->>'sell_total')::numeric = 15000 AND (v->>'cost_total')::numeric = 11000
    AND (v->>'persons')::int = 5, v::text);

  -- outside trip company: typed cost and sell
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'service', 'kind', 'daytrip', 'supplier_id', current_setting('t.s'), 'title', 'سفاري الغردقة',
      'service_date', d, 'currency', 'EGP', 'cost', 800, 'sell', 1100, 'details', jsonb_build_object('adults', '2'),
      'seat_names', jsonb_build_array('', '')))));
  v := pg_temp.q(format('SELECT t.sell_total, e.persons, e.service_kind FROM reservation_extras e JOIN reservation_line_totals t ON t.line_id = e.id WHERE e.reservation_id = %L', (res->'bookings'->0->>'id')));
  PERFORM pg_temp.ok('15 outside trip books as a service', (v->>'sell_total')::numeric = 1100 AND v->>'service_kind' = 'daytrip', v::text);
END $$;

SELECT set_config('request.jwt.claim.sub', 'd4444444-4444-4444-8444-444444444443', true);
DO $$ DECLARE res jsonb; d date := current_setting('t.sat')::date;
BEGIN
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', '[]'::jsonb, 'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3), 'idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(jsonb_build_object('type', 'service', 'offer_id', current_setting('t.o'), 'service_date', d,
      'details', '{}'::jsonb, 'trip', jsonb_build_object('option', 0, 'adults', 2)))));
  PERFORM pg_temp.ok('16 the GM may book a full day', res->'bookings'->0->>'id' IS NOT NULL
    AND (public.daytrip_seats(current_setting('t.o')::uuid, d)->>'taken')::int = 6);
  PERFORM pg_temp.ok('17 the voucher is a tour voucher', pg_temp.q(format('SELECT ops_private.voucher_kind_for(%L) k', res->'bookings'->0->>'id'))->>'k' = 'tour');
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
