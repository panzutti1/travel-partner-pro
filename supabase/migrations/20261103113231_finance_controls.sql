-- Finance controls: company expenses with cost centres («المصروفات»), supplier invoices matched to the
-- booked cost («فواتير الموردين»), and bank reconciliation («تسوية البنك»).
--
-- • Expenses: finance records what the company spends (rent, salaries paid in cash, ads per campaign…)
--   from a cash/bank account on an expense account of the chart, optionally on a cost centre (branch,
--   department, campaign). Monthly fixed expenses are templates that show as due each month. The
--   books take the account and cost centre from the document.
-- • Supplier invoices: the hotel's / supplier's bill is entered against the bookings it covers. Each line
--   is compared with the cost booked; a difference waits for a decision: accept (the booking cost changes,
--   so payables, profit and the books follow) or dispute. A bill above the booked cost needs the general
--   manager; below it, finance.
-- • Bank reconciliation: a bank statement (Excel/CSV, parsed in the browser) is imported per bank
--   account; lines are matched to the system's cash movements automatically (same amount and direction,
--   date ±4 days, transfer number in the text) or by hand. Bank charges become an expense in one click.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','expenses.manage'), ('general_manager','expenses.manage'), ('system_administrator','expenses.manage'),
  ('finance','supplier_invoices.manage'), ('general_manager','supplier_invoices.manage'), ('system_administrator','supplier_invoices.manage'),
  ('finance','bank.reconcile'), ('general_manager','bank.reconcile'), ('system_administrator','bank.reconcile')
ON CONFLICT DO NOTHING;

-- ───────────────────────── cost centres ─────────────────────────
CREATE TABLE public.cost_centers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  kind text NOT NULL DEFAULT 'department' CHECK (kind IN ('branch','department','campaign','project','other')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE UNIQUE INDEX cost_centers_name ON public.cost_centers (lower(btrim(name)));
ALTER TABLE public.cost_centers ENABLE ROW LEVEL SECURITY;
CREATE POLICY cost_centers_read ON public.cost_centers FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.cost_centers FROM anon, authenticated;

INSERT INTO public.cost_centers(name, kind) VALUES
  ('الإدارة', 'department'), ('المبيعات', 'department'), ('العمليات', 'department'), ('التسويق', 'department');

ALTER TABLE public.fin_documents
  ADD COLUMN expense_account_id uuid REFERENCES public.ledger_accounts(id),
  ADD COLUMN cost_center_id uuid REFERENCES public.cost_centers(id),
  ADD COLUMN receipt_path text NOT NULL DEFAULT '' CHECK (length(receipt_path) <= 300);
ALTER TABLE public.ledger_lines ADD COLUMN cost_center_id uuid REFERENCES public.cost_centers(id);
CREATE INDEX ledger_lines_cost_center ON public.ledger_lines(cost_center_id) WHERE cost_center_id IS NOT NULL;

-- entries carry the cost centre of their lines
CREATE OR REPLACE FUNCTION ops_private.ledger_insert(_date date, _source text, _doc uuid, _line uuid, _res uuid,
                                          _memo text, _lines jsonb, _key uuid DEFAULT NULL, _reversal_of uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE eid uuid; d date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) l WHERE abs((l->>'amount')::numeric) >= 0.005) THEN
    RETURN NULL;
  END IF;
  d := greatest(_date, ops_private.ledger_open_from());
  INSERT INTO public.ledger_entries(ref, entry_date, source, document_id, line_id, reservation_id, memo,
                                    idempotency_key, reversal_of, created_by)
  VALUES ('JE' || to_char(d, 'YY') || '-' || lpad(nextval('public.ledger_entry_seq')::text, 5, '0'),
          d, _source, _doc, _line, _res, left(coalesce(_memo, ''), 500), _key, _reversal_of, auth.uid())
  RETURNING id INTO eid;
  INSERT INTO public.ledger_lines(entry_id, account_id, party_id, reservation_id, line_id, currency, debit, credit, memo, cost_center_id)
  SELECT eid, (l->>'account')::uuid, nullif(l->>'party', '')::uuid, nullif(l->>'reservation', '')::uuid,
         nullif(l->>'line', '')::uuid, l->>'currency',
         greatest(round((l->>'amount')::numeric, 2), 0), greatest(-round((l->>'amount')::numeric, 2), 0),
         left(coalesce(l->>'memo', ''), 300), nullif(l->>'cost_center', '')::uuid
  FROM jsonb_array_elements(_lines) l
  WHERE abs(round((l->>'amount')::numeric, 2)) > 0;
  RETURN eid;
END $$;

-- an expense document posts to its own account and cost centre (requests without one keep the category mapping)
DO $$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.ledger_post_document(uuid)'::regprocedure);
  fixed := replace(def,
    $a$    SELECT category INTO cat FROM public.transfer_requests WHERE document_id = o.id LIMIT 1;
    acc := ops_private.ledger_key(CASE cat WHEN 'mission' THEN 'exp_mission' WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END);
    lines := lines || ops_private.ledger_line(acc, -net, d.currency);$a$,
    $b$    IF o.expense_account_id IS NOT NULL THEN
      acc := o.expense_account_id;
    ELSE
      SELECT category INTO cat FROM public.transfer_requests WHERE document_id = o.id LIMIT 1;
      acc := ops_private.ledger_key(CASE cat WHEN 'mission' THEN 'exp_mission' WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END);
    END IF;
    lines := lines || (ops_private.ledger_line(acc, -net, d.currency)
                       || jsonb_strip_nulls(jsonb_build_object('cost_center', o.cost_center_id)));$b$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_post_document: expense branch not found'; END IF;
  EXECUTE fixed;

  def := pg_get_functiondef('ops_private.ledger_manual_entry(uuid, date, text, text, jsonb)'::regprocedure);
  fixed := replace(def,
    $a$coalesce(_currency, 'EGP'), nullif(l->>'party', '')::uuid, NULL, NULL, coalesce(l->>'memo', ''));$a$,
    $b$coalesce(_currency, 'EGP'), nullif(l->>'party', '')::uuid, NULL, NULL, coalesce(l->>'memo', ''))
         || jsonb_strip_nulls(jsonb_build_object('cost_center', nullif(l->>'cost_center', '')));$b$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_manual_entry: line text not found'; END IF;
  EXECUTE fixed;
END $$;

-- ───────────────────────── expenses ─────────────────────────
CREATE TABLE public.recurring_expenses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  expense_account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  cost_center_id uuid REFERENCES public.cost_centers(id),
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  day_of_month int NOT NULL DEFAULT 1 CHECK (day_of_month BETWEEN 1 AND 28),
  payee text NOT NULL DEFAULT '' CHECK (length(payee) <= 200),
  is_active boolean NOT NULL DEFAULT true,
  last_month date,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
