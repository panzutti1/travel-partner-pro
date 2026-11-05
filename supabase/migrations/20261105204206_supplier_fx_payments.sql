-- Paying suppliers (and refunding) across currencies («الدفع للموردين بعملة تانية»).
--
-- Business rules (decided by the general manager):
-- • A supplier deposit / customer withdrawal (transfer request), a supplier's refund of a cancelled booking and a
--   customer refund after check-in may use an account in another currency (e.g. a SAR hotel paid from an EGP bank).
-- • The amount that actually left (or entered) the account is typed by finance — what the bank deducted — not the
--   system rate. The document stays in the supplier/booking currency; the difference against the day's rate
--   goes to «فروق العملة» (the books already pass two-currency documents through «تحويل العملات»).
-- • A typed amount more than 15% away from the day's rate is refused as a likely typo.
-- • Optional bank charge in the same step: an expense on «مصاريف بنكية» (6700) from the same account.
-- The old RPCs stay (same-currency, no fee) and call the new ones.

-- ───────────────────────── helpers ─────────────────────────
-- account units per document unit, or NULL when the account is in the document's currency
CREATE FUNCTION ops_private.fx_paid(_cur text, _amount numeric, _acc public.cash_accounts, _paid numeric, _date date)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q numeric;
BEGIN
  IF _acc.currency = _cur THEN RETURN NULL; END IF;
  q := ops_private.fx_cross(_cur, _acc.currency, _date);
  IF q IS NULL THEN
    RAISE EXCEPTION 'مفيش سعر صرف بين % و % — سجّله من «أسعار الصرف»', _cur, _acc.currency USING ERRCODE = '23514';
  END IF;
  IF coalesce(_paid, 0) <= 0 THEN
    RAISE EXCEPTION 'اكتب المبلغ اللي اتحرك فعلًا في % بـ %', _acc.name, _acc.currency USING ERRCODE = '23514';
  END IF;
  IF abs(_paid / (_amount * q) - 1) > 0.15 THEN
    RAISE EXCEPTION 'المبلغ (% %) بعيد عن سعر النهارده — المتوقع حوالي % %', _paid, _acc.currency, round(_amount * q, 2), _acc.currency
      USING ERRCODE = '23514';
  END IF;
  RETURN round(_paid / _amount, 8);
END $$;

