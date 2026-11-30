-- «نموذج 41» (owner 2026-11-30): the quarterly withholding-tax report for the accountant + recording what was paid to the
-- tax authority. Finance and the GM (`supplier_payments.create`) only. The quarter follows the day the tax was withheld
-- (the payment day — that is how the form is filed: by the end of April / July / October / January).
-- Paying it = a normal expense document from a bank account on ledger 2210 (Dr 2210 / Cr bank), so the books stay right.

CREATE TABLE IF NOT EXISTS public.wht_remittances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  year int NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  quarter int NOT NULL CHECK (quarter BETWEEN 1 AND 4),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  doc_date date NOT NULL,
  transfer_ref text NOT NULL DEFAULT '',
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
ALTER TABLE public.wht_remittances ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wht_remittances FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.wht_quarter_range(_year int, _q int, OUT d_from date, OUT d_to date, OUT due date)
LANGUAGE sql IMMUTABLE AS $$
  SELECT make_date(_year, (_q - 1) * 3 + 1, 1),
         (make_date(_year, (_q - 1) * 3 + 1, 1) + interval '3 months' - interval '1 day')::date,
         (make_date(_year, (_q - 1) * 3 + 1, 1) + interval '4 months' - interval '1 day')::date
$$;

-- the report: one row per supplier with his tax number and address, the quarter's totals, what was paid in
CREATE OR REPLACE FUNCTION ops_private.wht_form41(_year int, _q int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; due_left numeric;
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'نموذج 41 للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _q NOT BETWEEN 1 AND 4 OR _year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'اختر الربع' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM ops_private.wht_quarter_range(_year, _q);
  SELECT coalesce(sum(l.credit - l.debit), 0) INTO due_left
  FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id WHERE a.system_key = 'wht_payable';
  RETURN jsonb_build_object(
    'year', _year, 'quarter', _q, 'from', r.d_from, 'to', r.d_to, 'due', r.due,
    'rows', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'name') FROM (
        SELECT jsonb_build_object(
          'party_id', p.id, 'code', p.code, 'name', coalesce(nullif(btrim(p.legal_name), ''), p.name),
          'tax_id', coalesce(p.tax_id, ''), 'address', coalesce(p.address, ''),
          'kind', 'خدمات', 'rate', CASE WHEN count(DISTINCT we.rate) = 1 THEN min(we.rate) END,
          'count', count(*), 'gross', sum(we.gross), 'base', sum(we.base), 'amount', sum(we.amount),
          'first', min(we.doc_date), 'last', max(we.doc_date),
          'notices', (SELECT string_agg(DISTINCT n.no, '، ') FROM public.wht_notices n
                       WHERE n.id IN (SELECT w2.notice_id FROM public.wht_entries w2
                                       WHERE w2.party_id = p.id AND w2.doc_date BETWEEN r.d_from AND r.d_to))
        ) AS x
        FROM public.wht_entries we JOIN public.parties p ON p.id = we.party_id
        WHERE we.doc_date BETWEEN r.d_from AND r.d_to
        GROUP BY p.id
      ) s), '[]'),
    'total', (SELECT coalesce(sum(amount), 0) FROM public.wht_entries WHERE doc_date BETWEEN r.d_from AND r.d_to),
    'remitted', (SELECT coalesce(sum(amount), 0) FROM public.wht_remittances WHERE year = _year AND quarter = _q),
    'payments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', m.id, 'date', m.doc_date, 'amount', m.amount, 'ref', d.ref,
                  'transfer_ref', m.transfer_ref, 'account', ca.name, 'notes', m.notes,
                  'by', (SELECT full_name FROM public.profiles WHERE id = m.created_by)) ORDER BY m.doc_date)
                FROM public.wht_remittances m JOIN public.fin_documents d ON d.id = m.document_id
                LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                WHERE m.year = _year AND m.quarter = _q), '[]'),
    -- what is still owed on 2210 in the books (every quarter; the books are synced in the background)
    'ledger_balance', due_left);
END $$;

