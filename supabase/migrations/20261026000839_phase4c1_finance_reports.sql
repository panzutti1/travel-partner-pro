-- Phase 4C: balances, statements, account movements, document search/detail, reconciliation,
-- role grants. Balances are always computed from documents/allocations/reservation lines (no
-- stored balance columns, so nothing can drift).

-- ---------------------------------------------------------------- permissions
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','finance.view'), ('general_manager','statements.view'),
  ('operations','payment_status.view')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- reservation payment summary
CREATE FUNCTION fin_private.reservation_summary(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; cust jsonb; sup jsonb; allocs jsonb;
BEGIN
  PERFORM fin_private.require('reservations.view', 'ليس لديك صلاحية على الحجوزات');
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF public.access_can('finance.view') OR public.access_can('payment_status.view') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('currency', y.c, 'due', y.due, 'paid', y.paid, 'outstanding', y.due - y.paid,
             'status', CASE WHEN y.due = 0 AND y.paid = 0 THEN 'no_charge' WHEN y.paid = 0 THEN 'unpaid' WHEN y.paid < y.due THEN 'partial'
                            WHEN y.paid = y.due THEN 'paid' ELSE 'overpaid' END) ORDER BY y.c), '[]'::jsonb)
      INTO cust
      FROM (SELECT x.c, fin_private.cust_due(r.id, x.c) due, fin_private.cust_paid(r.id, x.c) paid
            FROM (SELECT DISTINCT currency c FROM public.reservation_line_totals WHERE reservation_id = r.id
                  UNION SELECT DISTINCT currency FROM public.fin_allocations WHERE reservation_id = r.id AND status = 'active') x) y;
  END IF;
  IF public.access_can('finance.view') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'document_id', d.id, 'ref', d.ref, 'kind', d.kind, 'doc_date', d.doc_date,
             'side', a.side, 'amount', a.amount, 'currency', a.currency, 'status', a.status, 'release_reason', a.release_reason,
             'supplier', sp.name, 'transfer_ref', d.transfer_ref, 'created_at', a.created_at) ORDER BY a.created_at), '[]'::jsonb)
      INTO allocs
      FROM public.fin_allocations a JOIN public.fin_documents d ON d.id = a.document_id
      LEFT JOIN public.parties sp ON sp.id = a.supplier_party_id
      WHERE a.reservation_id = r.id AND (a.side = 'customer' OR public.access_can('supplier_costs.view'));
  END IF;
  IF public.access_can('supplier_costs.view') THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('supplier_id', y.sid, 'supplier', p.name, 'currency', y.c, 'due', y.due, 'paid', y.paid,
             'outstanding', CASE WHEN y.due IS NULL THEN NULL ELSE y.due - y.paid END, 'cost_pending', y.due IS NULL) ORDER BY p.name, y.c), '[]'::jsonb)
      INTO sup
      FROM (SELECT x.sid, x.c, fin_private.sup_due(r.id, x.sid, x.c) due, fin_private.sup_paid(r.id, x.sid, x.c) paid
            FROM (SELECT DISTINCT supplier_party_id sid, currency c FROM public.reservation_line_totals WHERE reservation_id = r.id) x) y
      JOIN public.parties p ON p.id = y.sid;
  END IF;
  RETURN jsonb_build_object('reservation_status', r.status, 'customer', cust, 'allocations', allocs, 'suppliers', sup);
END $$;