ALTER TABLE public.recurring_expenses ENABLE ROW LEVEL SECURITY;
CREATE POLICY recurring_expenses_read ON public.recurring_expenses FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.recurring_expenses FROM anon, authenticated;

CREATE FUNCTION ops_private.fc_require(_permission text, _message text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can(_permission) THEN RAISE EXCEPTION '%', _message USING ERRCODE = '42501'; END IF;
END $$;

-- an account money can be spent on: an expense, or a fixed asset (bought equipment)
CREATE FUNCTION ops_private.expense_account_ok(_account uuid) RETURNS public.ledger_accounts
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.ledger_accounts; p public.ledger_accounts;
BEGIN
  SELECT * INTO a FROM public.ledger_accounts WHERE id = _account;
  IF NOT FOUND THEN RAISE EXCEPTION 'اختار بند المصروف' USING ERRCODE = '22023'; END IF;
  SELECT * INTO p FROM public.ledger_accounts WHERE id = a.parent_id;
  IF a.is_group OR NOT a.is_active OR NOT (a.type = 'expense' OR (a.type = 'asset' AND p.code = '15')) THEN
    RAISE EXCEPTION '«%» مش بند مصروف', a.name USING ERRCODE = '22023';
  END IF;
  RETURN a;
END $$;

CREATE FUNCTION ops_private.expense_record(_key uuid, _cash uuid, _expense uuid, _cost_center uuid, _amount numeric,
                                           _date date, _payee text, _notes text, _receipt_path text, _recurring uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; a public.cash_accounts; e public.ledger_accounts; path text := btrim(coalesce(_receipt_path, ''));
BEGIN
  PERFORM ops_private.fc_require('expenses.manage', 'تسجيل المصروفات للحسابات');
  d := fin_private.existing(_key, 'expense');
  IF d.id IS NOT NULL THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
  e := ops_private.expense_account_ok(_expense);
  IF _cost_center IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cost_centers WHERE id = _cost_center AND is_active) THEN
    RAISE EXCEPTION 'مركز التكلفة موقوف' USING ERRCODE = '22023';
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> 'expenses' THEN RAISE EXCEPTION 'مسار الإيصال غير صالح' USING ERRCODE = '22023'; END IF;
  a := fin_private.active_account(_cash, NULL);
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by,
                                   expense_account_id, cost_center_id, receipt_path)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', a.id, a.currency, fin_private.check_amount(_amount),
          fin_private.check_date(_date), '', left(btrim(coalesce(_payee, '')), 200), left(btrim(coalesce(_notes, '')), 2000),
          'مصروف — ' || e.name, '[]', _key, now(), auth.uid(), e.id, _cost_center, path)
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  IF _recurring IS NOT NULL THEN
    UPDATE public.recurring_expenses SET last_month = date_trunc('month', d.doc_date)::date WHERE id = _recurring;
  END IF;
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false);
END $$;

CREATE FUNCTION ops_private.cost_center_save(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cid uuid; _name text := btrim(coalesce(p->>'name', ''));
BEGIN
  PERFORM ops_private.fc_require('expenses.manage', 'مراكز التكلفة للحسابات');
  IF _name = '' THEN RAISE EXCEPTION 'اكتب اسم مركز التكلفة' USING ERRCODE = '22023'; END IF;
  IF nullif(p->>'id', '') IS NOT NULL THEN
    UPDATE public.cost_centers SET name = _name, kind = coalesce(p->>'kind', kind),
      is_active = coalesce((p->>'is_active')::boolean, is_active)
    WHERE id = (p->>'id')::uuid RETURNING id INTO cid;
    IF cid IS NULL THEN RAISE EXCEPTION 'مركز التكلفة غير موجود'; END IF;
    RETURN cid;
  END IF;
  INSERT INTO public.cost_centers(name, kind, created_by) VALUES (_name, coalesce(p->>'kind', 'department'), auth.uid())
  RETURNING id INTO cid;
  RETURN cid;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'فيه مركز تكلفة بنفس الاسم' USING ERRCODE = '23505';
END $$;

CREATE FUNCTION ops_private.recurring_expense_save(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE rid uuid; e public.ledger_accounts; c public.cash_accounts;
BEGIN
  PERFORM ops_private.fc_require('expenses.manage', 'المصروفات الثابتة للحسابات');
  e := ops_private.expense_account_ok(nullif(p->>'expense_account_id', '')::uuid);
  SELECT * INTO c FROM public.cash_accounts WHERE id = nullif(p->>'cash_account_id', '')::uuid AND is_active;
  IF NOT FOUND THEN RAISE EXCEPTION 'اختار الخزنة أو البنك اللي بيتدفع منه' USING ERRCODE = '22023'; END IF;
  IF coalesce((p->>'amount')::numeric, 0) <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '22023'; END IF;
  IF nullif(p->>'id', '') IS NOT NULL THEN
    UPDATE public.recurring_expenses SET name = btrim(p->>'name'), expense_account_id = e.id,
      cost_center_id = nullif(p->>'cost_center_id', '')::uuid, cash_account_id = c.id, amount = (p->>'amount')::numeric,
      day_of_month = coalesce((p->>'day_of_month')::int, day_of_month), payee = btrim(coalesce(p->>'payee', '')),
      is_active = coalesce((p->>'is_active')::boolean, is_active)
    WHERE id = (p->>'id')::uuid RETURNING id INTO rid;
    IF rid IS NULL THEN RAISE EXCEPTION 'المصروف الثابت غير موجود'; END IF;
    RETURN rid;
  END IF;
  INSERT INTO public.recurring_expenses(name, expense_account_id, cost_center_id, cash_account_id, amount, day_of_month, payee, created_by)
  VALUES (btrim(coalesce(p->>'name', '')), e.id, nullif(p->>'cost_center_id', '')::uuid, c.id, (p->>'amount')::numeric,
          coalesce((p->>'day_of_month')::int, 1), btrim(coalesce(p->>'payee', '')), auth.uid())
  RETURNING id INTO rid;
  RETURN rid;
END $$;

-- expenses in a period (recorded here or paid through a transfer request), with the monthly templates
CREATE FUNCTION ops_private.expenses_overview(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  PERFORM ops_private.fc_require('finance.view', 'ليس لديك صلاحية على المصروفات');
  RETURN jsonb_build_object(
    'expenses', coalesce((
      SELECT jsonb_agg(row_to_json(z) ORDER BY z.doc_date DESC, z.ref DESC) FROM (
        SELECT d.id, d.ref, d.doc_date, d.status, d.amount, d.currency, d.counterparty_name AS payee, d.notes, d.receipt_path,
               d.cash_account_id, ca.name AS cash_account_name,
               coalesce(d.expense_account_id, ops_private.ledger_key(CASE q.category WHEN 'mission' THEN 'exp_mission'
                   WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END)) AS account_id,
               d.cost_center_id, cc.name AS cost_center_name,
               q.ref AS request_ref, q.description AS request_text, q.receipt_path AS request_receipt,
               p.full_name AS created_by_name
        FROM public.fin_documents d
        JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
        LEFT JOIN public.transfer_requests q ON q.document_id = d.id
        LEFT JOIN public.cost_centers cc ON cc.id = d.cost_center_id
        LEFT JOIN public.profiles p ON p.id = d.posted_by
        WHERE d.kind = 'expense' AND d.status IN ('posted', 'reversed')
          AND d.doc_date BETWEEN coalesce(_from, '-infinity'::date) AND coalesce(_to, 'infinity'::date)
      ) z), '[]'::jsonb),
    'recurring', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'expense_account_id', r.expense_account_id,
               'cost_center_id', r.cost_center_id, 'cash_account_id', r.cash_account_id, 'cash_account_name', ca.name,
               'currency', ca.currency, 'amount', r.amount, 'day_of_month', r.day_of_month, 'payee', r.payee,
               'is_active', r.is_active, 'last_month', r.last_month,
               'due', r.is_active AND (r.last_month IS NULL OR r.last_month < date_trunc('month', today)::date)
                      AND extract(day FROM today) >= r.day_of_month - 3) ORDER BY r.day_of_month, r.name)
      FROM public.recurring_expenses r JOIN public.cash_accounts ca ON ca.id = r.cash_account_id), '[]'::jsonb),
    'cost_centers', coalesce((SELECT jsonb_agg(to_jsonb(c) ORDER BY c.is_active DESC, c.name) FROM public.cost_centers c), '[]'::jsonb));
