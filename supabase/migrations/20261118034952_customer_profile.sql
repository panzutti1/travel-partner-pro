-- «العملاء» (owner 2026-11-18): every customer in a sheet and one page per customer with everything about
-- him — bookings, money, instalments, statement, documents, contacts and every movement he made with us.
-- Read-only additions (functions only). Costs / profit only for supplier_costs.view.

CREATE OR REPLACE FUNCTION ops_private.customer_dir_can() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')
      OR public.access_can('finance.view') OR public.access_can('customers.view')
$$;

/** One row per live (not draft) reservation of a customer with its money (internal). */
CREATE OR REPLACE FUNCTION ops_private.customer_res(_party uuid)
RETURNS TABLE(reservation_id uuid, ref text, group_id uuid, created_at timestamptz, created_by uuid, owner_id uuid,
              lead_guest text, cancelled boolean, stage text, kind text, title text, start_date date, end_date date,
              currency text, due numeric, paid numeric, due_date date, pay_way text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT r.id, r.ref, r.group_id, r.created_at, r.created_by, r.owner_id, r.lead_guest,
         r.status = 'cancelled' OR coalesce(hb.stage, '') = 'cancelled',
         coalesce(hb.stage, r.status),
         CASE WHEN hb.kind = 'service' THEN coalesce((SELECT e.service_kind FROM public.reservation_extras e WHERE e.id = hb.extra_id), 'other') ELSE 'hotel' END,
         (SELECT string_agg(DISTINCT CASE WHEN t.line_kind = 'stay' THEN coalesce(a.name, 'فندق')
                                          ELSE coalesce(e.description, tr.route_from || ' ← ' || tr.route_to) END, ' + ')
            FROM public.reservation_line_totals t
            LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
            LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
            LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
            LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
           WHERE t.reservation_id = r.id),
         (SELECT min(ops_private.line_start(t.line_kind, t.line_id)) FROM public.reservation_line_totals t WHERE t.reservation_id = r.id),
         (SELECT max(s.check_out) FROM public.reservation_stays s WHERE s.reservation_id = r.id),
         m.currency, m.due, m.paid, r.customer_due_date, coalesce(r.customer_pay_way, '')
  FROM public.reservations r
  LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
  CROSS JOIN LATERAL ops_private.hb_money(r.id) m
  WHERE r.customer_party_id = _party AND r.status <> 'draft'
$$;

/** The customers sheet. */
CREATE OR REPLACE FUNCTION ops_private.customer_directory() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := ops_private.hb_today();
BEGIN
  IF NOT ops_private.customer_dir_can() THEN
    RAISE EXCEPTION 'صفحة العملاء محتاجة صلاحية العملاء أو الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    WITH c AS (
      SELECT p.* FROM public.parties p WHERE p.is_customer AND p.status <> 'archived'
    ), r AS (
      SELECT x.customer_party_id party, x.id, x.status = 'cancelled' OR coalesce(hb.stage, '') = 'cancelled' cancelled,
             coalesce(hb.stage, x.status) stage, x.created_at,
             (SELECT min(ops_private.line_start(t.line_kind, t.line_id)) FROM public.reservation_line_totals t WHERE t.reservation_id = x.id) start_date,
             m.currency, m.due, m.paid
        FROM public.reservations x
        JOIN c ON c.id = x.customer_party_id
        LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = x.id
        CROSS JOIN LATERAL ops_private.hb_money(x.id) m
       WHERE x.status <> 'draft'
    ), late AS (
      SELECT (SELECT r2.customer_party_id FROM public.reservations r2 WHERE r2.id = i.reservation_ids[1]) party, count(DISTINCT i.anchor_id) n
        FROM public.customer_installments i
       WHERE i.replaced_at IS NULL AND i.due_date < today
         AND (ops_private.inst_state(i.anchor_id)->>'late_count')::int > 0
       GROUP BY 1
    )
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'code', c.code, 'name', c.name, 'is_individual', c.is_individual, 'is_supplier', c.is_supplier,
      'status', c.status, 'is_demo', coalesce(c.is_demo, false),
      'category', (SELECT name FROM public.party_categories WHERE id = c.category_id),
      'contact', (SELECT jsonb_build_object('name', pc.name, 'phone', pc.phone) FROM public.party_contacts pc
                   WHERE pc.party_id = c.id AND pc.is_active AND pc.phone <> '' ORDER BY pc.is_primary DESC, pc.created_at LIMIT 1),
      'payment_mode', c.payment_mode, 'credit_limit', coalesce(c.credit_limit, 0), 'currency', c.default_currency,
      'bookings', (SELECT count(*) FROM r WHERE r.party = c.id AND NOT r.cancelled),
      'live', (SELECT count(*) FROM r WHERE r.party = c.id AND NOT r.cancelled AND r.stage IN ('awaiting', 'hotel_confirmation', 'confirmed')),
      'last_date', (SELECT max(r.start_date) FROM r WHERE r.party = c.id AND NOT r.cancelled),
      'last_booked', (SELECT max(r.created_at) FROM r WHERE r.party = c.id),
      'sold', (SELECT coalesce(jsonb_object_agg(cur, s), '{}') FROM (SELECT r.currency cur, sum(r.due) s FROM r WHERE r.party = c.id AND NOT r.cancelled GROUP BY 1) z),
      'owes', (SELECT coalesce(jsonb_object_agg(cur, s), '{}') FROM (SELECT r.currency cur, sum(greatest(0, r.due - r.paid)) s FROM r WHERE r.party = c.id GROUP BY 1 HAVING sum(greatest(0, r.due - r.paid)) > 0) z),
      'balance', greatest(fin_private.confirmed_credit(c.id, c.default_currency), 0),
      'late', coalesce((SELECT n FROM late WHERE late.party = c.id), 0)
    ) ORDER BY c.name)
    FROM c), '[]'::jsonb);
