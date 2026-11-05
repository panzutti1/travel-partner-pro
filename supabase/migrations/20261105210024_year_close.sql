-- Closing the financial year («قفل السنة المالية»).
--
-- Business rules (decided by the general manager):
-- • The financial year ends on 31 December.
-- • Only the general manager (ledger.close_year) closes a year. Closing moves the year's profit or loss to
--   3300 «أرباح مرحّلة» with one entry dated 31 Dec (every revenue/cost/expense balance of the year, per currency,
--   back to zero) and locks the books up to that day for good. Only the general manager reopens it, with a reason:
--   the closing entry is reversed and the lock goes back to the previous closed year.
-- • Before closing, the system lists what still looks unfinished (pending transfer checks, open bank lines,
--   unapproved payroll months, foreign balances not revalued, asset purchases not registered, draft supplier
--   payments) — warnings only; the manager decides.
-- • Years close in order (technical: closing a year locks everything before it).
-- Reports of the year (income statement, expenses) leave the closing entry out, so the year still shows its result.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','ledger.close_year'), ('system_administrator','ledger.close_year')
ON CONFLICT DO NOTHING;

CREATE TABLE public.fiscal_years (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL CHECK (year BETWEEN 2000 AND 2200),
  year_end date NOT NULL,
  status text NOT NULL DEFAULT 'closed' CHECK (status IN ('closed', 'reopened')),
  profit numeric(16,2) NOT NULL DEFAULT 0,
  entry_id uuid REFERENCES public.ledger_entries(id),
  reversal_entry_id uuid REFERENCES public.ledger_entries(id),
  warnings jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  closed_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid,
  reopened_at timestamptz,
  reopened_by uuid,
  reopen_reason text NOT NULL DEFAULT '' CHECK (length(reopen_reason) <= 1000),
  CHECK (year_end = make_date(year, 12, 31))
);
CREATE UNIQUE INDEX fiscal_years_one_closed ON public.fiscal_years(year) WHERE status = 'closed';
ALTER TABLE public.fiscal_years ENABLE ROW LEVEL SECURITY;
CREATE POLICY fiscal_years_read ON public.fiscal_years FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.fiscal_years FROM anon, authenticated;

-- ───────────────────────── helpers ─────────────────────────
CREATE FUNCTION ops_private.year_closed_end() RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT max(year_end) FROM public.fiscal_years WHERE status = 'closed'
$$;

CREATE FUNCTION ops_private.year_is_closing(_entry uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.fiscal_years fy WHERE _entry IN (fy.entry_id, fy.reversal_entry_id))
$$;

