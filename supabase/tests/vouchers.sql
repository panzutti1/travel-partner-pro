-- Official vouchers: issue, auto on confirmation, versions, trip voucher, cancel, verify. Run inside BEGIN … ROLLBACK.
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change) VALUES
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','vo.sales@test.invalid','{"full_name":"Voucher Booker"}',now(),now(),'','','','');
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c2222222-2222-4222-8222-222222222222','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
DO $$ DECLARE ln jsonb; res jsonb; a uuid; b uuid; v jsonb; l jsonb; e text; t date := ops_private.hb_today(); tok1 text; tokp text;
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'VO Lagoon',
      'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', 'الممشى السياحي', 'check_in', t + 20, 'check_out', t + 23,
      'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 713, 'sell_night', 1117)));
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', 'ملاحظة داخلية سرية', 'customer_id', current_setting('t.c'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'VO أحمد سمير', 'phone', '', 'type', 'adult')), 'idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(ln, ln || jsonb_build_object('hotel_name', 'VO Second', 'check_in', t + 25, 'check_out', t + 27)),
    'payment', jsonb_build_object('due_date', t + 5)));
  a := (res->'bookings'->0->>'id')::uuid; b := (res->'bookings'->1->>'id')::uuid;

  v := public.voucher_issue(a, false, NULL, 'en', jsonb_build_object('nationality', 'Egyptian', 'special_requests', 'High floor'), NULL);
  PERFORM pg_temp.ok('01 issued, pending before confirmation', v->>'status' = 'pending' AND (v->>'version')::int = 1 AND v->>'kind' = 'hotel', v->>'status');
  PERFORM pg_temp.ok('02 number like V26-00001', v->>'number' ~ '^V\d{2}-\d{5}$', v->>'number');
  PERFORM pg_temp.ok('03 no money and no supplier in the voucher',
    (v->'data')::text NOT LIKE '%713%' AND (v->'data')::text NOT LIKE '%1117%' AND (v->'data')::text NOT LIKE '%cost%'
    AND (v->'data')::text NOT LIKE '%شركة النيل للفنادق%' AND (v->'data')::text NOT LIKE '%سرية%', left((v->'data')::text, 200));
  PERFORM pg_temp.ok('04 hotel, dates, nights, guest', v->'data'->'hotel'->>'name' = 'VO Lagoon' AND (v->'data'->>'nights')::int = 3
    AND v->'data'->>'lead_guest' = 'VO أحمد سمير', (v->'data')::text);
  PERFORM pg_temp.ok('05 default terms in English', v->'terms'->>'checkin' LIKE 'Check-in from%' AND v->'terms'->>'cancellation' <> '');
  tok1 := v->>'token';

  -- supplier confirms → a confirmed version on its own, same number, extras kept
  PERFORM public.hotel_booking_hotel_confirm(a, 'CN-123');
  l := public.voucher_list(a);
  PERFORM pg_temp.ok('06 auto version 2 confirmed', (l->'service'->0->>'version')::int = 2 AND l->'service'->0->>'status' = 'confirmed'
    AND (l->'service'->0->>'auto')::boolean AND l->'service'->0->>'number' = v->>'number', (l->'service'->0)::text);
  PERFORM pg_temp.ok('07 extras and language kept', l->'service'->0->'extras'->>'nationality' = 'Egyptian' AND l->'service'->0->>'lang' = 'en');
  PERFORM pg_temp.ok('08 not outdated right after', NOT (l->'service'->0->>'outdated')::boolean);

  PERFORM public.hotel_booking_set_confirmation(a, 'CN-999');
  l := public.voucher_list(a);
  PERFORM pg_temp.ok('09 change in the booking → needs reissue', (l->'service'->0->>'outdated')::boolean);
  v := public.voucher_issue(a, false, NULL, NULL, jsonb_build_object('nationality', 'Egyptian'), jsonb_build_object('cancellation', 'Non refundable'));
  PERFORM pg_temp.ok('10 reissue = amended version 3', (v->>'version')::int = 3 AND v->>'status' = 'amended' AND v->'data'->>'confirmation_no' = 'CN-999', v::text);
  PERFORM pg_temp.ok('11 terms override for this booking', v->'terms'->>'cancellation' = 'Non refundable' AND v->'terms'->>'checkin' LIKE 'Check-in%');

  -- the whole trip
  v := public.voucher_issue(b, true, NULL, 'ar', '{}'::jsonb, NULL);
  PERFORM pg_temp.ok('12 trip voucher has both services, pending while one waits', v->>'kind' = 'package'
    AND jsonb_array_length(v->'data'->'services') = 2 AND v->>'status' = 'pending', v->>'status');
  tokp := v->>'token';
  e := pg_temp.err(format('SELECT public.voucher_issue(%L, false, %L)', a, 'package'));
  PERFORM pg_temp.ok('13 package only for the whole trip', e LIKE '%الرحلة الكاملة%', e);

  -- confirming the second service with no voucher makes one by itself
  PERFORM public.hotel_booking_hotel_confirm(b, '');
  l := public.voucher_list(b);
  PERFORM pg_temp.ok('14 auto voucher on confirmation', jsonb_array_length(l->'service') = 1 AND l->'service'->0->>'status' = 'confirmed'
    AND l->'service'->0->>'lang' = 'ar', (l->'service')::text);
  PERFORM pg_temp.ok('15 trip voucher now outdated', (l->'trip'->0->>'outdated')::boolean);

  -- cancel
  e := pg_temp.err(format('SELECT public.voucher_cancel(%L, %L)', (l->'service'->0->>'id'), ''));
  PERFORM pg_temp.ok('16 cancel needs a reason', e LIKE '%سبب%', e);
  v := public.voucher_cancel((l->'service'->0->>'id')::uuid, 'طلب العميل');
  PERFORM pg_temp.ok('17 cancelled', v->>'status' = 'cancelled' AND v->>'cancel_reason' = 'طلب العميل');
  PERFORM public.voucher_log((l->'trip'->0->>'id')::uuid, 'whatsapp');
  l := public.voucher_list(b);
  PERFORM pg_temp.ok('18 delivery logged', l->'trip'->0->'events'->0->>'event' = 'whatsapp', (l->'trip'->0->'events')::text);

  -- cancelling the booking cancels its voucher
  PERFORM public.hotel_booking_cancel_settle(a, 'العميل لغى', 0, 0);
  l := public.voucher_list(a);
  PERFORM pg_temp.ok('19 booking cancelled → voucher cancelled', l->'service'->0->>'status' = 'cancelled', l->'service'->0->>'status');
  e := pg_temp.err(format('SELECT public.voucher_issue(%L)', a));
  PERFORM pg_temp.ok('20 no new voucher for a cancelled booking', e LIKE '%ملغي%', e);

  PERFORM set_config('t.tok1', tok1, true);
  PERFORM set_config('t.tokp', tokp, true);
  PERFORM pg_temp.ok('21 search by guest finds them', jsonb_array_length(public.voucher_search('VO أحمد', '', NULL, NULL)) >= 2);
END $$;

-- the QR page: anyone can check, sees only the proof
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
DO $$ DECLARE x jsonb;
BEGIN
  x := public.voucher_verify(current_setting('t.tok1'));
  PERFORM pg_temp.ok('22 old version shows the newer one', (x->>'found')::boolean AND NOT (x->>'is_current')::boolean
    AND (x->>'current_version')::int = 3 AND x->>'current_status' = 'cancelled', x::text);
  PERFORM pg_temp.ok('23 guest name masked, nothing else leaks', x->>'lead_guest' = 'VO أ. س.' AND x::text NOT LIKE '%CN-%' AND x ? 'title', x->>'lead_guest');
  x := public.voucher_verify('0000');
  PERFORM pg_temp.ok('24 bad token → not found', NOT (x->>'found')::boolean);
  PERFORM pg_temp.ok('25 anon cannot list', pg_temp.err('SELECT public.voucher_search()') LIKE '%permission%');
END $$;
RESET ROLE;
DO $$ BEGIN
  PERFORM pg_temp.ok('26 vouchers are never deleted', pg_temp.err('DELETE FROM public.vouchers') LIKE '%مابتتمسحش%');
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