-- paying the tax authority for a quarter: an expense from a bank account on 2210
CREATE OR REPLACE FUNCTION ops_private.wht_remit(_key uuid, _year int, _q int, _account uuid, _method uuid, _amount numeric,
                                                 _date date, _transfer_ref text, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ex public.wht_remittances; a public.cash_accounts; m public.payment_methods; d public.fin_documents;
        amt numeric := round(coalesce(_amount, 0), 2); tref text := btrim(coalesce(_transfer_ref, '')); r record;
        withheld numeric; paid numeric;
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'توريد الضرائب للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.wht_remittances WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN
    RETURN jsonb_build_object('id', ex.id, 'ref', (SELECT ref FROM public.fin_documents WHERE id = ex.document_id), 'duplicate', true);
  END IF;
  IF _q NOT BETWEEN 1 AND 4 OR _year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'اختر الربع' USING ERRCODE = '22023'; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM ops_private.wht_quarter_range(_year, _q);
  PERFORM pg_advisory_xact_lock(hashtext('wht_remit:' || _year || ':' || _q));
  SELECT coalesce(sum(amount), 0) INTO withheld FROM public.wht_entries WHERE doc_date BETWEEN r.d_from AND r.d_to;
  SELECT coalesce(sum(amount), 0) INTO paid FROM public.wht_remittances WHERE year = _year AND quarter = _q;
  IF paid + amt > withheld + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على الربع ده (% جنيه)', greatest(withheld - paid, 0) USING ERRCODE = '23514';
  END IF;
  a := ops_private.tr_check_account(_account, 'EGP', 'bank');
  m := fin_private.check_method(_method, tref, false);
  IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل' USING ERRCODE = '23514'; END IF;
  IF tref = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل أو رقم الإيصال' USING ERRCODE = '23514'; END IF;
  a := fin_private.lock_account(a.id);
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, payment_method_id, currency, amount, doc_date, transfer_ref,
                                   counterparty_name, notes, reason, planned_allocations, idempotency_key, posted_at, posted_by,
                                   expense_account_id, receipt_path)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', a.id, m.id, 'EGP', amt, fin_private.check_date(coalesce(_date, ops_private.hb_today())),
          tref, 'مصلحة الضرائب', left(btrim(coalesce(_notes, '')), 2000),
          'توريد الخصم تحت حساب الضريبة (نموذج 41) — الربع ' || _q || ' / ' || _year, '[]', _key, now(), auth.uid(),
          ops_private.ledger_key('wht_payable'), '')
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, a, (-1)::smallint, amt, d.doc_date);
  INSERT INTO public.wht_remittances(idempotency_key, year, quarter, amount, document_id, doc_date, transfer_ref, notes, created_by)
  VALUES (_key, _year, _q, amt, d.id, d.doc_date, tref, left(btrim(coalesce(_notes, '')), 2000), auth.uid())
  RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'wht_remit', 'wht_remittances', ex.id,
          jsonb_build_object('year', _year, 'quarter', _q, 'amount', amt, 'document', d.ref, 'account', a.name));
  RETURN jsonb_build_object('id', ex.id, 'ref', d.ref, 'duplicate', false);
END $$;

CREATE OR REPLACE FUNCTION public.wht_form41(_year int, _quarter int) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_form41(_year, _quarter) $$;
CREATE OR REPLACE FUNCTION public.wht_remit(_key uuid, _year int, _quarter int, _account uuid, _method uuid, _amount numeric,
                                            _date date, _transfer_ref text, _notes text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.wht_remit(_key, _year, _quarter, _account, _method, _amount, _date, _transfer_ref, _notes) $$;

REVOKE ALL ON FUNCTION ops_private.wht_quarter_range(int, int), ops_private.wht_form41(int, int),
  ops_private.wht_remit(uuid, int, int, uuid, uuid, numeric, date, text, text),
  public.wht_form41(int, int), public.wht_remit(uuid, int, int, uuid, uuid, numeric, date, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.wht_quarter_range(int, int) FROM authenticated;
GRANT EXECUTE ON FUNCTION ops_private.wht_form41(int, int), ops_private.wht_remit(uuid, int, int, uuid, uuid, numeric, date, text, text),
  public.wht_form41(int, int), public.wht_remit(uuid, int, int, uuid, uuid, numeric, date, text, text) TO authenticated;
