-- «الأصول الثابتة والإهلاك»: purchase → straight-line monthly depreciation posted once per finished month; an old asset
-- with its depreciation so far against opening balances; life change re-spreads; scrapping; registering a purchase
-- made in «المصروفات»; a cancelled purchase reverses its depreciation. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f6111111-1111-4111-8111-111111111111','authenticated','authenticated','fa.sales@test.invalid','{"full_name":"FA Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f6444444-4444-4444-8444-444444444444','authenticated','authenticated','fa.fin@test.invalid','{"full_name":"FA Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f6555555-5555-4555-8555-555555555555','authenticated','authenticated','fa.gm@test.invalid','{"full_name":"FA GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f6111111-1111-4111-8111-111111111111','sales'), ('f6444444-4444-4444-8444-444444444444','finance'),
 ('f6555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.access_approval_limits(user_id, permission, currency, maximum_amount) VALUES
 ('f6555555-5555-4555-8555-555555555555', 'transactions.approve', 'EGP', 100000);
INSERT INTO public.cash_accounts(code,name,kind,currency,custodian_id) VALUES ('FA-BK','FA Bank','bank','EGP',NULL);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
-- balance of an account code over the whole books (these accounts were empty before the test)
CREATE FUNCTION pg_temp.bal(_code text) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id WHERE a.code = _code $$;
CREATE FUNCTION pg_temp.today() RETURNS date LANGUAGE sql SECURITY DEFINER AS $$ SELECT ops_private.ledger_today() $$;
CREATE FUNCTION pg_temp.m(_back int) RETURNS date LANGUAGE sql SECURITY DEFINER AS $$
  SELECT (date_trunc('month', ops_private.ledger_today()) - make_interval(months => _back))::date $$;
CREATE FUNCTION pg_temp.asset(_id text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(public.fixed_assets_overview()->'assets') x WHERE x->>'id' = _id $$;
CREATE FUNCTION pg_temp.rows(_id text) RETURNS int LANGUAGE sql SECURITY DEFINER AS $$
  SELECT count(*)::int FROM public.fixed_asset_depreciation WHERE asset_id = _id::uuid AND kind = 'month' AND amount > 0 $$;
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='FA-BK'),true);
SELECT set_config('t.pc',(SELECT id::text FROM public.ledger_accounts WHERE code='1510'),true);
SELECT set_config('t.furn',(SELECT id::text FROM public.ledger_accounts WHERE code='1520'),true);
SELECT set_config('t.car',(SELECT id::text FROM public.ledger_accounts WHERE code='1530'),true);
SELECT set_config('t.acc',(SELECT id::text FROM public.ledger_accounts WHERE code='1590'),true);
SELECT set_config('t.b6800', pg_temp.bal('6800')::text, true);

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f6111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('01 sales can neither see nor buy assets',
  pg_temp.err('SELECT public.fixed_assets_overview()') IS NOT NULL
  AND pg_temp.err(format('SELECT public.fixed_asset_buy(gen_random_uuid(), %L, %L, %L, 100, %L, 36)', current_setting('t.bank'), current_setting('t.pc'), 'x', pg_temp.today())) LIKE '%للحسابات%');

SELECT set_config('request.jwt.claim.sub', 'f6444444-4444-4444-8444-444444444444', true);
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 900000, pg_temp.m(6), 'test');
-- laptop bought on the 10th, three months ago: 36,000 over 36 months = 1,000 a month
SELECT set_config('t.pcid', public.fixed_asset_buy(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.pc')::uuid,
  'لابتوب Dell', 36000, pg_temp.m(3) + 9, 36, 0, 'Dell Store', '', '', NULL, 'SN-1', 'المكتب', NULL)->>'id', true);
SELECT public.fixed_assets_overview();  -- the books catch up on read
SELECT pg_temp.ok('02 buying pays from the bank onto 1510 and registers the asset',
  pg_temp.bal('1510') = 36000 AND (SELECT d.kind = 'expense' FROM public.fixed_assets f JOIN public.fin_documents d ON d.id = f.document_id WHERE f.id = current_setting('t.pcid')::uuid));
SELECT pg_temp.ok('03 the three finished months are posted (3 × 1,000), this month waits',
  pg_temp.rows(current_setting('t.pcid')) = 3 AND (pg_temp.asset(current_setting('t.pcid'))->>'accum')::numeric = 3000
  AND (pg_temp.asset(current_setting('t.pcid'))->>'book_value')::numeric = 33000 AND pg_temp.bal('1590') = -3000
  AND pg_temp.bal('6800') - current_setting('t.b6800')::numeric = 3000, (pg_temp.asset(current_setting('t.pcid'))->>'accum'));
SELECT public.fixed_assets_overview();
SELECT pg_temp.ok('04 reading again posts nothing twice', pg_temp.rows(current_setting('t.pcid')) = 3 AND pg_temp.bal('1590') = -3000);

-- the company car: bought 24 months before this month, 600,000 over 5 years → 24 × 10,000 already
SELECT pg_temp.ok('05 opening preview: straight line up to the end of last month',
  (public.fixed_asset_opening_preview(600000, 0, 60, pg_temp.m(24))->>'accum')::numeric = 240000);
SELECT set_config('t.carid', gen_random_uuid()::text, true);
SELECT public.fixed_asset_opening(current_setting('t.carid')::uuid, current_setting('t.car')::uuid, 'عربية الشركة', 600000, pg_temp.m(24), 60);
SELECT public.fixed_asset_opening(current_setting('t.carid')::uuid, current_setting('t.car')::uuid, 'عربية الشركة', 600000, pg_temp.m(24), 60);
SELECT pg_temp.ok('06 old asset once: Dr 1530 600,000 / Cr 1590 240,000 / Cr opening 360,000; next month 10,000',
  pg_temp.bal('1530') = 600000 AND pg_temp.bal('1590') = -243000
  AND (pg_temp.asset(current_setting('t.carid'))->>'book_value')::numeric = 360000
  AND (pg_temp.asset(current_setting('t.carid'))->>'next_amount')::numeric = 10000
  AND pg_temp.rows(current_setting('t.carid')) = 0);

SELECT public.fixed_asset_update(current_setting('t.pcid')::uuid, 'لابتوب Dell', 24, 0, 'SN-1', 'المكتب', NULL, '');
SELECT pg_temp.ok('07 life 36 → 24 months: next month catches up (6,000 due by month 4 − 3,000 posted)',
  (pg_temp.asset(current_setting('t.pcid'))->>'next_amount')::numeric = 3000);

SELECT pg_temp.ok('08 the journal cannot reverse asset entries; expenses cannot go to 1590',
  pg_temp.err(format('SELECT public.ledger_reverse((SELECT entry_id FROM public.fixed_asset_depreciation WHERE asset_id = %L LIMIT 1), NULL, %L)', current_setting('t.pcid'), 'x')) LIKE '%أصول ثابتة%'
  AND pg_temp.err(format('SELECT public.ledger_reverse((SELECT opening_entry_id FROM public.fixed_assets WHERE id = %L), NULL, %L)', current_setting('t.carid'), 'x')) LIKE '%أصول ثابتة%'
  AND pg_temp.err(format('SELECT public.expense_record(gen_random_uuid(), %L, %L, NULL, 50, %L)', current_setting('t.bank'), current_setting('t.acc'), pg_temp.today())) LIKE '%مش بند مصروف%');

SELECT pg_temp.ok('09 scrapping before an already-posted month is refused',
  pg_temp.err(format('SELECT public.fixed_asset_dispose(%L, %L, %L)', current_setting('t.pcid'), pg_temp.m(2) + 3, 'x')) LIKE '%اتسجل خلاص%');
SELECT public.fixed_asset_dispose(current_setting('t.pcid')::uuid, pg_temp.today(), 'اتكسر');
SELECT pg_temp.ok('10 scrapped today: this month depreciated (3,000), book value 30,000 to 6850, 1510 back to 0',
  pg_temp.bal('6850') = 30000 AND pg_temp.bal('1510') = 0
  AND (SELECT status = 'disposed' FROM public.fixed_assets WHERE id = current_setting('t.pcid')::uuid)
  AND pg_temp.rows(current_setting('t.pcid')) = 4
  AND pg_temp.err(format('SELECT public.fixed_asset_dispose(%L, %L, %L)', current_setting('t.pcid'), pg_temp.today(), 'x')) LIKE '%مش شغال%');

-- a desk paid from «المصروفات» on 1520 two months ago
SELECT set_config('t.desk', public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.furn')::uuid, NULL,
  6000, pg_temp.m(2) + 1, 'ايكيا', 'مكتب')->>'id', true);
