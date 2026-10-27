-- Part 2 of «حجوزات أخرى»: unified board, detail and transfer list for hotel + service bookings, grants.
-- ---------------------------------------------------------------- board for both kinds
CREATE FUNCTION ops_private.booking_board(_kind text, _q text) RETURNS TABLE(
  reservation_id uuid, kind text, ref text, stage text, section text, created_at timestamptz, created_by_name text,
  customer_id uuid, customer_name text, customer_phone text, customer_mode text,
  title text, subtitle text, cover_path text, service_kind text, start_date date, end_date date, nights int, meal_plan text,
  rooms jsonb, rooms_count int, names_complete boolean, currency text, due numeric, paid numeric, outstanding numeric,
  confirmation_no text, checked_in_at timestamptz, refunded_at timestamptz,
  pending_transfers int, rejected_transfers int, credit_hold text, credit_approved boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := ops_private.hb_today(); nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  WITH x AS (
    SELECT b.reservation_id AS rid, b.kind AS k, b.stage AS st, b.stay_id, b.extra_id, b.checked_in_at AS cia, b.refunded_at AS rfa,
           b.credit_approved_at, r.ref AS rref, r.customer_party_id AS cid, r.created_at AS rcreated, r.created_by AS rcreator,
           coalesce(s.check_in, e.service_date) AS sd, coalesce(s.check_out, e.service_date) AS ed,
           s.meal_plan AS mp, coalesce(s.currency, e.currency)::text AS cur,
           coalesce(nullif(s.hotel_confirmation_no, ''), e.confirmation_no, '') AS conf,
           coalesce(h.name, e.description) AS ttl,
           CASE WHEN b.kind = 'service' THEN sp.name ELSE concat_ws('، ', dd.name, g.name) END AS sub,
           h.cover_path AS cov, e.service_kind AS sk,
           m.due AS d, m.paid AS p
    FROM public.hotel_bookings b
    JOIN public.reservations r ON r.id = b.reservation_id
    LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
    LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
    LEFT JOIN public.destinations dd ON dd.id = h.destination_id
    LEFT JOIN public.governorates g ON g.id = dd.governorate_id
    LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
    LEFT JOIN public.parties sp ON sp.id = e.supplier_party_id
    CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
    WHERE _kind IS NULL OR _kind = '' OR b.kind = _kind
  )
  SELECT x.rid, x.k, x.rref, x.st,
         CASE WHEN x.st = 'awaiting' THEN 'awaiting'
              WHEN x.st = 'hotel_confirmation' THEN 'hotel'
              WHEN x.st = 'cancelled' THEN 'cancelled'
              WHEN x.st = 'confirmed' AND x.sd <= today THEN 'checkin'
              WHEN x.d - x.p > 0 THEN 'collect'
              WHEN x.st = 'checked_in' AND x.d - x.p < 0 THEN 'refund'
              WHEN x.st = 'checked_in' THEN 'done'
              ELSE 'confirmed' END,
         x.rcreated, pr.full_name, x.cid, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         pa.payment_mode,
         x.ttl, x.sub, x.cov, x.sk, x.sd, x.ed, (x.ed - x.sd)::int, x.mp,
         CASE WHEN x.k = 'hotel' THEN
           (SELECT coalesce(jsonb_agg(jsonb_build_object('code', rm.room_type_code, 'name', t.name_ar, 'qty', rm.qty) ORDER BY t.sort_order), '[]')
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = x.stay_id)
         ELSE '[]'::jsonb END,
         CASE WHEN x.k = 'hotel' THEN (SELECT coalesce(sum(rm.qty), 0)::int FROM public.reservation_stay_rooms rm WHERE rm.stay_id = x.stay_id)
              ELSE (SELECT e2.persons FROM public.reservation_extras e2 WHERE e2.id = x.extra_id) END,
         ops_private.hb_names_complete(x.stay_id),
         x.cur, x.d, x.p, x.d - x.p, x.conf, x.cia, x.rfa,
         (SELECT count(*)::int FROM public.fin_transfer_checks t JOIN public.fin_documents fd ON fd.id = t.document_id
           WHERE t.reservation_id = x.rid AND t.status = 'pending' AND fd.status = 'posted'),
         (SELECT count(*)::int FROM public.fin_transfer_checks t WHERE t.reservation_id = x.rid AND t.status = 'rejected'),
         CASE WHEN x.st = 'awaiting' AND pa.payment_mode = 'credit' THEN ops_private.hb_payment_block(x.rid) END,
         x.credit_approved_at IS NOT NULL
  FROM x
  JOIN public.parties pa ON pa.id = x.cid
  LEFT JOIN public.profiles pr ON pr.id = x.rcreator
  WHERE nq = '' OR lower(x.rref) LIKE '%' || nq || '%' OR lower(pa.name) LIKE '%' || nq || '%' OR lower(coalesce(x.ttl, '')) LIKE '%' || nq || '%'
     OR lower(coalesce(x.sub, '')) LIKE '%' || nq || '%'
     OR EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pa.id AND c.phone LIKE '%' || nq || '%')
     OR EXISTS (SELECT 1 FROM public.reservation_stay_rooms rm, unnest(rm.guest_names) gn WHERE rm.stay_id = x.stay_id AND lower(gn) LIKE '%' || nq || '%')
     OR EXISTS (SELECT 1 FROM public.reservation_extras e3, unnest(e3.guest_names) gn WHERE e3.id = x.extra_id AND lower(gn) LIKE '%' || nq || '%')
  ORDER BY x.sd, x.rcreated DESC
  LIMIT 500;
