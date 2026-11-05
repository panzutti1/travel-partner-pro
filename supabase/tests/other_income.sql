-- «إيرادات أخرى» + «بيع أصل»: other income on a revenue account (not the system ones), reversible; selling an asset
-- at a gain (to 4920) and at a loss (to 6850), depreciation through the month of the sale. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f9111111-1111-4111-8111-111111111111','authenticated','authenticated','oi.sales@test.invalid','{"full_name":"OI Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f9444444-4444-4444-8444-444444444444','authenticated','authenticated','oi.fin@test.invalid','{"full_name":"OI Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f9555555-5555-4555-8555-555555555555','authenticated','authenticated','oi.gm@test.invalid','{"full_name":"OI GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f9111111-1111-4111-8111-111111111111','sales'), ('f9444444-4444-4444-8444-444444444444','finance'),
 ('f9555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.access_approval_limits(user_id, permission, currency, maximum_amount) VALUES
 ('f9555555-5555-4555-8555-555555555555', 'transactions.approve', 'EGP', 1000000);
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('OI-BK','OI Bank','bank','EGP');
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='OI-BK'),true);
SELECT set_config('t.other',(SELECT id::text FROM public.ledger_accounts WHERE code='4900'),true);
SELECT set_config('t.stay',(SELECT id::text FROM public.ledger_accounts WHERE code='4100'),true);
SELECT set_config('t.pc',(SELECT id::text FROM public.ledger_accounts WHERE code='1510'),true);
SELECT set_config('t.car',(SELECT id::text FROM public.ledger_accounts WHERE code='1530'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'f9111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'f9444444-4444-4444-8444-444444444444' ELSE 'f9555555-5555-4555-8555-555555555555' END, true) $$;
CREATE FUNCTION pg_temp.sync() RETURNS int LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_sync() $$;
CREATE FUNCTION pg_temp.bal(_code text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
  JOIN public.ledger_entries e ON e.id = l.entry_id WHERE a.code = _code AND e.created_at = now() $$;  -- this test's entries only
CREATE FUNCTION pg_temp.cash() RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = current_setting('t.bank')::uuid $$;
CREATE FUNCTION pg_temp.m(_back int) RETURNS date LANGUAGE sql SECURITY DEFINER AS $$
  SELECT (date_trunc('month', ops_private.ledger_today()) - make_interval(months => _back))::date $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_today() $$;
CREATE FUNCTION pg_temp.problems() RETURNS bigint LANGUAGE sql SECURITY DEFINER AS $$
  SELECT problem_count FROM fin_private.reconcile() WHERE check_code = 'movements_match_documents' $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
SELECT pg_temp.ok('01 sales cannot record income',
  pg_temp.err(format('SELECT public.other_income_record(gen_random_uuid(), %L, NULL, NULL, 100, %L)', current_setting('t.bank'), pg_temp.today())) LIKE '%للحسابات%');
SELECT pg_temp.as_('fin');
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 100000, pg_temp.m(30), 'test');
SELECT pg_temp.ok('02 not on a revenue account the system posts to (hotel revenue)',
  pg_temp.err(format('SELECT public.other_income_record(gen_random_uuid(), %L, %L, NULL, 100, %L)', current_setting('t.bank'), current_setting('t.stay'), pg_temp.today())) LIKE '%مش بند إيراد%');
SELECT set_config('t.oi', public.other_income_record(gen_random_uuid(), current_setting('t.bank')::uuid, NULL, NULL, 2500, pg_temp.today(), 'البنك الأهلي', 'فوايد الوديعة')->>'id', true);
SELECT pg_temp.sync();
SELECT pg_temp.ok('03 bank interest: +2,500 in the bank, credited to 4900',
  pg_temp.cash() = 102500 AND pg_temp.bal('4900') = -2500
  AND (SELECT count(*) FROM jsonb_array_elements(public.other_income_list()->'rows') x WHERE x->>'id' = current_setting('t.oi')) = 1);
SELECT pg_temp.as_('gm');
SELECT public.fin_reverse(gen_random_uuid(), current_setting('t.oi')::uuid, 'اتسجل غلط');
SELECT pg_temp.sync();
SELECT pg_temp.ok('04 reversed: bank and 4900 back', pg_temp.cash() = 100000 AND pg_temp.bal('4900') = 0);

SELECT pg_temp.as_('fin');
-- laptop 36,000 / 36 bought 3 months ago (3,000 posted); sold today for 35,000: this month 1,000 more → book value 32,000, gain 3,000
SELECT set_config('t.pcid', public.fixed_asset_buy(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.pc')::uuid,
  'لابتوب', 36000, pg_temp.m(3) + 9, 36)->>'id', true);
SELECT public.fixed_assets_overview();
SELECT set_config('t.sale', gen_random_uuid()::text, true);
SELECT public.fixed_asset_sell(current_setting('t.sale')::uuid, current_setting('t.pcid')::uuid, pg_temp.today(), 35000, current_setting('t.bank')::uuid, 'أحمد', '');
SELECT pg_temp.ok('05 the same sale twice is one sale',
  (public.fixed_asset_sell(current_setting('t.sale')::uuid, current_setting('t.pcid')::uuid, pg_temp.today(), 35000, current_setting('t.bank')::uuid, 'أحمد', '')->>'duplicate')::boolean);
SELECT pg_temp.sync();
SELECT pg_temp.ok('06 sold at a gain: 3,000 on 4920, laptop and its depreciation off the books, cash in',
  pg_temp.bal('4920') = -3000 AND pg_temp.bal('1510') = 0 AND pg_temp.bal('1590') = 0 AND pg_temp.bal('6850') = 0
  AND pg_temp.cash() = 100000 - 36000 + 35000
  AND (SELECT status = 'disposed' AND sale_price = 35000 FROM public.fixed_assets WHERE id = current_setting('t.pcid')::uuid),
  pg_temp.bal('4920')::text);
SELECT pg_temp.as_('gm');
SELECT pg_temp.ok('07 the sale''s money cannot be reversed on its own',
  pg_temp.err(format('SELECT public.fin_reverse(gen_random_uuid(), (SELECT sale_document_id FROM public.fixed_assets WHERE id = %L), %L)', current_setting('t.pcid'), 'x')) LIKE '%بيع أصل%');
SELECT pg_temp.as_('fin');
-- company car 600,000 / 60, 24 months used (240,000); sold today for 300,000: this month 10,000 → book value 350,000, loss 50,000
SELECT set_config('t.carid', gen_random_uuid()::text, true);
SELECT public.fixed_asset_opening(current_setting('t.carid')::uuid, current_setting('t.car')::uuid, 'عربية', 600000, pg_temp.m(24), 60);
SELECT public.fixed_asset_sell(gen_random_uuid(), current_setting('t.carid')::uuid, pg_temp.today(), 300000, current_setting('t.bank')::uuid, 'معرض', '');
SELECT pg_temp.sync();
SELECT pg_temp.ok('08 sold at a loss: 50,000 on 6850, nothing left on 4920 from it, car off the books',
  pg_temp.bal('6850') = 50000 AND pg_temp.bal('4920') = -3000 AND pg_temp.bal('1530') = 0,
  pg_temp.bal('6850')::text || '/' || pg_temp.bal('4920')::text);
SELECT pg_temp.ok('09 money checks stay clean', pg_temp.problems() = 0);
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
