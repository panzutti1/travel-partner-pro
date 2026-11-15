-- Changing a booked hotel (owner, 2026-11-15). ROLLBACK-ONLY. Needs the «(تجربة)» data:
-- «فندق تجربة مباشر - الغردقة» DBL AI = sell 5000 / cost 4500 a night.
-- Old nights keep their agreed price, new nights take today's list; a confirmed booking goes back
-- to «مستني المورد»; another hotel = cancel (no fees) + book in the same booking.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change) VALUES
 ('00000000-0000-0000-0000-000000000000','c3333333-3333-4333-8333-333333333333','authenticated','authenticated','am.sales@test.invalid','{"full_name":"Amend Booker"}',now(),now(),'','','','');
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c3333333-3333-4333-8333-333333333333','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true),
       set_config('t.h',(SELECT id::text FROM accommodations WHERE name='فندق تجربة مباشر - الغردقة'),true),
       set_config('t.dbl',(SELECT id::text FROM room_types WHERE code='DBL' LIMIT 1),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
DO $$ DECLARE base jsonb; res jsonb; rid uuid; x jsonb; e text; rooms jsonb; v jsonb; nid uuid;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'AM أحمد', 'phone', '', 'type', 'adult')),
    'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3));
  rooms := jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', jsonb_build_array(jsonb_build_array(0))));
  -- 3 nights agreed at 5200 a night (list 5000)
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.h'), 'check_in', '2026-12-10', 'check_out', '2026-12-13',
      'meal_plan', 'AI', 'currency', 'EGP', 'sell_total', 15600, 'rooms', rooms))));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM public.hotel_booking_hotel_confirm(rid, 'HC-1');

  -- the card's price while editing: two old nights at 5200, two new at 5000
  x := public.hotel_booking_amend_quote(rid, jsonb_build_object('check_in', '2026-12-11', 'check_out', '2026-12-15',
         'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1))));
  PERFORM pg_temp.ok('01 quote keeps the agreed nights', (x->'rooms'->'DBL'->>'total')::numeric = 20400
    AND (x->'rooms'->'DBL'->>'kept_nights')::int = 2 AND (x->'rooms'->'DBL')::text NOT LIKE '%cost%', (x->'rooms'->'DBL')::text);

  e := pg_temp.err(format('SELECT public.hotel_booking_amend(%L, %L::jsonb, %L)', rid,
         jsonb_build_object('check_in', '2026-12-10', 'check_out', '2026-12-14', 'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1))), ''));
  PERFORM pg_temp.ok('02 a confirmed booking needs a reason', e LIKE '%سبب%', e);

  -- one more night: 3 × 5200 + 5000
  x := public.hotel_booking_amend(rid, jsonb_build_object('check_in', '2026-12-10', 'check_out', '2026-12-14', 'meal_plan', 'AI',
         'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guest_names', jsonb_build_array('AM أحمد')))), 'العميل مد ليلة');
  v := pg_temp.q(format('SELECT t.sell_total, t.cost_total, s.check_out FROM reservation_line_totals t JOIN reservation_stays s ON s.id = t.line_id WHERE t.reservation_id = %L', rid));
  PERFORM pg_temp.ok('03 extend: sell 20600, cost 18000', (v->>'sell_total')::numeric = 20600 AND (v->>'cost_total')::numeric = 18000
    AND v->>'check_out' = '2026-12-14', v::text);
  PERFORM pg_temp.ok('04 back to «مستني المورد»', x->>'stage' = 'hotel_confirmation'
    AND (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'hotel_confirmation', x::text);
  PERFORM pg_temp.ok('05 voucher went pending', (public.voucher_list(rid)->'service'->0->>'status') = 'pending', (public.voucher_list(rid)->'service'->0)::text);
  PERFORM public.hotel_booking_hotel_confirm(rid, 'HC-1');
  PERFORM pg_temp.ok('06 confirmed again → voucher «معدّل»', (public.voucher_list(rid)->'service'->0->>'status') = 'amended');

  -- two rooms and a new room type would add allotment / prices; here: 2 × DBL, the second at the same kept nights
  x := public.hotel_booking_amend(rid, jsonb_build_object('check_in', '2026-12-10', 'check_out', '2026-12-14',
         'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2))), 'غرفة كمان');
  v := pg_temp.q(format('SELECT sell_total, cost_total FROM reservation_line_totals WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('07 second room at the same night prices', (v->>'sell_total')::numeric = 41200 AND (v->>'cost_total')::numeric = 36000, v::text);

  -- an agreed total for the new stay
  x := public.hotel_booking_amend(rid, jsonb_build_object('check_in', '2026-12-10', 'check_out', '2026-12-14', 'sell_total', 42000,
         'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 2))), 'سعر جديد');
  v := pg_temp.q(format('SELECT sell_total FROM reservation_line_totals WHERE reservation_id = %L', rid));
  PERFORM pg_temp.ok('08 agreed total', (v->>'sell_total')::numeric = 42000, v::text);

  e := pg_temp.err(format('SELECT public.hotel_booking_amend(%L, %L::jsonb, %L)', rid,
         jsonb_build_object('rooms', '[]'::jsonb), 'x'));
  PERFORM pg_temp.ok('09 no rooms → use cancel', e LIKE '%غرفة واحدة%', e);

  -- another hotel: an outside one in the same booking
  res := public.hotel_booking_switch(rid, 'الفندق اتملى', base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
    jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'AM Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', '2026-12-10', 'check_out', '2026-12-12',
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))))));
  nid := (res->'bookings'->0->>'id')::uuid;
  PERFORM pg_temp.ok('10 old hotel cancelled with no fees', (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'cancelled'
    AND (SELECT coalesce(cancel_fee, 0) FROM reservation_stays s JOIN hotel_bookings b ON b.stay_id = s.id WHERE b.reservation_id = rid) = 0);
  PERFORM pg_temp.ok('11 new hotel in the same booking', nid IS NOT NULL
    AND (SELECT group_id FROM reservations WHERE id = nid) = (SELECT group_id FROM reservations WHERE id = rid), res::text);

  -- outside hotel: one more night at its typed price
  x := public.hotel_booking_amend_external(nid, jsonb_build_object('check_in', '2026-12-10', 'check_out', '2026-12-13', 'meal_plan', 'AI',
         'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000)),
         'addons', jsonb_build_object('extras', '[]'::jsonb)), 'ليلة زيادة');
  v := pg_temp.q(format('SELECT sell_total, cost_total FROM reservation_line_totals WHERE reservation_id = %L', nid));
  PERFORM pg_temp.ok('12 outside hotel: 3 nights = 3000 / 2100', (v->>'sell_total')::numeric = 3000 AND (v->>'cost_total')::numeric = 2100, v::text);
  PERFORM pg_temp.ok('13 its details follow', (public.hotel_booking_detail(nid)->'service'->'details'->>'check_out') = '2026-12-13');
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