END $$;

-- ---------------------------------------------------------------- detail for both kinds
CREATE OR REPLACE FUNCTION ops_private.hb_detail(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; s public.reservation_stays; e public.reservation_extras; mon record; out jsonb;
        see_cost boolean := public.access_can('hotel_bookings.manage') OR public.access_can('supplier_costs.view');
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  SELECT jsonb_build_object(
    'reservation_id', r.id, 'kind', b.kind, 'ref', r.ref, 'stage', b.stage, 'notes', r.notes, 'created_at', r.created_at,
    'created_by_name', (SELECT full_name FROM public.profiles WHERE id = r.created_by),
    'customer', (SELECT jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'mode', p.payment_mode,
                   'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1))
                 FROM public.parties p WHERE p.id = r.customer_party_id),
    'credit', ops_private.credit_status(r.customer_party_id),
    'credit_approved_at', b.credit_approved_at,
    'payment_block', CASE WHEN b.stage = 'awaiting' THEN ops_private.hb_payment_block(r.id) END,
    'hotel', CASE WHEN b.kind = 'hotel' THEN
               (SELECT jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone, 'address', h.address, 'cover_path', h.cover_path)
                FROM public.accommodations h WHERE h.id = s.accommodation_id)
             ELSE jsonb_build_object('id', NULL, 'name', e.description, 'phone',
                   (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = e.supplier_party_id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
                   'address', '', 'cover_path', '') END,
    'service', CASE WHEN b.kind = 'service' THEN jsonb_build_object(
                 'kind', e.service_kind, 'title', e.description, 'date', e.service_date, 'details', e.details, 'persons', e.persons,
                 'guest_names', to_jsonb(e.guest_names), 'sell', e.sell_unit,
                 'cost', CASE WHEN see_cost THEN (SELECT cost_unit FROM public.reservation_extra_costs WHERE extra_id = e.id) END,
                 'supplier', (SELECT jsonb_build_object('id', sp.id, 'name', sp.name,
                    'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = sp.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1))
                    FROM public.parties sp WHERE sp.id = e.supplier_party_id)) END,
    'check_in', coalesce(s.check_in, e.service_date), 'check_out', coalesce(s.check_out, e.service_date),
    'nights', coalesce(s.check_out - s.check_in, 0), 'meal_plan', coalesce(s.meal_plan, ''),
    'currency', mon.currency, 'due', mon.due, 'paid', mon.paid, 'outstanding', mon.due - mon.paid,
    'hotel_confirmation_no', coalesce(nullif(s.hotel_confirmation_no, ''), e.confirmation_no, ''), 'today', ops_private.hb_today(),
    'names_complete', ops_private.hb_names_complete(b.stay_id),
    'pending_transfers', ops_private.hb_pending_transfers(r.id),
    'sent_to_hotel_at', b.sent_to_hotel_at, 'hotel_confirmed_at', b.hotel_confirmed_at, 'checked_in_at', b.checked_in_at,
    'refunded_at', b.refunded_at,
    'rooms', (SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', rm.room_type_id, 'code', rm.room_type_code, 'name', t.name_ar,
                      'qty', rm.qty, 'unit_total', round(rm.sell_total / rm.qty, 2), 'per_night', rm.sell_unit, 'total', rm.sell_total,
                      'guest_names', to_jsonb(rm.guest_names)) ORDER BY t.sort_order), '[]')
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = s.id),
    'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', d.ref, 'date', d.doc_date, 'amount', al.amount, 'currency', al.currency,
                      'account', ca.name, 'account_kind', ca.kind, 'method', pm.name_ar, 'transfer_ref', d.transfer_ref,
                      'receiver', d.counterparty_name, 'by', pr.full_name, 'created_at', al.created_at,
                      'check', tc.status, 'checked_by', cp.full_name, 'checked_at', tc.reviewed_at,
                      'from_balance', al.note = 'خصم من رصيد العميل') ORDER BY al.created_at), '[]')
                 FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
                 LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                 LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
                 LEFT JOIN public.profiles pr ON pr.id = d.created_by
                 LEFT JOIN public.fin_transfer_checks tc ON tc.document_id = d.id AND tc.reservation_id = r.id
                 LEFT JOIN public.profiles cp ON cp.id = tc.reviewed_by
                 WHERE al.reservation_id = r.id AND al.side IN ('customer','direct') AND al.status = 'active'),
    'rejected_transfers', (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', d.ref, 'date', d.doc_date, 'amount', d.amount,
                      'currency', d.currency, 'account', ca.name, 'transfer_ref', d.transfer_ref, 'reason', tc.note,
                      'by', cp.full_name, 'at', tc.reviewed_at) ORDER BY tc.reviewed_at), '[]')
                 FROM public.fin_transfer_checks tc JOIN public.fin_documents d ON d.id = tc.document_id
                 LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                 LEFT JOIN public.profiles cp ON cp.id = tc.reviewed_by
                 WHERE tc.reservation_id = r.id AND tc.status = 'rejected'),
    'refund', (SELECT jsonb_build_object('ref', d.ref, 'date', d.doc_date, 'amount', d.amount, 'account', ca.name, 'transfer_ref', d.transfer_ref)
               FROM public.fin_documents d LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id WHERE d.id = b.refund_document_id),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', ev.event, 'reason', ev.reason, 'details', ev.details,
                      'at', ev.created_at, 'by', pr.full_name) ORDER BY ev.created_at DESC), '[]')
               FROM public.reservation_events ev LEFT JOIN public.profiles pr ON pr.id = ev.actor_id WHERE ev.reservation_id = r.id)
  ) INTO out;
  RETURN out;
