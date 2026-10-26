-- Phase 4C (2/2): account summaries/movements, document search/detail, open items, reconciliation, wrappers.

-- ---------------------------------------------------------------- accounts
CREATE FUNCTION fin_private.cash_account_summary()
RETURNS TABLE (id uuid, code text, name text, kind text, currency text, is_active boolean, balance numeric, inflow numeric, outflow numeric,
               movements bigint, last_movement date)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'أرصدة الخزائن تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.kind, a.currency::text, a.is_active,
         coalesce(sum(m.direction * m.amount), 0), coalesce(sum(m.amount) FILTER (WHERE m.direction = 1), 0),
         coalesce(sum(m.amount) FILTER (WHERE m.direction = -1), 0), count(m.id), max(m.movement_date)
  FROM public.cash_accounts a LEFT JOIN public.fin_cash_movements m ON m.cash_account_id = a.id
  GROUP BY a.id ORDER BY a.is_active DESC, a.name;
END $$;

CREATE FUNCTION fin_private.account_movements(_account uuid, _from date, _to date, _limit int, _offset int)
RETURNS TABLE (id uuid, movement_date date, document_id uuid, ref text, kind text, party_name text, description text, direction smallint,
               amount numeric, balance numeric, created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'حركة الخزائن تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  WITH m AS (
    SELECT mv.id, mv.movement_date, mv.document_id, d.ref, d.kind, coalesce(p.name, ta.name) party_name,
           concat_ws(' — ', nullif(d.counterparty_name,''), nullif(d.transfer_ref,''), nullif(d.notes,'')) descr,
           mv.direction, mv.amount,
           sum(mv.direction * mv.amount) OVER (ORDER BY mv.movement_date, mv.created_at, mv.id ROWS UNBOUNDED PRECEDING) bal,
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

-- ---------------------------------------------------------------- documents
CREATE FUNCTION fin_private.search_documents(_q text, _kind text, _status text, _party uuid, _account uuid, _from date, _to date,
  _limit int, _offset int)
RETURNS TABLE (id uuid, ref text, kind text, status text, doc_date date, party_id uuid, party_name text, supplier_name text,
               account_name text, to_account_name text, method_name text, currency text, amount numeric, allocated numeric,
               transfer_ref text, counterparty_name text, notes text, reversal_of_ref text, reversed_by_ref text,
               created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(public.md_name_key(coalesce(_q,''))); rq text := public.md_like_escape(btrim(coalesce(_q,'')));
BEGIN
  IF NOT (public.access_can('finance.view') OR public.access_can('payment_requests.create')) THEN
    RAISE EXCEPTION 'سندات القبض والصرف تحتاج صلاحية الاطلاع المالي' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT d.id, d.ref, d.kind, d.status, d.doc_date, d.party_id, p.name, sp.name, a.name, ta.name, pm.name_ar, d.currency::text, d.amount,
         fin_private.doc_allocated(d.id), d.transfer_ref, d.counterparty_name, d.notes, o.ref,
         (SELECT r.ref FROM public.fin_documents r WHERE r.reversal_of = d.id), d.created_at, count(*) OVER ()
  FROM public.fin_documents d
  LEFT JOIN public.parties p ON p.id = d.party_id LEFT JOIN public.parties sp ON sp.id = d.supplier_party_id
  LEFT JOIN public.cash_accounts a ON a.id = d.cash_account_id LEFT JOIN public.cash_accounts ta ON ta.id = d.to_cash_account_id
  LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id LEFT JOIN public.fin_documents o ON o.id = d.reversal_of
  WHERE (public.access_can('finance.view') OR (d.kind = 'supplier_payment' AND d.created_by = auth.uid()))
    AND (coalesce(_kind,'all') = 'all' OR d.kind = _kind)
    AND (coalesce(_status,'all') = 'all' OR d.status = _status)
    AND (_party IS NULL OR d.party_id = _party OR d.supplier_party_id = _party)
    AND (_account IS NULL OR d.cash_account_id = _account OR d.to_cash_account_id = _account)
    AND (_from IS NULL OR d.doc_date >= _from) AND (_to IS NULL OR d.doc_date <= _to)
    AND (rq = '' OR d.ref ILIKE '%' || rq || '%' OR d.transfer_ref ILIKE '%' || rq || '%' OR p.name_key LIKE '%' || nq || '%'
         OR sp.name_key LIKE '%' || nq || '%' OR public.md_name_key(d.counterparty_name) LIKE '%' || nq || '%' OR p.code ILIKE '%' || rq || '%')
  ORDER BY d.doc_date DESC, d.created_at DESC
  LIMIT least(greatest(coalesce(_limit,25),1),100) OFFSET greatest(coalesce(_offset,0),0);
END $$;

CREATE FUNCTION fin_private.document_detail(_doc uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; detail jsonb;
BEGIN
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.id IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  IF NOT (public.access_can('finance.view') OR (d.kind = 'supplier_payment' AND d.created_by = auth.uid() AND public.access_can('payment_requests.create'))) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض المستند' USING ERRCODE = '42501';
  END IF;
  SELECT to_jsonb(d) - 'idempotency_key' || jsonb_build_object(
    'party_name', (SELECT name FROM public.parties WHERE id = d.party_id),
    'party_code', (SELECT code FROM public.parties WHERE id = d.party_id),
    'supplier_name', (SELECT name FROM public.parties WHERE id = d.supplier_party_id),
    'account_name', (SELECT name FROM public.cash_accounts WHERE id = d.cash_account_id),
    'to_account_name', (SELECT name FROM public.cash_accounts WHERE id = d.to_cash_account_id),
    'method_name', (SELECT name_ar FROM public.payment_methods WHERE id = d.payment_method_id),
    'created_by_name', (SELECT full_name FROM public.profiles WHERE id = d.created_by),
    'posted_by_name', (SELECT full_name FROM public.profiles WHERE id = d.posted_by),
    'allocated', fin_private.doc_allocated(d.id),
    'unallocated', CASE WHEN d.kind IN ('receipt','supplier_payment','direct_payment') AND d.status = 'posted' THEN d.amount - fin_private.doc_allocated(d.id) END,
    'reversal_of_ref', (SELECT ref FROM public.fin_documents WHERE id = d.reversal_of),
    'reversed_by', (SELECT jsonb_build_object('id', r.id, 'ref', r.ref, 'reason', r.reason, 'doc_date', r.doc_date) FROM public.fin_documents r WHERE r.reversal_of = d.id),
    'allocations', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'reservation_id', a.reservation_id, 'reservation_ref', r.ref,
        'lead_guest', r.lead_guest, 'side', a.side, 'amount', a.amount, 'status', a.status, 'note', a.note, 'release_reason', a.release_reason,
        'released_at', a.released_at, 'created_at', a.created_at,
        'outstanding', CASE WHEN a.side = 'supplier' THEN fin_private.sup_due(r.id, a.supplier_party_id, a.currency) - fin_private.sup_paid(r.id, a.supplier_party_id, a.currency)
                            ELSE fin_private.cust_due(r.id, a.currency) - fin_private.cust_paid(r.id, a.currency) END)
        ORDER BY a.created_at) FROM public.fin_allocations a JOIN public.reservations r ON r.id = a.reservation_id WHERE a.document_id = d.id), '[]'::jsonb),
    'planned', CASE WHEN d.status = 'draft' THEN coalesce((SELECT jsonb_agg(jsonb_build_object('reservation_id', r.id, 'reservation_ref', r.ref,
        'lead_guest', r.lead_guest, 'amount', (x->>'amount')::numeric)) FROM jsonb_array_elements(d.planned_allocations) x
        JOIN public.reservations r ON r.id = (x->>'reservation')::uuid), '[]'::jsonb) END,
    'movements', coalesce((SELECT jsonb_agg(jsonb_build_object('account', ca.name, 'direction', m.direction, 'amount', m.amount, 'date', m.movement_date)
        ORDER BY m.direction) FROM public.fin_cash_movements m JOIN public.cash_accounts ca ON ca.id = m.cash_account_id WHERE m.document_id = d.id), '[]'::jsonb)
  ) INTO detail;
  RETURN detail;
