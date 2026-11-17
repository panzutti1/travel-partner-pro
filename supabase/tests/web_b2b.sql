-- B2B website (owner 2026-11-17). ROLLBACK-ONLY, on the demo data (Jaz Little Venice Demo has a general
-- sell season linked to a cost season). B2B prices never below cost, only finance / GM price, only
-- contracting / GM publish; anon sees published items and B2B prices only and can send a request, which
-- the booking team assigns and links to a real booking.
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
SELECT set_config('t.hotel', (SELECT id::text FROM accommodations WHERE name = 'Jaz Little Venice Demo'), true),
       set_config('t.gm', (SELECT user_id::text FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1), true),
       set_config('t.sales', (SELECT user_id::text FROM access_assignments WHERE role_code = 'sales' LIMIT 1), true),
       set_config('t.res', (SELECT id::text FROM reservations LIMIT 1), true);
SELECT set_config('t.rate', (SELECT id::text FROM stay_rates WHERE accommodation_id = current_setting('t.hotel')::uuid AND kind = 'sell' AND status = 'active'
                              AND customer_party_id IS NULL AND category_id IS NULL AND valid_to >= current_date AND cost_rate_id IS NOT NULL ORDER BY created_at DESC LIMIT 1), true);
SELECT set_config('t.room', (SELECT room_type_id::text FROM stay_rate_rooms WHERE rate_id = current_setting('t.rate')::uuid LIMIT 1), true);
-- highest cost night of that room in the season = a safe B2B price; one below the lowest = refused
SELECT set_config('t.cmax', (SELECT max(ops_private.rate_night(r.cost_rate_id, current_setting('t.room')::uuid, g::date))::text
                              FROM stay_rates r, generate_series(r.valid_from, r.valid_to, interval '1 day') g WHERE r.id = current_setting('t.rate')::uuid), true),
       set_config('t.cmin', (SELECT min(ops_private.rate_night(r.cost_rate_id, current_setting('t.room')::uuid, g::date))::text
                              FROM stay_rates r, generate_series(r.valid_from, r.valid_to, interval '1 day') g WHERE r.id = current_setting('t.rate')::uuid), true);
SET LOCAL ROLE authenticated;

-- pricing
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
SELECT pg_temp.ok('sales cannot price B2B', pg_temp.err(format($q$SELECT public.web_rate_rooms_save(%L, '[{"room_type_id":"%s","weekday":5000}]')$q$, current_setting('t.rate'), current_setting('t.room'))) IS NOT NULL);
SELECT pg_temp.ok('sales cannot publish', pg_temp.err(format($q$SELECT public.web_listing_set('hotel', %L, '{"published":true}')$q$, current_setting('t.hotel'))) IS NOT NULL);
SELECT set_config('request.jwt.claim.sub', current_setting('t.gm'), true);
SELECT pg_temp.ok('B2B below cost refused', pg_temp.err(format($q$SELECT public.web_rate_rooms_save(%L, '[{"room_type_id":"%s","weekday":%s}]')$q$,
  current_setting('t.rate'), current_setting('t.room'), (current_setting('t.cmin')::numeric - 1)::text)) LIKE '%أقل من التكلفة%');
