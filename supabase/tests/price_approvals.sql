-- Selling under the minimum / cost with the GM's approval: held, refused, asked again, approved. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c4444444-4444-4444-8444-444444444444','authenticated','authenticated','pa.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c4444444-4444-4444-8444-444444444444','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c4444444-4444-4444-8444-444444444444', true);
DO $$ DECLARE base jsonb; ln jsonb; res jsonb; rid uuid; e text; x jsonb; t date := ops_private.hb_today();
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'PA Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 600)));
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PA أحمد', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(ln), 'payment', jsonb_build_object('due_date', t + 5));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid())));
  PERFORM pg_temp.ok('01 under cost with no reason → refused, says ask the GM', e LIKE '%محتاج موافقة المدير العام%', e);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم وجاي بمجموعة الشهر الجاي'));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('02 with a reason → booked and held', jsonb_array_length(res->'held') = 1
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'awaiting', res::text);
  x := public.price_approval_get(rid);
  PERFORM pg_temp.ok('03 the request: pending, reason, issue, no cost for sales', x->>'hold' = 'pending'
    AND x->>'reason' LIKE 'عميل دايم%' AND x->>'issues' LIKE '%أقل من التكلفة%' AND NOT (x->'snapshot' ? 'cost'), x::text);
  PERFORM pg_temp.ok('04 the sheet sees it', EXISTS (SELECT 1 FROM jsonb_array_elements(public.price_holds()) h WHERE (h->>'reservation_id')::uuid = rid AND h->>'status' = 'pending'));
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', rid));
  PERFORM pg_temp.ok('05 can''t be sent before the GM', e LIKE '%مستني موافقة المدير العام%', e);
  e := pg_temp.err(format('SELECT public.price_approval_decide(%L, true, %L)', x->>'id', ''));
  PERFORM pg_temp.ok('06 sales can''t approve', e LIKE '%للمدير العام بس%', e);
  PERFORM set_config('t.rid', rid::text, true);
  PERFORM set_config('t.aid', x->>'id', true);
END $$;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE rid uuid := current_setting('t.rid')::uuid; e text; g jsonb;
BEGIN
  g := public.gm_inbox();
  PERFORM pg_temp.ok('07 it is on the GM desk with the cost', EXISTS (SELECT 1 FROM jsonb_array_elements(g->'prices') p
    WHERE (p->>'reservation_id')::uuid = rid AND p->'snapshot' ? 'cost'));
  e := pg_temp.err(format('SELECT public.price_approval_decide(%L, false, %L)', current_setting('t.aid'), ''));
  PERFORM pg_temp.ok('08 refusing needs a reason', e LIKE '%سبب الرفض%', e);
  PERFORM public.price_approval_decide(current_setting('t.aid')::uuid, false, 'ارفع السعر للتكلفة على الأقل');
  PERFORM pg_temp.ok('09 refused → still held as refused', public.price_approval_get(rid)->>'hold' = 'rejected'
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'awaiting');
END $$;
SELECT set_config('request.jwt.claim.sub', 'c4444444-4444-4444-8444-444444444444', true);
DO $$ DECLARE rid uuid := current_setting('t.rid')::uuid; e text; x jsonb;
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_booking_send_to_hotel(%L)', rid));
  PERFORM pg_temp.ok('10 refused price can''t be sent', e LIKE '%رفض السعر%', e);
  PERFORM public.price_approval_request(rid, 'العميل وافق يزود شوية — اعتبره عرض');
  x := public.price_approval_get(rid);
  PERFORM pg_temp.ok('11 asked again → pending', x->>'hold' = 'pending', x::text);
END $$;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE rid uuid := current_setting('t.rid')::uuid; r jsonb;
BEGIN
  r := public.price_approval_decide((public.price_approval_get(rid)->>'id')::uuid, true, '');
  PERFORM pg_temp.ok('12 approved → sent to the supplier at once', r->>'sent' = 'true'
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'hotel_confirmation', r::text);
  PERFORM pg_temp.ok('13 every step is logged', (SELECT count(*) FROM reservation_events WHERE reservation_id = rid
    AND event IN ('price_approval_requested', 'price_rejected', 'price_approved')) = 4);
END $$;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE base jsonb; res jsonb; e text; t date := ops_private.hb_today(); rid uuid;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'GM أحمد', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'GM Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 600)))),
    'payment', jsonb_build_object('due_date', t + 5));
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', base || jsonb_build_object('idem_key', gen_random_uuid())));
  PERFORM pg_temp.ok('15 the GM too needs a reason', e LIKE '%محتاج موافقة المدير العام%', e);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'تجربة المدير'));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('16 the GM''s own booking is held and on his desk', jsonb_array_length(res->'held') = 1
    AND EXISTS (SELECT 1 FROM jsonb_array_elements(public.gm_inbox()->'prices') p WHERE (p->>'reservation_id')::uuid = rid));
END $$;
RESET ROLE;
SELECT pg_temp.ok('14 requests are never deleted',
  pg_temp.err(format('DELETE FROM price_approvals WHERE reservation_id = %L', current_setting('t.rid'))) LIKE '%مابتتمسحش%');
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