-- the bank's charge: an expense on «مصاريف بنكية» from the same account (same idempotency as the payment)
CREATE FUNCTION ops_private.fx_fee(_key uuid, _account uuid, _fee numeric, _date date, _ref text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb;
BEGIN
  IF coalesce(_fee, 0) <= 0 THEN RETURN NULL; END IF;
  r := ops_private.expense_record(md5(_key::text || ':fee')::uuid, _account, ops_private.ledger_key('bank_fees'), NULL,
                                  round(_fee, 2), _date, 'رسوم البنك', 'رسوم تحويل — ' || coalesce(_ref, ''), '', NULL);
  RETURN r->>'ref';
END $$;

-- ───────────────────────── new functions from the current ones ─────────────────────────
DO $$
DECLARE src text; ok text;
BEGIN
  -- transfer requests (supplier deposit, customer withdrawal, other)
  src := pg_get_functiondef('ops_private.tr_execute(uuid,uuid,uuid,uuid,text,text,date,text,text)'::regprocedure);
  ok := src;
  ok := replace(ok, 'FUNCTION ops_private.tr_execute(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text, _doc_date date, _receipt_path text, _notes text)',
                    'FUNCTION ops_private.tr_execute_fx(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text, _doc_date date, _receipt_path text, _notes text, _paid numeric, _fee numeric)');
  ok := replace(ok, '        path text := btrim(coalesce(_receipt_path, ''''));',
                    '        path text := btrim(coalesce(_receipt_path, '''')); fx numeric; acur text; fee text;');
  ok := replace(ok, '  PERFORM ops_private.tr_check_account(acc, q.currency, q.source_kind);',
                    '  SELECT currency INTO acur FROM public.cash_accounts WHERE id = acc;' || E'\n' ||
                    '  PERFORM ops_private.tr_check_account(acc, coalesce(acur, q.currency), q.source_kind);');
  ok := replace(ok, '  a := fin_private.active_account(acc, q.currency);',
                    '  a := fin_private.active_account(acc, NULL);' || E'\n' ||
                    '  fx := ops_private.fx_paid(q.currency, q.amount, a, _paid, coalesce(_doc_date, (now() AT TIME ZONE ''Africa/Cairo'')::date));');
  ok := replace(ok, '  d := fin_private.insert_doc(_key, k, ''posted'',', '  d := fin_private.insert_doc_fx(_key, k, ''posted'',');
  ok := replace(ok, '''طلب تحويل '' || q.ref || '' — '' || left(q.description, 900), ''[]'', NULL);',
                    '''طلب تحويل '' || q.ref || '' — '' || left(q.description, 900)' ||
                    ' || CASE WHEN fx IS NULL THEN '''' ELSE '' ('' || round(_paid, 2) || '' '' || a.currency || '')'' END, ''[]'', NULL, fx);');
  ok := replace(ok, '  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);',
                    '  PERFORM fin_private.move(d.id, a, (-1)::smallint, CASE WHEN fx IS NULL THEN d.amount ELSE round(_paid, 2) END, d.doc_date);' || E'\n' ||
                    '  fee := ops_private.fx_fee(_key, a.id, _fee, d.doc_date, q.ref);');
  ok := replace(ok, '  RETURN jsonb_build_object(''id'', d.id, ''ref'', d.ref, ''duplicate'', false);',
                    '  RETURN jsonb_build_object(''id'', d.id, ''ref'', d.ref, ''duplicate'', false, ''fee_ref'', fee);');
  IF ok = src OR position('tr_execute_fx' in ok) = 0 OR position('insert_doc_fx' in ok) = 0 OR position('fx_fee' in ok) = 0
     OR position('fx_paid' in ok) = 0 OR position('coalesce(acur' in ok) = 0 OR position('''fee_ref''' in ok) = 0
     OR position('NULL, fx);' in ok) = 0 OR position('round(_paid, 2) END, d.doc_date' in ok) = 0 THEN
    RAISE EXCEPTION 'tr_execute patch failed';
  END IF;
  EXECUTE ok;

  -- a supplier gives back the deposit of a cancelled booking
  src := pg_get_functiondef('ops_private.tr_refund_receive(uuid,uuid,uuid,uuid,text,date,text)'::regprocedure);
  ok := src;
  ok := replace(ok, 'FUNCTION ops_private.tr_refund_receive(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _doc_date date, _notes text)',
                    'FUNCTION ops_private.tr_refund_receive_fx(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _doc_date date, _notes text, _received numeric)');
  ok := replace(ok, 'al public.fin_allocations;', 'al public.fin_allocations; fx numeric; acur text;');
  ok := replace(ok, '  PERFORM ops_private.tr_check_account(_account, q.currency, NULL);',
                    '  SELECT currency INTO acur FROM public.cash_accounts WHERE id = _account;' || E'\n' ||
                    '  PERFORM ops_private.tr_check_account(_account, coalesce(acur, q.currency), NULL);');
  ok := replace(ok, '  a := fin_private.active_account(_account, q.currency);',
                    '  a := fin_private.active_account(_account, NULL);' || E'\n' ||
                    '  fx := ops_private.fx_paid(q.currency, q.amount, a, _received, coalesce(_doc_date, (now() AT TIME ZONE ''Africa/Cairo'')::date));');
  ok := replace(ok, '  d := fin_private.insert_doc(_key, ''supplier_refund'',', '  d := fin_private.insert_doc_fx(_key, ''supplier_refund'',');
  ok := replace(ok, '''استرداد جدية حجز ملغى — '' || q.ref, ''[]'', NULL);',
                    '''استرداد جدية حجز ملغى — '' || q.ref' ||
                    ' || CASE WHEN fx IS NULL THEN '''' ELSE '' ('' || round(_received, 2) || '' '' || a.currency || '')'' END, ''[]'', NULL, fx);');
  ok := replace(ok, '  PERFORM fin_private.move(d.id, a, (1)::smallint, d.amount, d.doc_date);',
                    '  PERFORM fin_private.move(d.id, a, (1)::smallint, CASE WHEN fx IS NULL THEN d.amount ELSE round(_received, 2) END, d.doc_date);');
  IF ok = src OR position('tr_refund_receive_fx' in ok) = 0 OR position('insert_doc_fx' in ok) = 0 OR position('fx_paid' in ok) = 0
     OR position('coalesce(acur' in ok) = 0 OR position('NULL, fx);' in ok) = 0 OR position('round(_received, 2) END, d.doc_date' in ok) = 0 THEN
    RAISE EXCEPTION 'tr_refund_receive patch failed';
  END IF;
  EXECUTE ok;

  -- refund to a customer who overpaid (after check-in)
  src := pg_get_functiondef('ops_private.hb_refund(uuid,uuid,uuid,uuid,text,text,date,text)'::regprocedure);
  ok := src;
  ok := replace(ok, 'FUNCTION ops_private.hb_refund(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text, _counterparty text, _doc_date date, _notes text)',
                    'FUNCTION ops_private.hb_refund_fx(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text, _counterparty text, _doc_date date, _notes text, _paid numeric, _fee numeric)');
  ok := replace(ok, 'remaining numeric; al public.fin_allocations;', 'remaining numeric; al public.fin_allocations; fx numeric;');
  ok := replace(ok, '  a := fin_private.active_account(_account, mon.currency);',
                    '  a := fin_private.active_account(_account, NULL);' || E'\n' ||
                    '  fx := ops_private.fx_paid(mon.currency, excess, a, _paid, coalesce(_doc_date, ops_private.hb_today()));');
  ok := replace(ok, 'd := fin_private.insert_doc(_key, ''customer_refund'', ''posted'', r.customer_party_id, NULL, a.id, NULL, _method, a.currency, excess,',
                    'd := fin_private.insert_doc_fx(_key, ''customer_refund'', ''posted'', r.customer_party_id, NULL, a.id, NULL, _method, mon.currency, excess,');
  ok := replace(ok, 'حجز فندق '' || r.ref), '''', ''[]'', NULL);' || E'\n' ||
                    '  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);',
                    'حجز فندق '' || r.ref' ||
                    ' || CASE WHEN fx IS NULL THEN '''' ELSE '' ('' || round(_paid, 2) || '' '' || a.currency || '')'' END), '''', ''[]'', NULL, fx);' || E'\n' ||
                    '  PERFORM fin_private.move(d.id, a, (-1)::smallint, CASE WHEN fx IS NULL THEN d.amount ELSE round(_paid, 2) END, d.doc_date);' || E'\n' ||
                    '  PERFORM ops_private.fx_fee(_key, a.id, _fee, d.doc_date, r.ref);');
  ok := replace(ok, '''amount'', excess, ''currency'', a.currency))', '''amount'', excess, ''currency'', mon.currency))');
  IF ok = src OR position('hb_refund_fx' in ok) = 0 OR position('insert_doc_fx' in ok) = 0 OR position('fx_paid' in ok) = 0
     OR position('NULL, fx);' in ok) = 0 OR position('fx_fee' in ok) = 0 OR position('''currency'', mon.currency))' in ok) = 0 THEN
    RAISE EXCEPTION 'hb_refund patch failed';
  END IF;
  EXECUTE ok;
END $$;

-- the old entry points keep working (same currency, no fee)
CREATE OR REPLACE FUNCTION ops_private.tr_execute(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text,
    _doc_date date, _receipt_path text, _notes text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.tr_execute_fx(_key, _id, _account, _method, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes, NULL, 0)
$$;
CREATE OR REPLACE FUNCTION ops_private.tr_refund_receive(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text,
    _doc_date date, _notes text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.tr_refund_receive_fx(_key, _id, _account, _method, _transfer_ref, _doc_date, _notes, NULL)
$$;
CREATE OR REPLACE FUNCTION ops_private.hb_refund(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text,
    _counterparty text, _doc_date date, _notes text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.hb_refund_fx(_key, _reservation, _account, _method, _transfer_ref, _counterparty, _doc_date, _notes, NULL, 0)
$$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.transfer_request_pay(_key uuid, _id uuid, _method uuid, _account uuid DEFAULT NULL, _transfer_ref text DEFAULT '',
    _receiver text DEFAULT '', _doc_date date DEFAULT NULL, _receipt_path text DEFAULT '', _notes text DEFAULT '',
    _paid numeric DEFAULT NULL, _fee numeric DEFAULT 0) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public'
  AS $$ SELECT ops_private.tr_execute_fx(_key, _id, _account, _method, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes, _paid, _fee) $$;
CREATE FUNCTION public.transfer_request_refund_in(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text DEFAULT '',
    _doc_date date DEFAULT NULL, _notes text DEFAULT '', _received numeric DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public'
  AS $$ SELECT ops_private.tr_refund_receive_fx(_key, _id, _account, _method, _transfer_ref, _doc_date, _notes, _received) $$;
CREATE FUNCTION public.hotel_booking_refund_fx(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text DEFAULT '',
    _counterparty text DEFAULT '', _doc_date date DEFAULT NULL, _notes text DEFAULT '', _paid numeric DEFAULT NULL,
    _fee numeric DEFAULT 0) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public'
  AS $$ SELECT ops_private.hb_refund_fx(_key, _reservation, _account, _method, _transfer_ref, _counterparty, _doc_date, _notes, _paid, _fee) $$;

REVOKE ALL ON FUNCTION ops_private.fx_paid(text, numeric, public.cash_accounts, numeric, date), ops_private.fx_fee(uuid, uuid, numeric, date, text)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  ops_private.tr_execute_fx(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  ops_private.tr_refund_receive_fx(uuid, uuid, uuid, uuid, text, date, text, numeric),
  ops_private.hb_refund_fx(uuid, uuid, uuid, uuid, text, text, date, text, numeric, numeric),
  public.transfer_request_pay(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  public.transfer_request_refund_in(uuid, uuid, uuid, uuid, text, date, text, numeric),
  public.hotel_booking_refund_fx(uuid, uuid, uuid, uuid, text, text, date, text, numeric, numeric)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.tr_execute_fx(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  ops_private.tr_refund_receive_fx(uuid, uuid, uuid, uuid, text, date, text, numeric),
  ops_private.hb_refund_fx(uuid, uuid, uuid, uuid, text, text, date, text, numeric, numeric),
  public.transfer_request_pay(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  public.transfer_request_refund_in(uuid, uuid, uuid, uuid, text, date, text, numeric),
  public.hotel_booking_refund_fx(uuid, uuid, uuid, uuid, text, text, date, text, numeric, numeric)
TO authenticated;
