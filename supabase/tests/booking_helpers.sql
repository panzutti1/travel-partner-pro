-- Extra employees on a booking and moving all of an employee's bookings (owner 2026-11-15).
-- ROLLBACK-ONLY. Needs the demo day trips (supabase/seed/demo_daytrips.sql) and «شركة عميل (تجربة)».
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change) VALUES
 ('00000000-0000-0000-0000-000000000000','e5555555-5555-4555-8555-555555555551','authenticated','authenticated','bh.a@test.invalid','{"full_name":"Agent A"}',now(),now(),'','','',''),
 ('00000000-0000-0000-0000-000000000000','e5555555-5555-4555-8555-555555555552','authenticated','authenticated','bh.b@test.invalid','{"full_name":"Agent B"}',now(),now(),'','','',''),
 ('00000000-0000-0000-0000-000000000000','e5555555-5555-4555-8555-555555555553','authenticated','authenticated','bh.c@test.invalid','{"full_name":"Agent C"}',now(),now(),'','','','');
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e5555555-5555-4555-8555-555555555551','sales'), ('e5555555-5555-4555-8555-555555555552','sales'),
 ('e5555555-5555-4555-8555-555555555553','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', 'e5555555-5555-4555-8555-55555555555' || _u, true) $$;
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.o',(SELECT id::text FROM service_offers WHERE title='داي يوز شاطئ مكادي — Demo'),true);
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_('1');
DO $$ DECLARE res jsonb; rid uuid; e text; d jsonb;
BEGIN
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'passengers', '[]'::jsonb, 'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3), 'idem_key', gen_random_uuid(),
    'lines', jsonb_build_array(
      jsonb_build_object('type', 'service', 'offer_id', current_setting('t.o'), 'service_date', ops_private.hb_today() + 5,
        'details', '{}'::jsonb, 'trip', jsonb_build_object('option', 0, 'adults', 2)),
      jsonb_build_object('type', 'service', 'offer_id', current_setting('t.o'), 'service_date', ops_private.hb_today() + 6,
        'details', '{}'::jsonb, 'trip', jsonb_build_object('option', 0, 'adults', 1)))));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM set_config('t.rid', rid::text, true);
  PERFORM set_config('t.rid2', res->'bookings'->1->>'id', true);

  PERFORM pg_temp.as_('3');
  e := pg_temp.err(format('SELECT public.hotel_booking_detail(%L)', rid));
  PERFORM pg_temp.ok('01 another agent does not see it', e LIKE '%مش من حجوزاتك%', e);
  e := pg_temp.err(format('SELECT public.reservation_helper_set(%L, %L, true)', rid, 'e5555555-5555-4555-8555-555555555553'));
  PERFORM pg_temp.ok('02 he cannot add himself', e LIKE '%لصاحبه%', e);

  PERFORM pg_temp.as_('1');
  PERFORM pg_temp.ok('03 the owner adds B on the whole booking (2 services)',
    public.reservation_helper_set(rid, 'e5555555-5555-4555-8555-555555555552', true) = 2);
  e := pg_temp.err(format('SELECT public.reservation_helper_set(%L, %L, true)', rid, 'e5555555-5555-4555-8555-555555555551'));
  PERFORM pg_temp.ok('04 the owner is not an extra', e LIKE '%صاحب الحجز%', e);
  d := public.hotel_booking_detail(rid);
  PERFORM pg_temp.ok('05 the file lists B', d->'helpers'->0->>'name' = 'Agent B' AND d->>'owner_name' = 'Agent A', (d->'helpers')::text);

  PERFORM pg_temp.as_('2');
  d := public.hotel_booking_detail(current_setting('t.rid2')::uuid);
  PERFORM pg_temp.ok('06 B sees both services', d->>'reservation_id' = current_setting('t.rid2'));
  e := pg_temp.err(format('SELECT public.reservation_helper_set(%L, %L, true)', rid, 'e5555555-5555-4555-8555-555555555553'));
  PERFORM pg_temp.ok('07 B cannot add others', e LIKE '%لصاحبه%', e);
  e := pg_temp.err(format('SELECT public.reservation_assign_all(%L, %L)', 'e5555555-5555-4555-8555-555555555551', 'e5555555-5555-4555-8555-555555555552'));
  PERFORM pg_temp.ok('08 B cannot move A''s bookings', e LIKE '%لصاحبها%', e);

  PERFORM pg_temp.as_('1');
  PERFORM pg_temp.ok('09 dry run counts one booking, two services',
    public.reservation_assign_all('e5555555-5555-4555-8555-555555555551', NULL, '', true) = '{"count": 2, "bookings": 1}'::jsonb);
  PERFORM pg_temp.ok('10 A moves all his bookings to B',
    (public.reservation_assign_all('e5555555-5555-4555-8555-555555555551', 'e5555555-5555-4555-8555-555555555552', 'أجازة')->>'count')::int = 2);
  e := pg_temp.err(format('SELECT public.hotel_booking_detail(%L)', rid));
  PERFORM pg_temp.ok('11 A no longer sees it', e LIKE '%مش من حجوزاتك%', e);
END $$;
RESET ROLE;
DO $$ BEGIN
  PERFORM pg_temp.ok('12 owner B, B dropped from extras, maker (commission) still A',
    (SELECT bool_and(owner_id = 'e5555555-5555-4555-8555-555555555552' AND created_by = 'e5555555-5555-4555-8555-555555555551')
       FROM reservations WHERE id IN (current_setting('t.rid')::uuid, current_setting('t.rid2')::uuid))
    AND NOT EXISTS (SELECT 1 FROM reservation_helpers WHERE reservation_id = current_setting('t.rid')::uuid AND removed_at IS NULL));
END $$;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
