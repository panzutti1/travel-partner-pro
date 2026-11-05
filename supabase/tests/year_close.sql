-- «قفل السنة المالية»: only the GM closes, years close in order, the closing entry zeroes the year's revenue/cost/expense
-- into retained earnings, the year's reports keep their result, the closed year stays locked, reopening reverses it.
-- 2024: expense 1,000; 2025: expense 2,000. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f8444444-4444-4444-8444-444444444444','authenticated','authenticated','yc.fin@test.invalid','{"full_name":"YC Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f8555555-5555-4555-8555-555555555555','authenticated','authenticated','yc.gm@test.invalid','{"full_name":"YC GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f8444444-4444-4444-8444-444444444444','finance'), ('f8555555-5555-4555-8555-555555555555','general_manager');
INSERT INTO public.cash_accounts(code,name,kind,currency) VALUES ('YC-BK','YC Bank','bank','EGP');
SELECT set_config('t.bank',(SELECT id::text FROM public.cash_accounts WHERE code='YC-BK'),true);
SELECT set_config('t.rent',(SELECT id::text FROM public.ledger_accounts WHERE code='6200'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.as_(_who text) RETURNS void LANGUAGE sql AS $$
  SELECT set_config('request.jwt.claim.sub', CASE _who WHEN 'fin' THEN 'f8444444-4444-4444-8444-444444444444' ELSE 'f8555555-5555-4555-8555-555555555555' END, true) $$;
-- balance of an account code between two dates (pounds)
CREATE FUNCTION pg_temp.bal(_code text, _from date, _to date) RETURNS numeric LANGUAGE sql SECURITY DEFINER AS $$
  SELECT coalesce(sum(l.base_debit - l.base_credit), 0) FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id WHERE a.code = _code AND e.entry_date BETWEEN _from AND _to $$;
CREATE FUNCTION pg_temp.lock() RETURNS date LANGUAGE sql SECURITY DEFINER AS $$ SELECT lock_date FROM public.ledger_settings $$;
CREATE FUNCTION pg_temp.closing(_year int) RETURNS uuid LANGUAGE sql SECURITY DEFINER AS $$
  SELECT entry_id FROM public.fiscal_years WHERE year = _year ORDER BY closed_at DESC LIMIT 1 $$;
CREATE FUNCTION pg_temp.doc_entry_date(_doc text) RETURNS date LANGUAGE sql SECURITY DEFINER AS $$
  SELECT entry_date FROM public.ledger_entries WHERE document_id = _doc::uuid $$;
-- this test assumes nothing real is locked yet
UPDATE public.ledger_settings SET lock_date = NULL;
SET LOCAL ROLE authenticated;

SELECT pg_temp.as_('fin');
SELECT public.fin_opening_balance(gen_random_uuid(), current_setting('t.bank')::uuid, 50000, '2024-01-10', 'test');
SELECT public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.rent')::uuid, NULL, 1000, '2024-03-01', 'المالك', 'إيجار');
SELECT public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.rent')::uuid, NULL, 2000, '2025-04-01', 'المالك', 'إيجار');
SELECT pg_temp.ok('01 finance cannot close a year', pg_temp.err('SELECT public.year_close(2024)') LIKE '%للمدير العام%');
SELECT pg_temp.as_('gm');
SELECT pg_temp.ok('02 the current year is not over', pg_temp.err(format('SELECT public.year_close(%s)', extract(year FROM ops_private.ledger_today())::int)) LIKE '%ماخلصتش%');
SELECT pg_temp.ok('03 years close in order', pg_temp.err('SELECT public.year_close(2025)') LIKE '%اقفل سنة 2024%');
SELECT pg_temp.ok('04 2024 before closing: loss 1,000, nothing blocks',
  (public.year_close_check(2024)->>'profit')::numeric = -1000 AND (public.year_close_check(2024)->>'can_close')::boolean,
  public.year_close_check(2024)::text);
SELECT public.year_close(2024, 'أول سنة');
SELECT pg_temp.ok('05 closed: 2024 rent back to zero, the loss in retained earnings, books locked to 31 Dec',
  pg_temp.bal('6200', '2024-01-01', '2024-12-31') = 0 AND pg_temp.bal('3300', '2024-01-01', '2024-12-31') = 1000
  AND pg_temp.lock() = '2024-12-31');
SELECT pg_temp.ok('06 the income statement of 2024 still shows the 1,000',
  (SELECT sum(amount) FROM public.ledger_monthly('2024-01-01', '2024-12-31', 'ALL') m JOIN public.ledger_accounts a ON a.id = m.account_id WHERE a.code = '6200') = 1000);
SELECT pg_temp.ok('07 the journal cannot reverse the closing entry and the lock cannot go back',
  pg_temp.err(format('SELECT public.ledger_reverse(%L, NULL, %L)', pg_temp.closing(2024), 'x')) LIKE '%قفل سنة%'
  AND pg_temp.err('SELECT public.ledger_lock(''2024-06-30'')') LIKE '%مقفولة%'
  AND pg_temp.err('SELECT public.ledger_lock(NULL)') LIKE '%مقفولة%');
SELECT pg_temp.as_('fin');
SELECT set_config('t.late', public.expense_record(gen_random_uuid(), current_setting('t.bank')::uuid, current_setting('t.rent')::uuid, NULL, 500, '2024-12-15', 'المالك', 'متأخر')->>'id', true);
SELECT pg_temp.ok('08 a late 2024 expense lands on the first open day (1 Jan 2025)',
  (public.year_close_check(2025)->>'profit')::numeric = -2500 AND pg_temp.doc_entry_date(current_setting('t.late')) = '2025-01-01');
SELECT pg_temp.as_('gm');
SELECT public.year_close(2025);
SELECT pg_temp.ok('09 2025 closed: retained earnings now carry 3,500 of losses',
  pg_temp.bal('3300', '2024-01-01', '2025-12-31') = 3500 AND pg_temp.lock() = '2025-12-31'
  AND (SELECT profit FROM public.fiscal_years WHERE year = 2025 AND status = 'closed') = -2500);
SELECT pg_temp.ok('10 reopening 2024 needs 2025 reopened first; a reason is required',
  pg_temp.err('SELECT public.year_reopen(2024, ''x'')') LIKE '%اللي بعدها%' AND pg_temp.err('SELECT public.year_reopen(2025, '''')') LIKE '%سبب%');
SELECT pg_temp.as_('fin');
SELECT pg_temp.ok('11 finance cannot reopen', pg_temp.err('SELECT public.year_reopen(2025, ''x'')') LIKE '%للمدير العام%');
SELECT pg_temp.as_('gm');
SELECT public.year_reopen(2025, 'فاتورة مورد متأخرة');
SELECT pg_temp.ok('12 reopened: 2025 rent back to 2,500, lock back to 31 Dec 2024, history kept',
  pg_temp.bal('6200', '2025-01-01', '2025-12-31') = 2500 AND pg_temp.lock() = '2024-12-31'
  AND (SELECT status FROM public.fiscal_years WHERE year = 2025) = 'reopened'
  AND (SELECT count(*) FROM jsonb_array_elements(public.fiscal_years_overview()->'history')) = 2
  AND (SELECT sum(amount) FROM public.ledger_monthly('2025-01-01', '2025-12-31', 'ALL') m JOIN public.ledger_accounts a ON a.id = m.account_id WHERE a.code = '6200') = 2500);
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