SELECT public.web_rate_rooms_save(current_setting('t.rate')::uuid, jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.room'), 'weekday', current_setting('t.cmax')::numeric)));
SELECT pg_temp.ok('B2B saved', (public.web_rate_rooms_get(current_setting('t.rate')::uuid)->'rooms') @> jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.room'), 'b2b_weekday', current_setting('t.cmax')::numeric)));
SELECT pg_temp.ok('web table cannot be written directly', pg_temp.err($q$INSERT INTO web_listings(kind, accommodation_id, slug) VALUES ('hotel', gen_random_uuid(), 'x')$q$) IS NOT NULL);

-- publishing
SELECT public.web_listing_set('hotel', current_setting('t.hotel')::uuid, '{"published":true,"featured":true,"slug":"jaz-little-venice-test"}');
SELECT pg_temp.ok('hotel published', (SELECT published FROM web_listings WHERE accommodation_id = current_setting('t.hotel')::uuid));
SELECT pg_temp.ok('admin list shows it', (public.web_admin_list()->'hotels') @> jsonb_build_array(jsonb_build_object('id', current_setting('t.hotel'), 'missing', '[]'::jsonb)));

-- the public site
RESET ROLE;
SET LOCAL ROLE anon;
SELECT pg_temp.ok('anon catalog lists the hotel', (public.web_catalog()->'hotels') @> '[{"slug":"jaz-little-venice-test"}]');
SELECT pg_temp.ok('anon item has no cost / sell keys', NOT (public.web_item('hotel', 'jaz-little-venice-test')::text ~* '(cost|sell_)'));
SELECT set_config('t.q', public.web_hotel_quote('jaz-little-venice-test', current_date + 10, current_date + 13)::text, true);
SELECT pg_temp.ok('quote = 3 nights × B2B', (SELECT (r->>'total')::numeric FROM jsonb_array_elements(current_setting('t.q')::jsonb->'options'->0->'rooms') r
                                             WHERE r->>'room_type_id' = current_setting('t.room')) = 3 * current_setting('t.cmax')::numeric
                                           OR (SELECT (r->>'on_request')::boolean FROM jsonb_array_elements(current_setting('t.q')::jsonb->'options'->0->'rooms') r
                                             WHERE r->>'room_type_id' = current_setting('t.room')), current_setting('t.q'));
SELECT pg_temp.ok('honeypot refused', pg_temp.err($q$SELECT public.web_request_submit('{"kind":"hotel","slug":"jaz-little-venice-test","website":"x","elapsed_ms":9000}')$q$) IS NOT NULL);
SELECT pg_temp.ok('too fast refused', pg_temp.err($q$SELECT public.web_request_submit('{"kind":"hotel","slug":"jaz-little-venice-test","elapsed_ms":500}')$q$) IS NOT NULL);
SELECT set_config('t.sub', public.web_request_submit(jsonb_build_object('kind', 'hotel', 'slug', 'jaz-little-venice-test', 'elapsed_ms', 8000,
  'company', 'شركة تجربة', 'contact', 'أحمد', 'phone', '01001234567', 'notes', 'أول مرة',
  'hotel', jsonb_build_object('check_in', current_date + 10, 'check_out', current_date + 13,
     'meal_plan', current_setting('t.q')::jsonb->'options'->0->>'meal_plan', 'currency', current_setting('t.q')::jsonb->'options'->0->>'currency',
     'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.room'), 'qty', 2)), 'adults', 4, 'children', '[5]'::jsonb)))::text, true);
SELECT pg_temp.ok('request sent with a WR ref', current_setting('t.sub')::jsonb->>'ref' LIKE 'WR-%', current_setting('t.sub'));
SELECT pg_temp.ok('anon cannot read requests', pg_temp.err('SELECT count(*) FROM web_booking_requests') IS NOT NULL);
SELECT pg_temp.ok('anon cannot list requests', pg_temp.err($q$SELECT public.web_requests_list('')$q$) IS NOT NULL);
SELECT pg_temp.ok('anon cannot see an unpublished hotel', public.web_item('hotel', 'no-such-hotel') IS NULL);

-- the booking team
RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', current_setting('t.sales'), true);
SELECT set_config('t.req', (SELECT id::text FROM web_booking_requests WHERE ref = current_setting('t.sub')::jsonb->>'ref'), true);
SELECT pg_temp.ok('sales sees the new request', (public.web_requests_list('')->'rows') @> jsonb_build_array(jsonb_build_object('id', current_setting('t.req'), 'status', 'new')));
SELECT public.web_request_act(current_setting('t.req')::uuid, 'assign', '', NULL);
SELECT pg_temp.ok('assigned to me', (SELECT status = 'assigned' AND assigned_to = current_setting('t.sales')::uuid FROM web_booking_requests WHERE id = current_setting('t.req')::uuid));
SELECT pg_temp.ok('reject needs a reason', pg_temp.err(format($q$SELECT public.web_request_act(%L, 'reject', '', NULL)$q$, current_setting('t.req'))) IS NOT NULL);
SELECT public.web_request_act(current_setting('t.req')::uuid, 'convert', '', current_setting('t.res')::uuid);
SELECT pg_temp.ok('converted and linked', (SELECT status = 'converted' AND reservation_id = current_setting('t.res')::uuid FROM web_booking_requests WHERE id = current_setting('t.req')::uuid));
SELECT pg_temp.ok('events logged', (SELECT count(*) FROM web_request_events WHERE request_id = current_setting('t.req')::uuid) = 3);
SELECT pg_temp.ok('requests are never deleted', pg_temp.err(format('DELETE FROM web_booking_requests WHERE id = %L', current_setting('t.req'))) IS NOT NULL
                                               OR (SELECT count(*) FROM web_booking_requests WHERE id = current_setting('t.req')::uuid) = 1);
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
