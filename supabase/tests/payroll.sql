-- «المرتبات والعمولات»: commission earned only when the booking is collected and the stay ended; payroll with
-- bonus / deduction / advance instalment; GM approval posts the month; payment; no double commission. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','pt.sales@test.invalid','{"full_name":"PT Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5444444-4444-4444-8444-444444444444','authenticated','authenticated','pt.fin@test.invalid','{"full_name":"PT Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5555555-5555-4555-8555-555555555555','authenticated','authenticated','pt.gm@test.invalid','{"full_name":"PT GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','sales'), ('f5444444-4444-4444-8444-444444444444','finance'), ('f5555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'PT Sea Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'PT Sea', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TPT-1', 'CRPT-1' FROM public.parties p WHERE p.name='PT Sea Hotel';
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/t.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/t.pdf', 't.pdf' FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name = 'PT Sea';
INSERT INTO public.cash_accounts(code,name,kind,currency,custodian_id) VALUES ('PT-BK','PT Bank','bank','EGP',NULL);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.book() RETURNS jsonb LANGUAGE sql AS $$
  SELECT public.unified_booking_create(jsonb_build_object(
    'idem_key', gen_random_uuid(), 'currency', 'EGP', 'notes', '',
    'new_customer', jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'kind', 'individual'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PT منى', 'phone', '01009990001', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'hotel', 'hotel_id', current_setting('t.x'),
       'check_in', ops_private.hb_today() + 20, 'check_out', ops_private.hb_today() + 22, 'meal_plan', 'BB',
       'rooms', jsonb_build_array(jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', 1, 'guests', '[[0]]'::jsonb)),
       'payment', jsonb_build_object('arrival', 0, 'hotel', 0))),
    'payment', jsonb_build_object('payments', '[]'::jsonb))) $$;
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
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='PT-BK'),true);
CREATE FUNCTION pg_temp.move_stay(_res text, _days int) RETURNS void LANGUAGE sql SECURITY DEFINER AS $$
  UPDATE public.reservation_stays SET check_in = check_in + _days, check_out = check_out + _days WHERE reservation_id = _res::uuid $$;
