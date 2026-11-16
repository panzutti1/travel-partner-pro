-- «الموردين»: every supplier (contracted / outside, hotels, intermediaries, service companies, those who
-- are customers too) in one list, and a full profile per supplier (owner's request 2026-11-16).
CREATE OR REPLACE FUNCTION ops_private.supplier_dir_can()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('suppliers.view') OR public.access_can('hotel_bookings.manage')
      OR public.access_can('finance.view') OR public.access_can('hotels.manage')
$$;

-- Start day of a booking line (stay check-in / service date).
CREATE OR REPLACE FUNCTION ops_private.line_start(_kind text, _line uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _kind = 'stay' THEN (SELECT check_in FROM public.reservation_stays WHERE id = _line)
              ELSE (SELECT service_date FROM public.reservation_extras WHERE id = _line) END
$$;

CREATE OR REPLACE FUNCTION ops_private.supplier_directory()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE money boolean := public.access_can('supplier_costs.view'); res jsonb;
BEGIN
  IF NOT ops_private.supplier_dir_can() THEN
    RAISE EXCEPTION 'صفحة الموردين محتاجة صلاحية الموردين أو الحجوزات' USING ERRCODE = '42501';
  END IF;
  WITH sup AS (
    SELECT p.* FROM public.parties p
     WHERE p.is_supplier OR EXISTS (SELECT 1 FROM public.accommodations a WHERE a.supplier_party_id = p.id OR a.intermediary_party_id = p.id)
  ), lines AS (
    SELECT t.supplier_party_id sid, t.reservation_id, t.status, t.currency, t.cost_total, t.line_kind, t.line_id,
           hb.stage
      FROM public.reservation_line_totals t
      JOIN public.reservations r ON r.id = t.reservation_id AND r.status <> 'draft'
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = t.reservation_id
     WHERE t.supplier_party_id IN (SELECT id FROM sup)
  ), owed AS (
    SELECT supplier_id sid, jsonb_object_agg(currency, rem) o
      FROM (SELECT supplier_id, currency, sum(remaining) rem FROM ops_private.supplier_payables()
             WHERE money GROUP BY 1, 2 HAVING sum(remaining) > 0) x GROUP BY 1
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', p.id, 'code', p.code, 'name', p.name, 'category', c.name, 'types', to_jsonb(p.supplier_types),
      'is_customer', p.is_customer, 'is_individual', p.is_individual, 'status', p.status, 'is_demo', p.is_demo,
      'contact', (SELECT jsonb_build_object('name', pc.name, 'phone', pc.phone) FROM public.party_contacts pc
                   WHERE pc.party_id = p.id AND pc.is_active ORDER BY pc.is_primary DESC, (pc.phone <> '') DESC, pc.created_at LIMIT 1),
      'hotels', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'city', d.name, 'stars', a.stars,
                          'contract_mode', a.contract_mode, 'cover_path', a.cover_path,
                          'role', CASE WHEN a.supplier_party_id = p.id THEN 'owner' ELSE 'agent' END) ORDER BY a.name), '[]')
                   FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
                  WHERE (a.supplier_party_id = p.id OR a.intermediary_party_id = p.id)),
      'services', (SELECT coalesce(jsonb_agg(DISTINCT s.kind), '[]') FROM public.supplier_services s WHERE s.party_id = p.id AND s.is_active),
      'offers', (SELECT count(*) FROM public.service_offers o WHERE o.supplier_party_id = p.id AND o.is_active),
      'contracted', EXISTS (SELECT 1 FROM public.accommodations a WHERE a.contract_mode = 'contracted'
                             AND (a.supplier_party_id = p.id OR a.intermediary_party_id = p.id))
                    OR EXISTS (SELECT 1 FROM public.service_offers o WHERE o.supplier_party_id = p.id AND o.is_active),
      'bookings', (SELECT count(DISTINCT l.reservation_id) FROM lines l WHERE l.sid = p.id AND l.status <> 'cancelled'),
      'live', (SELECT count(DISTINCT l.reservation_id) FROM lines l WHERE l.sid = p.id AND l.status <> 'cancelled'
                 AND l.stage IN ('awaiting', 'hotel_confirmation', 'confirmed')),
      'last_date', (SELECT max(ops_private.line_start(l.line_kind, l.line_id)) FROM lines l WHERE l.sid = p.id AND l.status <> 'cancelled'),
      'owed', CASE WHEN money THEN coalesce((SELECT o FROM owed WHERE owed.sid = p.id), '{}') END
    ) ORDER BY p.is_demo, p.name), '[]')
    INTO res
    FROM sup p LEFT JOIN public.party_categories c ON c.id = p.category_id;
  RETURN res;