END $$;

/** Everything about one customer. */
CREATE OR REPLACE FUNCTION ops_private.customer_profile(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; money boolean := public.access_can('supplier_costs.view');
        fin boolean := public.access_can('finance.view') OR public.access_can('receipts.create') OR public.access_can('statements.view');
        today date := ops_private.hb_today(); res jsonb; curs text[]; anchors uuid[];
BEGIN
  IF NOT ops_private.customer_dir_can() THEN
    RAISE EXCEPTION 'صفحة العملاء محتاجة صلاحية العملاء أو الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL OR NOT p.is_customer THEN RAISE EXCEPTION 'العميل مش موجود' USING ERRCODE = '23503'; END IF;

  SELECT array_agg(DISTINCT c) INTO curs FROM (
    SELECT currency c FROM ops_private.customer_res(_party) UNION SELECT p.default_currency::text
    UNION SELECT currency::text FROM public.fin_documents WHERE party_id = _party) z;
  SELECT array_agg(DISTINCT coalesce(group_id, reservation_id)) INTO anchors FROM ops_private.customer_res(_party);

  res := jsonb_build_object(
    'can', jsonb_build_object('money', money, 'balances', fin,
      'statements', public.access_can('statements.view') OR public.access_can('finance.view'),
      'book', public.access_can('hotel_bookings.manage'),
      'deposit', public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create'),
      'credit', public.access_can('receipts.create'),
      'netting', public.access_can('receipts.create') AND p.is_supplier,
      'collect', ops_private.rcv_can(),
      'edit', public.access_can('customers.edit'),
      'docs', public.access_can('customers.edit') OR public.access_can('customers.create') OR public.access_can('hotel_bookings.manage'),
      'supplier_page', ops_private.supplier_dir_can() AND p.is_supplier),
    'party', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'legal_name', coalesce(p.legal_name, ''),
      'category', (SELECT name FROM public.party_categories WHERE id = p.category_id),
      'is_individual', p.is_individual, 'is_supplier', p.is_supplier, 'status', p.status, 'is_demo', coalesce(p.is_demo, false),
      'tax_id', coalesce(p.tax_id, ''), 'commercial_registration', coalesce(p.commercial_registration, ''),
      'address', coalesce(p.address, ''), 'notes', coalesce(p.notes, ''), 'default_currency', p.default_currency,
      'payment_mode', p.payment_mode, 'credit_limit', coalesce(p.credit_limit, 0), 'payment_terms_days', p.payment_terms_days,
      'created_at', p.created_at, 'created_by', (SELECT full_name FROM public.profiles WHERE id = p.created_by)),
    'contacts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'department', c.department, 'phone', c.phone,
                   'email', c.email, 'is_primary', c.is_primary, 'notes', coalesce(c.notes, '')) ORDER BY c.is_primary DESC, c.created_at), '[]')
                   FROM public.party_contacts c WHERE c.party_id = _party AND c.is_active),
    'credit', ops_private.credit_status(_party),
    'balances', (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c, 'balance', b) ORDER BY c), '[]')
                   FROM (SELECT c, greatest(fin_private.confirmed_credit(_party, c::char(3)), 0) b FROM unnest(curs) c) z WHERE b > 0),
    'stats', jsonb_build_object(
      'total', (SELECT count(*) FROM ops_private.customer_res(_party) WHERE NOT cancelled),
      'cancelled', (SELECT count(*) FROM ops_private.customer_res(_party) WHERE cancelled),
      'live', (SELECT count(*) FROM ops_private.customer_res(_party) WHERE NOT cancelled AND stage IN ('awaiting', 'hotel_confirmation', 'confirmed')),
      'in_house', (SELECT count(*) FROM ops_private.customer_res(_party) WHERE NOT cancelled AND stage = 'checked_in'),
      'upcoming', (SELECT count(*) FROM ops_private.customer_res(_party) WHERE NOT cancelled AND start_date >= today),
      'trips', (SELECT count(DISTINCT coalesce(group_id, reservation_id)) FROM ops_private.customer_res(_party) WHERE NOT cancelled),
      'first', (SELECT min(start_date) FROM ops_private.customer_res(_party) WHERE NOT cancelled),
      'last', (SELECT max(start_date) FROM ops_private.customer_res(_party) WHERE NOT cancelled),
      'first_booked', (SELECT min(created_at) FROM ops_private.customer_res(_party)),
      'by_kind', (SELECT coalesce(jsonb_object_agg(kind, n), '{}') FROM (SELECT kind, count(*) n FROM ops_private.customer_res(_party) WHERE NOT cancelled GROUP BY 1) z),
      'by_year', (SELECT coalesce(jsonb_agg(jsonb_build_object('year', y, 'bookings', n) ORDER BY y), '[]')
                    FROM (SELECT extract(year FROM start_date)::int y, count(*) n FROM ops_private.customer_res(_party) WHERE NOT cancelled AND start_date IS NOT NULL GROUP BY 1) yy),
      'top_hotels', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name, 'bookings', n) ORDER BY n DESC, name), '[]')
                       FROM (SELECT a.id, a.name, count(DISTINCT s.reservation_id) n
                               FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
                               JOIN ops_private.customer_res(_party) x ON x.reservation_id = s.reservation_id AND NOT x.cancelled
                              GROUP BY 1, 2 ORDER BY 3 DESC LIMIT 6) t),
      'money', (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'sold', s, 'paid', pd, 'owes', o, 'over', ov,
                  'profit', CASE WHEN money THEN (SELECT sum(t.sell_total - t.cost_total) FROM public.reservation_line_totals t
                                                   JOIN ops_private.customer_res(_party) x ON x.reservation_id = t.reservation_id
                                                  WHERE t.currency = z.currency AND t.status <> 'cancelled' AND NOT x.cancelled) END) ORDER BY currency), '[]')
                  FROM (SELECT currency, sum(due) FILTER (WHERE NOT cancelled) s, sum(paid) pd, sum(greatest(0, due - paid)) o,
                               sum(greatest(0, paid - due)) ov FROM ops_private.customer_res(_party) GROUP BY currency) z)),
    'bookings', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'reservation_id', x.reservation_id, 'ref', x.ref, 'group_id', x.group_id, 'kind', x.kind, 'title', x.title,
                   'guest', x.lead_guest, 'start', x.start_date, 'end', x.end_date, 'stage', x.stage, 'cancelled', x.cancelled,
                   'currency', x.currency, 'due', x.due, 'paid', x.paid, 'owes', greatest(0, x.due - x.paid),
                   'due_date', x.due_date, 'pay_way', x.pay_way, 'created_at', x.created_at,
                   'by', (SELECT full_name FROM public.profiles WHERE id = x.created_by),
                   'owner', (SELECT full_name FROM public.profiles WHERE id = x.owner_id))
                   ORDER BY x.created_at DESC), '[]') FROM (SELECT * FROM ops_private.customer_res(_party) ORDER BY created_at DESC LIMIT 500) x),
    'installments', (SELECT coalesce(jsonb_agg(s || jsonb_build_object('ref', (SELECT ref FROM public.reservations WHERE id = (s->'reservations'->>0)::uuid),
                                                                     'reservation_id', s->'reservations'->>0)), '[]')
                       FROM (SELECT ops_private.inst_state(a) s FROM unnest(anchors) a) z WHERE s IS NOT NULL AND (s->>'left')::numeric > 0),
    'payments', CASE WHEN fin OR public.access_can('hotel_bookings.manage') THEN (
                  SELECT coalesce(jsonb_agg(jsonb_build_object(
                    'id', d.id, 'ref', d.ref, 'kind', d.kind, 'status', d.status, 'date', d.doc_date, 'at', d.created_at,
                    'amount', d.amount, 'currency', d.currency, 'transfer_ref', coalesce(d.transfer_ref, ''),
                    'method', (SELECT name_ar FROM public.payment_methods WHERE id = d.payment_method_id),
                    'account', (SELECT name FROM public.cash_accounts WHERE id = d.cash_account_id),
                    'check', (SELECT ch.status FROM public.fin_transfer_checks ch WHERE ch.document_id = d.id),
                    'refs', (SELECT coalesce(jsonb_agg(DISTINCT r.ref), '[]') FROM public.fin_allocations al JOIN public.reservations r ON r.id = al.reservation_id
                              WHERE al.document_id = d.id AND al.side = 'customer'),
                    'notes', coalesce(nullif(d.notes, ''), d.reason, ''),
                    'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by)) ORDER BY d.doc_date DESC, d.created_at DESC), '[]')
                  FROM (SELECT * FROM public.fin_documents WHERE party_id = _party AND kind <> 'expense' ORDER BY doc_date DESC, created_at DESC LIMIT 300) d)
                ELSE '[]'::jsonb END,
    'notes', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', n.kind, 'date', n.promised_date, 'amount', n.amount, 'currency', n.currency,
                'refs', to_jsonb(n.refs), 'note', n.note, 'at', n.created_at, 'by', (SELECT full_name FROM public.profiles WHERE id = n.created_by))
                ORDER BY n.created_at DESC), '[]')
              FROM (SELECT * FROM public.collection_notes WHERE party_id = _party ORDER BY created_at DESC LIMIT 100) n),
    'requests', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.id, 'ref', t.ref, 'status', t.status, 'amount', t.amount, 'currency', t.currency,
                   'at', t.created_at, 'note', t.description, 'by', (SELECT full_name FROM public.profiles WHERE id = t.requested_by)) ORDER BY t.created_at DESC), '[]')
                   FROM public.transfer_requests t WHERE t.party_id = _party AND t.purpose IN ('customer_withdrawal', 'customer_refund')),
    'web_requests', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', w.id, 'ref', w.ref, 'status', w.status, 'title', w.item_title,
                       'at', w.created_at, 'reservation_id', w.reservation_id) ORDER BY w.created_at DESC), '[]')
                       FROM public.web_booking_requests w WHERE w.party_id = _party),
    'activity', (SELECT coalesce(jsonb_agg(a ORDER BY (a->>'at')::timestamptz DESC), '[]') FROM (
       SELECT a FROM (
         SELECT jsonb_build_object('at', e.created_at, 'type', 'event', 'event', e.event, 'reason', e.reason,
                  'ref', x.ref, 'reservation_id', x.reservation_id, 'by', (SELECT full_name FROM public.profiles WHERE id = e.actor_id)) a, e.created_at at
           FROM public.reservation_events e JOIN ops_private.customer_res(_party) x ON x.reservation_id = e.reservation_id
          WHERE e.event NOT IN ('submitted', 'stay_added', 'extra_added', 'hotel_booking_created', 'service_booking_created',
                                'line_confirmed', 'status_confirmed', 'payment_allocated')
         UNION ALL
         SELECT jsonb_build_object('at', d.created_at, 'type', 'money', 'kind', d.kind, 'status', d.status, 'ref', d.ref,
                  'amount', d.amount, 'currency', d.currency, 'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by)), d.created_at
           FROM public.fin_documents d WHERE d.party_id = _party AND d.kind <> 'expense'
         UNION ALL
         SELECT jsonb_build_object('at', n.created_at, 'type', 'note', 'kind', n.kind, 'reason', n.note, 'date', n.promised_date,
                  'amount', n.amount, 'currency', n.currency, 'by', (SELECT full_name FROM public.profiles WHERE id = n.created_by)), n.created_at
           FROM public.collection_notes n WHERE n.party_id = _party
         UNION ALL
         SELECT jsonb_build_object('at', t.created_at, 'type', 'request', 'kind', t.purpose, 'status', t.status, 'ref', t.ref,
                  'amount', t.amount, 'currency', t.currency, 'by', (SELECT full_name FROM public.profiles WHERE id = t.requested_by)), t.created_at
           FROM public.transfer_requests t WHERE t.party_id = _party AND t.purpose IN ('customer_withdrawal', 'customer_refund')
         UNION ALL
         SELECT jsonb_build_object('at', w.created_at, 'type', 'web', 'status', w.status, 'ref', w.ref, 'reason', w.item_title), w.created_at
           FROM public.web_booking_requests w WHERE w.party_id = _party
       ) u ORDER BY at DESC LIMIT 400) z)
  );
  RETURN res;
END $$;

CREATE OR REPLACE FUNCTION public.customer_directory() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_directory() $$;
CREATE OR REPLACE FUNCTION public.customer_profile(_party uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_profile(_party) $$;

REVOKE ALL ON FUNCTION ops_private.customer_dir_can(), ops_private.customer_res(uuid), ops_private.customer_directory(),
  ops_private.customer_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_directory(), ops_private.customer_profile(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.customer_directory(), public.customer_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_directory(), public.customer_profile(uuid) TO authenticated;
