-- «إيصالات صرف نقدية» (owner 2026-11-22): every money-out of a cashbox (supplier payments, expenses/salaries,
-- customer refunds), with who we paid, who handed it out, the cashbox and the bookings it settled, so a cash
-- disbursement receipt can be printed for each. Read-only mirror of cash_receipts.
CREATE OR REPLACE FUNCTION ops_private.cash_payments(_from date, _to date, _reservations uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _reservations IS NULL THEN
    IF NOT (public.access_can('finance.view') OR public.access_can('receipts.create')) THEN
      RAISE EXCEPTION 'إيصالات الصرف للحسابات' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (public.access_can('finance.view') OR public.access_can('receipts.create') OR public.access_can('hotel_bookings.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT coalesce(jsonb_agg(x ORDER BY x->>'date' DESC, x->>'ref' DESC), '[]') FROM (
      SELECT jsonb_build_object(
        'id', d.id, 'ref', d.ref, 'kind', d.kind, 'date', d.doc_date, 'created_at', d.created_at,
        'amount', d.amount, 'currency', d.currency, 'status', d.status,
        'account', ca.name, 'method', pm.name_ar,
        'payee', coalesce(p.name, nullif(btrim(d.counterparty_name), ''), ''),
        'party', CASE WHEN p.id IS NULL THEN NULL ELSE jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                   'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> ''
                              ORDER BY c.is_primary DESC, c.created_at LIMIT 1)) END,
        'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by),
        'notes', d.notes,
        'bookings', (SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', r.id, 'ref', r.ref, 'amount', al.amount,
                       'title', coalesce((SELECT a.name FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
                                           WHERE s.reservation_id = r.id LIMIT 1),
                                         (SELECT coalesce(nullif(e.details->>'hotel_name', ''), e.description) FROM public.reservation_extras e
                                           WHERE e.reservation_id = r.id LIMIT 1), '')) ORDER BY r.ref), '[]')
                     FROM public.fin_allocations al JOIN public.reservations r ON r.id = al.reservation_id
                     WHERE al.document_id = d.id AND al.status = 'active')
      ) x
      FROM public.fin_documents d
      JOIN public.cash_accounts ca ON ca.id = d.cash_account_id AND ca.kind = 'cashbox'
      LEFT JOIN public.parties p ON p.id = d.party_id
      LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
      WHERE d.kind IN ('supplier_payment', 'expense', 'customer_refund') AND d.status IN ('posted', 'reversed')
        AND (_from IS NULL OR d.doc_date >= _from) AND (_to IS NULL OR d.doc_date <= _to)
        AND (_reservations IS NULL OR EXISTS (SELECT 1 FROM public.fin_allocations al
              WHERE al.document_id = d.id AND al.reservation_id = ANY (_reservations)))
    ) q
  );
END $$;
CREATE OR REPLACE FUNCTION public.cash_payments(_from date DEFAULT NULL, _to date DEFAULT NULL, _reservations uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.cash_payments(_from, _to, _reservations) $$;
REVOKE ALL ON FUNCTION ops_private.cash_payments(date, date, uuid[]), public.cash_payments(date, date, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cash_payments(date, date, uuid[]), public.cash_payments(date, date, uuid[]) TO authenticated;
