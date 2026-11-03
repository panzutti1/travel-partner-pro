-- «الدفاتر»: entries written from money documents and booking lines, manual entries, reversal,
-- period lock, permissions. ROLLBACK-ONLY.
-- Hotel: sell DBL 1000/night, cost 700/night → 2 nights: sell 2000, cost 1400.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','pt.sales@test.invalid','{"full_name":"PT Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5222222-2222-4222-8222-222222222222','authenticated','authenticated','pt.buy@test.invalid','{"full_name":"PT Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5333333-3333-4333-8333-333333333333','authenticated','authenticated','pt.cash@test.invalid','{"full_name":"PT Cashier"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5444444-4444-4444-8444-444444444444','authenticated','authenticated','pt.fin@test.invalid','{"full_name":"PT Finance"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','sales'), ('f5222222-2222-4222-8222-222222222222','purchasing'),
 ('f5333333-3333-4333-8333-333333333333','viewer'), ('f5444444-4444-4444-8444-444444444444','finance');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'PT Sea Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'PT Sea', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TPT-1', 'CRPT-1' FROM public.parties p WHERE p.name='PT Sea Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.cash_accounts(code,name,kind,currency,custodian_id) VALUES
  ('PT-HRG','UB خزنة الغردقة','cashbox','EGP','f5333333-3333-4333-8333-333333333333'),
  ('PT-BK','PT Bank','bank','EGP',NULL);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.q(_sql text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER AS $$
  DECLARE r jsonb; BEGIN EXECUTE 'SELECT to_jsonb(x) FROM (' || _sql || ') x' INTO r; RETURN r; END $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.money(_r uuid) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT jsonb_build_object('due', m.due, 'paid', m.paid,
    'sup_paid', fin_private.sup_paid(_r, ops_private.pay_supplier(_r), 'EGP'), 'stage', (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _r))
  FROM ops_private.hb_money(_r) m $$;
CREATE FUNCTION pg_temp.book(_arrival numeric, _hotel numeric, _pay numeric) RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.unified_booking_create(jsonb_build_object(
    'idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
    'new_customer', jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'kind', 'individual'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'),
       'check_in', ops_private.hb_today() + 20, 'check_out', ops_private.hb_today() + 22, 'meal_plan', 'BB',
       'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[0]]'::jsonb)),
       'payment', jsonb_build_object('arrival', _arrival, 'hotel', _hotel))),
    'payment', jsonb_build_object('payments', CASE WHEN _pay > 0 THEN jsonb_build_array(jsonb_build_object(
       'account_id', current_setting('t.bank'), 'method_id', (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'),
       'amount', _pay, 'transfer_ref', 'TRX-PT-1')) ELSE '[]'::jsonb END))) $$;

DO $$ DECLARE h uuid := (SELECT id FROM public.accommodations WHERE name='PT Sea'); sup uuid := (SELECT supplier_party_id FROM public.accommodations WHERE name='PT Sea');
          s uuid; t date := ops_private.hb_today();
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',h,sup,'EGP',t - 5,t + 60,'BB') RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 700 FROM public.room_types WHERE code = 'DBL';
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id)
  VALUES ('sell',h,'EGP',t - 5,t + 60,'BB',s) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price) SELECT s, id, 1000 FROM public.room_types WHERE code = 'DBL';
END $$;
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='PT Sea'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.box',(SELECT id::text FROM public.cash_accounts WHERE code='PT-HRG'),true);
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='PT-BK'),true);



