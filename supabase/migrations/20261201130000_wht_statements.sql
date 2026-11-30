-- The 3% withholding on statements and for the accountant (owner 2026-11-30: «ولا يظهر مدفوع ولا مش مدفوع»):
--   * its own word on the running statement, both sides — «خصم 3% تحت حساب الضريبة (إشعار خصم)» instead of
--     «سند قبض» / «سند صرف». Text only, like 20261128010000_discount_word (owner: «أيوه عدّل الكلمة»): amounts,
--     balances, allocations and the books are unchanged.
--   * the customer's method reads «خصم تحت حساب الضريبة» like the supplier's (booking payments, invoices).
--   * public.cust_wht_quarter(year, quarter): what customers withheld from us in a quarter, for the accountant
--     (a tab of the «نموذج 41» page, owner's choice).

UPDATE public.payment_methods SET name_ar = 'خصم تحت حساب الضريبة' WHERE code = 'cust_wht';

DO $mig$
DECLARE def text := pg_get_functiondef('fin_private.statement_entries_base'::regproc);
        old text := 'CASE WHEN d.payment_method_id = fin_private.gm_discount_method() THEN ''خصم'' ELSE';
        new text := 'CASE WHEN d.payment_method_id = fin_private.gm_discount_method() THEN ''خصم'''
                 || ' WHEN d.payment_method_id IN (fin_private.wht_method(), fin_private.cust_wht_method())'
                 || ' THEN ''خصم 3% تحت حساب الضريبة (إشعار خصم)'' ELSE';
BEGIN
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 2 THEN
    RAISE EXCEPTION 'statement_entries_base changed — check the withholding word by hand';
  END IF;
  EXECUTE replace(def, old, new);
END $mig$;

CREATE OR REPLACE FUNCTION ops_private.cust_wht_quarter(_year int, _q int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; bal numeric;
BEGIN
  IF NOT (public.access_can('supplier_payments.create') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تقرير الخصم للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _q NOT BETWEEN 1 AND 4 OR _year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'اختر الربع' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM ops_private.wht_quarter_range(_year, _q);
  -- what the tax authority holds for us in the books (every quarter; the books are synced in the background)
  SELECT coalesce(sum(l.debit - l.credit), 0) INTO bal
  FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id WHERE a.system_key = 'wht_receivable';
  RETURN jsonb_build_object(
    'year', _year, 'quarter', _q, 'from', r.d_from, 'to', r.d_to,
    'rows', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'name') FROM (
        SELECT jsonb_build_object(
          'party_id', p.id, 'code', p.code, 'name', coalesce(nullif(btrim(p.legal_name), ''), p.name),
          'tax_id', coalesce(p.tax_id, ''), 'address', coalesce(p.address, ''),
          'rate', CASE WHEN count(DISTINCT e.rate) = 1 THEN min(e.rate) END,
          'count', count(*), 'gross', sum(e.gross), 'base', sum(e.base), 'amount', sum(e.amount),
          'first', min(e.doc_date), 'last', max(e.doc_date),
          'bookings', string_agg(DISTINCT rv.ref, '، ')
        ) AS x
        FROM public.cust_wht_entries e JOIN public.parties p ON p.id = e.party_id
        JOIN public.reservations rv ON rv.id = e.reservation_id
        WHERE e.doc_date BETWEEN r.d_from AND r.d_to
        GROUP BY p.id
      ) s), '[]'),
    'total', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries WHERE doc_date BETWEEN r.d_from AND r.d_to),
    'ledger_balance', bal);
END $$;

CREATE OR REPLACE FUNCTION public.cust_wht_quarter(_year int, _q int) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.cust_wht_quarter(_year, _q) $$;
REVOKE ALL ON FUNCTION ops_private.cust_wht_quarter(int, int), public.cust_wht_quarter(int, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cust_wht_quarter(int, int), public.cust_wht_quarter(int, int) TO authenticated;