END $$;

-- spending by account × cost centre × month, from the books (so salaries/rent entered as entries count too)
CREATE FUNCTION ops_private.expense_report(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, cost_center_id uuid, month date, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT l.account_id, l.cost_center_id, date_trunc('month', e.entry_date)::date, sum(l.debit - l.credit)::numeric
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE a.type = 'expense' AND l.currency = coalesce(_currency, 'EGP') AND e.entry_date BETWEEN _from AND _to
  GROUP BY 1, 2, 3;
END $$;

-- ───────────────────────── supplier invoices ─────────────────────────
CREATE TABLE public.supplier_bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  supplier_party_id uuid NOT NULL REFERENCES public.parties(id),
  invoice_no text NOT NULL CHECK (length(btrim(invoice_no)) BETWEEN 1 AND 60),
  invoice_date date NOT NULL,
  currency char(3) NOT NULL,
  total numeric(14,2) NOT NULL,
  file_path text NOT NULL DEFAULT '' CHECK (length(file_path) <= 300),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','cancelled')),
  idempotency_key uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX supplier_bills_no ON public.supplier_bills (supplier_party_id, lower(btrim(invoice_no))) WHERE status = 'active';

CREATE TABLE public.supplier_bill_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  invoice_id uuid NOT NULL REFERENCES public.supplier_bills(id),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  line_kind text NOT NULL CHECK (line_kind IN ('stay','transfer','extra')),
  line_id uuid NOT NULL,
  expected numeric(14,2),
  billed numeric(14,2) NOT NULL CHECK (billed >= 0),
  status text NOT NULL CHECK (status IN ('match','pending','accepted','disputed')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_bill_lines_line ON public.supplier_bill_lines(line_id);
CREATE INDEX supplier_bill_lines_invoice ON public.supplier_bill_lines(invoice_id);

ALTER TABLE public.supplier_bills ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_bill_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY supplier_bills_read ON public.supplier_bills FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY supplier_bill_lines_read ON public.supplier_bill_lines FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.supplier_bills, public.supplier_bill_lines FROM anon, authenticated;

-- a supplier's booking lines that have no invoice yet (newest service first)
CREATE FUNCTION ops_private.si_open_lines(_supplier uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  PERFORM ops_private.fc_require('finance.view', 'ليس لديك صلاحية على فواتير الموردين');
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.start_date DESC NULLS LAST, z.ref) FROM (
      SELECT t.line_id, t.line_kind, t.reservation_id, r.ref, t.currency::text AS currency, t.status AS line_status,
             t.cost_total AS expected, t.supplier_party_id AS supplier_id, sp.name AS supplier_name,
             coalesce(s.check_in, tr.service_date, e.service_date) AS start_date,
             coalesce(s.check_out, tr.service_date, e.service_date) AS end_date,
             CASE t.line_kind WHEN 'stay' THEN coalesce(acc.name, 'فندق') || ' · ' || s.nights || ' ليلة'
                  WHEN 'transfer' THEN 'نقل ' || tr.route_from || ' ← ' || tr.route_to
                  ELSE e.description END AS title,
             cp.name AS customer_name, r.lead_guest,
             fin_private.sup_paid(t.reservation_id, t.supplier_party_id, t.currency::text) AS paid,
             coalesce(s.check_out, tr.service_date, e.service_date) < today AS done
      FROM public.reservation_line_totals t
      JOIN public.reservations r ON r.id = t.reservation_id
      JOIN public.parties sp ON sp.id = t.supplier_party_id
      LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
      LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
      LEFT JOIN public.accommodations acc ON acc.id = s.accommodation_id
      LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
      LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
      WHERE (_supplier IS NULL OR t.supplier_party_id = _supplier)
        AND r.status <> 'draft'
        AND NOT (t.status = 'cancelled' AND coalesce(t.cost_total, 0) = 0)
        AND NOT EXISTS (SELECT 1 FROM public.supplier_bill_lines il JOIN public.supplier_bills i ON i.id = il.invoice_id
                        WHERE il.line_id = t.line_id AND i.status = 'active')
        AND (_supplier IS NOT NULL OR coalesce(s.check_out, tr.service_date, e.service_date) < today)
      LIMIT 500
    ) z), '[]'::jsonb);
END $$;