END $$;

CREATE OR REPLACE FUNCTION ops_private.supplier_profile(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; money boolean := public.access_can('supplier_costs.view');
        fin boolean := public.access_can('finance.view') OR public.access_can('statements.view');
        acct boolean := public.access_can('finance.view') OR public.access_can('suppliers.edit');
        res jsonb; bal jsonb; book jsonb; stats jsonb; terms jsonb;
BEGIN
  IF NOT ops_private.supplier_dir_can() THEN
    RAISE EXCEPTION 'صفحة الموردين محتاجة صلاحية الموردين أو الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'المورد مش موجود' USING ERRCODE = '23503'; END IF;

  -- bookings with this supplier (newest start first)
  WITH l AS (
    SELECT t.*, r.ref, r.customer_party_id, r.lead_guest, hb.stage, ops_private.line_start(t.line_kind, t.line_id) start_date,
           CASE WHEN t.line_kind = 'stay' THEN (SELECT s.check_out FROM public.reservation_stays s WHERE s.id = t.line_id) END end_date,
           CASE WHEN t.line_kind = 'stay' THEN (SELECT a.name FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id WHERE s.id = t.line_id)
                ELSE (SELECT e.description FROM public.reservation_extras e WHERE e.id = t.line_id) END title,
           CASE WHEN t.line_kind = 'stay' THEN 'hotel' ELSE (SELECT e.service_kind FROM public.reservation_extras e WHERE e.id = t.line_id) END kind
      FROM public.reservation_line_totals t
      JOIN public.reservations r ON r.id = t.reservation_id AND r.status <> 'draft'
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = t.reservation_id
     WHERE t.supplier_party_id = _party
  )
  SELECT
    (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'reservation_id', l.reservation_id, 'ref', l.ref, 'kind', l.kind, 'title', l.title,
        'customer', (SELECT name FROM public.parties WHERE id = l.customer_party_id), 'guest', l.lead_guest,
        'start', l.start_date, 'end', l.end_date, 'stage', coalesce(l.stage, l.status), 'cancelled', l.status = 'cancelled',
        'currency', l.currency, 'sell', l.sell_total,
        'cost', CASE WHEN money THEN l.cost_total END,
        'paid', CASE WHEN money THEN fin_private.sup_paid(l.reservation_id, _party, l.currency) END)
        ORDER BY l.start_date DESC NULLS LAST, l.ref DESC), '[]')
       FROM (SELECT * FROM l ORDER BY start_date DESC NULLS LAST LIMIT 200) l),
    jsonb_build_object(
      'total', (SELECT count(DISTINCT reservation_id) FROM l WHERE status <> 'cancelled'),
      'cancelled', (SELECT count(DISTINCT reservation_id) FROM l WHERE status = 'cancelled'),
      'live', (SELECT count(DISTINCT reservation_id) FROM l WHERE status <> 'cancelled' AND stage IN ('awaiting','hotel_confirmation','confirmed')),
      'in_house', (SELECT count(DISTINCT reservation_id) FROM l WHERE status <> 'cancelled' AND stage = 'checked_in'),
      'upcoming', (SELECT count(DISTINCT reservation_id) FROM l WHERE status <> 'cancelled' AND start_date >= ops_private.hb_today()),
      'first', (SELECT min(start_date) FROM l WHERE status <> 'cancelled'),
      'last', (SELECT max(start_date) FROM l WHERE status <> 'cancelled'),
      'nights', (SELECT coalesce(sum((SELECT (s.check_out - s.check_in) * (SELECT coalesce(sum(qty), 0) FROM public.reservation_stay_rooms x WHERE x.stay_id = s.id)
                                       FROM public.reservation_stays s WHERE s.id = l.line_id)), 0)
                   FROM l WHERE l.line_kind = 'stay' AND status <> 'cancelled'),
      'by_kind', (SELECT coalesce(jsonb_object_agg(kind, n), '{}') FROM (SELECT kind, count(*) n FROM l WHERE status <> 'cancelled' GROUP BY kind) k),
      'by_year', (SELECT coalesce(jsonb_agg(jsonb_build_object('year', y, 'bookings', n) ORDER BY y), '[]')
                    FROM (SELECT extract(year FROM start_date)::int y, count(DISTINCT reservation_id) n FROM l
                           WHERE status <> 'cancelled' AND start_date IS NOT NULL GROUP BY 1) yy),
      'money', (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'sell', s, 'cost', CASE WHEN money THEN c END,
                                                             'profit', CASE WHEN money THEN s - c END) ORDER BY currency), '[]')
                  FROM (SELECT currency, sum(sell_total) s, sum(cost_total) c FROM l WHERE status <> 'cancelled' GROUP BY currency) m))
    INTO book, stats;

  IF fin THEN
    bal := fin_private.party_balances(_party);
  END IF;

  SELECT jsonb_build_object('hotel_pay', t.hotel_pay, 'hotel_max_pct', t.hotel_max_pct, 'min_prepay_pct', t.min_prepay_pct,
                            'schedule', coalesce(t.supplier_schedule, '[]'), 'notes', coalesce(t.notes, ''),
                            'arrival_account', (SELECT name FROM public.cash_accounts WHERE id = t.arrival_account_id))
    INTO terms FROM public.payment_terms t WHERE t.party_id = _party;

  res := jsonb_build_object(
    'can', jsonb_build_object('money', money, 'balances', fin, 'accounts', acct,
                              'edit', public.access_can('suppliers.edit') OR public.access_can('customers.edit'),
                              'hotels', public.access_can('hotels.manage')),
    'party', jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'legal_name', coalesce(p.legal_name, ''),
      'category', (SELECT name FROM public.party_categories WHERE id = p.category_id),
      'types', to_jsonb(p.supplier_types), 'is_supplier', p.is_supplier, 'is_customer', p.is_customer,
      'is_individual', p.is_individual, 'status', p.status, 'is_demo', p.is_demo,
      'tax_id', coalesce(p.tax_id, ''), 'commercial_registration', coalesce(p.commercial_registration, ''),
      'address', coalesce(p.address, ''), 'notes', coalesce(p.notes, ''), 'default_currency', p.default_currency,
      'payment_mode', p.payment_mode, 'credit_limit', p.credit_limit, 'payment_due_days', p.payment_due_days,
      'created_at', p.created_at, 'updated_at', p.updated_at,
      'created_by', (SELECT full_name FROM public.profiles WHERE id = p.created_by)),
    'contacts', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', c.name, 'department', c.department, 'phone', c.phone,
                   'email', c.email, 'is_primary', c.is_primary, 'notes', coalesce(c.notes, '')) ORDER BY c.is_primary DESC, c.created_at), '[]')
                   FROM public.party_contacts c WHERE c.party_id = _party AND c.is_active),
    'payout_accounts', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', a.kind, 'label', a.label, 'holder', a.holder_name,
                   'bank', a.bank_name, 'branch', a.branch, 'currency', a.currency, 'is_default', a.is_default,
                   'account', CASE WHEN acct THEN coalesce(nullif(a.account_number, ''), nullif(a.iban, ''), nullif(a.wallet_number, ''), a.instapay_address)
                                   ELSE '••••' || right(coalesce(nullif(a.account_number, ''), nullif(a.iban, ''), nullif(a.wallet_number, ''), a.instapay_address, ''), 4) END,
                   'iban', CASE WHEN acct THEN a.iban END, 'swift', CASE WHEN acct THEN a.swift END) ORDER BY a.is_default DESC, a.created_at), '[]')
                   FROM public.party_payout_accounts a WHERE a.party_id = _party AND a.is_active),
    'hotels', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'city', d.name, 'stars', a.stars,
                   'contract_mode', a.contract_mode, 'cover_path', a.cover_path, 'status', a.status, 'phone', coalesce(a.phone, ''),
                   'role', CASE WHEN a.supplier_party_id = _party THEN 'owner' ELSE 'agent' END,
                   'agent', CASE WHEN a.supplier_party_id = _party AND a.intermediary_party_id IS NOT NULL
                                 THEN (SELECT name FROM public.parties WHERE id = a.intermediary_party_id) END) ORDER BY a.name), '[]')
                 FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
                WHERE a.supplier_party_id = _party OR a.intermediary_party_id = _party),
    'services', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', s.kind, 'title', s.title, 'countries', to_jsonb(s.countries),
                   'from', coalesce(s.route_from, ''), 'to', coalesce(s.route_to, ''), 'notes', coalesce(s.notes, ''),
                   'stops', coalesce(s.stops, '[]'), 'schedules', coalesce(s.schedules, '[]')) ORDER BY s.kind, s.title), '[]')
                   FROM public.supplier_services s WHERE s.party_id = _party AND s.is_active),
    'offers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'title', o.title, 'currency', o.currency,
                   'pricing', o.pricing, 'sell', o.sell_price, 'from', o.valid_from, 'to', o.valid_to, 'active', o.is_active,
                   'cost', CASE WHEN money THEN (SELECT cost FROM public.service_offer_costs WHERE offer_id = o.id) END)
                   ORDER BY o.is_active DESC, o.kind, o.title), '[]')
                 FROM public.service_offers o WHERE o.supplier_party_id = _party),
    'terms', terms,
    'requirements', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', q.kind, 'label', q.label, 'per', q.per, 'required', q.required)
                       ORDER BY q.kind, q.sort_no), '[]')
                       FROM public.service_requirements q WHERE q.party_id = _party AND q.is_active),
    'stats', stats,
    'bookings', book,
    'balances', bal,
    'payables', CASE WHEN money THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', x.reservation_id, 'ref', x.ref,
                   'title', x.title, 'customer', x.customer_name, 'start', x.start_date, 'currency', x.currency, 'cost', x.cost,
                   'paid', x.paid, 'requested', x.requested, 'remaining', x.remaining, 'due_date', x.due_date) ORDER BY x.due_date NULLS LAST), '[]')
                   FROM ops_private.supplier_payables() x WHERE x.supplier_id = _party AND x.remaining > 0) END,
    'bills', CASE WHEN money THEN (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', b.ref, 'invoice_no', b.invoice_no,
                   'date', b.invoice_date, 'currency', b.currency, 'total', b.total, 'status', b.status) ORDER BY b.invoice_date DESC), '[]')
                   FROM (SELECT * FROM public.supplier_bills WHERE supplier_party_id = _party ORDER BY invoice_date DESC LIMIT 20) b) END
  );
  RETURN res;
END $$;

REVOKE ALL ON FUNCTION ops_private.supplier_dir_can(), ops_private.line_start(text, uuid),
  ops_private.supplier_directory(), ops_private.supplier_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_dir_can(), ops_private.line_start(text, uuid),
  ops_private.supplier_directory(), ops_private.supplier_profile(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.supplier_directory()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.supplier_directory() $$;
CREATE OR REPLACE FUNCTION public.supplier_profile(_party uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.supplier_profile(_party) $$;
REVOKE ALL ON FUNCTION public.supplier_directory(), public.supplier_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_directory(), public.supplier_profile(uuid) TO authenticated;
