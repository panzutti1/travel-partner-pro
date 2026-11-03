-- Finance controls: expenses with cost centres, bank reconciliation, supplier bills. ROLLBACK-ONLY.
-- Hotel: sell DBL 1000/night, cost 700/night → 2 nights: sell 2000, cost 1400.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','pt.sales@test.invalid','{"full_name":"PT Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5222222-2222-4222-8222-222222222222','authenticated','authenticated','pt.buy@test.invalid','{"full_name":"PT Buyer"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5333333-3333-4333-8333-333333333333','authenticated','authenticated','pt.cash@test.invalid','{"full_name":"PT Cashier"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5444444-4444-4444-8444-444444444444','authenticated','authenticated','pt.fin@test.invalid','{"full_name":"PT Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5555555-5555-4555-8555-555555555555','authenticated','authenticated','pt.gm@test.invalid','{"full_name":"PT GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','sales'), ('f5222222-2222-4222-8222-222222222222','purchasing'),
 ('f5333333-3333-4333-8333-333333333333','viewer'), ('f5444444-4444-4444-8444-444444444444','finance'), ('f5555555-5555-4555-8555-555555555555','general_manager');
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
CREATE FUNCTION pg_temp.cbal() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$ SELECT fin_private.account_balance(current_setting('t.bank')::uuid) $$;
CREATE FUNCTION pg_temp.cc(_name text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT id::text FROM public.cost_centers WHERE name = _name $$;
CREATE FUNCTION pg_temp.cost(_res text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cost_total FROM public.reservation_line_totals WHERE reservation_id = _res::uuid LIMIT 1 $$;
CREATE FUNCTION pg_temp.line(_res text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT line_id::text FROM public.reservation_line_totals WHERE reservation_id = _res::uuid LIMIT 1 $$;
CREATE FUNCTION pg_temp.sup() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT id::text FROM public.parties WHERE name = 'PT Sea Hotel' $$;
CREATE FUNCTION pg_temp.bl(_desc text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER AS $$
  SELECT to_jsonb(l) FROM public.bank_statement_lines l WHERE l.description = _desc AND l.cash_account_id = current_setting('t.bank')::uuid $$;
CREATE FUNCTION pg_temp.cc_line(_acc text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT c.name FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id JOIN public.cost_centers c ON c.id = l.cost_center_id
  WHERE a.code = _acc ORDER BY l.id DESC LIMIT 1 $$;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT set_config('t.r1', (pg_temp.book(0, 0, 0)->'bookings'->0->>'id'), true);
SELECT set_config('t.r2', (pg_temp.book(0, 0, 0)->'bookings'->0->>'id'), true);
SELECT pg_temp.ok('01 sales cannot record an expense or touch the bank',
  pg_temp.err(format('SELECT public.expense_record(gen_random_uuid(), %L, %L, NULL, 100, current_date)', current_setting('t.bank'), pg_temp.acc('6200'))) IS NOT NULL
  AND pg_temp.err(format('SELECT public.bank_reconciliation(%L)', current_setting('t.bank'))) IS NOT NULL);

SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 50000, ops_private.ledger_today() - 10, 'افتتاحي');
SELECT pg_temp.ok('02 an expense must be on an expense account',
  pg_temp.err(format('SELECT public.expense_record(gen_random_uuid(), %L, %L, NULL, 100, current_date)', current_setting('t.bank'), pg_temp.acc('4100'))) LIKE '%مش بند مصروف%');
SELECT set_config('t.ex', (public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, pg_temp.acc('6200')::uuid,
  pg_temp.cc('التسويق')::uuid, 2000, ops_private.ledger_today() - 5, 'المالك', 'إيجار أكتوبر')->>'id'), true);
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('03 the expense lands on rent with its cost centre and comes out of the bank',
  pg_temp.bal('6200') = 2000 AND pg_temp.cc_line('6200') = 'التسويق' AND pg_temp.cbal() = 48000);
SELECT pg_temp.ok('04 spending report by cost centre',
  (SELECT sum(amount) FROM public.expense_report(ops_private.ledger_today() - 30, ops_private.ledger_today()) WHERE cost_center_id = pg_temp.cc('التسويق')::uuid) = 2000);
SELECT set_config('t.rec', public.recurring_expense_save(jsonb_build_object('name', 'إنترنت', 'expense_account_id', pg_temp.acc('6600'),
  'cash_account_id', current_setting('t.bank'), 'amount', 500, 'day_of_month', 1))::text, true);
SELECT pg_temp.ok('05 a monthly expense shows as due until it is paid this month',
  (SELECT (r->>'due')::boolean FROM jsonb_array_elements(public.expenses_overview()->'recurring') r WHERE r->>'id' = current_setting('t.rec')));
SELECT public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, pg_temp.acc('6600')::uuid, NULL, 500, ops_private.ledger_today(), '', '', '', current_setting('t.rec')::uuid);
SELECT pg_temp.ok('05b paid → not due',
  NOT (SELECT (r->>'due')::boolean FROM jsonb_array_elements(public.expenses_overview()->'recurring') r WHERE r->>'id' = current_setting('t.rec')));

SELECT public.bank_import(current_setting('t.bank')::uuid, 'cib.xlsx', jsonb_build_array(
  jsonb_build_object('date', ops_private.ledger_today() - 10, 'description', 'رصيد', 'amount', 50000),
  jsonb_build_object('date', ops_private.ledger_today() - 4, 'description', 'RENT OCT', 'amount', -2000),
  jsonb_build_object('date', ops_private.ledger_today() - 3, 'description', 'BANK CHARGES', 'amount', -15),
  jsonb_build_object('date', ops_private.ledger_today() - 2, 'description', 'UNKNOWN DEPOSIT', 'amount', 700, 'balance', 48685)));
SELECT pg_temp.ok('06 import matches what the system has (opening, rent) and leaves the rest open',
  pg_temp.bl('رصيد')->>'status' = 'matched' AND pg_temp.bl('RENT OCT')->>'status' = 'matched'
  AND pg_temp.bl('BANK CHARGES')->>'status' = 'open' AND pg_temp.bl('UNKNOWN DEPOSIT')->>'status' = 'open');
SELECT pg_temp.ok('07 importing the same file again adds nothing',
  (public.bank_import(current_setting('t.bank')::uuid, 'cib.xlsx', jsonb_build_array(
    jsonb_build_object('date', ops_private.ledger_today() - 4, 'description', 'RENT OCT', 'amount', -2000)))->>'added')::int = 0);
SELECT public.bank_record_expense((pg_temp.bl('BANK CHARGES')->>'id')::uuid, NULL, NULL, 'عمولة البنك');
SELECT count(*) FROM public.ledger_trial_balance();
SELECT pg_temp.ok('08 a bank charge becomes an expense on «مصاريف بنكية» and is matched',
  pg_temp.bl('BANK CHARGES')->>'status' = 'matched' AND pg_temp.bal('6700') = 15);
SELECT pg_temp.ok('09 money in can''t become an expense; ignoring needs a reason',
  pg_temp.err(format('SELECT public.bank_record_expense(%L)', pg_temp.bl('UNKNOWN DEPOSIT')->>'id')) LIKE '%فلوس داخلة%'
  AND pg_temp.err(format('SELECT public.bank_set(%L, %L)', pg_temp.bl('UNKNOWN DEPOSIT')->>'id', 'ignore')) LIKE '%ليه%');
SELECT pg_temp.ok('10 reconciliation: the internet payment is in the system but not on the statement; bank balance read from the file',
  jsonb_array_length(public.bank_reconciliation(current_setting('t.bank')::uuid)->'book_only') = 1
  AND (public.bank_reconciliation(current_setting('t.bank')::uuid)->>'statement_balance')::numeric = 48685);

SELECT pg_temp.ok('11 the booking shows among the supplier''s lines without a bill (cost 1400)',
  (SELECT (x->>'expected')::numeric FROM jsonb_array_elements(public.supplier_bill_open_lines(pg_temp.sup()::uuid)) x
   WHERE x->>'reservation_id' = current_setting('t.r1')) = 1400);
SELECT set_config('t.bill', public.supplier_bill_create(gen_random_uuid(), pg_temp.sup()::uuid, 'INV-77', ops_private.ledger_today(), 'EGP', '', '',
  jsonb_build_array(jsonb_build_object('line_id', pg_temp.line(current_setting('t.r1')), 'billed', 1500)))::text, true);
SELECT pg_temp.ok('12 a bill of 1500 against 1400 is held as a difference; same number or same booking twice refused',
  (current_setting('t.bill')::jsonb->>'differences')::int = 1
  AND pg_temp.err(format($f$SELECT public.supplier_bill_create(gen_random_uuid(), %L, 'inv-77', current_date, 'EGP', '', '', '[{"line_id":"%s","billed":1}]')$f$, pg_temp.sup(), pg_temp.line(current_setting('t.r1')))) LIKE '%قبل كده%'
  AND pg_temp.err(format($f$SELECT public.supplier_bill_create(gen_random_uuid(), %L, 'INV-78', current_date, 'EGP', '', '', '[{"line_id":"%s","billed":1}]')$f$, pg_temp.sup(), pg_temp.line(current_setting('t.r1')))) LIKE '%عليه فاتورة%');
SELECT set_config('t.bl', (SELECT l->>'id' FROM jsonb_array_elements(public.supplier_bills_list('INV-77')->0->'lines') l), true);
SELECT pg_temp.ok('13 finance can''t accept a bill above the cost',
  pg_temp.err(format('SELECT public.supplier_bill_decide(%L, %L, %L)', current_setting('t.bl'), 'accept', 'مشروبات')) LIKE '%للمدير العام%');
SELECT public.supplier_bill_decide(current_setting('t.bl')::uuid, 'dispute', 'مش متفقين على المشروبات');
SELECT set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', true);
SELECT public.supplier_bill_decide(current_setting('t.bl')::uuid, 'accept', 'اتفقنا: مشروبات زيادة');
SELECT pg_temp.ok('14 the GM accepts → the booking cost becomes 1500',
  pg_temp.cost(current_setting('t.r1')) = 1500
  AND (SELECT l->>'status' FROM jsonb_array_elements(public.supplier_bills_list('INV-77')->0->'lines') l) = 'accepted');

SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.supplier_bill_create(gen_random_uuid(), pg_temp.sup()::uuid, 'INV-80', ops_private.ledger_today(), 'EGP', '', '',
  jsonb_build_array(jsonb_build_object('line_id', pg_temp.line(current_setting('t.r2')), 'billed', 1300)));
SELECT public.supplier_bill_decide((SELECT l->>'id' FROM jsonb_array_elements(public.supplier_bills_list('INV-80')->0->'lines') l)::uuid,
  'accept', 'خصم من الفندق');
SELECT pg_temp.ok('15 finance accepts a bill below the cost → cost 1300', pg_temp.cost(current_setting('t.r2')) = 1300);

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