CREATE FUNCTION pg_temp.acc(_k text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.debit - l.credit), 0) FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE a.system_key = _k AND l.entry_id = (SELECT entry_id FROM public.payroll_runs WHERE status = 'approved' ORDER BY created_at DESC LIMIT 1) $$;
CREATE FUNCTION pg_temp.line(_m jsonb, _u text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(_m->'lines') x WHERE x->>'user_id' = _u $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_today() $$;
SELECT set_config('t.s', 'f5111111-1111-4111-8111-111111111111', true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 50000, pg_temp.today() - 30, 'test');
SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT set_config('t.r1', (pg_temp.book()->'bookings'->0->>'id'), true);
SELECT public.hotel_booking_record_payment(gen_random_uuid(), current_setting('t.r1')::uuid, 2000,
  current_setting('t.bank')::uuid, (SELECT id FROM public.payment_methods WHERE code = 'bank_transfer'), 'TRX-PR-1', '', NULL, '');
SELECT pg_temp.ok('01 sales cannot open payroll; sees no commission before a rate is set',
  pg_temp.err('SELECT public.payroll_month()') IS NOT NULL AND (public.my_commissions()->'bookings') = '[]'::jsonb);
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('02 finance cannot set salaries/rates',
  pg_temp.err(format('SELECT public.staff_pay_save(%L, 3000, 0, 10, %L)', current_setting('t.s'), '{}')) LIKE '%للمدير%');
SELECT set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', true);
SELECT public.staff_pay_save(current_setting('t.s')::uuid, 3000, 250, 10, '{"hotel": 12}'::jsonb);
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('03 not earned while the stay is in the future',
  (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'commission')::numeric = 0
  AND (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'base_salary')::numeric = 3000);
SELECT pg_temp.move_stay(current_setting('t.r1'), -25);
SELECT pg_temp.ok('04 paid in full + stay ended → 12% hotel rate on 600 profit = 72',
  (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'commission')::numeric = 72);
SELECT public.payroll_adjust(current_setting('t.s')::uuid, pg_temp.today(), 'bonus', 1000, 'تارجت الشهر');
SELECT public.payroll_adjust(current_setting('t.s')::uuid, pg_temp.today(), 'deduction', 200, 'تأخير');
SELECT public.staff_advance_give(gen_random_uuid(), current_setting('t.s')::uuid, 1500, 500, current_setting('t.bank')::uuid, pg_temp.today(), 'ظروف');
SELECT pg_temp.ok('05 net = 3000 + 250 + 1000 − 200 + 72 − 500 instalment = 3622',
  (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'net')::numeric = 3622);
SELECT pg_temp.ok('06 only the GM approves', pg_temp.err(format('SELECT public.payroll_approve(%L)', pg_temp.today())) LIKE '%للمدير%');
SELECT set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', true);
SELECT set_config('t.run', public.payroll_approve(pg_temp.today(), '')::text, true);
SELECT pg_temp.ok('07 the month in the books: 6100 = 4050, 6150 = 72, advances −500, payable −3622',
  pg_temp.acc('salaries') = 4050 AND pg_temp.acc('commissions') = 72 AND pg_temp.acc('staff_advances') = -500
  AND pg_temp.acc('payroll_payable') = -3622);
SELECT pg_temp.ok('08 approved once; no more bonuses on that month; the journal cannot reverse it',
  pg_temp.err(format('SELECT public.payroll_approve(%L)', pg_temp.today())) IS NOT NULL
  AND pg_temp.err(format('SELECT public.payroll_adjust(%L, %L, %L, 10, %L)', current_setting('t.s'), pg_temp.today(), 'bonus', 'x')) LIKE '%اتعتمدت%'
  AND pg_temp.err(format('SELECT public.ledger_reverse((SELECT entry_id FROM public.payroll_runs WHERE id = %L), NULL, %L)', current_setting('t.run'), 'x')) LIKE '%قيد مرتبات%');
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT public.payroll_pay(gen_random_uuid(), (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'line_id')::uuid, current_setting('t.bank')::uuid);
SELECT pg_temp.ok('09 paid: line marked, a second payment refused',
  (pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'paid')::boolean
  AND pg_temp.err(format('SELECT public.payroll_pay(gen_random_uuid(), %L, %L)', pg_temp.line(public.payroll_month(), current_setting('t.s'))->>'line_id', current_setting('t.bank'))) LIKE '%قبل كده%');
SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('10 the employee sees the commission as paid and the payslip',
  (SELECT (b->>'commissioned')::numeric = 72 AND (b->>'earned')::boolean FROM jsonb_array_elements(public.my_commissions()->'bookings') b
    WHERE b->>'reservation_id' = current_setting('t.r1'))
  AND (public.my_commissions()->'payslips'->0->>'net')::numeric = 3622);
SELECT set_config('request.jwt.claim.sub', 'f5555555-5555-4555-8555-555555555555', true);
SELECT pg_temp.ok('11 a paid month cannot be cancelled',
  pg_temp.err(format('SELECT public.payroll_cancel(%L, %L)', current_setting('t.run'), 'x')) LIKE '%اتصرفلهم%');
SELECT set_config('request.jwt.claim.sub', 'f5444444-4444-4444-8444-444444444444', true);
SELECT pg_temp.ok('12 next month: no double commission, the next advance instalment is due',
  (pg_temp.line(public.payroll_month((date_trunc('month', pg_temp.today()) + interval '1 month')::date), current_setting('t.s'))->>'commission')::numeric = 0
  AND (pg_temp.line(public.payroll_month((date_trunc('month', pg_temp.today()) + interval '1 month')::date), current_setting('t.s'))->>'advance_recovery')::numeric = 500);
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
