-- «مطالبة تحصيل» (owner 2026-11-19): what a customer owes us — for some bookings (the booking page) or the whole
-- account (the customer page) — or what a supplier owes us back (paid above the cost / a cancelled booking's money),
-- booking by booking, ready to become the PDF sent on WhatsApp. Read-only, nothing stored. A transfer still waiting
-- for finance is not counted as paid (shown apart); the customer's confirmed balance with us is shown as a deduction.
CREATE OR REPLACE FUNCTION ops_private.collection_request(_party uuid, _side text, _reservations uuid[]) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; side text := coalesce(nullif(_side, ''), 'customer'); lines jsonb; groups jsonb;
BEGIN
  IF side NOT IN ('customer', 'supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF side = 'supplier' THEN
    IF NOT public.access_can('supplier_costs.view') THEN RAISE EXCEPTION 'مطالبة المورد تحتاج صلاحية التكاليف' USING ERRCODE = '42501'; END IF;
  ELSIF NOT (public.access_can('finance.view') OR public.access_can('receipts.create')
             OR (_reservations IS NOT NULL AND public.access_can('hotel_bookings.manage'))) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  IF _reservations IS NOT NULL THEN
    SELECT r.customer_party_id INTO _party FROM public.reservations r WHERE r.id = _reservations[1];
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة غير موجودة' USING ERRCODE = '23503'; END IF;

  IF side = 'customer' THEN
    SELECT coalesce(jsonb_agg(l ORDER BY l->>'start', l->>'ref'), '[]') INTO lines FROM (
      SELECT jsonb_build_object('reservation_id', r.id, 'ref', r.ref, 'currency', m.currency,
        'title', t.title, 'start', t.ci, 'end', t.co,
        'total', m.due, 'paid', m.paid - pend.v, 'pending', pend.v, 'remaining', m.due - (m.paid - pend.v),
        'due_date', r.customer_due_date) l
      FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
      CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
      CROSS JOIN LATERAL (SELECT coalesce(sum(al.amount), 0) v FROM public.fin_allocations al
                           WHERE al.reservation_id = r.id AND al.status = 'active' AND al.side IN ('customer', 'direct')
                             AND fin_private.transfer_state(al.document_id) = 'pending') pend
      CROSS JOIN LATERAL (
        SELECT coalesce(a.name, nullif(e.details->>'hotel_name', ''), e.description, '') title,
               coalesce(s.check_in, ops_private.as_date(e.details->>'check_in'), e.service_date) ci,
               coalesce(s.check_out, ops_private.as_date(e.details->>'check_out'), e.service_date) co
        FROM (SELECT 1) one
        LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
        LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
        LEFT JOIN public.reservation_extras e ON e.id = b.extra_id) t
      WHERE r.customer_party_id = p.id AND r.status <> 'draft' AND b.stage <> 'cancelled'
        AND (_reservations IS NULL OR r.id = ANY (_reservations))
        AND m.due - (m.paid - pend.v) > 0.009
    ) q;
  ELSE
    SELECT coalesce(jsonb_agg(l ORDER BY l->>'start', l->>'ref'), '[]') INTO lines FROM (
      SELECT jsonb_build_object('reservation_id', r.id, 'ref', r.ref, 'currency', x.currency,
        'title', coalesce((SELECT a.name FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
                            WHERE s.reservation_id = r.id LIMIT 1),
                          (SELECT coalesce(nullif(e.details->>'hotel_name', ''), e.description) FROM public.reservation_extras e
                            WHERE e.reservation_id = r.id LIMIT 1), ''),
        'start', ops_private.hb_start(r.id), 'end', NULL,
        'total', coalesce(x.due, 0), 'paid', x.paid, 'pending', 0, 'remaining', x.paid - coalesce(x.due, 0),
        'due_date', NULL, 'cancelled', r.status = 'cancelled') l
      FROM (SELECT DISTINCT t.reservation_id rid, t.currency FROM public.reservation_line_totals t WHERE t.supplier_party_id = p.id) k
      JOIN public.reservations r ON r.id = k.rid
      CROSS JOIN LATERAL (SELECT k.currency, fin_private.sup_due(k.rid, p.id, k.currency) due,
                                 fin_private.sup_paid(k.rid, p.id, k.currency) paid) x
      WHERE x.paid - coalesce(x.due, 0) > 0.009
    ) q;
  END IF;

  SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c.cur,
           'lines', (SELECT jsonb_agg(l) FROM jsonb_array_elements(lines) l WHERE l->>'currency' = c.cur),
           'owed', (SELECT sum((l->>'remaining')::numeric) FROM jsonb_array_elements(lines) l WHERE l->>'currency' = c.cur),
           'pending', (SELECT sum((l->>'pending')::numeric) FROM jsonb_array_elements(lines) l WHERE l->>'currency' = c.cur),
           'credit', CASE WHEN side = 'customer' AND _reservations IS NULL THEN greatest(fin_private.confirmed_credit(p.id, c.cur), 0) ELSE 0 END)
           ORDER BY c.cur), '[]')
    INTO groups
    FROM (SELECT DISTINCT l->>'currency' cur FROM jsonb_array_elements(lines) l) c;

  RETURN jsonb_build_object('side', side, 'today', ops_private.hb_today(),
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
      'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> ''
                 ORDER BY c.is_primary DESC, c.created_at LIMIT 1)),
    'groups', groups);
END $$;
CREATE OR REPLACE FUNCTION public.collection_request(_party uuid DEFAULT NULL, _side text DEFAULT 'customer', _reservations uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.collection_request(_party, _side, _reservations) $$;
REVOKE ALL ON FUNCTION ops_private.collection_request(uuid, text, uuid[]), public.collection_request(uuid, text, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.collection_request(uuid, text, uuid[]), public.collection_request(uuid, text, uuid[]) TO authenticated;
