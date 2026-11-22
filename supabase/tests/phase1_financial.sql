-- Phase 1 financial corrections (audit 2026-11-22): pending transfers, cancellation fees, realized vs expected profit,
-- who may spend a customer's balance, one supplier row per reservation, the unified account. ROLLBACK-ONLY:
-- the migration is applied inside this transaction and everything (migration included) is rolled back.
BEGIN;
\i supabase/pending/phase1_financial_corrections.sql
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f1111111-1111-4111-8111-111111111111','authenticated','authenticated','p1.sales@test.invalid','{"full_name":"P1 Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f2222222-2222-4222-8222-222222222222','authenticated','authenticated','p1.fin@test.invalid','{"full_name":"P1 Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f3333333-3333-4333-8333-333333333333','authenticated','authenticated','p1.gm@test.invalid','{"full_name":"P1 GM"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f4444444-4444-4444-8444-444444444444','authenticated','authenticated','p1.adm@test.invalid','{"full_name":"P1 Admin"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f1111111-1111-4111-8111-111111111111','sales'), ('f2222222-2222-4222-8222-222222222222','finance'),
 ('f3333333-3333-4333-8333-333333333333','general_manager'), ('f4444444-4444-4444-8444-444444444444','system_administrator');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.run(_label text, _sql text) RETURNS jsonb LANGUAGE plpgsql AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb((' || _sql || '))' INTO r; RETURN r;
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok('STEP ' || _label, false, SQLERRM); RETURN NULL; END $$;
CREATE FUNCTION pg_temp.cod(_p uuid, _r uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT owed FROM ops_private.customer_open_dues(_p, 'EGP') WHERE reservation_id = _r $$;
CREATE FUNCTION pg_temp.sod(_p uuid, _r uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT owed FROM ops_private.supplier_open_dues(_p, 'EGP') WHERE reservation_id = _r $$;
CREATE FUNCTION pg_temp.cc(_p uuid) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT fin_private.confirmed_credit(_p, 'EGP') $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_user(_u text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', _u, true), set_config('request.jwt.claims', json_build_object('sub', _u, 'role', 'authenticated')::text, true) $$;
CREATE FUNCTION pg_temp.cm(_p uuid, _cur text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.customer_profile(_p)->'stats'->'money') x WHERE x->>'currency' = _cur $$;
CREATE FUNCTION pg_temp.cb(_p uuid, _res uuid) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.customer_profile(_p)->'bookings') x WHERE x->>'reservation_id' = _res::text $$;
CREATE FUNCTION pg_temp.pn(_p uuid, _cur text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.party_net(_p)->'currencies') x WHERE x->>'currency' = _cur $$;
SELECT set_config('t.bank',(SELECT id::text FROM cash_accounts WHERE name='Bank CIB'),true),
       set_config('t.box',(SELECT id::text FROM cash_accounts WHERE name='Cash Cairo'),true),
       set_config('t.mcash',(SELECT id::text FROM payment_methods WHERE code='cash'),true),
       set_config('t.mbank',(SELECT id::text FROM payment_methods WHERE code='bank_transfer'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
DO $$
DECLARE t date := ops_private.hb_today(); s uuid; c uuid; b uuid[] := '{}'; rid uuid; x jsonb; y jsonb; e text; k uuid := gen_random_uuid();
        d0 uuid; d1 uuid; d2 uuid; n numeric; m0 jsonb; lines int;
BEGIN
  -- setup: a fresh intermediary S and a fresh company customer C
  PERFORM pg_temp.as_user('f4444444-4444-4444-8444-444444444444');
  PERFORM public.hotel_agent_save('P1 وسيط تجربة', '01000000101', '', '');
  s := (pg_temp.q('SELECT id FROM parties WHERE name = ''P1 وسيط تجربة''')->>'id')::uuid;
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  c := (public.booking_customer_add('company', 'P1 عميل تجربة', '01000000102')->>'id')::uuid;
  IF c IS NULL THEN c := (pg_temp.q('SELECT id FROM parties WHERE name = ''P1 عميل تجربة''')->>'id')::uuid; END IF;
  -- five bookings of C bought from S (2 nights × 1000 sell / 700 cost) + one starting today
  FOR i IN 1..6 LOOP
    x := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
      'payment', jsonb_build_object('due_date', t + 5, 'rest_way', 'transfer'), 'customer_id', c,
      'passengers', jsonb_build_array(jsonb_build_object('name', 'P1 ضيف', 'phone', '', 'type', 'adult')),
      'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'P1 Lagoon',
         'supplier_id', s, 'city', 'الغردقة', 'address', '', 'check_in', CASE WHEN i = 6 THEN t ELSE t + 10 END,
         'check_out', CASE WHEN i = 6 THEN t + 2 ELSE t + 12 END, 'meal_plan', 'AI', 'currency', 'EGP',
         'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))))));
    b := b || (x->'bookings'->0->>'id')::uuid;
  END LOOP;

  -- 01 fully paid / 02 partially paid (cash, confirmed at once)
  PERFORM public.hotel_booking_record_payment(gen_random_uuid(), b[1], 2000, current_setting('t.box')::uuid, current_setting('t.mcash')::uuid, '', 'P1', t, '');
  y := public.hotel_booking_record_payment(gen_random_uuid(), b[2], 500, current_setting('t.box')::uuid, current_setting('t.mcash')::uuid, '', 'P1', t, '');
  d0 := (y->>'id')::uuid;
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  PERFORM pg_temp.ok('01 fully paid booking owes 0', (pg_temp.cb(c, b[1])->>'owes')::numeric = 0, pg_temp.cb(c, b[1])::text);
  PERFORM pg_temp.ok('02 partly paid booking owes 1500', (pg_temp.cb(c, b[2])->>'owes')::numeric = 1500);

  -- 03 pending transfer: confirmed outstanding unchanged, expected drops
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  x := public.hotel_booking_record_payment(k, b[3], 600, current_setting('t.bank')::uuid, current_setting('t.mbank')::uuid, 'P1-T1', '', t, '');
  d1 := (x->>'id')::uuid;
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  y := pg_temp.cb(c, b[3]);
  PERFORM pg_temp.ok('03 pending transfer: paid 0, pending 600, owes 2000, expected 1400',
    (y->>'paid')::numeric = 0 AND (y->>'pending')::numeric = 600 AND (y->>'owes')::numeric = 2000 AND (y->>'expected')::numeric = 1400, y::text);
  -- 06 the same form sent twice (same key) does not add a second transfer
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  PERFORM public.hotel_booking_record_payment(k, b[3], 600, current_setting('t.bank')::uuid, current_setting('t.mbank')::uuid, 'P1-T1', '', t, '');
  -- 07 a second pending transfer on the same booking
  x := public.hotel_booking_record_payment(gen_random_uuid(), b[3], 400, current_setting('t.bank')::uuid, current_setting('t.mbank')::uuid, 'P1-T2', '', t, '');
  d2 := (x->>'id')::uuid;
  y := pg_temp.q(format('SELECT count(*) n, string_agg(kind || '':'' || status, '','') s FROM fin_transfer_checks WHERE document_id IN (%L, %L) AND status = ''pending''', d1, d2));
  PERFORM pg_temp.ok('00 the two transfers are waiting in the checks', (y->>'n')::int = 2, y::text);
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  y := pg_temp.cb(c, b[3]);
  PERFORM pg_temp.ok('06 a replayed submission is not counted twice / 07 two pending transfers: pending 1000, expected 1000',
    (y->>'pending')::numeric = 1000 AND (y->>'expected')::numeric = 1000 AND (y->>'owes')::numeric = 2000, y::text);
  x := pg_temp.pn(c, 'EGP');
  PERFORM pg_temp.ok('03b unified account: cust_owes keeps pending owed, cust_expected = owed − pending',
    (x->>'cust_owes')::numeric - (x->>'cust_expected')::numeric = 1000 AND (x->>'cust_pending')::numeric = 1000, x::text);
  PERFORM pg_temp.ok('03c pending money is not available balance', coalesce((SELECT (z->>'balance')::numeric FROM jsonb_array_elements(public.customer_profile(c)->'balances') z WHERE z->>'currency' = 'EGP'), 0) = 0);
  -- 04 confirmed exactly once / 05 rejected
  PERFORM public.transfer_verify(d1, true, '');
  PERFORM public.transfer_verify(d2, false, 'P1 مفيش فلوس');
  y := pg_temp.cb(c, b[3]);
  PERFORM pg_temp.ok('04 confirmed transfer moves to paid once / 05 rejected one leaves pending and expected',
    (y->>'paid')::numeric = 600 AND (y->>'pending')::numeric = 0 AND (y->>'owes')::numeric = 1400 AND (y->>'expected')::numeric = 1400, y::text);
  e := pg_temp.err(format('SELECT public.transfer_verify(%L, true, %L)', d1, ''));
  y := pg_temp.cb(c, b[3]);
  PERFORM pg_temp.ok('04b a second confirmation changes nothing', (y->>'paid')::numeric = 600, coalesce(e, 'no error'));

  -- 22 a reversed receipt: the booking owes again
  PERFORM pg_temp.as_user('bb05656c-e8fd-46cb-ad56-10e4164d2dc2');   -- reversing needs an approval limit (GM)
  x := public.fin_reverse(gen_random_uuid(), d0, 'P1 عكس');
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  PERFORM pg_temp.ok('22 reversed receipt: owes back to 2000', (pg_temp.cb(c, b[2])->>'owes')::numeric = 2000, pg_temp.cb(c, b[2])::text);

  -- 09 / 10 cancellation registered (pending): neither fee is authoritative yet
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  PERFORM pg_temp.run('cancel', format('public.hotel_booking_cancel_settle(%L, %L, 300, 200)', b[4], 'P1 العميل ألغى'));
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  y := pg_temp.cb(c, b[4]); m0 := pg_temp.cm(c, 'EGP');
  PERFORM pg_temp.ok('09 unapproved customer fee: owes 0 on the booking, 300 shown as unapproved',
    (y->>'owes')::numeric = 0 AND (y->>'fee_unapproved')::numeric = 300 AND y->>'cancel_state' = 'pending'
    AND (m0->>'penalties_unapproved')::numeric = 300 AND (m0->>'penalties')::numeric = 0, y::text || m0::text);
  PERFORM pg_temp.ok('09b not in the open dues (credit / netting)', pg_temp.cod(c, b[4]) IS NULL);
  x := (SELECT z FROM jsonb_array_elements(public.supplier_profile(s)->'penalties') z WHERE z->>'reservation_id' = b[4]::text);
  PERFORM pg_temp.ok('10 unapproved supplier fee shown at once, state pending, registered 200',
    x->>'state' = 'pending' AND (x->>'registered')::numeric = 200, coalesce(x::text, 'none'));
  PERFORM pg_temp.ok('10b not payable / nettable before approval', pg_temp.sod(s, b[4]) IS NULL);
  -- 08 / 11 / 12 finance approves with changed fees (250 / 150)
  PERFORM pg_temp.run('decide', format('public.cancellation_decide(%L, 250, 150, %L, %L, %L)', b[4], 'balance', '{}', 'P1 اتفقنا'));
  y := pg_temp.cb(c, b[4]); m0 := pg_temp.cm(c, 'EGP');
  PERFORM pg_temp.ok('08 approved customer fee: owes 250, penalty revenue 250, not in booking sales',
    (y->>'owes')::numeric = 250 AND (m0->>'penalties')::numeric = 250 AND (m0->>'sold')::numeric = 10000, y::text || m0::text);
  x := (SELECT z FROM jsonb_array_elements(public.supplier_profile(s)->'penalties') z WHERE z->>'reservation_id' = b[4]::text);
  PERFORM pg_temp.ok('11/12 approved supplier fee: state adjusted, registered 200, final 150, now payable',
    x->>'state' = 'adjusted' AND (x->>'registered')::numeric = 200 AND (x->>'final')::numeric = 150
    AND pg_temp.sod(s, b[4]) = 150, x::text);

  -- 23 realized vs expected gross profit (5 live bookings × 600; b[6] starts today; b[4] cancelled)
  PERFORM pg_temp.ok('23 realized 600 (today''s booking) / expected 2400 (4 future) / penalty margin 100',
    (m0->>'profit_realized')::numeric = 600 AND (m0->>'profit_expected')::numeric = 2400 AND (m0->>'profit_penalties')::numeric = 100, m0::text);

  -- 14 / C1 one supplier row per reservation
  x := public.supplier_profile(s);
  PERFORM pg_temp.ok('14 supplier list: one row per reservation, payment once',
    (SELECT count(*) FROM jsonb_array_elements(x->'bookings')) = (SELECT count(DISTINCT z->>'reservation_id') FROM jsonb_array_elements(x->'bookings') z)
    AND (x->>'bookings_total')::int = 6, (x->>'bookings_total'));

  -- 15 / 16 / 17 applying a customer balance: a confirmed deposit of 1000
  PERFORM pg_temp.run('deposit', format('public.customer_deposit(%L, %L, 1000, %L, %L, %L, %L, %L, %L)', gen_random_uuid(), c, current_setting('t.box'), current_setting('t.mcash'), '', 'P1', t, ''));
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  e := pg_temp.err(format('SELECT public.customer_balance_apply(%L, %L, 100, NULL)', c, 'EGP'));
  PERFORM pg_temp.ok('17 the booking team cannot apply the balance (direct RPC)', e LIKE '%للحسابات أو المدير العام%', e);
  e := pg_temp.err(format('SELECT public.booking_use_balance(%L, 100)', b[2]));
  PERFORM pg_temp.ok('17b nor through booking_use_balance', e LIKE '%للحسابات أو المدير العام%', e);
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  x := pg_temp.run('apply700', format('public.customer_balance_apply(%L, %L, 700, ARRAY[%L]::uuid[])', c, 'EGP', b[2]));
  PERFORM pg_temp.ok('15 finance applies 700 to one booking', (x->>'used')::numeric = 700 AND (pg_temp.cb(c, b[2])->>'owes')::numeric = 1300, x::text);
  PERFORM pg_temp.as_user('f3333333-3333-4333-8333-333333333333');
  x := pg_temp.run('apply5000', format('public.customer_balance_apply(%L, %L, 5000, NULL)', c, 'EGP'));
  PERFORM pg_temp.ok('16 a second use takes only what is left (300), never more than the balance',
    (x->>'used')::numeric = 300 AND pg_temp.cc(c) = 0, x::text);
  e := pg_temp.err(format('SELECT public.customer_balance_apply(%L, %L, 100, NULL)', c, 'EGP'));
  PERFORM pg_temp.ok('16b nothing left → refused, balance never negative', e LIKE '%مفيش رصيد%', e);

  -- 19 / 20 the same party as customer and supplier: S books as a customer (bought from t.a)
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  PERFORM pg_temp.run('s as customer', format('public.booking_customer_add(%L, %L, %L)', 'company', 'P1 وسيط تجربة', '01000000101'));
  BEGIN x := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
      'payment', jsonb_build_object('due_date', t + 5, 'rest_way', 'transfer'), 'customer_id', s,
      'passengers', jsonb_build_array(jsonb_build_object('name', 'P1 ضيف', 'phone', '', 'type', 'adult')),
      'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'P1 Other',
         'supplier_id', current_setting('t.a'), 'city', 'الغردقة', 'address', '', 'check_in', t + 10, 'check_out', t + 12,
         'meal_plan', 'AI', 'currency', 'EGP',
         'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))))));
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok('STEP s books', false, SQLERRM); END;
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  x := pg_temp.pn(s, 'EGP');
  -- we owe S: 5 live bookings × 1400 + approved fee 150 = 7150; S owes us 2000
  PERFORM pg_temp.ok('19 both sides: cust_owes 2000, sup_owed 7150, net −5150, nettable 2000',
    (x->>'cust_owes')::numeric = 2000 AND (x->>'sup_owed')::numeric = 7150 AND (x->>'net')::numeric = -5150 AND (x->>'nettable')::numeric = 2000, x::text);
  y := public.party_net(s)->'counts';
  PERFORM pg_temp.ok('C3 counts: 1 as customer, 5 as supplier, 6 distinct', (y->>'customer')::int = 1 AND (y->>'supplier')::int = 5 AND (y->>'distinct')::int = 6, y::text);
  PERFORM pg_temp.run('netting', format('public.party_netting(%L, %L, %L, 1000, %L)', gen_random_uuid(), s, 'EGP', 'P1 مقاصة جزئية'));
  y := pg_temp.pn(s, 'EGP');
  PERFORM pg_temp.ok('20 partial set-off 1000: both sides −1000, net unchanged',
    (y->>'cust_owes')::numeric = 1000 AND (y->>'sup_owed')::numeric = 6150 AND (y->>'net')::numeric = -5150, y::text);

  -- 21 two currencies: a USD booking is its own line, never netted with EGP
  PERFORM pg_temp.as_user('f1111111-1111-4111-8111-111111111111');
  BEGIN x := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'USD', 'notes', '',
      'payment', jsonb_build_object('due_date', t + 5, 'rest_way', 'transfer'), 'customer_id', c,
      'passengers', jsonb_build_array(jsonb_build_object('name', 'P1 ضيف', 'phone', '', 'type', 'adult')),
      'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'P1 USD',
         'supplier_id', s, 'city', 'الغردقة', 'address', '', 'check_in', t + 10, 'check_out', t + 12,
         'meal_plan', 'AI', 'currency', 'USD',
         'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 70, 'sell_night', 100))))));
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok('STEP usd', false, SQLERRM); END;
  PERFORM pg_temp.as_user('f2222222-2222-4222-8222-222222222222');
  PERFORM pg_temp.ok('21 USD kept apart on the customer page', (pg_temp.cm(c, 'USD')->>'owes')::numeric = 200 AND (pg_temp.cm(c, 'EGP')->>'sold')::numeric = 10000);
  PERFORM pg_temp.ok('21b and on the unified account', (pg_temp.pn(s, 'USD')->>'sup_owed')::numeric = 140 AND (pg_temp.pn(s, 'EGP')->>'sup_owed')::numeric = 6150);

  -- 18 supplier advance vs restricted deposit stay apart and out of the netting
  x := public.supplier_profile(s);
  PERFORM pg_temp.ok('18 the supplier page returns pools (free balance / insurance) and overpaid separately',
    x ? 'pools' AND x ? 'insurance' AND (pg_temp.pn(s, 'EGP')->>'nettable')::numeric = 1000);
  -- 13 a supplier payable partly paid
  BEGIN PERFORM public.fin_record_supplier_payment(gen_random_uuid(), s, current_setting('t.box')::uuid, current_setting('t.mcash')::uuid, 500, t, '', 'P1', '',
          jsonb_build_array(jsonb_build_object('reservation', b[5], 'amount', 500)));
  EXCEPTION WHEN OTHERS THEN PERFORM pg_temp.ok('STEP sup pay', false, SQLERRM); END;
  PERFORM pg_temp.ok('13 supplier partly paid: owed 900 on that booking',
    pg_temp.sod(s, b[5]) = 900, pg_temp.sod(s, b[5])::text);

  -- before / after on live data (read-only inside this rolled-back transaction), as the GM
  PERFORM pg_temp.as_user('bb05656c-e8fd-46cb-ad56-10e4164d2dc2');
  FOR x IN SELECT jsonb_build_object('name', p.name,
             'old', (SELECT z FROM jsonb_array_elements(pg_temp.q(format('SELECT ops_private.customer_profile_base(%L) j', p.id))->'j'->'stats'->'money') z WHERE z->>'currency' = 'EGP'),
             'new', pg_temp.cm(p.id, 'EGP')) j
             FROM parties p WHERE p.name IN ('شركة السويس للزيت', 'moaz wael') OR p.name LIKE 'روز ترافيل%' LOOP
    PERFORM pg_temp.ok('BA customer ' || (x->>'name'), true,
      format('old paid %s owes %s | new paid %s pending %s owes %s expected %s penalties %s/%s profit realized %s expected %s',
        x->'old'->>'paid', x->'old'->>'owes', x->'new'->>'paid', x->'new'->>'pending', x->'new'->>'owes', x->'new'->>'expected',
        x->'new'->>'penalties', x->'new'->>'penalties_unapproved', x->'new'->>'profit_realized', x->'new'->>'profit_expected'));
  END LOOP;
  FOR x IN SELECT jsonb_build_object('ref', r.ref, 'sup', (SELECT name FROM parties WHERE id = t.supplier_party_id),
             'state', ops_private.cancel_state(r.id), 'cost', t.cost_total,
             'in_new_dues', pg_temp.sod(t.supplier_party_id, r.id)) j
             FROM reservation_line_totals t JOIN reservations r ON r.id = t.reservation_id
            WHERE r.ref IN ('R26-00595', 'R26-00420', 'R26-00421') LOOP
    PERFORM pg_temp.ok('BA supplier fee ' || (x->>'ref'), x->>'in_new_dues' IS NULL, x::text);
  END LOOP;
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'R:%', current_setting('t.r'); END $$;
ROLLBACK;
