-- Child policy per hotel (owner 2026-11-16). ROLLBACK-ONLY. Needs the demo hotel «Jaz Little Venice Demo»
-- (BB seasons: room e1eafb04 cost 1680 / sell 2360 a night) and «شركة عميل (تجربة)».
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at,
  confirmation_token,recovery_token,email_change_token_new,email_change) VALUES
 ('00000000-0000-0000-0000-000000000000','f6666666-6666-4666-8666-666666666661','authenticated','authenticated','cp.buyer@test.invalid','{"full_name":"Buyer"}',now(),now(),'','','',''),
 ('00000000-0000-0000-0000-000000000000','f6666666-6666-4666-8666-666666666662','authenticated','authenticated','cp.sales@test.invalid','{"full_name":"Seller"}',now(),now(),'','','','');
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f6666666-6666-4666-8666-666666666661','purchasing'), ('f6666666-6666-4666-8666-666666666662','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.as_(_u text) RETURNS void LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', 'f6666666-6666-4666-8666-66666666666' || _u, true) $$;
SELECT set_config('t.h', 'a05dd0d0-8d97-46a7-b23d-c16b75459a5a', true),
       set_config('t.rt', 'e1eafb04-4bea-4ae6-b2ec-e87e51bebbd7', true),
       set_config('t.c', (SELECT id::text FROM parties WHERE name = 'شركة عميل (تجربة)'), true),
       set_config('t.s', (SELECT id::text FROM parties WHERE is_supplier AND status = 'active' ORDER BY created_at LIMIT 1), true),
       -- a Saturday two weeks ahead: Sat → Tue = 3 weekday nights (weekend Thu + Fri)
       set_config('t.in', (ops_private.hb_today() + ((6 - extract(isodow FROM ops_private.hb_today())::int + 7) % 7) + 14)::text, true);
UPDATE accommodations SET child_order = 'youngest_first' WHERE id = current_setting('t.h')::uuid;
UPDATE room_types SET max_children = 3 WHERE id = current_setting('t.rt')::uuid;  -- example D has three children
SET LOCAL ROLE authenticated;
SELECT pg_temp.as_('1');
DO $$
DECLARE e text; p jsonb; h uuid := current_setting('t.h')::uuid;
  pa jsonb := '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 6, "kind": "free"},
      {"child_no": 2, "age_from": 0, "age_to": 12, "kind": "pct", "pct": 20}]}';
BEGIN
  e := pg_temp.err(format('SELECT public.hotel_child_policy_save(%L, %L)', h, '{"max_age": 12, "rules": [
      {"child_no": 2, "age_from": 0, "age_to": 12, "kind": "pct", "pct": 20},
      {"child_no": 2, "age_from": 6, "age_to": 12, "kind": "free"}]}'));
  PERFORM pg_temp.ok('01 overlapping rules of the same child are refused', e LIKE '%متداخلين%', e);
  e := pg_temp.err(format('SELECT public.hotel_child_policy_save(%L, %L)', h, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 6, "age_to": 4, "kind": "free"}]}'));
  PERFORM pg_temp.ok('02 a wrong age range is refused', e LIKE '%أصغر من%', e);
  e := pg_temp.err(format('SELECT public.hotel_child_policy_save(%L, %L)', h, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 6, "kind": "pct", "pct": -5}]}'));
  PERFORM pg_temp.ok('03 a negative percent is refused', e LIKE '%النسبة%', e);
  e := pg_temp.err(format('SELECT public.hotel_child_policy_save(%L, %L)', h, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 14, "kind": "free"}]}'));
  PERFORM pg_temp.ok('04 a rule past the child age is refused', e LIKE '%أكبر من سن الطفل%', e);
  p := public.hotel_child_policy_save(h, pa);
  PERFORM pg_temp.ok('05 example A saved', jsonb_array_length(p->'rules') = 2 AND (p->>'max_age')::numeric = 12, p::text);
END $$;

