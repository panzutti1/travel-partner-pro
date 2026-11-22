-- A transfer finance hasn't confirmed is not in the bank yet (owner 2026-11-22: «تحويلات بتدخل الحساب في البنك قبل
-- ما اضغط انها وصلت»). The receipt and its movement stay as they are (rejecting still reverses them), but:
--   * every balance of a cash / bank account counts only confirmed money (fin_private.account_balance, the cash
--     accounts page, the account's movements, the dashboard and the cash forecast, which read it);
--   * money waiting for finance is listed apart per account (public.fin_cash_pending);
--   * nothing can be paid out of money that hasn't arrived (fin_private.move checks the confirmed balance —
--     except the reversal of a pending transfer itself);
--   * the books keep it on 1140 «تحويلات تحت تأكيد الحسابات» until finance decides: the sync posts a hold entry
--     (Dr 1140 / Cr bank) for a pending transfer and the mirror entry once it is confirmed or rejected.
-- Bank reconciliation keeps comparing the statement with every movement recorded (fin_private.account_balance_all).

CREATE OR REPLACE FUNCTION fin_private.mv_pending(_doc uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                  WHERE t.document_id = _doc AND t.kind = 'transfer' AND t.status = 'pending' AND d.status = 'posted')
$$;
REVOKE ALL ON FUNCTION fin_private.mv_pending(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION fin_private.account_balance_all(_account uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _account
$$;
REVOKE ALL ON FUNCTION fin_private.account_balance_all(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION fin_private.account_balance(_account uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(m.direction * m.amount), 0) FROM public.fin_cash_movements m
   WHERE m.cash_account_id = _account AND NOT fin_private.mv_pending(m.document_id)
$$;

CREATE OR REPLACE FUNCTION fin_private.move(_doc uuid, _account cash_accounts, _direction smallint, _amount numeric, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE undo boolean;
BEGIN
  INSERT INTO public.fin_cash_movements(document_id, cash_account_id, direction, amount, currency, movement_date)
  VALUES (_doc, _account.id, _direction, _amount, _account.currency, _date);
  IF _direction = -1 THEN
    -- taking back a transfer that never counted (rejected / reversed while pending) only needs the recorded money
    undo := EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.id = _doc AND r.kind = 'reversal' AND fin_private.mv_pending(r.reversal_of));
    IF fin_private.account_balance_all(_account.id) < 0 OR (NOT undo AND fin_private.account_balance(_account.id) < 0) THEN
      RAISE EXCEPTION 'الرصيد غير كافٍ في % (التحويلات اللي مستنية تأكيد الحسابات مش محسوبة)', _account.name USING ERRCODE = '23514';
    END IF;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION fin_private.cash_account_summary()
RETURNS TABLE(id uuid, code text, name text, kind text, currency text, is_active boolean, balance numeric, inflow numeric, outflow numeric, movements bigint, last_movement date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'أرصدة الخزائن تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.kind, a.currency::text, a.is_active,
         coalesce(sum(m.direction * m.amount), 0), coalesce(sum(m.amount) FILTER (WHERE m.direction = 1), 0),
         coalesce(sum(m.amount) FILTER (WHERE m.direction = -1), 0), count(m.id), max(m.movement_date)
  FROM public.cash_accounts a
  LEFT JOIN public.fin_cash_movements m ON m.cash_account_id = a.id AND NOT fin_private.mv_pending(m.document_id)
  GROUP BY a.id ORDER BY a.is_active DESC, a.name;
END $$;

CREATE OR REPLACE FUNCTION fin_private.account_movements(_account uuid, _from date, _to date, _limit integer, _offset integer)
RETURNS TABLE(id uuid, movement_date date, document_id uuid, ref text, kind text, party_name text, description text, direction smallint, amount numeric, balance numeric, created_at timestamp with time zone, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'حركة الخزائن تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  WITH m AS (
    SELECT mv.id, mv.movement_date, mv.document_id, d.ref, d.kind, coalesce(p.name, ta.name) party_name,
           concat_ws(' — ', CASE WHEN fin_private.mv_pending(mv.document_id) THEN 'مستني تأكيد الحسابات (مش محسوب في الرصيد)' END,
                     nullif(d.counterparty_name,''), nullif(d.transfer_ref,''), nullif(d.notes,'')) descr,
           mv.direction, mv.amount,
           sum(CASE WHEN fin_private.mv_pending(mv.document_id) THEN 0 ELSE mv.direction * mv.amount END)
             OVER (ORDER BY mv.movement_date, mv.created_at, mv.id ROWS UNBOUNDED PRECEDING) bal,
           mv.created_at
    FROM public.fin_cash_movements mv JOIN public.fin_documents d ON d.id = mv.document_id
    LEFT JOIN public.parties p ON p.id = d.party_id
    LEFT JOIN public.cash_accounts ta ON ta.id = CASE WHEN d.cash_account_id = _account THEN d.to_cash_account_id ELSE d.cash_account_id END
                                     AND d.kind IN ('account_transfer','reversal')
    WHERE mv.cash_account_id = _account
  )
  SELECT m.id, m.movement_date, m.document_id, m.ref, m.kind, m.party_name, m.descr, m.direction, m.amount, m.bal, m.created_at, count(*) OVER ()
  FROM m WHERE (_from IS NULL OR m.movement_date >= _from) AND (_to IS NULL OR m.movement_date <= _to)
  ORDER BY m.movement_date DESC, m.created_at DESC, m.id DESC
  LIMIT least(greatest(coalesce(_limit,50),1),200) OFFSET greatest(coalesce(_offset,0),0);
END $$;

-- money waiting for finance, per account
CREATE OR REPLACE FUNCTION fin_private.cash_pending()
RETURNS TABLE(account_id uuid, currency text, amount numeric, transfers bigint, oldest date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'أرصدة الخزائن تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  SELECT m.cash_account_id, m.currency::text, sum(m.direction * m.amount), count(DISTINCT m.document_id), min(m.movement_date)
    FROM public.fin_cash_movements m WHERE fin_private.mv_pending(m.document_id)
   GROUP BY m.cash_account_id, m.currency;
END $$;
REVOKE ALL ON FUNCTION fin_private.cash_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fin_private.cash_pending() TO authenticated;
CREATE OR REPLACE FUNCTION public.fin_cash_pending()
RETURNS TABLE(account_id uuid, currency text, amount numeric, transfers bigint, oldest date)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT * FROM fin_private.cash_pending() $$;
REVOKE ALL ON FUNCTION public.fin_cash_pending() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fin_cash_pending() TO authenticated, service_role;

-- the books: 1140 holds a transfer until finance decides
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, is_active, notes)
SELECT '1140', 'تحويلات تحت تأكيد الحسابات', 'asset', g.id, false, 'transfers_pending', true,
       'تحويلات عملاء متسجلة ولسه الحسابات ما أكدتش إنها وصلت البنك — بتتنقل للبنك لوحدها أول ما تتأكد'
  FROM public.ledger_accounts g WHERE g.code = '11'
   AND NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'transfers_pending');

CREATE OR REPLACE FUNCTION ops_private.ledger_transfer_holds()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c record; n int := 0; hk uuid; rk uuid; de uuid; he uuid; lines jsonb; clr uuid := ops_private.ledger_key('transfers_pending');
BEGIN
  IF clr IS NULL THEN RETURN 0; END IF;
  FOR c IN SELECT t.document_id doc, t.status, d.status dst, d.ref, d.doc_date, t.reservation_id
             FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
            WHERE t.kind = 'transfer' AND (t.status = 'pending' OR EXISTS (
                    SELECT 1 FROM public.ledger_entries e WHERE e.idempotency_key = md5('vx-transfer-hold:' || t.document_id)::uuid))
            ORDER BY d.doc_date, d.created_at LOOP
    hk := md5('vx-transfer-hold:' || c.doc)::uuid;
    rk := md5('vx-transfer-release:' || c.doc)::uuid;
    SELECT id INTO he FROM public.ledger_entries WHERE idempotency_key = hk;
    IF c.status = 'pending' AND c.dst = 'posted' THEN
      CONTINUE WHEN he IS NOT NULL;
      SELECT id INTO de FROM public.ledger_entries WHERE source = 'document' AND document_id = c.doc;
      CONTINUE WHEN de IS NULL;   -- the receipt itself isn't in the books yet
      SELECT jsonb_agg(x) INTO lines FROM (
        SELECT jsonb_build_object('account', l.account_id, 'amount', -(l.debit - l.credit), 'currency', l.currency,
                                  'base', -(l.base_debit - l.base_credit), 'rate', l.fx_rate, 'reservation', l.reservation_id) x
          FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
         WHERE l.entry_id = de AND a.cash_account_id IS NOT NULL
        UNION ALL
        SELECT jsonb_build_object('account', clr, 'amount', l.debit - l.credit, 'currency', l.currency,
                                  'base', l.base_debit - l.base_credit, 'rate', l.fx_rate, 'reservation', l.reservation_id)
          FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
         WHERE l.entry_id = de AND a.cash_account_id IS NOT NULL) z;
      CONTINUE WHEN lines IS NULL;
      IF ops_private.ledger_insert(c.doc_date, 'manual', NULL, NULL, c.reservation_id,
           'تحويل مستني تأكيد الحسابات — ' || c.ref || ' (مش في البنك لسه)', lines, hk) IS NOT NULL THEN n := n + 1; END IF;
    ELSIF he IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.ledger_entries WHERE idempotency_key = rk) THEN
      SELECT jsonb_agg(jsonb_build_object('account', l.account_id, 'amount', l.credit - l.debit, 'currency', l.currency,
                                          'base', l.base_credit - l.base_debit, 'rate', l.fx_rate, 'reservation', l.reservation_id))
        INTO lines FROM public.ledger_lines l WHERE l.entry_id = he;
      IF ops_private.ledger_insert(ops_private.ledger_today(), 'manual', NULL, NULL, c.reservation_id,
           CASE WHEN c.status = 'confirmed' THEN 'التحويل وصل البنك — ' ELSE 'التحويل ما وصلش (اترفض أو اتلغى) — ' END || c.ref,
           lines, rk) IS NOT NULL THEN n := n + 1; END IF;
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION ops_private.ledger_transfer_holds() FROM PUBLIC, anon, authenticated;

DO $$
DECLARE src text;
BEGIN
  src := pg_get_functiondef('ops_private.ledger_sync()'::regprocedure);
  IF position('ledger_transfer_holds' IN src) = 0 THEN
    IF position(E'\n  FOR ln IN' IN src) = 0 THEN RAISE EXCEPTION 'ledger_sync changed — update this migration'; END IF;
    EXECUTE replace(src, E'\n  FOR ln IN', E'\n  n := n + ops_private.ledger_transfer_holds();\n\n  FOR ln IN');
  END IF;

  src := pg_get_functiondef('ops_private.ledger_reverse(uuid,date,text)'::regprocedure);
  IF position('vx-transfer-hold' IN src) = 0 THEN
    IF position(E'\n  IF e.reversed_by IS NOT NULL' IN src) = 0 THEN RAISE EXCEPTION 'ledger_reverse changed — update this migration'; END IF;
    EXECUTE replace(src, E'\n  IF e.reversed_by IS NOT NULL',
      E'\n  IF e.idempotency_key IS NOT NULL AND EXISTS (SELECT 1 FROM public.fin_transfer_checks c\n'
      || E'       WHERE e.idempotency_key IN (md5(''vx-transfer-hold:'' || c.document_id)::uuid, md5(''vx-transfer-release:'' || c.document_id)::uuid)) THEN\n'
      || E'    RAISE EXCEPTION ''ده قيد تحويل مستني تأكيد الحسابات — بيتظبط لوحده لما التحويل يتأكد أو يترفض'' USING ERRCODE = ''22023'';\n'
      || E'  END IF;\n  IF e.reversed_by IS NOT NULL');
  END IF;

  src := pg_get_functiondef('ops_private.bank_reconciliation(uuid)'::regprocedure);
  IF position('account_balance_all' IN src) = 0 THEN
    IF position('fin_private.account_balance(a.id)' IN src) = 0 THEN RAISE EXCEPTION 'bank_reconciliation changed — update this migration'; END IF;
    EXECUTE replace(src, 'fin_private.account_balance(a.id)', 'fin_private.account_balance_all(a.id)');
  END IF;
END $$;