CREATE FUNCTION ops_private.si_create(_key uuid, _supplier uuid, _invoice_no text, _date date, _currency text,
                                      _file_path text, _notes text, _lines jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE inv public.supplier_bills; l jsonb; t record; billed numeric; n int := 0; diff int := 0; tot numeric := 0;
        path text := btrim(coalesce(_file_path, ''));
BEGIN
  PERFORM ops_private.fc_require('supplier_invoices.manage', 'تسجيل فواتير الموردين للحسابات');
  SELECT * INTO inv FROM public.supplier_bills WHERE idempotency_key = _key;
  IF inv.id IS NOT NULL THEN RETURN jsonb_build_object('id', inv.id, 'ref', inv.ref, 'duplicate', true); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _supplier AND is_supplier) THEN
    RAISE EXCEPTION 'اختار المورد' USING ERRCODE = '22023';
  END IF;
  IF btrim(coalesce(_invoice_no, '')) = '' THEN RAISE EXCEPTION 'اكتب رقم فاتورة المورد' USING ERRCODE = '22023'; END IF;
  PERFORM fin_private.check_date(_date);
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'اختار الحجوزات اللي الفاتورة عليها' USING ERRCODE = '22023';
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> 'supplier-invoices' THEN RAISE EXCEPTION 'مسار الملف غير صالح' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.supplier_bills WHERE supplier_party_id = _supplier AND status = 'active'
             AND lower(btrim(invoice_no)) = lower(btrim(_invoice_no))) THEN
    RAISE EXCEPTION 'الفاتورة رقم % من المورد ده متسجلة قبل كده', btrim(_invoice_no) USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.supplier_bills(ref, supplier_party_id, invoice_no, invoice_date, currency, total, file_path, notes,
                                       idempotency_key, created_by)
  VALUES (fin_private.next_ref('SI'), _supplier, btrim(_invoice_no), _date, _currency, 0, path,
          left(btrim(coalesce(_notes, '')), 1000), _key, auth.uid())
  RETURNING * INTO inv;
  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    SELECT tt.*, r.status AS rstatus INTO t FROM public.reservation_line_totals tt JOIN public.reservations r ON r.id = tt.reservation_id
    WHERE tt.line_id = nullif(l->>'line_id', '')::uuid;
    IF t.line_id IS NULL THEN RAISE EXCEPTION 'بند حجز غير موجود' USING ERRCODE = '23503'; END IF;
    IF t.supplier_party_id IS DISTINCT FROM _supplier THEN RAISE EXCEPTION 'فيه حجز مش على المورد ده' USING ERRCODE = '23514'; END IF;
    IF t.currency::text <> _currency THEN RAISE EXCEPTION 'عملة الحجز (%) غير عملة الفاتورة (%)', t.currency, _currency USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.supplier_bill_lines il JOIN public.supplier_bills i ON i.id = il.invoice_id
               WHERE il.line_id = t.line_id AND i.status = 'active' AND i.id <> inv.id) THEN
      RAISE EXCEPTION 'فيه حجز عليه فاتورة قبل كده' USING ERRCODE = '23505';
    END IF;
    billed := round((l->>'billed')::numeric, 2);
    IF billed IS NULL OR billed < 0 THEN RAISE EXCEPTION 'اكتب مبلغ الفاتورة لكل حجز' USING ERRCODE = '22023'; END IF;
    INSERT INTO public.supplier_bill_lines(invoice_id, reservation_id, line_kind, line_id, expected, billed, status)
    VALUES (inv.id, t.reservation_id, t.line_kind, t.line_id, t.cost_total, billed,
            CASE WHEN t.cost_total IS NOT NULL AND abs(t.cost_total - billed) < 0.01 THEN 'match' ELSE 'pending' END);
    n := n + 1; tot := tot + billed;
    IF t.cost_total IS NULL OR abs(t.cost_total - billed) >= 0.01 THEN diff := diff + 1; END IF;
  END LOOP;
  UPDATE public.supplier_bills SET total = tot WHERE id = inv.id;
  RETURN jsonb_build_object('id', inv.id, 'ref', inv.ref, 'duplicate', false, 'lines', n, 'differences', diff, 'total', tot);
END $$;

-- accept: the booking's cost becomes what the supplier billed. dispute: kept open with the reason.
CREATE FUNCTION ops_private.si_decide(_line uuid, _action text, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE il public.supplier_bill_lines; inv public.supplier_bills; t record; diff numeric; q numeric; cur_cost numeric;
BEGIN
  PERFORM ops_private.fc_require('supplier_invoices.manage', 'فواتير الموردين للحسابات');
  SELECT * INTO il FROM public.supplier_bill_lines WHERE id = _line FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'السطر غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO inv FROM public.supplier_bills WHERE id = il.invoice_id;
  IF inv.status <> 'active' THEN RAISE EXCEPTION 'الفاتورة ملغية' USING ERRCODE = '23514'; END IF;
  IF il.status NOT IN ('pending', 'disputed') THEN RAISE EXCEPTION 'السطر ده متقفل' USING ERRCODE = '23514'; END IF;
  IF length(btrim(coalesce(_note, ''))) = 0 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  IF _action = 'dispute' THEN
    UPDATE public.supplier_bill_lines SET status = 'disputed', decided_by = auth.uid(), decided_at = now(),
      decision_note = left(btrim(_note), 500) WHERE id = il.id;
    PERFORM ops_private.res_event(il.reservation_id, 'supplier_invoice_disputed', il.line_kind, il.line_id, btrim(_note),
      jsonb_build_object('invoice', inv.ref, 'invoice_no', inv.invoice_no, 'billed', il.billed, 'expected', il.expected));
    RETURN jsonb_build_object('status', 'disputed');
  END IF;
  IF _action <> 'accept' THEN RAISE EXCEPTION 'إجراء غير معروف' USING ERRCODE = '22023'; END IF;

  PERFORM ops_private.res_lock(il.reservation_id);
  SELECT * INTO t FROM public.reservation_line_totals WHERE line_id = il.line_id;
  cur_cost := t.cost_total;
  diff := il.billed - coalesce(cur_cost, 0);
  IF diff > 0.005 AND NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الفاتورة أعلى من التكلفة المتسجلة بـ % % — قبول الزيادة للمدير العام', round(diff, 2), inv.currency USING ERRCODE = '42501';
  END IF;
  IF abs(diff) >= 0.005 THEN
    IF t.status = 'cancelled' THEN
      IF il.line_kind = 'stay' THEN
        UPDATE public.reservation_stay_costs SET cancel_fee_cost = il.billed, cost_note = btrim(_note) WHERE stay_id = il.line_id;
        IF NOT FOUND THEN RAISE EXCEPTION 'سجّل تكلفة الحجز الأول من ملف الحجز' USING ERRCODE = '23514'; END IF;
      ELSIF il.line_kind = 'transfer' THEN
        INSERT INTO public.reservation_transfer_costs(transfer_id, cost_source, cost_per_seat, cancel_fee_cost, cost_note)
        VALUES (il.line_id, 'manual', 0, il.billed, btrim(_note))
        ON CONFLICT (transfer_id) DO UPDATE SET cancel_fee_cost = il.billed, cost_note = btrim(_note);
      ELSE
        INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cancel_fee_cost, cost_note)
        VALUES (il.line_id, 0, il.billed, btrim(_note))
        ON CONFLICT (extra_id) DO UPDATE SET cancel_fee_cost = il.billed, cost_note = btrim(_note);
      END IF;
    ELSIF il.line_kind = 'stay' THEN
      UPDATE public.reservation_stay_costs SET cost_adjustment = cost_adjustment + diff, cost_source = 'manual',
        cost_note = btrim(_note) WHERE stay_id = il.line_id;
      IF NOT FOUND THEN RAISE EXCEPTION 'سجّل تكلفة الحجز الأول من ملف الحجز' USING ERRCODE = '23514'; END IF;
    ELSIF il.line_kind = 'transfer' THEN
      INSERT INTO public.reservation_transfer_costs(transfer_id, cost_source, cost_per_seat, cost_adjustment, cost_note)
      VALUES (il.line_id, 'manual', 0, il.billed, btrim(_note))
      ON CONFLICT (transfer_id) DO UPDATE SET cost_adjustment = reservation_transfer_costs.cost_adjustment + diff,
        cost_source = 'manual', cost_note = btrim(_note);
    ELSE
      SELECT qty INTO q FROM public.reservation_extras WHERE id = il.line_id;
      INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cost_note)
      VALUES (il.line_id, round(il.billed / greatest(q, 1), 4), btrim(_note))
      ON CONFLICT (extra_id) DO UPDATE SET cost_unit = round(il.billed / greatest(q, 1), 4), cost_note = btrim(_note);
    END IF;
    PERFORM ops_private.res_event(il.reservation_id, 'cost_recorded', il.line_kind, il.line_id,
      'فاتورة المورد ' || inv.invoice_no || ' — ' || btrim(_note),
      jsonb_build_object('invoice', inv.ref, 'before', cur_cost, 'after', il.billed));
  END IF;
  UPDATE public.supplier_bill_lines SET status = 'accepted', decided_by = auth.uid(), decided_at = now(),
    decision_note = left(btrim(_note), 500) WHERE id = il.id;
  RETURN jsonb_build_object('status', 'accepted', 'difference', round(diff, 2));