END $$;

-- Reservations that can receive an allocation for a party / side / currency.
CREATE FUNCTION fin_private.open_items(_side text, _party uuid, _currency text, _supplier uuid)
RETURNS TABLE (reservation_id uuid, ref text, lead_guest text, status text, first_date date, due numeric, paid numeric, outstanding numeric,
               supplier_due numeric, supplier_paid numeric, supplier_outstanding numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF _side IN ('supplier','direct') THEN
    PERFORM fin_private.require('supplier_costs.view', 'مستحقات الموردين تحتاج صلاحية رؤية التكاليف');
  END IF;
  IF NOT (public.access_can('finance.view') OR public.access_can('receipts.create') OR public.access_can('supplier_payments.create')
          OR public.access_can('payment_requests.create')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH base AS (
    SELECT r.id, r.ref, r.lead_guest, r.status, r.created_at,
      (SELECT min(x) FROM (SELECT s.check_in x FROM public.reservation_stays s WHERE s.reservation_id = r.id
                           UNION ALL SELECT t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = r.id) q) f
    FROM public.reservations r
    WHERE r.status <> 'draft'
      AND (CASE _side WHEN 'customer' THEN r.customer_party_id = _party
                      WHEN 'supplier' THEN EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = r.id AND t.supplier_party_id = _party AND t.currency = _currency)
                      WHEN 'direct' THEN r.customer_party_id = _party AND EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = r.id AND t.supplier_party_id = _supplier AND t.currency = _currency)
                      ELSE false END)
      AND EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = r.id AND t.currency = _currency)
  ), v AS (
    SELECT b.*, fin_private.cust_due(b.id, _currency) cd, fin_private.cust_paid(b.id, _currency) cp,
      CASE WHEN _side IN ('supplier','direct') THEN fin_private.sup_due(b.id, CASE WHEN _side = 'supplier' THEN _party ELSE _supplier END, _currency) END sd,
      CASE WHEN _side IN ('supplier','direct') THEN fin_private.sup_paid(b.id, CASE WHEN _side = 'supplier' THEN _party ELSE _supplier END, _currency) END sp
    FROM base b
  )
  SELECT v.id, v.ref, v.lead_guest, v.status, v.f, v.cd, v.cp, v.cd - v.cp, v.sd, v.sp, v.sd - v.sp
  FROM v
  WHERE CASE _side WHEN 'customer' THEN v.cd - v.cp > 0
                   WHEN 'supplier' THEN v.sd IS NULL OR v.sd - v.sp > 0
                   ELSE v.cd - v.cp > 0 AND (v.sd IS NULL OR v.sd - v.sp > 0) END
  ORDER BY v.f NULLS LAST, v.created_at;