-- ---------------------------------------------------------------- party balances
CREATE FUNCTION fin_private.party_balances(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cust jsonb; sup jsonb;
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'عرض الأرصدة يحتاج صلاحية كشوف الحساب' USING ERRCODE = '42501';
  END IF;
  WITH cur AS (
    SELECT t.currency c FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
      WHERE r.customer_party_id = _party AND r.status <> 'draft'
    UNION SELECT currency FROM public.fin_documents WHERE party_id = _party AND kind IN ('receipt','customer_refund','direct_payment')
  ), v AS (
    SELECT c,
      coalesce((SELECT sum(t.sell_total) FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                WHERE r.customer_party_id = _party AND r.status <> 'draft' AND t.currency = c), 0) charged,
      coalesce((SELECT sum(a.amount) FROM public.fin_allocations a JOIN public.reservations r ON r.id = a.reservation_id
                WHERE r.customer_party_id = _party AND a.status = 'active' AND a.side IN ('customer','direct') AND a.currency = c), 0) allocated,
      coalesce((SELECT sum(amount) FROM public.fin_documents WHERE party_id = _party AND currency = c AND status = 'posted'
                AND kind IN ('receipt','direct_payment')), 0) received,
      coalesce((SELECT sum(amount) FROM public.fin_documents WHERE party_id = _party AND currency = c AND status = 'posted'
                AND kind = 'customer_refund'), 0) refunded,
      fin_private.customer_credit(_party, c) credit
    FROM cur
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c, 'charged', charged, 'received', received, 'allocated', allocated,
           'unallocated_credit', credit, 'refunded', refunded, 'remaining', charged - allocated, 'net_balance', charged - received + refunded)
           ORDER BY c), '[]'::jsonb) INTO cust FROM v;

  IF public.access_can('supplier_costs.view') THEN
    WITH lines AS (
      SELECT t.currency c, t.cost_total FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
      WHERE t.supplier_party_id = _party AND r.status <> 'draft'
    ), cur AS (
      SELECT DISTINCT c FROM lines
      UNION SELECT currency FROM public.fin_documents WHERE (party_id = _party AND kind IN ('supplier_payment','supplier_refund'))
                                                         OR (supplier_party_id = _party AND kind = 'direct_payment')
    ), v AS (
      SELECT cur.c,
        coalesce((SELECT sum(cost_total) FROM lines WHERE lines.c = cur.c), 0) owed,
        (SELECT count(*) FROM lines WHERE lines.c = cur.c AND cost_total IS NULL) pending_lines,
        coalesce((SELECT sum(a.amount) FROM public.fin_allocations a WHERE a.supplier_party_id = _party AND a.status = 'active'
                  AND a.currency = cur.c), 0) allocated,
        coalesce((SELECT sum(amount) FROM public.fin_documents WHERE status = 'posted' AND currency = cur.c AND
                  ((party_id = _party AND kind = 'supplier_payment') OR (supplier_party_id = _party AND kind = 'direct_payment'))), 0) paid,
        coalesce((SELECT sum(amount) FROM public.fin_documents WHERE party_id = _party AND currency = cur.c AND status = 'posted'
                  AND kind = 'supplier_refund'), 0) refunded,
        fin_private.supplier_advance(_party, cur.c) advance
      FROM cur
    )
    SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c, 'owed', owed, 'pending_cost_lines', pending_lines, 'paid', paid,
             'allocated', allocated, 'unallocated_advance', advance, 'refunded', refunded, 'remaining', owed - allocated,
             'net_balance', owed - paid + refunded) ORDER BY c), '[]'::jsonb) INTO sup FROM v;
  END IF;
  RETURN jsonb_build_object('customer', cust, 'supplier', sup);
END $$;