END $$;

CREATE FUNCTION ops_private.si_cancel(_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM ops_private.fc_require('supplier_invoices.manage', 'فواتير الموردين للحسابات');
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '22023'; END IF;
  UPDATE public.supplier_bills SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(),
    cancel_reason = left(btrim(_reason), 500)
  WHERE id = _id AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'الفاتورة غير موجودة أو ملغية' USING ERRCODE = '23514'; END IF;
END $$;

CREATE FUNCTION ops_private.si_list(_q text, _status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q text := nullif(btrim(coalesce(_q, '')), '');
BEGIN
  PERFORM ops_private.fc_require('finance.view', 'ليس لديك صلاحية على فواتير الموردين');
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.invoice_date DESC, z.ref DESC) FROM (
      SELECT i.id, i.ref, i.supplier_party_id, sp.name AS supplier_name, i.invoice_no, i.invoice_date, i.currency, i.total,
             i.file_path, i.notes, i.status, i.created_at, pr.full_name AS created_by_name, i.cancel_reason,
             (SELECT coalesce(sum(il.expected), 0) FROM public.supplier_bill_lines il WHERE il.invoice_id = i.id) AS expected,
             (SELECT count(*) FROM public.supplier_bill_lines il WHERE il.invoice_id = i.id AND il.status = 'pending')::int AS pending,
             (SELECT count(*) FROM public.supplier_bill_lines il WHERE il.invoice_id = i.id AND il.status = 'disputed')::int AS disputed,
             (SELECT jsonb_agg(jsonb_build_object('id', il.id, 'reservation_id', il.reservation_id, 'ref', r.ref,
                        'line_kind', il.line_kind, 'line_id', il.line_id, 'expected', il.expected, 'billed', il.billed,
                        'current_cost', t.cost_total, 'status', il.status, 'decision_note', il.decision_note,
                        'decided_by_name', dp.full_name, 'customer_name', cp.name,
                        'title', CASE il.line_kind WHEN 'stay' THEN coalesce(acc.name, 'فندق') WHEN 'transfer' THEN 'نقل'
                                 ELSE e.description END,
                        'start_date', coalesce(s.check_in, tr.service_date, e.service_date)) ORDER BY r.ref)
                FROM public.supplier_bill_lines il
                JOIN public.reservations r ON r.id = il.reservation_id
                LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
                LEFT JOIN public.reservation_line_totals t ON t.line_id = il.line_id
                LEFT JOIN public.reservation_stays s ON il.line_kind = 'stay' AND s.id = il.line_id
                LEFT JOIN public.accommodations acc ON acc.id = s.accommodation_id
                LEFT JOIN public.reservation_transfers tr ON il.line_kind = 'transfer' AND tr.id = il.line_id
                LEFT JOIN public.reservation_extras e ON il.line_kind = 'extra' AND e.id = il.line_id
                LEFT JOIN public.profiles dp ON dp.id = il.decided_by
                WHERE il.invoice_id = i.id) AS lines
      FROM public.supplier_bills i
      JOIN public.parties sp ON sp.id = i.supplier_party_id
      LEFT JOIN public.profiles pr ON pr.id = i.created_by
      WHERE (coalesce(_status, '') = '' OR (_status = 'open' AND i.status = 'active' AND EXISTS (
               SELECT 1 FROM public.supplier_bill_lines il WHERE il.invoice_id = i.id AND il.status IN ('pending','disputed')))
             OR (_status = 'cancelled' AND i.status = 'cancelled') OR (_status = 'active' AND i.status = 'active'))
        AND (q IS NULL OR i.ref ILIKE '%' || q || '%' OR i.invoice_no ILIKE '%' || q || '%' OR sp.name ILIKE '%' || q || '%'
             OR EXISTS (SELECT 1 FROM public.supplier_bill_lines il JOIN public.reservations r ON r.id = il.reservation_id
                        WHERE il.invoice_id = i.id AND r.ref ILIKE '%' || q || '%'))
      ORDER BY i.invoice_date DESC, i.ref DESC
      LIMIT 300
    ) z), '[]'::jsonb);
END $$;

