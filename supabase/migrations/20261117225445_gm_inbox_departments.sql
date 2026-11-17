-- «مكتب المدير العام» by department (owner 2026-11-18): besides what only the GM decides, the desk lists what
-- the GM OR another role may decide (transfer and cashbox checks, every open supplier bill line, credit
-- over-limit bookings) and each item says who else can decide it. The GM may now approve a credit customer's
-- over-limit booking too (was finance only).
CREATE OR REPLACE FUNCTION ops_private.hb_credit_approve(_reservation uuid, _note text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.hotel_bookings; r public.reservations; sent boolean;
BEGIN
  IF NOT (public.access_can('receipts.create') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'موافقة تجاوز الحد الائتماني للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = r.customer_party_id AND payment_mode = 'credit') THEN
    RAISE EXCEPTION 'العميل ليس عميل كريديت' USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET credit_approved_at = now(), credit_approved_by = auth.uid(), credit_note = left(btrim(coalesce(_note, '')), 500)
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'credit_approved', NULL, NULL, btrim(coalesce(_note, '')), '{}');
  sent := ops_private.hb_try_auto_send(_reservation);
  RETURN jsonb_build_object('auto_sent', sent);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.gm_inbox() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  out jsonb := '{}'::jsonb;
  last_month date := (date_trunc('month', current_date) - interval '1 month')::date;
  last_year int := extract(year FROM current_date)::int - 1;
  is_gm boolean := public.access_can('transfer_requests.approve');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول الأول' USING ERRCODE = '42501'; END IF;

  -- طلبات التحويل: the GM only
  IF is_gm THEN
    out := out || jsonb_build_object('transfers', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'id', t.id, 'ref', t.ref, 'purpose', t.purpose, 'category', t.category, 'amount', t.amount,
        'currency', t.currency, 'description', t.description, 'payee', t.payee_name, 'bank', t.payee_bank,
        'source', CASE WHEN t.source_kind = 'cashbox' THEN coalesce(ca.name, 'خزنة') ELSE 'البنك' END,
        'party', pa.name, 'booking', r.ref, 'reservation_id', t.reservation_id,
        'by', pr.full_name, 'at', t.created_at) ORDER BY t.created_at)
      FROM public.transfer_requests t
      LEFT JOIN public.parties pa ON pa.id = t.party_id
      LEFT JOIN public.reservations r ON r.id = t.reservation_id
      LEFT JOIN public.cash_accounts ca ON ca.id = t.source_account_id
      LEFT JOIN public.profiles pr ON pr.id = t.requested_by
      WHERE t.status = 'pending'), '[]'::jsonb));
  END IF;

  -- الحسابات: money received (transfers / cashbox), supplier bills
  IF public.access_can('transfers.verify') THEN
    out := out || jsonb_build_object('checks', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'at') FROM (
        SELECT jsonb_build_object(
          'doc', d.id, 'kind', t.kind, 'ref', d.ref, 'amount', d.amount, 'currency', d.currency,
          'account', ca.name, 'method', pm.name_ar, 'transfer_ref', d.transfer_ref, 'doc_date', d.doc_date,
          'customer', pa.name, 'booking', r.ref, 'reservation_id', r.id,
          'by', pr.full_name, 'at', d.created_at) x
        FROM public.fin_transfer_checks t
        JOIN public.fin_documents d ON d.id = t.document_id AND d.status = 'posted'
        LEFT JOIN public.reservations r ON r.id = t.reservation_id
        LEFT JOIN public.parties pa ON pa.id = coalesce(r.customer_party_id, t.party_id, d.party_id)
        LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
        LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
        LEFT JOIN public.profiles pr ON pr.id = d.created_by
        WHERE t.status = 'pending') s), '[]'::jsonb));
  END IF;

  IF public.access_can('supplier_invoices.manage') THEN
    out := out || jsonb_build_object('bills', coalesce((
      SELECT jsonb_agg(x ORDER BY (x->>'gm_only')::boolean DESC, x->>'at') FROM (
        SELECT jsonb_build_object(
          'id', l.id, 'bill', b.ref, 'invoice_no', b.invoice_no, 'supplier', pa.name, 'supplier_id', b.supplier_party_id,
          'currency', b.currency, 'billed', l.billed, 'cost', lt.cost_total, 'over', round(l.billed - coalesce(lt.cost_total, 0), 2),
          'gm_only', l.billed - coalesce(lt.cost_total, 0) > 0.005,
          'booking', r.ref, 'reservation_id', l.reservation_id, 'status', l.status, 'note', l.decision_note,
          'at', l.created_at) x
        FROM public.supplier_bill_lines l
        JOIN public.supplier_bills b ON b.id = l.invoice_id AND b.status = 'active'
        LEFT JOIN public.reservation_line_totals lt ON lt.line_id = l.line_id
        LEFT JOIN public.parties pa ON pa.id = b.supplier_party_id
        LEFT JOIN public.reservations r ON r.id = l.reservation_id
        WHERE l.status IN ('pending', 'disputed')
          AND (is_gm OR l.billed - coalesce(lt.cost_total, 0) <= 0.005)) s), '[]'::jsonb));
  END IF;

  -- الحجوزات: credit customers over their limit
  IF is_gm OR public.access_can('receipts.create') THEN
    out := out || jsonb_build_object('credit', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'at') FROM (
        SELECT jsonb_build_object(
          'reservation_id', r.id, 'ref', r.ref, 'customer', pa.name, 'why', ops_private.hb_payment_block(r.id),
          'title', coalesce(h.name, e.description), 'start', coalesce(s.check_in, e.service_date),
          'currency', m.currency, 'due', m.due, 'paid', m.paid, 'by', pr.full_name, 'at', r.created_at) x
        FROM public.hotel_bookings b
        JOIN public.reservations r ON r.id = b.reservation_id
        JOIN public.parties pa ON pa.id = r.customer_party_id AND pa.payment_mode = 'credit'
        LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
        LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
        LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
        LEFT JOIN public.profiles pr ON pr.id = r.created_by
        CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
        WHERE b.stage = 'awaiting' AND b.credit_approved_at IS NULL
          AND ops_private.hb_payment_block(r.id) LIKE '%الحد الائتماني%') s), '[]'::jsonb));
  END IF;

  -- الموظفين
  IF public.access_can('hr.manage') OR EXISTS (SELECT 1 FROM public.hr_employees WHERE manager_id = auth.uid()) THEN
    out := out || jsonb_build_object('leaves', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'from', q.from_date, 'to', q.to_date,
        'days', q.days, 'reason', q.reason, 'who', p.full_name, 'user_id', q.user_id, 'at', q.created_at,
        'manager', mp.full_name)
        ORDER BY q.from_date)
      FROM public.hr_leave_requests q JOIN public.profiles p ON p.id = q.user_id
      LEFT JOIN public.hr_employees he ON he.user_id = q.user_id
      LEFT JOIN public.profiles mp ON mp.id = he.manager_id AND he.manager_id <> auth.uid()
      WHERE q.status = 'pending' AND ops_private.hr_is_boss(q.user_id)
        AND NOT (q.user_id = auth.uid() AND he.manager_id IS NOT NULL)), '[]'::jsonb));
    out := out || jsonb_build_object('attendance', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'day', a.work_date, 'who', p.full_name, 'user_id', a.user_id,
        'in_at', CASE WHEN a.in_state = 'pending' THEN a.check_in_at END, 'in_reason', CASE WHEN a.in_state = 'pending' THEN a.in_reason END,
        'in_distance', CASE WHEN a.in_state = 'pending' THEN a.in_distance END,
        'out_at', CASE WHEN a.out_state = 'pending' THEN a.check_out_at END, 'out_reason', CASE WHEN a.out_state = 'pending' THEN a.out_reason END,
        'out_distance', CASE WHEN a.out_state = 'pending' THEN a.out_distance END,
        'manager', mp.full_name) ORDER BY a.work_date DESC)
      FROM public.hr_attendance a JOIN public.profiles p ON p.id = a.user_id
      LEFT JOIN public.hr_employees he ON he.user_id = a.user_id
      LEFT JOIN public.profiles mp ON mp.id = he.manager_id AND he.manager_id <> auth.uid()
      WHERE (a.in_state = 'pending' OR a.out_state = 'pending') AND ops_private.hr_is_boss(a.user_id)
        AND (a.user_id <> auth.uid() OR public.access_can('hr.manage'))), '[]'::jsonb));
  END IF;

  IF public.access_can('budget.approve') THEN
    out := out || jsonb_build_object('budgets', coalesce((
      SELECT jsonb_agg(jsonb_build_object('year', b.year, 'at', b.updated_at, 'notes', b.notes) ORDER BY b.year)
      FROM public.budgets b WHERE b.status = 'draft'
        AND EXISTS (SELECT 1 FROM public.budget_lines l WHERE l.year = b.year AND l.amount > 0)), '[]'::jsonb));
  END IF;

  IF public.access_can('payroll.approve') THEN
    out := out || jsonb_build_object('payroll', CASE
      WHEN EXISTS (SELECT 1 FROM public.staff_pay s WHERE s.is_active AND (s.base_salary > 0 OR s.allowance > 0))
       AND NOT EXISTS (SELECT 1 FROM public.payroll_runs pr WHERE pr.month = last_month AND pr.status <> 'cancelled')
      THEN jsonb_build_array(jsonb_build_object('month', to_char(last_month, 'YYYY-MM')))
      ELSE '[]'::jsonb END);
  END IF;

  IF public.access_can('ledger.close_year') THEN
    out := out || jsonb_build_object('year_close', CASE
      WHEN NOT EXISTS (SELECT 1 FROM public.fiscal_years f WHERE f.year = last_year AND f.status = 'closed')
       AND EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.entry_date BETWEEN make_date(last_year, 1, 1) AND make_date(last_year, 12, 31))
      THEN jsonb_build_array(jsonb_build_object('year', last_year))
      ELSE '[]'::jsonb END);
  END IF;

  RETURN out;
END $$;