-- One row per party and currency with any activity; used by the balances page.
CREATE FUNCTION fin_private.balances_list(_side text, _q text, _only_open boolean)
RETURNS TABLE (party_id uuid, code text, name text, currency text, charged numeric, settled numeric, unallocated numeric,
               remaining numeric, net_balance numeric, pending_cost_lines bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(public.md_name_key(coalesce(_q,''))); rq text := public.md_like_escape(btrim(coalesce(_q,'')));
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'عرض الأرصدة يحتاج صلاحية كشوف الحساب' USING ERRCODE = '42501';
  END IF;
  IF _side = 'customer' THEN
    RETURN QUERY
    WITH ch AS (SELECT r.customer_party_id p, t.currency c, sum(t.sell_total) amt FROM public.reservation_line_totals t
                JOIN public.reservations r ON r.id = t.reservation_id WHERE r.status <> 'draft' GROUP BY 1, 2),
         al AS (SELECT r.customer_party_id p, a.currency c, sum(a.amount) amt FROM public.fin_allocations a
                JOIN public.reservations r ON r.id = a.reservation_id WHERE a.status = 'active' AND a.side IN ('customer','direct') GROUP BY 1, 2),
         dc AS (SELECT d.party_id p, d.currency c,
                  sum(d.amount) FILTER (WHERE d.kind IN ('receipt','direct_payment')) rec,
                  sum(d.amount) FILTER (WHERE d.kind = 'customer_refund') ref
                FROM public.fin_documents d WHERE d.status = 'posted' AND d.kind IN ('receipt','direct_payment','customer_refund') GROUP BY 1, 2),
         k AS (SELECT p, c FROM ch UNION SELECT p, c FROM al UNION SELECT p, c FROM dc)
    SELECT pt.id, pt.code, pt.name, k.c::text, coalesce(ch.amt,0), coalesce(al.amt,0), fin_private.customer_credit(pt.id, k.c),
           coalesce(ch.amt,0) - coalesce(al.amt,0), coalesce(ch.amt,0) - coalesce(dc.rec,0) + coalesce(dc.ref,0), 0::bigint
    FROM k JOIN public.parties pt ON pt.id = k.p
    LEFT JOIN ch ON ch.p = k.p AND ch.c = k.c LEFT JOIN al ON al.p = k.p AND al.c = k.c LEFT JOIN dc ON dc.p = k.p AND dc.c = k.c
    WHERE (rq = '' OR pt.name_key LIKE '%' || nq || '%' OR pt.code ILIKE '%' || rq || '%')
      AND (NOT coalesce(_only_open,false) OR coalesce(ch.amt,0) - coalesce(dc.rec,0) + coalesce(dc.ref,0) <> 0)
    ORDER BY pt.name, k.c;
  ELSIF _side = 'supplier' THEN
    PERFORM fin_private.require('supplier_costs.view', 'أرصدة الموردين تحتاج صلاحية رؤية التكاليف');
    RETURN QUERY
    WITH ln AS (SELECT t.supplier_party_id p, t.currency c, sum(t.cost_total) amt, count(*) FILTER (WHERE t.cost_total IS NULL) pend
                FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                WHERE r.status <> 'draft' GROUP BY 1, 2),
         al AS (SELECT a.supplier_party_id p, a.currency c, sum(a.amount) amt FROM public.fin_allocations a
                WHERE a.status = 'active' AND a.side IN ('supplier','direct') GROUP BY 1, 2),
         dc AS (SELECT CASE WHEN d.kind = 'direct_payment' THEN d.supplier_party_id ELSE d.party_id END p, d.currency c,
                  sum(d.amount) FILTER (WHERE d.kind IN ('supplier_payment','direct_payment')) paid,
                  sum(d.amount) FILTER (WHERE d.kind = 'supplier_refund') ref
                FROM public.fin_documents d WHERE d.status = 'posted' AND d.kind IN ('supplier_payment','direct_payment','supplier_refund') GROUP BY 1, 2),
         k AS (SELECT p, c FROM ln UNION SELECT p, c FROM al UNION SELECT p, c FROM dc)
    SELECT pt.id, pt.code, pt.name, k.c::text, coalesce(ln.amt,0), coalesce(al.amt,0), fin_private.supplier_advance(pt.id, k.c),
           coalesce(ln.amt,0) - coalesce(al.amt,0), coalesce(ln.amt,0) - coalesce(dc.paid,0) + coalesce(dc.ref,0), coalesce(ln.pend,0)
    FROM k JOIN public.parties pt ON pt.id = k.p
    LEFT JOIN ln ON ln.p = k.p AND ln.c = k.c LEFT JOIN al ON al.p = k.p AND al.c = k.c LEFT JOIN dc ON dc.p = k.p AND dc.c = k.c
    WHERE (rq = '' OR pt.name_key LIKE '%' || nq || '%' OR pt.code ILIKE '%' || rq || '%')
      AND (NOT coalesce(_only_open,false) OR coalesce(ln.amt,0) - coalesce(dc.paid,0) + coalesce(dc.ref,0) <> 0 OR coalesce(ln.pend,0) > 0)
    ORDER BY pt.name, k.c;
  ELSE
    RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023';
  END IF;
END $$;

-- ---------------------------------------------------------------- statements
CREATE FUNCTION fin_private.statement_entries(_party uuid, _side text, _currency text)
RETURNS TABLE (d date, ord int, ts timestamptz, typ text, ref text, descr text, charge numeric, payment numeric, rid uuid, did uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH res AS (
    SELECT r.*, (SELECT min(x) FROM (SELECT s.check_in x FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.status <> 'cancelled'
                                     UNION ALL SELECT t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = r.id AND t.status <> 'cancelled'
                                     UNION ALL SELECT e.service_date FROM public.reservation_extras e WHERE e.reservation_id = r.id AND e.status <> 'cancelled') q) first_date,
      (SELECT string_agg(DISTINCT a.name, '، ') FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
        WHERE s.reservation_id = r.id AND s.status <> 'cancelled') hotels
    FROM public.reservations r WHERE r.status <> 'draft'
  )
  -- customer: reservation charges
  SELECT coalesce(res.first_date, res.created_at::date), 1, res.created_at, 'reservation', res.ref,
         concat_ws(' — ', nullif(res.lead_guest,''), res.hotels, CASE WHEN res.status = 'cancelled' THEN 'ملغى (رسوم إلغاء)' END),
         fin_private.cust_due(res.id, _currency), 0::numeric, res.id, NULL::uuid
  FROM res WHERE _side = 'customer' AND res.customer_party_id = _party
    AND EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = res.id AND t.currency = _currency)
  UNION ALL
  -- customer: documents
  SELECT d.doc_date, 2, d.created_at, d.kind, d.ref,
         concat_ws(' — ', CASE d.kind WHEN 'receipt' THEN 'سند قبض' WHEN 'direct_payment' THEN 'دفع مباشر للفندق/المورد'
                                      WHEN 'customer_refund' THEN 'رد مبلغ للعميل' ELSE 'عكس ' || o.ref END,
                   nullif(d.transfer_ref,''), nullif(d.notes,'')),
         CASE WHEN d.kind = 'customer_refund' OR (d.kind = 'reversal' AND o.kind IN ('receipt','direct_payment')) THEN d.amount ELSE 0 END,
         CASE WHEN d.kind IN ('receipt','direct_payment') OR (d.kind = 'reversal' AND o.kind = 'customer_refund') THEN d.amount ELSE 0 END,
         NULL::uuid, d.id
  FROM public.fin_documents d LEFT JOIN public.fin_documents o ON o.id = d.reversal_of
  WHERE _side = 'customer' AND d.party_id = _party AND d.currency = _currency AND d.status IN ('posted','reversed')
    AND (d.kind IN ('receipt','direct_payment','customer_refund') OR (d.kind = 'reversal' AND o.kind IN ('receipt','direct_payment','customer_refund')))
  UNION ALL
  -- supplier: reservation costs (known costs only; pending lines flagged)
  SELECT coalesce(res.first_date, res.created_at::date), 1, res.created_at, 'reservation', res.ref,
         concat_ws(' — ', nullif(res.lead_guest,''), res.hotels,
                   CASE WHEN EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = res.id AND t.supplier_party_id = _party
                                     AND t.currency = _currency AND t.cost_total IS NULL) THEN 'تكلفة معلقة' END),
         coalesce((SELECT sum(t.cost_total) FROM public.reservation_line_totals t WHERE t.reservation_id = res.id AND t.supplier_party_id = _party
                   AND t.currency = _currency), 0), 0::numeric, res.id, NULL::uuid
  FROM res WHERE _side = 'supplier'
    AND EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = res.id AND t.supplier_party_id = _party AND t.currency = _currency)
  UNION ALL
  -- supplier: documents
  SELECT d.doc_date, 2, d.created_at, d.kind, d.ref,
         concat_ws(' — ', CASE d.kind WHEN 'supplier_payment' THEN 'سند صرف' WHEN 'direct_payment' THEN 'دفع مباشر من العميل'
                                      WHEN 'supplier_refund' THEN 'استرداد من المورد' ELSE 'عكس ' || o.ref END,
                   nullif(d.transfer_ref,''), nullif(d.notes,'')),
         CASE WHEN d.kind = 'supplier_refund' OR (d.kind = 'reversal' AND o.kind IN ('supplier_payment','direct_payment')) THEN d.amount ELSE 0 END,
         CASE WHEN d.kind IN ('supplier_payment','direct_payment') OR (d.kind = 'reversal' AND o.kind = 'supplier_refund') THEN d.amount ELSE 0 END,
         NULL::uuid, d.id
  FROM public.fin_documents d LEFT JOIN public.fin_documents o ON o.id = d.reversal_of
  WHERE _side = 'supplier' AND d.currency = _currency AND d.status IN ('posted','reversed')
    AND ((d.kind IN ('supplier_payment','supplier_refund') AND d.party_id = _party)
      OR (d.kind = 'direct_payment' AND d.supplier_party_id = _party)
      OR (d.kind = 'reversal' AND ((o.kind IN ('supplier_payment','supplier_refund') AND o.party_id = _party)
                                OR (o.kind = 'direct_payment' AND o.supplier_party_id = _party))))