END $$;

-- ---------------------------------------------------------------- reconciliation
CREATE FUNCTION fin_private.reconcile()
RETURNS TABLE (check_code text, severity text, problem_count bigint, details jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM fin_private.require('finance.view', 'المطابقة تحتاج صلاحية الاطلاع المالي');
  RETURN QUERY
  WITH base AS (
    SELECT d.id, d.kind, d.cash_account_id acc, d.to_cash_account_id acc2, d.amount FROM public.fin_documents d
    WHERE d.status IN ('posted','reversed') AND d.kind <> 'reversal'
  ), exp0 AS (
    SELECT base.id, base.acc, CASE WHEN base.kind IN ('receipt','supplier_refund','opening_balance') THEN base.amount
                         WHEN base.kind IN ('customer_refund','supplier_payment','account_transfer') THEN -base.amount END net FROM base WHERE base.acc IS NOT NULL
    UNION ALL SELECT base.id, base.acc2, base.amount FROM base WHERE base.kind = 'account_transfer'
  ), expected AS (
    SELECT exp0.id, exp0.acc, exp0.net FROM exp0
    UNION ALL SELECT r.id, e.acc, -e.net FROM public.fin_documents r JOIN exp0 e ON e.id = r.reversal_of WHERE r.kind = 'reversal'
  ), actual AS (
    SELECT mv.document_id id, mv.cash_account_id acc, sum(mv.direction * mv.amount) net FROM public.fin_cash_movements mv GROUP BY 1, 2
  ), mism AS (
    SELECT coalesce(e.id, a.id) id FROM expected e FULL JOIN actual a ON a.id = e.id AND a.acc = e.acc
    WHERE e.net IS DISTINCT FROM a.net
  )
  SELECT 'movements_match_documents'::text, 'error'::text, count(*), coalesce(jsonb_agg(DISTINCT (SELECT fd.ref FROM public.fin_documents fd WHERE fd.id = mism.id)), '[]'::jsonb) FROM mism
  UNION ALL
  SELECT 'no_negative_account_balance', 'error', count(*), coalesce(jsonb_agg(x.name), '[]'::jsonb) FROM (
    SELECT ca.name FROM public.cash_accounts ca JOIN public.fin_cash_movements m ON m.cash_account_id = ca.id GROUP BY ca.id HAVING sum(m.direction * m.amount) < 0) x
  UNION ALL
  SELECT 'movement_currency_matches_account', 'error', count(*), '[]'::jsonb FROM public.fin_cash_movements m JOIN public.cash_accounts ca ON ca.id = m.cash_account_id
    JOIN public.fin_documents fd ON fd.id = m.document_id WHERE m.currency <> ca.currency OR m.currency <> fd.currency
  UNION ALL
  SELECT 'allocations_within_document', 'error', count(*), coalesce(jsonb_agg(x.ref), '[]'::jsonb) FROM (
    SELECT fd.ref FROM public.fin_documents fd WHERE fin_private.doc_allocated(fd.id) > fd.amount) x
  UNION ALL
  SELECT 'allocation_currency_matches', 'error', count(*), '[]'::jsonb FROM public.fin_allocations fa JOIN public.fin_documents fd ON fd.id = fa.document_id
    WHERE fa.currency <> fd.currency
  UNION ALL
  SELECT 'direct_payments_fully_allocated', 'error', count(*), coalesce(jsonb_agg(fd.ref), '[]'::jsonb) FROM public.fin_documents fd
    WHERE fd.kind = 'direct_payment' AND fd.status = 'posted' AND fin_private.doc_allocated(fd.id) <> fd.amount
  UNION ALL
  SELECT 'reversed_documents_clean', 'error', count(*), coalesce(jsonb_agg(fd.ref), '[]'::jsonb) FROM public.fin_documents fd
    WHERE (fd.status = 'reversed' AND (fin_private.doc_allocated(fd.id) > 0 OR (SELECT count(*) FROM public.fin_documents r WHERE r.reversal_of = fd.id) <> 1))
       OR (fd.status = 'posted' AND fd.kind <> 'reversal' AND EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = fd.id))
  UNION ALL
  SELECT 'drafts_without_money', 'error', count(*), coalesce(jsonb_agg(fd.ref), '[]'::jsonb) FROM public.fin_documents fd
    WHERE fd.status IN ('draft','cancelled') AND (EXISTS (SELECT 1 FROM public.fin_cash_movements m WHERE m.document_id = fd.id)
                                                 OR EXISTS (SELECT 1 FROM public.fin_allocations fa WHERE fa.document_id = fd.id))
  UNION ALL
  SELECT 'customer_credit_not_negative', 'error', count(*), coalesce(jsonb_agg(x.k), '[]'::jsonb) FROM (
    SELECT DISTINCT fd.party_id, fd.currency, fd.party_id::text || ':' || fd.currency k FROM public.fin_documents fd
    WHERE fd.kind IN ('receipt','customer_refund') AND fin_private.customer_credit(fd.party_id, fd.currency) < 0) x
  UNION ALL
  SELECT 'supplier_advance_not_negative', 'error', count(*), coalesce(jsonb_agg(x.k), '[]'::jsonb) FROM (
    SELECT DISTINCT fd.party_id, fd.currency, fd.party_id::text || ':' || fd.currency k FROM public.fin_documents fd
    WHERE fd.kind IN ('supplier_payment','supplier_refund') AND fin_private.supplier_advance(fd.party_id, fd.currency) < 0) x
  UNION ALL
  SELECT 'reservations_overpaid', 'warning', count(*), coalesce(jsonb_agg(x.ref), '[]'::jsonb) FROM (
    SELECT DISTINCT r.ref FROM public.fin_allocations fa JOIN public.reservations r ON r.id = fa.reservation_id
    WHERE fa.status = 'active' AND fa.side IN ('customer','direct') AND fin_private.cust_paid(r.id, fa.currency) > fin_private.cust_due(r.id, fa.currency)) x
  UNION ALL
  SELECT 'suppliers_overpaid', 'warning', count(*), coalesce(jsonb_agg(x.ref), '[]'::jsonb) FROM (
    SELECT DISTINCT r.ref FROM public.fin_allocations fa JOIN public.reservations r ON r.id = fa.reservation_id
    WHERE fa.status = 'active' AND fa.side IN ('supplier','direct')
      AND fin_private.sup_paid(r.id, fa.supplier_party_id, fa.currency) > coalesce(fin_private.sup_due(r.id, fa.supplier_party_id, fa.currency), 0)) x;
