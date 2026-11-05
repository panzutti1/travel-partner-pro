-- «الموازنات»: finance prepares, only the GM approves, a change sends it back; actuals from the books; the expense
-- form's month check. Uses 2027 (no real entries). ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','fa111111-1111-4111-8111-111111111111','authenticated','authenticated','bd.sales@test.invalid','{"full_name":"BD Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','fa444444-4444-4444-8444-444444444444','authenticated','authenticated','bd.fin@test.invalid','{"full_name":"BD Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','fa555555-5555-4555-8555-555555555555','authenticated','authenticated','bd.gm@test.invalid','{"full_name":"BD GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('fa111111-1111-4111-8111-111111111111','sales'), ('fa444444-4444-4444-8444-444444444444','finance'),
 ('fa555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('BD-BK','BD Bank','bank','EGP');
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='BD-BK'),true);
SELECT set_config('t.rent',(SELECT id::text FROM public.ledger_accounts WHERE code='6200'),true);
SELECT set_config('t.other',(SELECT id::text FROM public.ledger_accounts WHERE code='4900'),true);
SELECT set_config('t.cash',(SELECT id::text FROM public.ledger_accounts WHERE code LIKE '11%' AND NOT is_group LIMIT 1),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'sales' THEN 'fa111111-1111-4111-8111-111111111111'
    WHEN 'fin' THEN 'fa444444-4444-4444-8444-444444444444' ELSE 'fa555555-5555-4555-8555-555555555555' END, true) $$;
CREATE FUNCTION pg_temp.acc(_b jsonb, _code text) RETURNS jsonb LANGUAGE sql AS $$
  SELECT x FROM jsonb_array_elements(_b->'accounts') x WHERE x->>'code' = _code $$;
-- the test pretends today is in 2027 so that it can post there: entries are written straight through ledger_insert
CREATE FUNCTION pg_temp.post(_date date, _code text, _amount numeric) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT ops_private.ledger_insert(_date, 'manual', NULL, NULL, NULL, 'test',
    jsonb_build_array(ops_private.ledger_line((SELECT id FROM public.ledger_accounts WHERE code = _code), _amount, 'EGP'),
                      ops_private.ledger_line((SELECT id FROM public.ledger_accounts WHERE code = '3400'), -_amount, 'EGP'))) $$;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('sales');
SELECT pg_temp.ok('01 sales cannot see or set budgets',
  pg_temp.err('SELECT public.budget_get(2027)') IS NOT NULL
  AND pg_temp.err(format('SELECT public.budget_save(2027, %L)', '[]')) LIKE '%للحسابات%');
SELECT pg_temp.as_('fin');
SELECT public.budget_save(2027, jsonb_build_array(
  jsonb_build_object('account', current_setting('t.rent'), 'months', '[10000,10000,10000,10000,10000,10000,10000,10000,10000,10000,10000,10000]'::jsonb),
  jsonb_build_object('account', current_setting('t.other'), 'months', '[0,0,500,0,0,500,0,0,500,0,0,500]'::jsonb)), 'أول موازنة');
SELECT pg_temp.ok('02 saved as a draft: rent 120,000 for the year, other income 2,000',
  (public.budget_get(2027)->>'status') = 'draft'
  AND (SELECT sum(v::numeric) FROM jsonb_array_elements_text(pg_temp.acc(public.budget_get(2027), '6200')->'budget') v) = 120000
  AND (SELECT sum(v::numeric) FROM jsonb_array_elements_text(pg_temp.acc(public.budget_get(2027), '4900')->'budget') v) = 2000);
SELECT pg_temp.ok('03 only P&L accounts, 12 months, no negatives',
  pg_temp.err(format('SELECT public.budget_save(2027, %L)', jsonb_build_array(jsonb_build_object('account', current_setting('t.cash'), 'months', '[1,1,1,1,1,1,1,1,1,1,1,1]'::jsonb)))) LIKE '%بنود الإيرادات%'
  AND pg_temp.err(format('SELECT public.budget_save(2027, %L)', jsonb_build_array(jsonb_build_object('account', current_setting('t.rent'), 'months', '[1,2]'::jsonb)))) LIKE '%12 شهر%'
  AND pg_temp.err(format('SELECT public.budget_save(2027, %L)', jsonb_build_array(jsonb_build_object('account', current_setting('t.rent'), 'months', '[-1,0,0,0,0,0,0,0,0,0,0,0]'::jsonb)))) LIKE '%موجبة%');
SELECT pg_temp.ok('04 finance cannot approve', pg_temp.err('SELECT public.budget_approve(2027)') LIKE '%للمدير العام%');
SELECT pg_temp.as_('gm');
SELECT public.budget_approve(2027, 'تمام');
SELECT pg_temp.ok('05 the GM approves', (public.budget_get(2027)->>'status') = 'approved' AND (public.budget_get(2027)->>'approved_by') = 'BD GM');
SELECT pg_temp.as_('fin');
SELECT public.budget_save(2027, jsonb_build_array(
  jsonb_build_object('account', current_setting('t.rent'), 'months', '[12000,12000,12000,12000,12000,12000,12000,12000,12000,12000,12000,12000]'::jsonb)));
SELECT pg_temp.ok('06 a change after approval goes back to the GM; other accounts untouched; notes kept',
  (public.budget_get(2027)->>'status') = 'draft' AND (public.budget_get(2027)->'events'->0->>'event') = 'reopened'
  AND (SELECT sum(v::numeric) FROM jsonb_array_elements_text(pg_temp.acc(public.budget_get(2027), '4900')->'budget') v) = 2000
  AND (public.budget_get(2027)->>'notes') = 'أول موازنة');
SELECT pg_temp.post('2027-03-10', '6200', 13500);
SELECT pg_temp.post('2027-03-20', '4900', -700);
SELECT pg_temp.ok('07 actuals from the books: March rent 13,500 (expense up), other income 700 (credit shown positive)',
  (pg_temp.acc(public.budget_get(2027), '6200')->'actual'->>2)::numeric = 13500
  AND (pg_temp.acc(public.budget_get(2027), '4900')->'actual'->>2)::numeric = 700);
SELECT pg_temp.ok('08 the expense form''s check: March rent 12,000 budget, 13,500 spent, 1,500 over',
  (public.budget_month(current_setting('t.rent')::uuid, '2027-03-31')->>'left')::numeric = -1500
  AND NOT (public.budget_month(current_setting('t.other')::uuid, '2028-01-01')->>'has_budget')::boolean);
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
