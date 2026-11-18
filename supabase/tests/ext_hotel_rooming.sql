-- Rooming sheet for an outside hotel (owner 2026-11-18). ROLLBACK-ONLY. Needs the «(تجربة)» data.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c8888888-8888-4888-8888-888888888888','authenticated','authenticated','xr.sales@test.invalid','{"full_name":"XR"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c8888888-8888-4888-8888-888888888888','sales');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c8888888-8888-4888-8888-888888888888', true);
DO $$ DECLARE t date := ops_private.hb_today(); res jsonb; rid uuid; d jsonb; r jsonb; m jsonb; e text; out text := '';
BEGIN
  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
    'payment', jsonb_build_object('due_date', t + 5, 'rest_way', 'transfer'),
    'customer_id', (SELECT id FROM parties WHERE name='شركة عميل (تجربة)'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'XR أحمد', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'XR Lagoon',
       'supplier_id', (SELECT id FROM parties WHERE name='شركة النيل للفنادق (تجربة)'), 'city', 'الغردقة', 'address', '',
       'check_in', t + 10, 'check_out', t + 12, 'meal_plan', 'AI', 'currency', 'EGP',
       'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 2, 'cost_night', 700, 'sell_night', 1000),
                                       jsonb_build_object('room', 'سنجل', 'qty', 1, 'cost_night', 500, 'sell_night', 800))))));
  rid := (res->'bookings'->0->>'id')::uuid;
  d := public.hotel_booking_detail(rid);
  out := out || CASE WHEN jsonb_array_length(d->'ext_rooms') = 2 AND (d->'ext_rooms'->0->>'qty')::int = 2 THEN 'PASS 01 two room lines' ELSE 'FAIL 01 ' || (d->'ext_rooms')::text END || E'\n';
  r := public.hotel_booking_rooming_import(rid, jsonb_build_array(
     jsonb_build_object('room_type_id', d->'ext_rooms'->0->>'room_type_id', 'names', '["أحمد علي","منى سيد"]'::jsonb,
                        'phones', '["01001234567",""]'::jsonb, 'notes', '["","دور عالي"]'::jsonb)));
  out := out || CASE WHEN (r->>'filled')::int = 2 AND (r->>'rooms')::int = 3 THEN 'PASS 02 names saved' ELSE 'FAIL 02 ' || r::text END || E'\n';
  BEGIN
    PERFORM public.hotel_booking_rooming_import(rid, jsonb_build_array(
      jsonb_build_object('room_type_id', d->'ext_rooms'->1->>'room_type_id', 'names', '["a","b"]'::jsonb)));
  EXCEPTION WHEN others THEN e := SQLERRM; END;
  out := out || CASE WHEN e LIKE '%عدّل الفندق%' THEN 'PASS 03 more rooms than booked refused' ELSE 'FAIL 03 ' || coalesce(e, 'accepted') END || E'\n';
  m := (SELECT x FROM jsonb_array_elements(public.booking_manifest(t + 10, t + 10)) x WHERE (x->>'reservation_id')::uuid = rid);
  out := out || CASE WHEN m->'rooms'->0->'guest_names'->>1 = 'منى سيد' AND m->'rooms'->0->'guest_notes'->>1 = 'دور عالي'
                     AND NOT (m->'details' ? 'rooming') THEN 'PASS 04 the manifest lists the receivers' ELSE 'FAIL 04 ' || coalesce(m::text, 'missing') END || E'\n';
  e := NULL;
  BEGIN
    PERFORM public.hotel_booking_amend_external(rid, jsonb_build_object('check_in', t + 10, 'check_out', t + 13, 'meal_plan', 'AI',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 2, 'cost_night', 700, 'sell_night', 1000),
                                      jsonb_build_object('room', 'سنجل', 'qty', 1, 'cost_night', 500, 'sell_night', 800))), 'ليلة زيادة');
  EXCEPTION WHEN others THEN e := SQLERRM; END;
  d := public.hotel_booking_detail(rid);
  out := out || CASE WHEN e IS NULL AND d->'ext_rooms'->0->'guest_names'->>0 = 'أحمد علي' THEN 'PASS 05 names survive an amendment' ELSE 'FAIL 05 ' || coalesce(e, (d->'ext_rooms')::text) END || E'\n';
  RAISE EXCEPTION 'R:%', out;
END $$;
ROLLBACK;