END $$;

-- ---------------------------------------------------------------- grants + public wrappers
REVOKE ALL ON FUNCTION fin_private.statement_entries(uuid,text,text) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE
  defs text[][] := ARRAY[
    ARRAY['fin_reservation_summary', '_reservation uuid', '_reservation', 'jsonb', 'uuid', 'reservation_summary'],
    ARRAY['fin_party_balances', '_party uuid', '_party', 'jsonb', 'uuid', 'party_balances'],
    ARRAY['fin_document_detail', '_doc uuid', '_doc', 'jsonb', 'uuid', 'document_detail']
  ];
  d text[];
BEGIN
  FOREACH d SLICE 1 IN ARRAY defs LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION fin_private.%s(%s) FROM PUBLIC, anon', d[6], d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION fin_private.%s(%s) TO authenticated, service_role', d[6], d[5]);
    EXECUTE format('CREATE FUNCTION public.%s(%s) RETURNS %s LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $f$ SELECT fin_private.%s(%s) $f$',
                   d[1], d[2], d[4], d[6], d[3]);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s(%s) FROM PUBLIC, anon', d[1], d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s(%s) TO authenticated, service_role', d[1], d[5]);
  END LOOP;
END $$;

-- Set-returning wrappers.
CREATE FUNCTION public.fin_balances_list(_side text, _q text DEFAULT '', _only_open boolean DEFAULT false)
RETURNS TABLE (party_id uuid, code text, name text, currency text, charged numeric, settled numeric, unallocated numeric,
               remaining numeric, net_balance numeric, pending_cost_lines bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.balances_list(_side, _q, _only_open) $$;

CREATE FUNCTION public.fin_party_statement(_party uuid, _side text, _currency text, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS TABLE (entry_date date, entry_type text, ref text, description text, charge numeric, payment numeric, balance numeric,
               reservation_id uuid, document_id uuid)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.party_statement(_party, _side, _currency, _from, _to) $$;

CREATE FUNCTION public.fin_cash_account_summary()
RETURNS TABLE (id uuid, code text, name text, kind text, currency text, is_active boolean, balance numeric, inflow numeric, outflow numeric,
               movements bigint, last_movement date)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.cash_account_summary() $$;

CREATE FUNCTION public.fin_account_movements(_account uuid, _from date DEFAULT NULL, _to date DEFAULT NULL, _limit int DEFAULT 50, _offset int DEFAULT 0)
RETURNS TABLE (id uuid, movement_date date, document_id uuid, ref text, kind text, party_name text, description text, direction smallint,
               amount numeric, balance numeric, created_at timestamptz, total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.account_movements(_account, _from, _to, _limit, _offset) $$;

CREATE FUNCTION public.fin_search_documents(_q text DEFAULT '', _kind text DEFAULT 'all', _status text DEFAULT 'all', _party uuid DEFAULT NULL,
  _account uuid DEFAULT NULL, _from date DEFAULT NULL, _to date DEFAULT NULL, _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS TABLE (id uuid, ref text, kind text, status text, doc_date date, party_id uuid, party_name text, supplier_name text,
               account_name text, to_account_name text, method_name text, currency text, amount numeric, allocated numeric,
               transfer_ref text, counterparty_name text, notes text, reversal_of_ref text, reversed_by_ref text,
               created_at timestamptz, total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT * FROM fin_private.search_documents(_q, _kind, _status, _party, _account, _from, _to, _limit, _offset) $$;

CREATE FUNCTION public.fin_open_items(_side text, _party uuid, _currency text, _supplier uuid DEFAULT NULL)
RETURNS TABLE (reservation_id uuid, ref text, lead_guest text, status text, first_date date, due numeric, paid numeric, outstanding numeric,
               supplier_due numeric, supplier_paid numeric, supplier_outstanding numeric)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.open_items(_side, _party, _currency, _supplier) $$;

CREATE FUNCTION public.fin_reconcile()
RETURNS TABLE (check_code text, severity text, problem_count bigint, details jsonb)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM fin_private.reconcile() $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['balances_list(text,text,boolean)','party_statement(uuid,text,text,date,date)','cash_account_summary()',
    'account_movements(uuid,date,date,int,int)','search_documents(text,text,text,uuid,uuid,date,date,int,int)',
    'open_items(text,uuid,text,uuid)','reconcile()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION fin_private.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION fin_private.%s TO authenticated, service_role', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['fin_balances_list(text,text,boolean)','fin_party_statement(uuid,text,text,date,date)','fin_cash_account_summary()',
    'fin_account_movements(uuid,date,date,int,int)','fin_search_documents(text,text,text,uuid,uuid,date,date,int,int)',
    'fin_open_items(text,uuid,text,uuid)','fin_reconcile()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated, service_role', f);
  END LOOP;
END $$;