CREATE FUNCTION pg_temp.bal(_key text, _res text DEFAULT NULL) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.debit - l.credit), 0) FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE (a.system_key = _key OR a.code = _key) AND (_res IS NULL OR l.reservation_id = _res::uuid) $$;
CREATE FUNCTION pg_temp.entries(_res text) RETURNS int LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*)::int FROM public.ledger_entries WHERE reservation_id = _res::uuid $$;
CREATE FUNCTION pg_temp.move_stay(_res text, _days int) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.reservation_stays SET check_in = check_in + _days, check_out = check_out + _days WHERE reservation_id = _res::uuid $$;
CREATE FUNCTION pg_temp.amend(_res text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment + 100 WHERE reservation_id = _res::uuid $$;
CREATE FUNCTION pg_temp.cancel(_res text) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.reservation_stay_costs SET cancel_fee_cost = 200 WHERE stay_id = (SELECT id FROM public.reservation_stays WHERE reservation_id = _res::uuid);
  UPDATE public.reservation_stays SET status = 'cancelled', cancel_fee = 300, cancelled_at = now() WHERE reservation_id = _res::uuid $$;
CREATE FUNCTION pg_temp.tamper() RETURNS text LANGUAGE plpgsql SECURITY DEFINER AS $$
  BEGIN UPDATE public.ledger_lines SET debit = debit + 1 WHERE id = (SELECT max(id) FROM public.ledger_lines WHERE debit > 0); RETURN NULL;
  EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.acc(_code text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT id::text FROM public.ledger_accounts WHERE code = _code $$;
CREATE FUNCTION pg_temp.cust(_res text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT customer_party_id::text FROM public.reservations WHERE id = _res::uuid $$;
CREATE FUNCTION pg_temp.cashacc() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT id::text FROM public.ledger_accounts WHERE cash_account_id = current_setting('t.bank')::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.ok(text, boolean, text), pg_temp.err(text) TO anon;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT set_config('t.r1', (pg_temp.book(0, 0, 500)->'bookings'->0->>'id'), true);
SELECT pg_temp.ok('01 sales cannot open the books',
  pg_temp.err('SELECT public.ledger_trial_balance()') IS NOT NULL
  AND pg_temp.err('SELECT public.ledger_manual_entry(gen_random_uuid(), current_date, ''x'', ''EGP'', ''[]'')') IS NOT NULL);

SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('02 the payment is booked: bank +500, customer −500; a future stay is not revenue yet',
  pg_temp.bal(pg_temp.cashacc() ) IS NOT NULL
  AND (SELECT sum(l.debit) FROM public.ledger_lines l WHERE l.account_id = pg_temp.cashacc()::uuid) = 500
  AND pg_temp.entries(current_setting('t.r1')) = 0
  AND (SELECT sum(l.credit) FROM public.ledger_lines l WHERE l.party_id = pg_temp.cust(current_setting('t.r1'))::uuid) = 500);

SELECT pg_temp.move_stay(current_setting('t.r1'), -21);
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('03 once the stay starts: revenue 2000, cost 1400 on the check-in date',
  pg_temp.bal('rev_stay', current_setting('t.r1')) = -2000 AND pg_temp.bal('cost_stay', current_setting('t.r1')) = 1400
  AND pg_temp.bal('customers', current_setting('t.r1')) = 2000 AND pg_temp.bal('suppliers', current_setting('t.r1')) = -1400
  AND (SELECT entry_date FROM public.ledger_entries WHERE reservation_id = current_setting('t.r1')::uuid) = ops_private.ledger_today() - 1,
  (SELECT string_agg(entry_date::text, ',') FROM public.ledger_entries WHERE reservation_id = current_setting('t.r1')::uuid));

SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('04 syncing again posts nothing', pg_temp.entries(current_setting('t.r1')) = 1);

SELECT pg_temp.amend(current_setting('t.r1'));
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('05 an amendment posts only the difference (+100)',
  pg_temp.entries(current_setting('t.r1')) = 2 AND pg_temp.bal('rev_stay', current_setting('t.r1')) = -2100);

SELECT pg_temp.cancel(current_setting('t.r1'));
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('06 cancelling moves it to the cancellation fee (300 / cost 200)',
  pg_temp.bal('rev_stay', current_setting('t.r1')) = 0 AND pg_temp.bal('rev_cancel', current_setting('t.r1')) = -300
  AND pg_temp.bal('cost_stay', current_setting('t.r1')) = 0 AND pg_temp.bal('cost_cancel', current_setting('t.r1')) = 200
  AND pg_temp.bal('customers', current_setting('t.r1')) = 300);

SELECT pg_temp.ok('07 the books balance', (SELECT sum(closing) FROM public.ledger_trial_balance()) = 0);

SELECT pg_temp.ok('08 manual entry checks: unbalanced, cash account, group, customer without a name',
  pg_temp.err(format($f$SELECT public.ledger_manual_entry(gen_random_uuid(), current_date, 'x', 'EGP', '[{"account":"%s","debit":100},{"account":"%s","credit":90}]')$f$, pg_temp.acc('6100'), pg_temp.acc('2300'))) LIKE '%متوازن%'
  AND pg_temp.err(format($f$SELECT public.ledger_manual_entry(gen_random_uuid(), current_date, 'x', 'EGP', '[{"account":"%s","debit":100},{"account":"%s","credit":100}]')$f$, pg_temp.acc('6100'), pg_temp.cashacc())) LIKE '%سند%'
  AND pg_temp.err(format($f$SELECT public.ledger_manual_entry(gen_random_uuid(), current_date, 'x', 'EGP', '[{"account":"%s","debit":100},{"account":"%s","credit":100}]')$f$, pg_temp.acc('6'), pg_temp.acc('2300'))) LIKE '%مجموعة%'
  AND pg_temp.err(format($f$SELECT public.ledger_manual_entry(gen_random_uuid(), current_date, 'x', 'EGP', '[{"account":"%s","debit":100},{"account":"%s","credit":100}]')$f$, pg_temp.acc('1200'), pg_temp.acc('4900'))) LIKE '%العميل%');

SELECT set_config('t.k', gen_random_uuid()::text, true);
SELECT set_config('t.m1', public.ledger_manual_entry(current_setting('t.k')::uuid, ops_private.ledger_today(), 'مرتبات أكتوبر', 'EGP',
  jsonb_build_array(jsonb_build_object('account', pg_temp.acc('6100'), 'debit', 5000), jsonb_build_object('account', pg_temp.acc('2300'), 'credit', 5000)))::text, true);
SELECT pg_temp.ok('09 a salaries entry posts; the same key does not post twice',
  pg_temp.bal('6100') = 5000 AND pg_temp.bal('2300') = -5000
  AND public.ledger_manual_entry(current_setting('t.k')::uuid, ops_private.ledger_today(), 'مرتبات أكتوبر', 'EGP',
      jsonb_build_array(jsonb_build_object('account', pg_temp.acc('6100'), 'debit', 5000), jsonb_build_object('account', pg_temp.acc('2300'), 'credit', 5000)))::text = current_setting('t.m1'));

SELECT public.ledger_reverse(current_setting('t.m1')::uuid, NULL, 'اتسجل غلط');
SELECT pg_temp.ok('10 reversing cancels it; twice or a system entry is refused',
  pg_temp.bal('6100') = 0
  AND pg_temp.err(format('SELECT public.ledger_reverse(%L, NULL, %L)', current_setting('t.m1'), 'تاني')) LIKE '%معكوس%'
  AND pg_temp.err(format('SELECT public.ledger_reverse(%L, NULL, %L)',
      (SELECT id FROM public.ledger_entries WHERE reservation_id = current_setting('t.r1')::uuid LIMIT 1), 'x')) LIKE '%السيستم%');

SELECT pg_temp.ok('11 entries cannot be edited, even by the owner', pg_temp.tamper() LIKE '%لا تُعدّل%');

SELECT public.ledger_lock(ops_private.ledger_today() - 1);
SELECT pg_temp.ok('12 after closing up to yesterday, nothing can be dated in it',
  pg_temp.err(format($f$SELECT public.ledger_manual_entry(gen_random_uuid(), ops_private.ledger_today() - 1, 'x', 'EGP', '[{"account":"%s","debit":100},{"account":"%s","credit":100}]')$f$, pg_temp.acc('6100'), pg_temp.acc('2300'))) LIKE '%مقفولة%'
  AND pg_temp.err('SELECT public.ledger_lock(ops_private.ledger_today())') IS NOT NULL);

SELECT pg_temp.ok('13 accounts: the code starts with its group, system accounts cannot be stopped',
  pg_temp.err(format($f$SELECT public.ledger_account_save('{"parent_id":"%s","code":"7100","name":"x"}')$f$, pg_temp.acc('6'))) LIKE '%كود%'
  AND pg_temp.err(format($f$SELECT public.ledger_account_save('{"id":"%s","code":"1200","name":"العملاء","is_active":false}')$f$, pg_temp.acc('1200'))) LIKE '%أساسي%');
SELECT public.ledger_account_save(jsonb_build_object('parent_id', pg_temp.acc('6'), 'code', '6150', 'name', 'عمولات خارجية'));
SELECT pg_temp.ok('13b a new account takes its group type', (SELECT type FROM public.ledger_accounts WHERE code = '6150') = 'expense');

SELECT pg_temp.ok('14 booking profit shows the booking',
  (SELECT sell FROM public.booking_profit() WHERE reservation_id = current_setting('t.r1')::uuid) = 300);

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
