-- Budgets («الموازنات»).
--
-- Business rules (decided by the general manager):
-- • One budget per financial year: an amount for every month on every revenue / cost / expense account (pounds).
-- • Finance (budget.manage: finance, GM, admin) prepares it; the general manager (budget.approve) approves it. Any
--   change after approval sends it back for approval (status draft) — the figures stay visible meanwhile.
-- • Going over budget never blocks anything: the budget page shows it in red and the expense form warns while typing.
-- • Actuals come from the books (pounds, closing entries left out): revenue = credits, cost/expense = debits.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','budget.manage'), ('general_manager','budget.manage'), ('system_administrator','budget.manage'),
  ('general_manager','budget.approve'), ('system_administrator','budget.approve')
ON CONFLICT DO NOTHING;

CREATE TABLE public.budgets (
  year int PRIMARY KEY CHECK (year BETWEEN 2000 AND 2200),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  approved_at timestamptz,
  approved_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
CREATE TABLE public.budget_lines (
  year int NOT NULL REFERENCES public.budgets(year),
  account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  month int NOT NULL CHECK (month BETWEEN 1 AND 12),
  amount numeric(16,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  PRIMARY KEY (year, account_id, month)
);
CREATE TABLE public.budget_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  year int NOT NULL REFERENCES public.budgets(year),
  event text NOT NULL CHECK (event IN ('saved', 'approved', 'reopened')),
  total numeric(16,2),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
ALTER TABLE public.budgets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.budget_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY budgets_read ON public.budgets FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY budget_lines_read ON public.budget_lines FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY budget_events_read ON public.budget_events FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.budgets, public.budget_lines, public.budget_events FROM anon, authenticated;

-- ───────────────────────── helpers ─────────────────────────
-- actuals of a year by account and month, in pounds, sign so that a bigger number is "more" for each type
CREATE FUNCTION ops_private.budget_actuals(_year int)
RETURNS TABLE(account_id uuid, month int, amount numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT l.account_id, extract(month FROM e.entry_date)::int,
         sum(CASE WHEN a.type = 'revenue' THEN l.base_credit - l.base_debit ELSE l.base_debit - l.base_credit END)
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE a.type IN ('revenue', 'cost', 'expense') AND e.entry_date BETWEEN make_date(_year, 1, 1) AND make_date(_year, 12, 31)
    AND NOT ops_private.year_is_closing(e.id)
  GROUP BY 1, 2
$$;

CREATE FUNCTION ops_private.budget_account_ok(_account uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE id = _account AND NOT is_group AND type IN ('revenue', 'cost', 'expense'))
$$;

-- ───────────────────────── reads ─────────────────────────
CREATE FUNCTION ops_private.budget_get(_year int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.budgets;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  PERFORM ops_private.ledger_sync();
  SELECT * INTO b FROM public.budgets WHERE year = _year;
  RETURN jsonb_build_object(
    'year', _year,
    'exists', b.year IS NOT NULL,
    'status', coalesce(b.status, 'draft'),
    'notes', coalesce(b.notes, ''),
    'approved_at', b.approved_at,
    'approved_by', (SELECT full_name FROM public.profiles WHERE id = b.approved_by),
    'updated_at', b.updated_at,
    'updated_by', (SELECT full_name FROM public.profiles WHERE id = b.updated_by),
    'can_edit', public.access_can('budget.manage'),
    'can_approve', public.access_can('budget.approve'),
    'today', ops_private.ledger_today(),
    'accounts', coalesce((
      WITH bud AS (SELECT account_id, month, amount FROM public.budget_lines WHERE year = _year),
           act AS (SELECT * FROM ops_private.budget_actuals(_year)),
           prev AS (SELECT * FROM ops_private.budget_actuals(_year - 1))
      SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'code', a.code, 'name', a.name, 'type', a.type, 'is_active', a.is_active,
        'budget', (SELECT jsonb_agg(coalesce((SELECT amount FROM bud WHERE bud.account_id = a.id AND bud.month = m), 0) ORDER BY m) FROM generate_series(1, 12) m),
        'actual', (SELECT jsonb_agg(round(coalesce((SELECT amount FROM act WHERE act.account_id = a.id AND act.month = m), 0), 2) ORDER BY m) FROM generate_series(1, 12) m),
        'last_year', (SELECT jsonb_agg(round(coalesce((SELECT amount FROM prev WHERE prev.account_id = a.id AND prev.month = m), 0), 2) ORDER BY m) FROM generate_series(1, 12) m)
      ) ORDER BY a.code)
      FROM public.ledger_accounts a
      WHERE NOT a.is_group AND a.type IN ('revenue', 'cost', 'expense')
        AND (a.is_active OR EXISTS (SELECT 1 FROM bud WHERE bud.account_id = a.id) OR EXISTS (SELECT 1 FROM act WHERE act.account_id = a.id))), '[]'),
    'events', coalesce((SELECT jsonb_agg(jsonb_build_object('event', ev.event, 'total', ev.total, 'note', ev.note, 'at', ev.created_at,
                                                             'by', p.full_name) ORDER BY ev.created_at DESC)
                        FROM public.budget_events ev LEFT JOIN public.profiles p ON p.id = ev.created_by WHERE ev.year = _year), '[]'));
END $$;

-- one account and month: budget, actual so far (for the expense form's warning)
CREATE FUNCTION ops_private.budget_month(_account uuid, _date date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE y int := extract(year FROM _date)::int; m int := extract(month FROM _date)::int; bud numeric; act numeric; st text;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  SELECT amount INTO bud FROM public.budget_lines WHERE year = y AND account_id = _account AND month = m;
  SELECT status INTO st FROM public.budgets WHERE year = y;
  IF bud IS NULL THEN RETURN jsonb_build_object('has_budget', false); END IF;
  SELECT coalesce(sum(amount), 0) INTO act FROM ops_private.budget_actuals(y) x WHERE x.account_id = _account AND x.month = m;
  RETURN jsonb_build_object('has_budget', true, 'budget', bud, 'actual', round(act, 2), 'left', round(bud - act, 2), 'status', st);
END $$;

-- ───────────────────────── writes ─────────────────────────
-- _lines: [{account, months: [12 numbers]}] — the accounts given are replaced, others kept
CREATE FUNCTION ops_private.budget_save(_year int, _lines jsonb, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x jsonb; acc uuid; m int; v numeric; was text; total numeric;
BEGIN
  IF NOT public.access_can('budget.manage') THEN RAISE EXCEPTION 'الموازنة للحسابات والمدير العام' USING ERRCODE = '42501'; END IF;
  IF _year < 2000 OR _year > 2200 THEN RAISE EXCEPTION 'سنة غير صالحة' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(coalesce(_lines, '[]')) <> 'array' THEN RAISE EXCEPTION 'بيانات الموازنة غير صالحة' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.budgets(year, updated_by) VALUES (_year, auth.uid()) ON CONFLICT (year) DO NOTHING;
  SELECT status INTO was FROM public.budgets WHERE year = _year FOR UPDATE;
  FOR x IN SELECT value FROM jsonb_array_elements(coalesce(_lines, '[]')) LOOP
    acc := nullif(x->>'account', '')::uuid;
    IF acc IS NULL OR NOT ops_private.budget_account_ok(acc) THEN
      RAISE EXCEPTION 'الموازنة على بنود الإيرادات والتكاليف والمصروفات بس' USING ERRCODE = '22023';
    END IF;
    IF jsonb_typeof(x->'months') <> 'array' OR jsonb_array_length(x->'months') <> 12 THEN
      RAISE EXCEPTION 'كل بند محتاج 12 شهر' USING ERRCODE = '22023';
    END IF;
    FOR m IN 1..12 LOOP
      v := round(coalesce(nullif(x->'months'->>(m - 1), '')::numeric, 0), 2);
      IF v < 0 THEN RAISE EXCEPTION 'الأرقام لازم تكون موجبة' USING ERRCODE = '22023'; END IF;
      INSERT INTO public.budget_lines(year, account_id, month, amount) VALUES (_year, acc, m, v)
      ON CONFLICT (year, account_id, month) DO UPDATE SET amount = EXCLUDED.amount;
    END LOOP;
  END LOOP;
  UPDATE public.budgets SET status = 'draft', approved_at = NULL, approved_by = NULL,
         notes = coalesce(left(btrim(_notes), 1000), notes), updated_at = now(), updated_by = auth.uid()
  WHERE year = _year;
  SELECT coalesce(sum(amount), 0) INTO total FROM public.budget_lines WHERE year = _year;
  INSERT INTO public.budget_events(year, event, total, note, created_by)
  VALUES (_year, CASE WHEN was = 'approved' THEN 'reopened' ELSE 'saved' END, total, '', auth.uid());
  RETURN jsonb_build_object('status', 'draft', 'was_approved', was = 'approved');
END $$;

CREATE FUNCTION ops_private.budget_approve(_year int, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.budgets; total numeric;
BEGIN
  IF NOT public.access_can('budget.approve') THEN RAISE EXCEPTION 'اعتماد الموازنة للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.budgets WHERE year = _year FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'مفيش موازنة للسنة دي' USING ERRCODE = '22023'; END IF;
  IF b.status = 'approved' THEN RAISE EXCEPTION 'الموازنة معتمدة خلاص' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(sum(amount), 0) INTO total FROM public.budget_lines WHERE year = _year;
  IF total = 0 THEN RAISE EXCEPTION 'الموازنة فاضية' USING ERRCODE = '22023'; END IF;
  UPDATE public.budgets SET status = 'approved', approved_at = now(), approved_by = auth.uid() WHERE year = _year;
  INSERT INTO public.budget_events(year, event, total, note, created_by)
  VALUES (_year, 'approved', total, left(btrim(coalesce(_note, '')), 500), auth.uid());
END $$;

CREATE FUNCTION public.budget_get(_year int) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.budget_get(_year) $$;
CREATE FUNCTION public.budget_month(_account uuid, _date date) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.budget_month(_account, _date) $$;
CREATE FUNCTION public.budget_save(_year int, _lines jsonb, _notes text DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.budget_save(_year, _lines, _notes) $$;
CREATE FUNCTION public.budget_approve(_year int, _note text DEFAULT '') RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.budget_approve(_year, _note) $$;

REVOKE ALL ON FUNCTION ops_private.budget_actuals(int), ops_private.budget_account_ok(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.budget_get(int), ops_private.budget_month(uuid, date), ops_private.budget_save(int, jsonb, text),
  ops_private.budget_approve(int, text), public.budget_get(int), public.budget_month(uuid, date), public.budget_save(int, jsonb, text),
  public.budget_approve(int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.budget_get(int), ops_private.budget_month(uuid, date), ops_private.budget_save(int, jsonb, text),
  ops_private.budget_approve(int, text), public.budget_get(int), public.budget_month(uuid, date), public.budget_save(int, jsonb, text),
  public.budget_approve(int, text) TO authenticated;