-- what still looks unfinished in a year, its result, and whether it can be closed now
CREATE FUNCTION ops_private.year_close_check(_year int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ye date := make_date(_year, 12, 31); ys date := make_date(_year, 1, 1); t date := ops_private.ledger_today();
        blockers jsonb := '[]'; warns jsonb := '[]'; n int; amt numeric; pl record; first_open int; months int;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  PERFORM ops_private.ledger_sync();

  IF ye >= t THEN
    blockers := blockers || to_jsonb('السنة لسه ماخلصتش — تتقفل من أول يناير ' || (_year + 1));
  END IF;
  IF EXISTS (SELECT 1 FROM public.fiscal_years WHERE year = _year AND status = 'closed') THEN
    blockers := blockers || to_jsonb('السنة دي مقفولة خلاص'::text);
  END IF;
  SELECT min(extract(year FROM e.entry_date))::int INTO first_open
  FROM public.ledger_entries e
  WHERE e.entry_date < ys AND e.entry_date > coalesce(ops_private.year_closed_end(), '-infinity'::date)
    AND EXISTS (SELECT 1 FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
                WHERE l.entry_id = e.id AND a.type IN ('revenue', 'cost', 'expense'));
  IF first_open IS NOT NULL THEN
    blockers := blockers || to_jsonb('اقفل سنة ' || first_open || ' الأول — السنين بتتقفل بالترتيب');
  END IF;

  -- warnings
  SELECT count(*), coalesce(sum(d.amount), 0) INTO n, amt FROM public.fin_transfer_checks c JOIN public.fin_documents d ON d.id = c.document_id
  WHERE c.status = 'pending' AND d.status = 'posted' AND d.doc_date <= ye;
  IF n > 0 THEN warns := warns || jsonb_build_object('key', 'transfers', 'count', n, 'text', n || ' تحويل لسه مستني تأكيد الحسابات', 'to', '/transfer-checks'); END IF;

  SELECT count(*) INTO n FROM public.bank_statement_lines WHERE status = 'open' AND line_date <= ye;
  IF n > 0 THEN warns := warns || jsonb_build_object('key', 'bank', 'count', n, 'text', n || ' سطر في كشف البنك لسه ماتسوّاش', 'to', '/bank-reconciliation'); END IF;

  IF EXISTS (SELECT 1 FROM public.staff_pay WHERE is_active AND (base_salary > 0 OR allowance > 0 OR commission_pct > 0))
     OR EXISTS (SELECT 1 FROM public.payroll_runs WHERE status = 'approved') THEN
    SELECT count(*) INTO months FROM generate_series(ys, ye, interval '1 month') g(m)
    WHERE g.m::date >= coalesce((SELECT min(month) FROM public.payroll_runs WHERE status = 'approved'), ys)
      AND NOT EXISTS (SELECT 1 FROM public.payroll_runs r WHERE r.month = g.m::date AND r.status = 'approved');
    IF months > 0 THEN warns := warns || jsonb_build_object('key', 'payroll', 'count', months, 'text', months || ' شهر مرتبات لسه ماتعتمدش', 'to', '/payroll'); END IF;
  END IF;

  SELECT count(*), coalesce(sum(diff), 0) INTO n, amt FROM ops_private.fx_reval_rows(ye) WHERE abs(diff) >= 1;
  IF n > 0 THEN
    warns := warns || jsonb_build_object('key', 'fx', 'count', n, 'amount', round(amt, 2),
      'text', 'أرصدة بعملات أجنبية لسه ما اتعملهاش إعادة تقييم بسعر 31 ديسمبر (فرق ' || round(amt, 2) || ' ج)', 'to', '/exchange-rates');
  END IF;

  SELECT count(*) INTO n FROM public.fin_documents d JOIN public.ledger_accounts a ON a.id = d.expense_account_id
  JOIN public.ledger_accounts p ON p.id = a.parent_id AND p.code = '15'
  WHERE d.kind = 'expense' AND d.status = 'posted' AND d.doc_date <= ye AND a.system_key IS DISTINCT FROM 'accum_depr'
    AND NOT EXISTS (SELECT 1 FROM public.fixed_assets f WHERE f.document_id = d.id);
  IF n > 0 THEN warns := warns || jsonb_build_object('key', 'assets', 'count', n, 'text', n || ' شراء أصل لسه متسجلش في الأصول الثابتة', 'to', '/fixed-assets'); END IF;

  SELECT count(*) INTO n FROM public.fin_documents WHERE status = 'draft' AND doc_date <= ye;
  IF n > 0 THEN warns := warns || jsonb_build_object('key', 'drafts', 'count', n, 'text', n || ' دفعة لمورد لسه مسودة', 'to', '/payables'); END IF;

  -- the year's result in pounds (closing entries left out)
  SELECT coalesce(-sum(l.base_debit - l.base_credit) FILTER (WHERE a.type = 'revenue'), 0) AS revenue,
         coalesce(sum(l.base_debit - l.base_credit) FILTER (WHERE a.type = 'cost'), 0) AS cost,
         coalesce(sum(l.base_debit - l.base_credit) FILTER (WHERE a.type = 'expense'), 0) AS expense
  INTO pl
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE e.entry_date BETWEEN ys AND ye AND a.type IN ('revenue', 'cost', 'expense') AND NOT ops_private.year_is_closing(e.id);

  RETURN jsonb_build_object('year', _year, 'year_end', ye, 'blockers', blockers, 'warnings', warns,
    'can_close', jsonb_array_length(blockers) = 0 AND public.access_can('ledger.close_year'),
    'revenue', round(pl.revenue, 2), 'cost', round(pl.cost, 2), 'expense', round(pl.expense, 2),
    'profit', round(pl.revenue - pl.cost - pl.expense, 2));
END $$;

-- ───────────────────────── close / reopen ─────────────────────────
CREATE FUNCTION ops_private.year_close(_year int, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE chk jsonb; ye date := make_date(_year, 12, 31); ys date := make_date(_year, 1, 1); fid uuid := gen_random_uuid();
        orig date; lines jsonb; eid uuid; profit numeric;
BEGIN
  IF NOT public.access_can('ledger.close_year') THEN RAISE EXCEPTION 'قفل السنة للمدير العام' USING ERRCODE = '42501'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ops_private.year_close'));
  chk := ops_private.year_close_check(_year);
  IF jsonb_array_length(chk->'blockers') > 0 THEN RAISE EXCEPTION '%', chk->'blockers'->>0 USING ERRCODE = '23514'; END IF;

  -- every revenue / cost / expense balance of the year back to zero, the sum to retained earnings (per currency)
  WITH bal AS (
    SELECT l.account_id, l.currency::text AS currency, l.fx_currency, sum(l.debit - l.credit) AS amt, sum(l.base_debit - l.base_credit) AS base
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
    WHERE e.entry_date BETWEEN ys AND ye AND a.type IN ('revenue', 'cost', 'expense') AND NOT ops_private.year_is_closing(e.id)
    GROUP BY 1, 2, 3
    HAVING sum(l.debit - l.credit) <> 0 OR sum(l.base_debit - l.base_credit) <> 0
  ), x AS (
    SELECT jsonb_strip_nulls(ops_private.ledger_line(account_id, -amt, currency, NULL, NULL, NULL, 'قفل سنة ' || _year)
             || jsonb_build_object('base', -base, 'fx_currency', fx_currency)) AS j FROM bal
    UNION ALL
    SELECT jsonb_strip_nulls(ops_private.ledger_line(ops_private.ledger_key('retained'), sum(amt), currency, NULL, NULL, NULL, 'نتيجة سنة ' || _year)
             || jsonb_build_object('base', sum(base), 'fx_currency', fx_currency)) FROM bal GROUP BY currency, fx_currency
  )
  SELECT jsonb_agg(j), -(SELECT coalesce(sum(base), 0) FROM bal) INTO lines, profit FROM x;

  SELECT lock_date INTO orig FROM public.ledger_settings;
  IF orig IS NOT NULL AND orig >= ye THEN
    UPDATE public.ledger_settings SET lock_date = ye - 1;
  END IF;
  IF lines IS NOT NULL THEN
    eid := ops_private.ledger_insert(ye, 'manual', NULL, NULL, NULL, 'قفل السنة المالية ' || _year || ' — ترحيل النتيجة للأرباح المرحّلة', lines, fid);
  END IF;
  UPDATE public.ledger_settings SET lock_date = greatest(coalesce(orig, ye), ye), updated_at = now(), updated_by = auth.uid();
  INSERT INTO public.fiscal_years(id, year, year_end, profit, entry_id, warnings, notes, closed_by)
  VALUES (fid, _year, ye, coalesce(profit, 0), eid, chk->'warnings', left(btrim(coalesce(_notes, '')), 1000), auth.uid());
  RETURN jsonb_build_object('id', fid, 'profit', coalesce(profit, 0), 'entry_id', eid);
END $$;

CREATE FUNCTION ops_private.year_reopen(_year int, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE fy public.fiscal_years; prev date; rid uuid;
BEGIN
  IF NOT public.access_can('ledger.close_year') THEN RAISE EXCEPTION 'فتح السنة للمدير العام' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب سبب فتح السنة' USING ERRCODE = '22023'; END IF;
  SELECT * INTO fy FROM public.fiscal_years WHERE year = _year AND status = 'closed' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'السنة دي مش مقفولة' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.fiscal_years WHERE status = 'closed' AND year > _year) THEN
    RAISE EXCEPTION 'افتح السنين اللي بعدها الأول' USING ERRCODE = '22023';
  END IF;
  SELECT max(year_end) INTO prev FROM public.fiscal_years WHERE status = 'closed' AND year < _year;
  -- open the year, then reverse its closing entry on its own date
  UPDATE public.ledger_settings SET lock_date = fy.year_end - 1;
  IF fy.entry_id IS NOT NULL THEN
    PERFORM set_config('vx.year', 'on', true);
    rid := ops_private.ledger_reverse(fy.entry_id, fy.year_end, 'فتح السنة ' || _year || ' — ' || btrim(_reason));
    PERFORM set_config('vx.year', 'off', true);
  END IF;
  UPDATE public.ledger_settings SET lock_date = prev, updated_at = now(), updated_by = auth.uid();
  UPDATE public.fiscal_years SET status = 'reopened', reopened_at = now(), reopened_by = auth.uid(),
         reopen_reason = btrim(_reason), reversal_entry_id = rid WHERE id = fy.id;
END $$;

-- ───────────────────────── patches ─────────────────────────
DO $$
DECLARE src text; ok text;
BEGIN
  -- the journal can't reverse a closing entry; the period lock can't open a closed year
  src := pg_get_functiondef('ops_private.ledger_reverse(uuid,date,text)'::regprocedure);
  ok := replace(src, '  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN',
    '  IF ops_private.year_is_closing(e.id) AND coalesce(current_setting(''vx.year'', true), '''') <> ''on'' THEN
    RAISE EXCEPTION ''ده قيد قفل سنة — افتح السنة من «قفل السنة المالية»'' USING ERRCODE = ''22023'';
  END IF;
  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN');
  IF ok = src THEN RAISE EXCEPTION 'ledger_reverse patch failed'; END IF;
  EXECUTE ok;

  src := pg_get_functiondef('ops_private.ledger_lock(date)'::regprocedure);
  ok := replace(src, '  PERFORM ops_private.ledger_sync();',
    '  IF ops_private.year_closed_end() IS NOT NULL AND (_date IS NULL OR _date < ops_private.year_closed_end()) THEN
    RAISE EXCEPTION ''سنة % مقفولة — مينفعش تفتح قبل %'', extract(year FROM ops_private.year_closed_end()), ops_private.year_closed_end()
      USING ERRCODE = ''22023'';
  END IF;
  PERFORM ops_private.ledger_sync();');
  IF ok = src THEN RAISE EXCEPTION 'ledger_lock patch failed'; END IF;
  EXECUTE ok;

  -- the year's reports keep their result: closing entries left out
  src := pg_get_functiondef('ops_private.ledger_monthly(date,date,text)'::regprocedure);
  ok := replace(src, '    AND e.entry_date BETWEEN _from AND _to', '    AND e.entry_date BETWEEN _from AND _to AND NOT ops_private.year_is_closing(e.id)');
  IF ok = src THEN RAISE EXCEPTION 'ledger_monthly patch failed'; END IF;
  EXECUTE ok;

  src := pg_get_functiondef('ops_private.expense_report(date,date,text)'::regprocedure);
  ok := replace(src, '    AND e.entry_date BETWEEN _from AND _to', '    AND e.entry_date BETWEEN _from AND _to AND NOT ops_private.year_is_closing(e.id)');
  IF ok = src THEN RAISE EXCEPTION 'expense_report patch failed'; END IF;
  EXECUTE ok;
END $$;

-- ───────────────────────── reads ─────────────────────────
CREATE FUNCTION ops_private.fiscal_years_overview() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t date := ops_private.ledger_today(); first int;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  SELECT extract(year FROM min(entry_date))::int INTO first FROM public.ledger_entries;
  RETURN jsonb_build_object(
    'today', t,
    'can_close', public.access_can('ledger.close_year'),
    'lock_date', (SELECT lock_date FROM public.ledger_settings),
    'years', coalesce((SELECT jsonb_agg(y ORDER BY y DESC) FROM generate_series(least(coalesce(first, extract(year FROM t)::int), extract(year FROM t)::int),
                                                                         extract(year FROM t)::int) y), '[]'),
    'history', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', fy.id, 'year', fy.year, 'status', fy.status, 'profit', fy.profit, 'entry_ref', e.ref, 'notes', fy.notes,
        'warnings', fy.warnings, 'closed_at', fy.closed_at, 'closed_by', p1.full_name,
        'reopened_at', fy.reopened_at, 'reopened_by', p2.full_name, 'reopen_reason', fy.reopen_reason) ORDER BY fy.closed_at DESC)
      FROM public.fiscal_years fy LEFT JOIN public.ledger_entries e ON e.id = fy.entry_id
      LEFT JOIN public.profiles p1 ON p1.id = fy.closed_by LEFT JOIN public.profiles p2 ON p2.id = fy.reopened_by), '[]'));
END $$;

CREATE FUNCTION public.fiscal_years_overview() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fiscal_years_overview() $$;
CREATE FUNCTION public.year_close_check(_year int) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.year_close_check(_year) $$;
CREATE FUNCTION public.year_close(_year int, _notes text DEFAULT '') RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.year_close(_year, _notes) $$;
CREATE FUNCTION public.year_reopen(_year int, _reason text) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.year_reopen(_year, _reason) $$;

REVOKE ALL ON FUNCTION ops_private.year_closed_end(), ops_private.year_is_closing(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.fiscal_years_overview(), ops_private.year_close_check(int), ops_private.year_close(int, text),
  ops_private.year_reopen(int, text), public.fiscal_years_overview(), public.year_close_check(int), public.year_close(int, text),
  public.year_reopen(int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.fiscal_years_overview(), ops_private.year_close_check(int), ops_private.year_close(int, text),
  ops_private.year_reopen(int, text), public.fiscal_years_overview(), public.year_close_check(int), public.year_close(int, text),
  public.year_reopen(int, text) TO authenticated;