END $$;

-- transfers list: show the service when it is not a hotel
CREATE OR REPLACE FUNCTION ops_private.hb_transfers(_status text, _q text) RETURNS TABLE(
  document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
  account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
  reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
  check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
BEGIN
  IF NOT public.access_can('transfers.verify') THEN RAISE EXCEPTION 'تأكيد التحويلات للحسابات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT d.id, d.ref, d.doc_date, d.amount, d.currency::text, ca.name, ca.bank_name, ca.account_number, pm.name_ar, d.transfer_ref,
         pr.full_name, d.created_at, false,
         r.id, r.ref, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         coalesce(h.name, e.description), h.cover_path, coalesce(s.check_in, e.service_date), coalesce(s.check_out, e.service_date),
         CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END,
         rp.full_name, t.reviewed_at, t.note, rv.ref
  FROM public.fin_transfer_checks t
  JOIN public.fin_documents d ON d.id = t.document_id
  LEFT JOIN public.reservations r ON r.id = t.reservation_id
  JOIN public.parties pa ON pa.id = coalesce(r.customer_party_id, t.party_id, d.party_id)
  LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
  LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
  LEFT JOIN public.profiles pr ON pr.id = d.created_by
  LEFT JOIN public.profiles rp ON rp.id = t.reviewed_by
  LEFT JOIN public.fin_documents rv ON rv.id = t.reversal_document_id
  WHERE (_status IS NULL OR _status = '' OR
         (CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END) = _status)
    AND (nq = '' OR lower(d.transfer_ref) LIKE '%' || nq || '%' OR lower(coalesce(r.ref, '')) LIKE '%' || nq || '%'
         OR lower(pa.name) LIKE '%' || nq || '%' OR lower(d.ref) LIKE '%' || nq || '%' OR d.amount::text LIKE nq || '%')
  ORDER BY (t.status = 'pending') DESC, d.created_at DESC
  LIMIT 500;
END $$;

-- ---------------------------------------------------------------- grants + wrappers
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.hb_start(uuid)', 'ops_private.hb_customer(uuid, jsonb, text)',
    'ops_private.svc_validate(text, jsonb, numeric, numeric)',
    'ops_private.svc_create(uuid, text, text, date, jsonb, integer, jsonb, text, numeric, numeric, uuid, jsonb, text)',
    'ops_private.svc_update(uuid, date, jsonb, integer, jsonb, numeric, numeric, text)',
    'ops_private.svc_supplier_save(uuid, text, text, text, boolean, jsonb, text)',
    'ops_private.svc_search(text, text, text, text, text)', 'ops_private.booking_board(text, text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

CREATE FUNCTION public.service_booking_create(_supplier uuid, _kind text, _title text, _service_date date, _details jsonb, _persons int,
  _guest_names jsonb, _currency text, _cost numeric, _sell numeric, _customer uuid DEFAULT NULL, _new_customer jsonb DEFAULT NULL,
  _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.svc_create(_supplier, _kind, _title, _service_date, _details, _persons, _guest_names, _currency, _cost, _sell,
                                    _customer, _new_customer, _notes) $$;
CREATE FUNCTION public.service_booking_update(_reservation uuid, _service_date date DEFAULT NULL, _details jsonb DEFAULT NULL,
  _persons int DEFAULT NULL, _guest_names jsonb DEFAULT NULL, _cost numeric DEFAULT NULL, _sell numeric DEFAULT NULL, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.svc_update(_reservation, _service_date, _details, _persons, _guest_names, _cost, _sell, _reason) $$;
CREATE FUNCTION public.service_supplier_save(_party uuid, _name text, _phone text, _email text, _is_customer boolean, _services jsonb,
  _notes text DEFAULT '') RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.svc_supplier_save(_party, _name, _phone, _email, _is_customer, _services, _notes) $$;
CREATE FUNCTION public.service_suppliers(_kind text DEFAULT NULL, _q text DEFAULT '', _country text DEFAULT '', _from text DEFAULT '',
  _to text DEFAULT '') RETURNS TABLE(party_id uuid, code text, name text, phone text, email text, also_customer boolean, services jsonb)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.svc_search(_kind, _q, _country, _from, _to) $$;
CREATE FUNCTION public.booking_board(_kind text DEFAULT NULL, _q text DEFAULT '') RETURNS TABLE(
  reservation_id uuid, kind text, ref text, stage text, section text, created_at timestamptz, created_by_name text,
  customer_id uuid, customer_name text, customer_phone text, customer_mode text,
  title text, subtitle text, cover_path text, service_kind text, start_date date, end_date date, nights int, meal_plan text,
  rooms jsonb, rooms_count int, names_complete boolean, currency text, due numeric, paid numeric, outstanding numeric,
  confirmation_no text, checked_in_at timestamptz, refunded_at timestamptz,
  pending_transfers int, rejected_transfers int, credit_hold text, credit_approved boolean)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.booking_board(_kind, _q) $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.service_booking_create(uuid, text, text, date, jsonb, integer, jsonb, text, numeric, numeric, uuid, jsonb, text)',
    'public.service_booking_update(uuid, date, jsonb, integer, jsonb, numeric, numeric, text)',
    'public.service_supplier_save(uuid, text, text, text, boolean, jsonb, text)',
    'public.service_suppliers(text, text, text, text, text)', 'public.booking_board(text, text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