-- ───────────────────────── bank reconciliation ─────────────────────────
CREATE TABLE public.bank_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  file_name text NOT NULL DEFAULT '' CHECK (length(file_name) <= 200),
  rows integer NOT NULL DEFAULT 0,
  added integer NOT NULL DEFAULT 0,
  matched integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE TABLE public.bank_statement_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  import_id uuid NOT NULL REFERENCES public.bank_imports(id),
  row_key text NOT NULL,
  line_date date NOT NULL,
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  reference text NOT NULL DEFAULT '' CHECK (length(reference) <= 120),
  amount numeric(14,2) NOT NULL CHECK (amount <> 0),
  balance numeric(14,2),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','matched','ignored')),
  movement_id uuid UNIQUE REFERENCES public.fin_cash_movements(id),
  match_kind text NOT NULL DEFAULT '' CHECK (match_kind IN ('','auto','manual','created')),
  matched_by uuid,
  matched_at timestamptz,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (cash_account_id, row_key),
  CHECK ((status = 'matched') = (movement_id IS NOT NULL))
);
CREATE INDEX bank_statement_lines_open ON public.bank_statement_lines(cash_account_id, status, line_date);
ALTER TABLE public.bank_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.bank_statement_lines ENABLE ROW LEVEL SECURITY;
CREATE POLICY bank_imports_read ON public.bank_imports FOR SELECT TO authenticated USING (public.access_can('bank.reconcile'));
CREATE POLICY bank_statement_lines_read ON public.bank_statement_lines FOR SELECT TO authenticated USING (public.access_can('bank.reconcile'));
REVOKE INSERT, UPDATE, DELETE ON public.bank_imports, public.bank_statement_lines FROM anon, authenticated;

CREATE FUNCTION ops_private.bank_auto_match(_account uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.bank_statement_lines; cand uuid; nref int; ncand int; n int := 0;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  FOR l IN SELECT * FROM public.bank_statement_lines WHERE cash_account_id = _account AND status = 'open'
           ORDER BY line_date, created_at FOR UPDATE LOOP
    WITH c AS (
      SELECT m.id, abs(m.movement_date - l.line_date) AS gap,
             (length(d.transfer_ref) >= 4 AND (strpos(lower(l.description), lower(d.transfer_ref)) > 0
                                               OR strpos(lower(l.reference), lower(d.transfer_ref)) > 0)) AS by_ref
      FROM public.fin_cash_movements m JOIN public.fin_documents d ON d.id = m.document_id
      WHERE m.cash_account_id = _account AND m.direction * m.amount = l.amount
        AND m.movement_date BETWEEN l.line_date - 4 AND l.line_date + 4
        AND d.status = 'posted' AND d.kind <> 'reversal'
        AND NOT EXISTS (SELECT 1 FROM public.bank_statement_lines x WHERE x.movement_id = m.id)
    )
    SELECT (SELECT count(*) FROM c WHERE by_ref), (SELECT count(*) FROM c),
           coalesce((SELECT id FROM c WHERE by_ref LIMIT 1), (SELECT id FROM c ORDER BY gap LIMIT 1))
      INTO nref, ncand, cand;
    IF nref = 1 OR (nref = 0 AND ncand = 1) THEN
      UPDATE public.bank_statement_lines SET status = 'matched', movement_id = cand, match_kind = 'auto',
        matched_at = now(), matched_by = auth.uid() WHERE id = l.id;
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- rows: [{date, description, reference, amount (+in / −out), balance?}]
CREATE FUNCTION ops_private.bank_import(_account uuid, _file text, _rows jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.cash_accounts; imp uuid; v_added int; v_matched int; total int;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account;
  IF NOT FOUND OR a.kind = 'cashbox' THEN RAISE EXCEPTION 'اختار حساب بنك' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) = 0 THEN
    RAISE EXCEPTION 'الملف مفيهوش حركات' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_rows) > 5000 THEN RAISE EXCEPTION 'الملف كبير — قسّمه (5000 سطر بالكتير)' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_rows) r
             WHERE (r->>'date') !~ '^\d{4}-\d{2}-\d{2}$' OR coalesce((r->>'amount')::numeric, 0) = 0) THEN
    RAISE EXCEPTION 'فيه سطور من غير تاريخ أو مبلغ — راجع الأعمدة' USING ERRCODE = '22023';
  END IF;
  total := jsonb_array_length(_rows);
  INSERT INTO public.bank_imports(cash_account_id, file_name, rows, created_by)
  VALUES (a.id, left(coalesce(_file, ''), 200), total, auth.uid()) RETURNING id INTO imp;
  WITH r AS (
    SELECT (x->>'date')::date AS d, left(btrim(coalesce(x->>'description', '')), 500) AS descr,
           left(btrim(coalesce(x->>'reference', '')), 120) AS ref, round((x->>'amount')::numeric, 2) AS amt,
           round(nullif(x->>'balance', '')::numeric, 2) AS bal, ord
    FROM jsonb_array_elements(_rows) WITH ORDINALITY AS t(x, ord)
  ), k AS (
    SELECT r.*, md5(r.d::text || '|' || r.amt::text || '|' || r.descr || '|' || r.ref) || '#' ||
                row_number() OVER (PARTITION BY r.d, r.amt, r.descr, r.ref ORDER BY r.ord) AS key
    FROM r
  ), ins AS (
    INSERT INTO public.bank_statement_lines(cash_account_id, import_id, row_key, line_date, description, reference, amount, balance)
    SELECT a.id, imp, k.key, k.d, k.descr, k.ref, k.amt, k.bal FROM k
    ON CONFLICT (cash_account_id, row_key) DO NOTHING
    RETURNING 1
  )
  SELECT count(*) INTO v_added FROM ins;
  v_matched := ops_private.bank_auto_match(a.id);
  UPDATE public.bank_imports SET added = v_added, matched = v_matched WHERE id = imp;
  RETURN jsonb_build_object('import_id', imp, 'rows', total, 'added', v_added, 'skipped', total - v_added, 'matched', v_matched);
END $$;

CREATE FUNCTION ops_private.bank_reconciliation(_account uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.cash_accounts; first_date date; last_line public.bank_statement_lines;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحساب غير موجود'; END IF;
  SELECT min(line_date) INTO first_date FROM public.bank_statement_lines WHERE cash_account_id = a.id;
  SELECT * INTO last_line FROM public.bank_statement_lines WHERE cash_account_id = a.id AND balance IS NOT NULL
   ORDER BY line_date DESC, created_at DESC, row_key DESC LIMIT 1;
  RETURN jsonb_build_object(
    'account', jsonb_build_object('id', a.id, 'name', a.name, 'currency', a.currency, 'bank_name', a.bank_name),
    'first_date', first_date,
    'book_balance', fin_private.account_balance(a.id),
    'statement_balance', last_line.balance,
    'statement_date', last_line.line_date,
    'lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', l.id, 'line_date', l.line_date, 'description', l.description,
               'reference', l.reference, 'amount', l.amount, 'balance', l.balance, 'status', l.status,
               'match_kind', l.match_kind, 'note', l.note, 'movement_id', l.movement_id,
               'document_ref', d.ref, 'document_kind', d.kind, 'document_id', d.id, 'counterparty', d.counterparty_name,
               'movement_date', m.movement_date) ORDER BY l.line_date DESC, l.row_key)
      FROM public.bank_statement_lines l
      LEFT JOIN public.fin_cash_movements m ON m.id = l.movement_id
      LEFT JOIN public.fin_documents d ON d.id = m.document_id
      WHERE l.cash_account_id = a.id AND (l.status = 'open' OR l.line_date >= (now() AT TIME ZONE 'Africa/Cairo')::date - 120)), '[]'::jsonb),
    -- in the system but not (yet) on any imported statement line
    'book_only', coalesce((
      SELECT jsonb_agg(jsonb_build_object('movement_id', m.id, 'movement_date', m.movement_date, 'amount', m.direction * m.amount,
               'document_ref', d.ref, 'document_kind', d.kind, 'document_id', d.id, 'counterparty', d.counterparty_name,
               'transfer_ref', d.transfer_ref, 'notes', d.notes) ORDER BY m.movement_date DESC)
      FROM public.fin_cash_movements m JOIN public.fin_documents d ON d.id = m.document_id
      WHERE m.cash_account_id = a.id AND first_date IS NOT NULL AND m.movement_date >= first_date
        AND d.status = 'posted' AND d.kind <> 'reversal'
        AND NOT EXISTS (SELECT 1 FROM public.bank_statement_lines x WHERE x.movement_id = m.id)), '[]'::jsonb));
