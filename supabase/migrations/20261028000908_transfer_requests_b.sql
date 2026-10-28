-- Transfer requests (part b): lists, pickers, receipt storage, public wrappers.

CREATE FUNCTION ops_private.tr_list(_scope text, _q text) RETURNS TABLE(
  id uuid, ref text, purpose text, category text, department text, status text, currency text, amount numeric, description text,
  source_kind text, source_account_id uuid, source_account_name text, approved_account_id uuid, approved_account_name text,
  payee_name text, payee_bank text, payee_account text, party_id uuid, party_name text,
  reservation_id uuid, booking_ref text, booking_kind text, booking_title text, booking_stage text,
  requested_by_name text, created_at timestamptz, mine boolean,
  decided_by_name text, decided_at timestamptz, decision_note text,
  executed_by_name text, executed_at timestamptz, document_ref text, paid_from text, transfer_ref text, receiver text, receipt_path text,
  refund_due boolean, refund_ref text, refunded_at timestamptz, available numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, '')))); mgr boolean := ops_private.tr_manager();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  IF _scope = 'approval' AND NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'موافقات التحويل للمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _scope IN ('urgent','refunds') AND NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'طلبات التحويل العاجلة للحسابات' USING ERRCODE = '42501';
  END IF;
  IF _scope = 'all' AND NOT mgr THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT q.id, q.ref, q.purpose, q.category, q.department, q.status, q.currency::text, q.amount, q.description,
         q.source_kind, q.source_account_id, sa.name, q.approved_account_id, aa.name,
         q.payee_name, q.payee_bank, q.payee_account, q.party_id, p.name,
         q.reservation_id, r.ref, b.kind, coalesce(h.name, e.description), b.stage,
         rq.full_name, q.created_at, q.requested_by = auth.uid(),
         dp.full_name, q.decided_at, q.decision_note,
         xp.full_name, q.executed_at, d.ref, da.name, d.transfer_ref, d.counterparty_name, q.receipt_path,
         ops_private.tr_refund_due(q), rd.ref, q.refunded_at,
         CASE WHEN NOT mgr OR q.status NOT IN ('pending','approved') THEN NULL
              WHEN q.purpose = 'customer_withdrawal' THEN fin_private.confirmed_credit(q.party_id, q.currency)
              WHEN q.purpose = 'supplier_deposit' THEN ops_private.tr_deposit_room(q.reservation_id, q.id) + q.amount END
  FROM public.transfer_requests q
  LEFT JOIN public.cash_accounts sa ON sa.id = q.source_account_id
  LEFT JOIN public.cash_accounts aa ON aa.id = q.approved_account_id
  LEFT JOIN public.parties p ON p.id = q.party_id
  LEFT JOIN public.reservations r ON r.id = q.reservation_id
  LEFT JOIN public.hotel_bookings b ON b.reservation_id = q.reservation_id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  LEFT JOIN public.profiles rq ON rq.id = q.requested_by
  LEFT JOIN public.profiles dp ON dp.id = q.decided_by
  LEFT JOIN public.profiles xp ON xp.id = q.executed_by
  LEFT JOIN public.fin_documents d ON d.id = q.document_id
  LEFT JOIN public.cash_accounts da ON da.id = d.cash_account_id
  LEFT JOIN public.fin_documents rd ON rd.id = q.refund_document_id
  WHERE (mgr OR q.requested_by = auth.uid())
    AND CASE _scope
          WHEN 'mine' THEN q.requested_by = auth.uid()
          WHEN 'approval' THEN q.status = 'pending'
          WHEN 'urgent' THEN q.status = 'approved'
          WHEN 'refunds' THEN ops_private.tr_refund_due(q)
          ELSE true END
    AND (nq = '' OR lower(q.ref) LIKE '%' || nq || '%' ESCAPE '\' OR lower(q.description) LIKE '%' || nq || '%' ESCAPE '\'
         OR lower(q.payee_name) LIKE '%' || nq || '%' ESCAPE '\' OR lower(coalesce(p.name, '')) LIKE '%' || nq || '%' ESCAPE '\'
         OR lower(coalesce(r.ref, '')) LIKE '%' || nq || '%' ESCAPE '\' OR lower(coalesce(rq.full_name, '')) LIKE '%' || nq || '%' ESCAPE '\')
  ORDER BY CASE WHEN _scope IN ('approval','urgent') THEN q.created_at END ASC, q.created_at DESC
  LIMIT 300;
END $$;

-- accounts a request can name (cashboxes) or GM/finance can pick; no balances, last 4 digits only
CREATE FUNCTION ops_private.tr_sources() RETURNS TABLE(id uuid, name text, kind text, currency text, bank_name text, account_number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  RETURN QUERY SELECT c.id, c.name, c.kind, c.currency::text, c.bank_name,
                      CASE WHEN length(c.account_number) > 4 THEN '…' || right(c.account_number, 4) ELSE c.account_number END
               FROM public.cash_accounts c WHERE c.is_active AND c.kind <> 'card_terminal' AND c.code NOT LIKE 'NET-%' ORDER BY c.kind, c.name;
END $$;

-- open bookings a deposit can be requested for
CREATE FUNCTION ops_private.tr_bookings(_q text) RETURNS TABLE(reservation_id uuid, ref text, kind text, title text, customer_name text,
  start_date date, stage text, supplier_name text, currency text, remaining numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
        see_cost boolean := public.access_can('hotel_bookings.manage') OR public.access_can('supplier_costs.view');
BEGIN
  IF NOT (ops_private.hb_can_view() OR ops_private.tr_manager()) THEN
    RAISE EXCEPTION 'اختيار الحجز لفريق الحجوزات والحسابات' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT b.reservation_id, r.ref, b.kind, coalesce(h.name, e.description), c.name, coalesce(s.check_in, e.service_date), b.stage,
         sp.name, l.currency, CASE WHEN see_cost THEN ops_private.tr_deposit_room(b.reservation_id, NULL) END
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.parties c ON c.id = r.customer_party_id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  CROSS JOIN LATERAL ops_private.tr_booking_line(b.reservation_id) l
  LEFT JOIN public.parties sp ON sp.id = l.supplier
  WHERE b.stage NOT IN ('cancelled','checked_in')
    AND (nq = '' OR lower(r.ref) LIKE '%' || nq || '%' ESCAPE '\' OR lower(c.name) LIKE '%' || nq || '%' ESCAPE '\'
         OR lower(coalesce(h.name, e.description, '')) LIKE '%' || nq || '%' ESCAPE '\')
  ORDER BY r.created_at DESC
  LIMIT 30;
END $$;

-- ---------------------------------------------------------------- receipt images (private bucket)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('transfer-receipts', 'transfer-receipts', false, 10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE FUNCTION ops_private.tr_receipt_readable(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ops_private.tr_manager() OR EXISTS (
    SELECT 1 FROM public.transfer_requests q
    WHERE q.id::text = split_part(_name, '/', 1) AND q.requested_by = auth.uid())
$$;

CREATE POLICY transfer_receipts_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'transfer-receipts' AND public.access_can('transfer_requests.execute'));
CREATE POLICY transfer_receipts_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'transfer-receipts' AND ops_private.tr_receipt_readable(name));

-- ---------------------------------------------------------------- grants + wrappers
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ops_private.tr_manager()', 'ops_private.tr_booking_line(uuid)', 'ops_private.tr_deposit_room(uuid, uuid)',
    'ops_private.tr_check_account(uuid, text, text)',
    'ops_private.tr_create(text, text, text, uuid, uuid, text, numeric, text, text, uuid, text, text, text)',
    'ops_private.tr_cancel(uuid, text)', 'ops_private.tr_decide(uuid, boolean, uuid, text)',
    'ops_private.tr_execute(uuid, uuid, uuid, uuid, text, text, date, text, text)',
    'ops_private.tr_refund_due(public.transfer_requests)',
    'ops_private.tr_refund_receive(uuid, uuid, uuid, uuid, text, date, text)',
    'ops_private.tr_list(text, text)', 'ops_private.tr_sources()', 'ops_private.tr_bookings(text)',
    'ops_private.tr_receipt_readable(text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

CREATE FUNCTION public.transfer_request_create(_purpose text, _amount numeric, _description text, _source_kind text,
  _source_account uuid DEFAULT NULL, _category text DEFAULT '', _department text DEFAULT '', _party uuid DEFAULT NULL,
  _reservation uuid DEFAULT NULL, _currency text DEFAULT '', _payee_name text DEFAULT '', _payee_bank text DEFAULT '',
  _payee_account text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.tr_create(_purpose, _category, _department, _party, _reservation, _currency, _amount, _description,
                               _source_kind, _source_account, _payee_name, _payee_bank, _payee_account) $$;
CREATE FUNCTION public.transfer_request_cancel(_id uuid, _reason text DEFAULT '') RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.tr_cancel(_id, _reason) $$;
CREATE FUNCTION public.transfer_request_decide(_id uuid, _approve boolean, _account uuid DEFAULT NULL, _note text DEFAULT '') RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.tr_decide(_id, _approve, _account, _note) $$;
CREATE FUNCTION public.transfer_request_execute(_key uuid, _id uuid, _method uuid, _account uuid DEFAULT NULL,
  _transfer_ref text DEFAULT '', _receiver text DEFAULT '', _doc_date date DEFAULT NULL, _receipt_path text DEFAULT '',
  _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.tr_execute(_key, _id, _account, _method, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes) $$;
CREATE FUNCTION public.transfer_request_refund(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text DEFAULT '',
  _doc_date date DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.tr_refund_receive(_key, _id, _account, _method, _transfer_ref, _doc_date, _notes) $$;
CREATE FUNCTION public.transfer_requests_list(_scope text DEFAULT 'mine', _q text DEFAULT '') RETURNS TABLE(
  id uuid, ref text, purpose text, category text, department text, status text, currency text, amount numeric, description text,
  source_kind text, source_account_id uuid, source_account_name text, approved_account_id uuid, approved_account_name text,
  payee_name text, payee_bank text, payee_account text, party_id uuid, party_name text,
  reservation_id uuid, booking_ref text, booking_kind text, booking_title text, booking_stage text,
  requested_by_name text, created_at timestamptz, mine boolean,
  decided_by_name text, decided_at timestamptz, decision_note text,
  executed_by_name text, executed_at timestamptz, document_ref text, paid_from text, transfer_ref text, receiver text, receipt_path text,
  refund_due boolean, refund_ref text, refunded_at timestamptz, available numeric)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.tr_list(_scope, _q) $$;
CREATE FUNCTION public.transfer_request_sources() RETURNS TABLE(id uuid, name text, kind text, currency text, bank_name text, account_number text)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.tr_sources() $$;
CREATE FUNCTION public.transfer_request_bookings(_q text DEFAULT '') RETURNS TABLE(reservation_id uuid, ref text, kind text, title text,
  customer_name text, start_date date, stage text, supplier_name text, currency text, remaining numeric)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.tr_bookings(_q) $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.transfer_request_create(text, numeric, text, text, uuid, text, text, uuid, uuid, text, text, text, text)',
    'public.transfer_request_cancel(uuid, text)', 'public.transfer_request_decide(uuid, boolean, uuid, text)',
    'public.transfer_request_execute(uuid, uuid, uuid, uuid, text, text, date, text, text)',
    'public.transfer_request_refund(uuid, uuid, uuid, uuid, text, date, text)',
    'public.transfer_requests_list(text, text)', 'public.transfer_request_sources()', 'public.transfer_request_bookings(text)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