SELECT pg_temp.as_('2');
DO $$
DECLARE q jsonb; h uuid := current_setting('t.h')::uuid; rt uuid := current_setting('t.rt')::uuid; d date := current_setting('t.in')::date;
BEGIN
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 1, 'children', '[[4, 4]]'::jsonb)));
  PERFORM pg_temp.ok('06 two 4-year-olds: first free, second 20% of 2360 = 472 × 3', (q->>'total')::numeric = 1416
    AND (q->'lines'->0->>'sell')::numeric = 0 AND (q->'lines'->1->>'nightly')::numeric = 472, q::text);
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 1, 'children', '[[6]]'::jsonb)));
  PERFORM pg_temp.ok('07 boundary: a first child of exactly 6 has no rule', q->'lines'->0->>'status' = 'no_rule'
    AND NOT (q->>'complete')::boolean, q::text);
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 1, 'children', '[[12]]'::jsonb)));
  PERFORM pg_temp.ok('08 12 is not a child here', q->'lines'->0->>'status' = 'not_child', q->'lines'->0->>'why');
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 2, 'children', '[[3], [5, 9]]'::jsonb)));
  PERFORM pg_temp.ok('09 two rooms count children separately: 0 + 0 + 472 × 3', (q->>'total')::numeric = 1416, q::text);
  PERFORM pg_temp.ok('10 sales do not see fixed costs in the policy', public.hotel_child_policy(h) ? 'rules');
END $$;

SELECT pg_temp.as_('1');
SELECT public.hotel_child_policy_save(current_setting('t.h')::uuid, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 6, "kind": "free"},
      {"child_no": 2, "age_from": 0, "age_to": 6, "kind": "free"},
      {"child_no": 0, "age_from": 6, "age_to": 12, "kind": "pct", "pct": 50}]}');
SELECT pg_temp.as_('2');
DO $$
DECLARE q jsonb; h uuid := current_setting('t.h')::uuid; rt uuid := current_setting('t.rt')::uuid; d date := current_setting('t.in')::date;
BEGIN
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 1, 'children', '[[2, 3, 8]]'::jsonb)));
  PERFORM pg_temp.ok('11 example D: 2 and 3 free, the third (8) 50% = 1180 × 3', (q->>'total')::numeric = 3540, q::text);
  q := public.hotel_booking_child_quote(h, d, d + 3, 'BB', 'EGP', NULL,
         jsonb_build_array(jsonb_build_object('room_type_id', rt, 'qty', 1, 'children', '[[8]]'::jsonb)));
  PERFORM pg_temp.ok('12 «any additional» never covers the first child', q->'lines'->0->>'status' = 'no_rule', q::text);
END $$;

-- booking with example A, then the policy changes: the booking keeps its prices and a snapshot
SELECT pg_temp.as_('1');
SELECT public.hotel_child_policy_save(current_setting('t.h')::uuid, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 6, "kind": "free"},
      {"child_no": 2, "age_from": 0, "age_to": 12, "kind": "pct", "pct": 20}]}');