END $$;

CREATE FUNCTION ops_private.bank_candidates(_line uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.bank_statement_lines;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  SELECT * INTO l FROM public.bank_statement_lines WHERE id = _line;
  IF NOT FOUND THEN RAISE EXCEPTION 'السطر غير موجود'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(z ORDER BY (z->>'exact')::boolean DESC, (z->>'gap')::int) FROM (
      SELECT jsonb_build_object('movement_id', m.id, 'movement_date', m.movement_date, 'amount', m.direction * m.amount,
               'document_ref', d.ref, 'document_kind', d.kind, 'counterparty', d.counterparty_name, 'transfer_ref', d.transfer_ref,
               'notes', d.notes, 'exact', (m.direction * m.amount = l.amount), 'gap', abs(m.movement_date - l.line_date)) AS z
      FROM public.fin_cash_movements m JOIN public.fin_documents d ON d.id = m.document_id
      WHERE m.cash_account_id = l.cash_account_id AND sign(m.direction) = sign(l.amount)
        AND m.movement_date BETWEEN l.line_date - 30 AND l.line_date + 30
        AND d.status = 'posted' AND d.kind <> 'reversal'
        AND NOT EXISTS (SELECT 1 FROM public.bank_statement_lines x WHERE x.movement_id = m.id)
      ORDER BY (m.direction * m.amount = l.amount) DESC, abs(m.movement_date - l.line_date)
      LIMIT 30) s), '[]'::jsonb);
END $$;

