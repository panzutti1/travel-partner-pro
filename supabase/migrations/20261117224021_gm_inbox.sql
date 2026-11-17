-- «مكتب المدير العام» (owner 2026-11-18): everything waiting for the general manager's decision on one page.
-- Read-only: each part appears only for whoever holds the right that decides it, and the decisions go
-- through the existing RPCs (transfer_request_decide, supplier_bill_decide, hr_leave_decide,
-- hr_attendance_decide) or the existing pages (budgets, payroll, year close).
CREATE OR REPLACE FUNCTION ops_private.gm_inbox() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  out jsonb := '{}'::jsonb;
  last_month date := (date_trunc('month', current_date) - interval '1 month')::date;
  last_year int := extract(year FROM current_date)::int - 1;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول الأول' USING ERRCODE = '42501'; END IF;

  IF public.access_can('transfer_requests.approve') THEN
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

    out := out || jsonb_build_object('bills', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'at') FROM (
        SELECT jsonb_build_object(
          'id', l.id, 'bill', b.ref, 'invoice_no', b.invoice_no, 'supplier', pa.name, 'supplier_id', b.supplier_party_id,
          'currency', b.currency, 'billed', l.billed, 'cost', lt.cost_total, 'over', round(l.billed - coalesce(lt.cost_total, 0), 2),
          'booking', r.ref, 'reservation_id', l.reservation_id, 'status', l.status, 'note', l.decision_note,
          'at', l.created_at) x
        FROM public.supplier_bill_lines l
        JOIN public.supplier_bills b ON b.id = l.invoice_id AND b.status = 'active'
        LEFT JOIN public.reservation_line_totals lt ON lt.line_id = l.line_id
        LEFT JOIN public.parties pa ON pa.id = b.supplier_party_id
        LEFT JOIN public.reservations r ON r.id = l.reservation_id
        WHERE l.status IN ('pending', 'disputed') AND l.billed - coalesce(lt.cost_total, 0) > 0.005) s), '[]'::jsonb));
  END IF;

  IF public.access_can('hr.manage') OR EXISTS (SELECT 1 FROM public.hr_employees WHERE manager_id = auth.uid()) THEN
    out := out || jsonb_build_object('leaves', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', q.id, 'kind', q.kind, 'from', q.from_date, 'to', q.to_date,
        'days', q.days, 'reason', q.reason, 'who', p.full_name, 'user_id', q.user_id, 'at', q.created_at)
        ORDER BY q.from_date)
      FROM public.hr_leave_requests q JOIN public.profiles p ON p.id = q.user_id
      WHERE q.status = 'pending' AND ops_private.hr_is_boss(q.user_id)
        AND NOT (q.user_id = auth.uid() AND EXISTS (SELECT 1 FROM public.hr_employees WHERE user_id = q.user_id AND manager_id IS NOT NULL))), '[]'::jsonb));
    out := out || jsonb_build_object('attendance', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'day', a.work_date, 'who', p.full_name, 'user_id', a.user_id,
        'in_at', CASE WHEN a.in_state = 'pending' THEN a.check_in_at END, 'in_reason', CASE WHEN a.in_state = 'pending' THEN a.in_reason END,
        'in_distance', CASE WHEN a.in_state = 'pending' THEN a.in_distance END,
        'out_at', CASE WHEN a.out_state = 'pending' THEN a.check_out_at END, 'out_reason', CASE WHEN a.out_state = 'pending' THEN a.out_reason END,
        'out_distance', CASE WHEN a.out_state = 'pending' THEN a.out_distance END) ORDER BY a.work_date DESC)
      FROM public.hr_attendance a JOIN public.profiles p ON p.id = a.user_id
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
REVOKE ALL ON FUNCTION ops_private.gm_inbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.gm_inbox() TO authenticated;

CREATE OR REPLACE FUNCTION public.gm_inbox() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT ops_private.gm_inbox() $$;
REVOKE ALL ON FUNCTION public.gm_inbox() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gm_inbox() TO authenticated;