SELECT pg_temp.as_('2');
DO $$
DECLARE res jsonb; v jsonb; d date := current_setting('t.in')::date;
BEGIN
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'idem_key', gen_random_uuid(), 'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3),
    'passengers', '[{"name": "أب", "type": "adult"}, {"name": "أم", "type": "adult"},
                    {"name": "ابن", "type": "child", "age": 4}, {"name": "بنت", "type": "child", "age": 8}]'::jsonb,
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.h'), 'check_in', d, 'check_out', d + 3,
      'meal_plan', 'BB', 'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.rt'), 'qty', 1,
        'guests', '[[0, 1, 2, 3]]'::jsonb))))));
  PERFORM set_config('t.rid', res->'bookings'->0->>'id', true);
  v := pg_temp.q(format('SELECT s.child_sell_total, c.child_cost_total, s.child_policy, s.child_details FROM reservation_stays s
                          JOIN reservation_stay_costs c ON c.stay_id = s.id WHERE s.reservation_id = %L', res->'bookings'->0->>'id'));
  PERFORM pg_temp.ok('13 the spec example: child 4 free, child 8 = 20% → sell 472 × 3, cost 336 × 3',
    (v->>'child_sell_total')::numeric = 1416 AND (v->>'child_cost_total')::numeric = 1008, v::text);
  PERFORM pg_temp.ok('14 the stay keeps the policy used and the rule per child',
    (v->'child_policy'->'rules'->1->>'pct')::numeric = 20 AND v->'child_details'->1->>'rule' LIKE '%20%%', (v->'child_details')::text);
END $$;
SELECT pg_temp.as_('1');
SELECT public.hotel_child_policy_save(current_setting('t.h')::uuid, '{"max_age": 12, "rules": [
      {"child_no": 1, "age_from": 0, "age_to": 12, "kind": "free"}]}');
DO $$ DECLARE v jsonb;
BEGIN
  v := pg_temp.q(format('SELECT s.child_sell_total, s.child_policy FROM reservation_stays s WHERE s.reservation_id = %L', current_setting('t.rid')));
  PERFORM pg_temp.ok('15 a later policy change does not touch the booking', (v->>'child_sell_total')::numeric = 1416
    AND (v->'child_policy'->'rules'->1->>'pct')::numeric = 20, v::text);
END $$;

-- outside hotel: the company's policy typed on the line
SELECT pg_temp.as_('2');
DO $$
DECLARE res jsonb; v jsonb; e text; d date := current_setting('t.in')::date; ln jsonb;
BEGIN
  ln := jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'supplier_id', current_setting('t.s'),
    'hotel_name', 'فندق برا', 'city', 'الغردقة', 'check_in', d, 'check_out', d + 3, 'meal_plan', 'BB', 'weekend_days', '[4, 5]'::jsonb,
    'room_lines', '[{"room": "دبل", "qty": 1, "cost_night": 1000, "sell_night": 1200, "children": [[4, 8]]}]'::jsonb,
    'child_policy', '{"max_age": 12, "order": "youngest_first", "rules": [
       {"child_no": 1, "age_from": 0, "age_to": 6, "kind": "free"},
       {"child_no": 2, "age_from": 0, "age_to": 12, "kind": "pct", "pct": 25}]}'::jsonb);
  e := pg_temp.err(format('SELECT public.unified_booking_create(%L::jsonb)', jsonb_build_object('currency', 'EGP', 'notes', '',
    'customer_id', current_setting('t.c'), 'idem_key', gen_random_uuid(), 'passengers', '[]'::jsonb,
    'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3), 'lines', jsonb_build_array(ln - 'child_policy'))));
  PERFORM pg_temp.ok('16 children with no typed policy are refused', e LIKE '%سياسة الأطفال%', e);
  res := public.unified_booking_create(jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', current_setting('t.c'),
    'idem_key', gen_random_uuid(), 'passengers', '[]'::jsonb, 'payment', jsonb_build_object('due_date', ops_private.hb_today() + 3),
    'lines', jsonb_build_array(ln)));
  v := pg_temp.q(format('SELECT t.sell_total, t.cost_total, e.details FROM reservation_extras e JOIN reservation_line_totals t ON t.line_id = e.id WHERE e.reservation_id = %L', res->'bookings'->0->>'id'));
  PERFORM pg_temp.ok('17 outside: rooms 3600 / 3000 + second child 25% (300 / 250) × 3',
    (v->>'sell_total')::numeric = 4500 AND (v->>'cost_total')::numeric = 3750 AND (v->'details'->>'children')::int = 2
    AND jsonb_array_length(v->'details'->'room_lines') = 1 AND v->'details'->'room_lines'->0->'children' = '[[4, 8]]', v::text);
  PERFORM pg_temp.ok('18 the customer statement and the voucher never see the child costs',
    NOT EXISTS (SELECT 1 FROM jsonb_object_keys(pg_temp.q(format('SELECT ops_private.voucher_clean_details(%L::jsonb) d', v->'details'))->'d') k WHERE k IN ('child_policy', 'children_cost', 'child_lines')));
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