CREATE FUNCTION ops_private.bank_set(_line uuid, _action text, _movement uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.bank_statement_lines; m public.fin_cash_movements;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  SELECT * INTO l FROM public.bank_statement_lines WHERE id = _line FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'السطر غير موجود'; END IF;
  IF _action = 'match' THEN
    IF l.status <> 'open' THEN RAISE EXCEPTION 'السطر متطابق أو متجاهل — رجّعه الأول' USING ERRCODE = '23514'; END IF;
    SELECT * INTO m FROM public.fin_cash_movements WHERE id = _movement;
    IF NOT FOUND OR m.cash_account_id <> l.cash_account_id THEN RAISE EXCEPTION 'الحركة مش على الحساب ده' USING ERRCODE = '23514'; END IF;
    IF sign(m.direction) <> sign(l.amount) THEN RAISE EXCEPTION 'اتجاه الحركة عكس سطر البنك' USING ERRCODE = '23514'; END IF;
    IF EXISTS (SELECT 1 FROM public.bank_statement_lines x WHERE x.movement_id = m.id) THEN
      RAISE EXCEPTION 'الحركة دي متطابقة مع سطر تاني' USING ERRCODE = '23505';
    END IF;
    IF m.direction * m.amount <> l.amount AND length(btrim(coalesce(_note, ''))) = 0 THEN
      RAISE EXCEPTION 'المبلغ مختلف (% في البنك، % في السيستم) — اكتب السبب', l.amount, m.direction * m.amount USING ERRCODE = '22023';
    END IF;
    UPDATE public.bank_statement_lines SET status = 'matched', movement_id = m.id, match_kind = 'manual',
      matched_by = auth.uid(), matched_at = now(), note = left(btrim(coalesce(_note, '')), 300) WHERE id = l.id;
  ELSIF _action = 'ignore' THEN
    IF l.status <> 'open' THEN RAISE EXCEPTION 'السطر مش مفتوح' USING ERRCODE = '23514'; END IF;
    IF length(btrim(coalesce(_note, ''))) = 0 THEN RAISE EXCEPTION 'اكتب ليه السطر ده مش محتاج حركة' USING ERRCODE = '22023'; END IF;
    UPDATE public.bank_statement_lines SET status = 'ignored', match_kind = '', matched_by = auth.uid(), matched_at = now(),
      note = left(btrim(_note), 300) WHERE id = l.id;
  ELSIF _action = 'reopen' THEN
    UPDATE public.bank_statement_lines SET status = 'open', movement_id = NULL, match_kind = '', matched_by = NULL,
      matched_at = NULL, note = '' WHERE id = l.id;
  ELSE
    RAISE EXCEPTION 'إجراء غير معروف' USING ERRCODE = '22023';
  END IF;
END $$;

-- a bank charge / outgoing line with nothing in the system: record it as an expense and match it
CREATE FUNCTION ops_private.bank_record_expense(_line uuid, _expense uuid, _cost_center uuid, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.bank_statement_lines; r jsonb; mid uuid;
BEGIN
  PERFORM ops_private.fc_require('bank.reconcile', 'تسوية البنك للحسابات');
  SELECT * INTO l FROM public.bank_statement_lines WHERE id = _line FOR UPDATE;
  IF NOT FOUND OR l.status <> 'open' THEN RAISE EXCEPTION 'السطر مش مفتوح' USING ERRCODE = '23514'; END IF;
  IF l.amount > 0 THEN RAISE EXCEPTION 'ده فلوس داخلة — سجّلها بسند قبض من «سندات القبض والصرف» وبعدين طابقها' USING ERRCODE = '23514'; END IF;
  r := ops_private.expense_record(gen_random_uuid(), l.cash_account_id, coalesce(_expense, ops_private.ledger_key('bank_fees')),
        _cost_center, -l.amount, l.line_date, '', coalesce(nullif(btrim(_note), ''), l.description), '', NULL);
  SELECT m.id INTO mid FROM public.fin_cash_movements m WHERE m.document_id = (r->>'id')::uuid;
  UPDATE public.bank_statement_lines SET status = 'matched', movement_id = mid, match_kind = 'created',
    matched_by = auth.uid(), matched_at = now(), note = left(coalesce(btrim(_note), ''), 300) WHERE id = l.id;
  RETURN r;
END $$;

UPDATE public.ledger_accounts SET system_key = 'bank_fees' WHERE code = '6700' AND system_key IS NULL;

-- ───────────────────────── files: expense receipts and supplier invoices ─────────────────────────
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('finance-files', 'finance-files', false, 10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY finance_files_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'finance-files' AND (
    (split_part(name, '/', 1) = 'expenses' AND public.access_can('expenses.manage')) OR
    (split_part(name, '/', 1) = 'supplier-invoices' AND public.access_can('supplier_invoices.manage'))));
CREATE POLICY finance_files_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'finance-files' AND public.access_can('finance.view'));

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.expense_record(_key uuid, _cash uuid, _expense uuid, _cost_center uuid, _amount numeric, _date date,
                                      _payee text DEFAULT '', _notes text DEFAULT '', _receipt_path text DEFAULT '', _recurring uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.expense_record(_key, _cash, _expense, _cost_center, _amount, _date, _payee, _notes, _receipt_path, _recurring) $$;
CREATE FUNCTION public.cost_center_save(p jsonb) RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.cost_center_save(p) $$;
CREATE FUNCTION public.recurring_expense_save(p jsonb) RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.recurring_expense_save(p) $$;
CREATE FUNCTION public.expenses_overview(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.expenses_overview(_from, _to) $$;
CREATE FUNCTION public.expense_report(_from date, _to date, _currency text DEFAULT 'EGP')
RETURNS TABLE(account_id uuid, cost_center_id uuid, month date, amount numeric)
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT * FROM ops_private.expense_report(_from, _to, _currency) $$;

CREATE FUNCTION public.supplier_bill_open_lines(_supplier uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.si_open_lines(_supplier) $$;
CREATE FUNCTION public.supplier_bill_create(_key uuid, _supplier uuid, _invoice_no text, _date date, _currency text,
                                               _file_path text, _notes text, _lines jsonb) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.si_create(_key, _supplier, _invoice_no, _date, _currency, _file_path, _notes, _lines) $$;
CREATE FUNCTION public.supplier_bill_decide(_line uuid, _action text, _note text) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.si_decide(_line, _action, _note) $$;
CREATE FUNCTION public.supplier_bill_cancel(_id uuid, _reason text) RETURNS void
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.si_cancel(_id, _reason) $$;
CREATE FUNCTION public.supplier_bills_list(_q text DEFAULT '', _status text DEFAULT '') RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.si_list(_q, _status) $$;

CREATE FUNCTION public.bank_import(_account uuid, _file text, _rows jsonb) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.bank_import(_account, _file, _rows) $$;
CREATE FUNCTION public.bank_reconciliation(_account uuid) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.bank_reconciliation(_account) $$;
CREATE FUNCTION public.bank_candidates(_line uuid) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.bank_candidates(_line) $$;
CREATE FUNCTION public.bank_set(_line uuid, _action text, _movement uuid DEFAULT NULL, _note text DEFAULT '') RETURNS void
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.bank_set(_line, _action, _movement, _note) $$;
CREATE FUNCTION public.bank_auto_match(_account uuid) RETURNS integer
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.bank_auto_match(_account) $$;
CREATE FUNCTION public.bank_record_expense(_line uuid, _expense uuid DEFAULT NULL, _cost_center uuid DEFAULT NULL, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.bank_record_expense(_line, _expense, _cost_center, _note) $$;

-- grants: entry points to authenticated only; helpers to nobody
REVOKE ALL ON FUNCTION ops_private.fc_require(text, text), ops_private.expense_account_ok(uuid)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.bank_auto_match(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION
  ops_private.expense_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text, uuid), ops_private.cost_center_save(jsonb),
  ops_private.recurring_expense_save(jsonb), ops_private.expenses_overview(date, date), ops_private.expense_report(date, date, text),
  ops_private.si_open_lines(uuid), ops_private.si_create(uuid, uuid, text, date, text, text, text, jsonb),
  ops_private.si_decide(uuid, text, text), ops_private.si_cancel(uuid, text), ops_private.si_list(text, text),
  ops_private.bank_import(uuid, text, jsonb), ops_private.bank_reconciliation(uuid), ops_private.bank_candidates(uuid),
  ops_private.bank_set(uuid, text, uuid, text), ops_private.bank_record_expense(uuid, uuid, uuid, text),
  public.expense_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text, uuid), public.cost_center_save(jsonb),
  public.recurring_expense_save(jsonb), public.expenses_overview(date, date), public.expense_report(date, date, text),
  public.supplier_bill_open_lines(uuid), public.supplier_bill_create(uuid, uuid, text, date, text, text, text, jsonb),
  public.supplier_bill_decide(uuid, text, text), public.supplier_bill_cancel(uuid, text), public.supplier_bills_list(text, text),
  public.bank_import(uuid, text, jsonb), public.bank_reconciliation(uuid), public.bank_candidates(uuid),
  public.bank_set(uuid, text, uuid, text), public.bank_auto_match(uuid), public.bank_record_expense(uuid, uuid, uuid, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.expense_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text, uuid), ops_private.cost_center_save(jsonb),
  ops_private.recurring_expense_save(jsonb), ops_private.expenses_overview(date, date), ops_private.expense_report(date, date, text),
  ops_private.si_open_lines(uuid), ops_private.si_create(uuid, uuid, text, date, text, text, text, jsonb),
  ops_private.si_decide(uuid, text, text), ops_private.si_cancel(uuid, text), ops_private.si_list(text, text),
  ops_private.bank_import(uuid, text, jsonb), ops_private.bank_reconciliation(uuid), ops_private.bank_candidates(uuid),
  ops_private.bank_set(uuid, text, uuid, text), ops_private.bank_record_expense(uuid, uuid, uuid, text), ops_private.bank_auto_match(uuid),
  public.expense_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text, uuid), public.cost_center_save(jsonb),
  public.recurring_expense_save(jsonb), public.expenses_overview(date, date), public.expense_report(date, date, text),
  public.supplier_bill_open_lines(uuid), public.supplier_bill_create(uuid, uuid, text, date, text, text, text, jsonb),
  public.supplier_bill_decide(uuid, text, text), public.supplier_bill_cancel(uuid, text), public.supplier_bills_list(text, text),
  public.bank_import(uuid, text, jsonb), public.bank_reconciliation(uuid), public.bank_candidates(uuid),
  public.bank_set(uuid, text, uuid, text), public.bank_auto_match(uuid), public.bank_record_expense(uuid, uuid, uuid, text)
TO authenticated;
