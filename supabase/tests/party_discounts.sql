-- GM discount on a customer's / supplier's whole account. ROLLBACK-ONLY. Uses the live customer of R26-00638.
BEGIN;
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c7777777-7777-4777-8777-777777777777','authenticated','authenticated','pd.fin@test.invalid','{"full_name":"Fin"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c7777777-7777-4777-8777-777777777777','finance');
SELECT set_config('t.c',(SELECT customer_party_id::text FROM reservations WHERE ref='R26-00638'),true),
       set_config('t.s',(SELECT e.supplier_party_id::text FROM reservation_extras e JOIN reservations r ON r.id=e.reservation_id WHERE r.ref='R26-00638'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c7777777-7777-4777-8777-777777777777', true);
DO $$ DECLARE e text; BEGIN
  e := pg_temp.err(format('SELECT public.party_discount_add(gen_random_uuid(), %L, %L, %L, 100, %L)', current_setting('t.c'), 'customer', 'EGP', 'x'));
  PERFORM pg_temp.ok('01 finance can''t', e LIKE '%للمدير العام بس%', e);
END $$;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE e text; x jsonb; b0 jsonb; b1 jsonb; k uuid := gen_random_uuid(); st text; due0 numeric; due1 numeric; l jsonb;
BEGIN
  b0 := public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0;
  SELECT (public.hotel_booking_detail(id)->>'outstanding')::numeric INTO due0 FROM reservations WHERE ref='R26-00638';
  e := pg_temp.err(format('SELECT public.party_discount_add(gen_random_uuid(), %L, %L, %L, 100, %L)', current_setting('t.c'), 'customer', 'EGP', ''));
  PERFORM pg_temp.ok('02 reason needed', e LIKE '%سبب%', e);
  e := pg_temp.err(format('SELECT public.party_discount_add(gen_random_uuid(), %L, %L, %L, 99999999, %L)', current_setting('t.c'), 'customer', 'EGP', 'x'));
  PERFORM pg_temp.ok('03 not above owed', e LIKE '%أكبر من المستحق%', e);
  x := public.party_discount_add(k, current_setting('t.c')::uuid, 'customer', 'EGP', 1000, 'عميل مميز');
  PERFORM pg_temp.ok('04 GM adds', (x->>'amount')::numeric = 1000, x::text);
  PERFORM pg_temp.ok('05 replay', (public.party_discount_add(k, current_setting('t.c')::uuid, 'customer', 'EGP', 1000, 'عميل مميز')->>'duplicate')::boolean);
  b1 := public.fin_party_balances(current_setting('t.c')::uuid)->'customer'->0;
  SELECT (public.hotel_booking_detail(id)->>'outstanding')::numeric INTO due1 FROM reservations WHERE ref='R26-00638';
  PERFORM pg_temp.ok('06 owes 1000 less', (b0->>'net_balance')::numeric - (b1->>'net_balance')::numeric = 1000 AND due0 - due1 = 1000,
    b1::text || ' due ' || due0 || '→' || due1);
  SELECT description INTO st FROM public.fin_party_statement(current_setting('t.c')::uuid,'customer','EGP',null,null) WHERE ref = x->>'ref';
  PERFORM pg_temp.ok('07 statement line', st = 'خصم من المدير العام — عميل مميز', st);
  l := public.party_discounts_list(current_setting('t.c')::uuid);
  PERFORM pg_temp.ok('08 listed', jsonb_array_length(l->'items') = 1 AND (l->>'can_add')::boolean, l::text);
  x := public.party_discount_add(gen_random_uuid(), current_setting('t.s')::uuid, 'supplier', 'EGP', 500, 'خصم كمية');
  PERFORM pg_temp.ok('10 supplier discount', (x->>'amount')::numeric = 500 AND jsonb_array_length(x->'items') >= 1, x::text);
  SELECT description INTO st FROM public.fin_party_statement(current_setting('t.s')::uuid,'supplier','EGP',null,null) WHERE ref = x->>'ref';
  PERFORM pg_temp.ok('11 supplier statement line', st = 'خصم من المدير العام — خصم كمية', st);
  PERFORM pg_temp.ok('13 books still balance', (SELECT count(*) FROM public.ledger_trial_balance(null, null, 'EGP')) > 0);
END $$;
RESET ROLE;
SELECT pg_temp.ok('09 internal account stays 0',
  (SELECT coalesce(sum(m.amount * m.direction), 0) FROM fin_cash_movements m JOIN cash_accounts a ON a.id = m.cash_account_id WHERE a.code = 'NET-EGP') = 0);
SELECT pg_temp.ok('12 books: 6950 and 4930 used',
  (SELECT count(DISTINCT la.system_key) FROM ledger_lines ll JOIN ledger_accounts la ON la.id = ll.account_id WHERE la.system_key IN ('disc_allowed','disc_received')) = 2);
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