SELECT pg_temp.ok('11 a purchase made in «المصروفات» waits to be registered, then registers once',
  (SELECT count(*) FROM jsonb_array_elements(public.fixed_assets_overview()->'unregistered') x WHERE x->>'id' = current_setting('t.desk')) = 1
  AND (public.fixed_asset_from_expense(current_setting('t.desk')::uuid, 'مكتب مدير', 60)->>'code') LIKE 'FA-%'
  AND (SELECT count(*) FROM jsonb_array_elements(public.fixed_assets_overview()->'unregistered') x WHERE x->>'id' = current_setting('t.desk')) = 0
  AND pg_temp.err(format('SELECT public.fixed_asset_from_expense(%L, %L, 60)', current_setting('t.desk'), 'x')) IS NOT NULL);
SELECT set_config('t.deskid', (SELECT id::text FROM public.fixed_assets WHERE document_id = current_setting('t.desk')::uuid), true);
SELECT pg_temp.ok('12a desk depreciates 100 a month (2 months posted)', (pg_temp.asset(current_setting('t.deskid'))->>'accum')::numeric = 200);
SELECT set_config('request.jwt.claim.sub', 'f6555555-5555-4555-8555-555555555555', true);
SELECT public.fin_reverse(gen_random_uuid(), current_setting('t.desk')::uuid, 'اترجع');
SELECT public.fixed_assets_overview();
SELECT pg_temp.ok('12 purchase cancelled: asset cancelled and its 200 reversed',
  (pg_temp.asset(current_setting('t.deskid'))->>'status') = 'cancelled'
  AND (SELECT sum(amount) FROM public.fixed_asset_depreciation WHERE asset_id = current_setting('t.deskid')::uuid) = 0
  AND pg_temp.bal('1520') = 0 AND pg_temp.bal('1590') = -240000 - 0);
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
