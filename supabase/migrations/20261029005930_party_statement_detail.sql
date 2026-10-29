-- Detailed statement of account (كشف حساب تفصيلي) for a customer or a supplier in one currency:
-- party facts, totals, every booking with its hotel / service, dates, rooms and receiver names,
-- and every money movement with method, account, transfer number and the bookings it paid.
-- The running ledger stays fin_private.party_statement; this adds the detail around it.

CREATE OR REPLACE FUNCTION ops_private.party_statement_detail(_party uuid, _side text, _currency text, _from date, _to date)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.parties; cur text := upper(btrim(coalesce(_currency, ''))); bookings jsonb; moves jsonb;
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'كشف الحساب يحتاج صلاحية كشوف الحساب' USING ERRCODE = '42501';
  END IF;
  IF _side NOT IN ('customer', 'supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF _side = 'supplier' AND NOT public.access_can('supplier_costs.view') THEN
    RAISE EXCEPTION 'كشف حساب المورد يحتاج صلاحية رؤية التكاليف' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة غير موجودة' USING ERRCODE = '23503'; END IF;

  -- bookings of this party in this currency (customer: what they bought; supplier: lines they supply)
  WITH res AS (
    SELECT r.*,
      (SELECT min(x) FROM (SELECT s.check_in x FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.status <> 'cancelled'
                           UNION ALL SELECT t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = r.id AND t.status <> 'cancelled'
                           UNION ALL SELECT e.service_date FROM public.reservation_extras e WHERE e.reservation_id = r.id AND e.status <> 'cancelled') q) AS first_date
    FROM public.reservations r
    WHERE r.status <> 'draft'
      AND EXISTS (SELECT 1 FROM public.reservation_line_totals lt WHERE lt.reservation_id = r.id AND lt.currency = cur
                  AND ((_side = 'customer' AND r.customer_party_id = _party) OR (_side = 'supplier' AND lt.supplier_party_id = _party)))
  ), sel AS (
    SELECT res.*, coalesce(res.first_date, res.created_at::date) AS d FROM res
    WHERE (_from IS NULL OR coalesce(res.first_date, res.created_at::date) >= _from)
      AND (_to IS NULL OR coalesce(res.first_date, res.created_at::date) <= _to)
  )
  SELECT coalesce(jsonb_agg(b ORDER BY b->>'date', b->>'ref'), '[]') INTO bookings FROM (
    SELECT jsonb_build_object(
      'id', sel.id, 'ref', sel.ref, 'date', sel.d, 'status', sel.status,
      'stage', (SELECT hb.stage FROM public.hotel_bookings hb WHERE hb.reservation_id = sel.id),
      'customer', CASE WHEN _side = 'supplier' THEN (SELECT name FROM public.parties WHERE id = sel.customer_party_id) END,
      'lead_guest', sel.lead_guest, 'created_at', sel.created_at,
      'lines', (
        SELECT coalesce(jsonb_agg(l ORDER BY l->>'date'), '[]') FROM (
          SELECT jsonb_build_object('kind', 'stay', 'title', a.name, 'date', s.check_in, 'check_in', s.check_in, 'check_out', s.check_out,
                   'nights', s.check_out - s.check_in, 'meal_plan', s.meal_plan, 'status', s.status, 'confirmation', s.hotel_confirmation_no,
                   'rooms', (SELECT coalesce(jsonb_agg(jsonb_build_object('type', t.name_ar, 'code', rm.room_type_code, 'qty', rm.qty,
                                      'names', to_jsonb(rm.guest_names[1:rm.qty])) ORDER BY t.sort_order), '[]')
                             FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = s.id)) AS l
          FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
          WHERE s.reservation_id = sel.id AND s.currency = cur AND (_side = 'customer' OR s.supplier_party_id = _party)
          UNION ALL
          SELECT jsonb_build_object('kind', 'extra', 'title', e.description, 'service_kind', e.service_kind, 'date', e.service_date,
                   'persons', e.persons, 'names', to_jsonb(e.guest_names), 'status', e.status, 'confirmation', e.confirmation_no, 'details', e.details)
          FROM public.reservation_extras e
          WHERE e.reservation_id = sel.id AND e.currency = cur AND (_side = 'customer' OR e.supplier_party_id = _party)
          UNION ALL
          SELECT jsonb_build_object('kind', 'transfer', 'title', concat_ws(' ← ', nullif(t.route_from, ''), nullif(t.route_to, '')),
                   'date', t.service_date, 'seats', t.seats, 'status', t.status, 'confirmation', t.confirmation_no)
          FROM public.reservation_transfers t
          WHERE t.reservation_id = sel.id AND t.currency = cur AND (_side = 'customer' OR t.supplier_party_id = _party)
        ) z),
      'amount', CASE WHEN _side = 'customer' THEN fin_private.cust_due(sel.id, cur)
                     ELSE coalesce((SELECT sum(lt.cost_total) FROM public.reservation_line_totals lt
                                     WHERE lt.reservation_id = sel.id AND lt.supplier_party_id = _party AND lt.currency = cur), 0) END,
      'paid', coalesce((SELECT sum(al.amount) FROM public.fin_allocations al
                         WHERE al.reservation_id = sel.id AND al.currency = cur AND al.status = 'active'
                           AND CASE WHEN _side = 'customer' THEN al.side IN ('customer', 'direct')
                                    ELSE al.side IN ('supplier', 'direct') AND al.supplier_party_id = _party END), 0)
    ) AS b
    FROM sel
  ) x;

  -- money movements: receipts / refunds (customer) or payments / refunds (supplier), and their reversals
  SELECT coalesce(jsonb_agg(m ORDER BY m->>'date', m->>'created_at'), '[]') INTO moves FROM (
    SELECT jsonb_build_object(
      'id', d.id, 'ref', d.ref, 'kind', d.kind, 'date', d.doc_date, 'created_at', d.created_at, 'status', d.status,
      'reversal_of', o.ref,
      'direction', CASE
        WHEN _side = 'customer' AND (d.kind IN ('receipt', 'direct_payment') OR (d.kind = 'reversal' AND o.kind = 'customer_refund')) THEN 'in'
        WHEN _side = 'customer' THEN 'out'
        WHEN d.kind IN ('supplier_payment', 'direct_payment') OR (d.kind = 'reversal' AND o.kind = 'supplier_refund') THEN 'out'
        ELSE 'in' END,
      'amount', d.amount, 'method', pm.name_ar, 'method_kind', pm.kind, 'account', ca.name, 'account_kind', ca.kind,
      'transfer_ref', d.transfer_ref, 'counterparty', d.counterparty_name, 'notes', d.notes,
      'check', (SELECT tc.status FROM public.fin_transfer_checks tc WHERE tc.document_id = d.id ORDER BY tc.created_at DESC LIMIT 1),
      'bookings', (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', r.ref, 'amount', al.amount) ORDER BY r.ref), '[]')
                     FROM public.fin_allocations al JOIN public.reservations r ON r.id = al.reservation_id
                    WHERE al.document_id = d.id AND al.status = 'active'),
      'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by)
    ) AS m
    FROM public.fin_documents d
    LEFT JOIN public.fin_documents o ON o.id = d.reversal_of
    LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
    LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
    WHERE d.currency = cur AND d.status IN ('posted', 'reversed')
      AND (_from IS NULL OR d.doc_date >= _from) AND (_to IS NULL OR d.doc_date <= _to)
      AND CASE WHEN _side = 'customer' THEN
            d.party_id = _party AND (d.kind IN ('receipt', 'direct_payment', 'customer_refund')
                                     OR (d.kind = 'reversal' AND o.kind IN ('receipt', 'direct_payment', 'customer_refund')))
          ELSE
            (d.kind IN ('supplier_payment', 'supplier_refund') AND d.party_id = _party)
            OR (d.kind = 'direct_payment' AND d.supplier_party_id = _party)
            OR (d.kind = 'reversal' AND ((o.kind IN ('supplier_payment', 'supplier_refund') AND o.party_id = _party)
                                         OR (o.kind = 'direct_payment' AND o.supplier_party_id = _party)))
          END
  ) y;

  RETURN jsonb_build_object(
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'mode', p.payment_mode, 'credit_limit', p.credit_limit,
               'is_customer', p.is_customer, 'is_supplier', p.is_supplier, 'payment_days', p.payment_due_days,
               'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> ''
                          ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
               'email', (SELECT c.email FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND coalesce(c.email, '') <> ''
                          ORDER BY c.is_primary DESC, c.created_at LIMIT 1)),
    'side', _side, 'currency', cur, 'from', _from, 'to', _to, 'generated_at', now(),
    'bookings', bookings, 'moves', moves);
END $function$;
REVOKE ALL ON FUNCTION ops_private.party_statement_detail(uuid, text, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_statement_detail(uuid, text, text, date, date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.party_statement_detail(_party uuid, _side text, _currency text, _from date DEFAULT NULL, _to date DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.party_statement_detail(_party, _side, _currency, _from, _to) $$;
REVOKE ALL ON FUNCTION public.party_statement_detail(uuid, text, text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_statement_detail(uuid, text, text, date, date) TO authenticated, service_role;