$$;

CREATE FUNCTION fin_private.party_statement(_party uuid, _side text, _currency text, _from date, _to date)
RETURNS TABLE (entry_date date, entry_type text, ref text, description text, charge numeric, payment numeric, balance numeric,
               reservation_id uuid, document_id uuid)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE opening numeric := 0;
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'كشف الحساب يحتاج صلاحية كشوف الحساب' USING ERRCODE = '42501';
  END IF;
  IF _side NOT IN ('customer','supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF _side = 'supplier' THEN PERFORM fin_private.require('supplier_costs.view', 'كشف حساب المورد يحتاج صلاحية رؤية التكاليف'); END IF;
  IF _from IS NOT NULL THEN
    SELECT coalesce(sum(e.charge - e.payment), 0) INTO opening FROM fin_private.statement_entries(_party, _side, _currency) e WHERE e.d < _from;
  END IF;
  RETURN QUERY
  SELECT z.d, z.typ, z.ref, z.descr, z.charge, z.payment, z.bal, z.rid, z.did FROM (
    SELECT _from AS d, 0 AS ord, NULL::timestamptz AS ts, 'opening'::text AS typ, ''::text AS ref, 'رصيد ما قبل الفترة'::text AS descr,
           0::numeric AS charge, 0::numeric AS payment, opening AS bal, NULL::uuid AS rid, NULL::uuid AS did, 0 AS grp
    WHERE _from IS NOT NULL
    UNION ALL
    SELECT e.d, e.ord, e.ts, e.typ, e.ref, e.descr, e.charge, e.payment,
           opening + sum(e.charge - e.payment) OVER (ORDER BY e.d, e.ord, e.ts, e.ref ROWS UNBOUNDED PRECEDING),
           e.rid, e.did, 1
    FROM fin_private.statement_entries(_party, _side, _currency) e
    WHERE (_from IS NULL OR e.d >= _from) AND (_to IS NULL OR e.d <= _to)
  ) z ORDER BY z.grp, z.d, z.ord, z.ts, z.ref;
END $$;

