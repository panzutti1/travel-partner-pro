-- Transfer verification («تأكيد التحويلات»).
-- Every hotel-booking payment into a bank/wallet account starts as "pending" for finance. Finance
-- (transfers.verify) marks it received → «تم تأكيد التحويل», or not received → the receipt is reversed
-- (money leaves the account and the booking's paid amount), the booking shows a red alert with the reason
-- and is due again. Cash into a cashbox needs no check. Check-in waits until no transfer is pending.
-- The person who recorded a transfer cannot confirm it.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','transfers.verify'), ('general_manager','transfers.verify'), ('system_administrator','transfers.verify')
ON CONFLICT DO NOTHING;

CREATE TABLE public.fin_transfer_checks (
  document_id uuid PRIMARY KEY REFERENCES public.fin_documents(id),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','rejected')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  reviewed_at timestamptz, reviewed_by uuid,
  reversal_document_id uuid REFERENCES public.fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);
CREATE INDEX fin_transfer_checks_status_idx ON public.fin_transfer_checks(status);
CREATE INDEX fin_transfer_checks_reservation_idx ON public.fin_transfer_checks(reservation_id);
ALTER TABLE public.fin_transfer_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.fin_transfer_checks FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.fin_transfer_checks TO authenticated;
GRANT ALL ON public.fin_transfer_checks TO service_role;
CREATE POLICY tc_read ON public.fin_transfer_checks FOR SELECT TO authenticated
  USING (public.access_can('transfers.verify') OR ops_private.hb_can_view());
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.fin_transfer_checks FOR EACH ROW EXECUTE FUNCTION md_private.stamp();

-- existing hotel-booking transfers start pending
INSERT INTO public.fin_transfer_checks(document_id, reservation_id, created_by)
SELECT DISTINCT ON (d.id) d.id, al.reservation_id, d.created_by
FROM public.fin_documents d
JOIN public.fin_allocations al ON al.document_id = d.id AND al.status = 'active'
JOIN public.hotel_bookings b ON b.reservation_id = al.reservation_id
JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
WHERE d.kind = 'receipt' AND d.status = 'posted' AND ca.kind <> 'cashbox'
ON CONFLICT DO NOTHING;

-- a check is "open" only while its receipt is still posted (a reversal from the vouchers screen closes it)
CREATE FUNCTION ops_private.hb_pending_transfers(_reservation uuid) RETURNS int
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
  WHERE t.reservation_id = _reservation AND t.status = 'pending' AND d.status = 'posted'
$$;

-- ---------------------------------------------------------------- payments now open a check for transfers
CREATE OR REPLACE FUNCTION ops_private.hb_record_payment(_key uuid, _reservation uuid, _amount numeric, _account uuid, _method uuid,
                                              _transfer_ref text, _receiver text, _doc_date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; m public.payment_methods; r public.reservations; b public.hotel_bookings;
        cur text;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تسجيل الدفع لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'receipt');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, 'customer');
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed','checked_in']);
  SELECT currency INTO cur FROM public.reservation_stays WHERE id = b.stay_id;
  a := fin_private.active_account(_account, cur);
  m := fin_private.check_method(_method, _transfer_ref, false);
  IF a.kind = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الدفع في الخزينة يكون نقديًا' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_receiver, '')) = '' THEN RAISE EXCEPTION 'اكتب اسم مستلم المبلغ في الخزينة' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل للحساب البنكي/المحفظة' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_transfer_ref, '')) = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  d := fin_private.insert_doc(_key, 'receipt', 'posted', r.customer_party_id, NULL, a.id, NULL, m.id, a.currency, _amount,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _receiver,
                              btrim(coalesce(_notes, '') || ' — حجز فندق ' || r.ref), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  PERFORM fin_private.alloc(d, r.id, d.amount, 'دفعة حجز فندق');
  IF a.kind <> 'cashbox' THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id) VALUES (d.id, r.id);
  END IF;
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- check-in waits for transfer confirmation
CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['confirmed']);
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  IF st.check_in > ops_private.hb_today() THEN
    RAISE EXCEPTION 'التسكين يبدأ يوم الوصول (%)', st.check_in USING ERRCODE = '23514';
  END IF;
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل تأكيد التسكين' USING ERRCODE = '23514';
  END IF;
  IF ops_private.hb_pending_transfers(_reservation) > 0 THEN
    RAISE EXCEPTION 'يوجد تحويل لم تؤكده الحسابات بعد؛ التسكين بعد تأكيد التحويلات' USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'checked_in', 'stay', b.stay_id, coalesce(_note, ''),
    (SELECT jsonb_build_object('rooms', jsonb_object_agg(room_type_code, qty)) FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id));
END $$;

-- ---------------------------------------------------------------- finance: received / not received
CREATE FUNCTION ops_private.hb_verify_transfer(_doc uuid, _received boolean, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.fin_transfer_checks; d public.fin_documents; rv public.fin_documents; al public.fin_allocations; mv record;
        a public.cash_accounts; today date := ops_private.hb_today();
BEGIN
  IF NOT public.access_can('transfers.verify') THEN
    RAISE EXCEPTION 'تأكيد التحويلات للحسابات' USING ERRCODE = '42501';
  END IF;
  IF _received IS NULL THEN RAISE EXCEPTION 'حدد هل وصل التحويل أم لا' USING ERRCODE = '22023'; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.id IS NULL THEN RAISE EXCEPTION 'التحويل غير موجود' USING ERRCODE = '23503'; END IF;
  -- lock order: party → document → reservation → account
  PERFORM fin_private.lock_party(d.party_id, NULL);
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  SELECT * INTO t FROM public.fin_transfer_checks WHERE document_id = _doc FOR UPDATE;
  IF t.document_id IS NULL THEN RAISE EXCEPTION 'هذا المستند ليس تحويلًا ينتظر التأكيد' USING ERRCODE = '23503'; END IF;
  IF t.status <> 'pending' OR d.status <> 'posted' THEN
    RAISE EXCEPTION 'تمت مراجعة هذا التحويل من قبل' USING ERRCODE = '23514';
  END IF;
  IF d.created_by = auth.uid() THEN
    RAISE EXCEPTION 'لا يمكن تأكيد تحويل سجلته بنفسك؛ يراجعه موظف حسابات آخر' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.reservations WHERE id = t.reservation_id FOR UPDATE;

  IF _received THEN
    UPDATE public.fin_transfer_checks SET status = 'confirmed', reviewed_at = now(), reviewed_by = auth.uid(),
           note = left(btrim(coalesce(_note, '')), 1000)
     WHERE document_id = _doc;
    PERFORM ops_private.res_event(t.reservation_id, 'transfer_confirmed', NULL, NULL, btrim(coalesce(_note, '')),
      jsonb_build_object('document', d.ref, 'amount', d.amount, 'currency', d.currency, 'transfer_ref', d.transfer_ref));
    RETURN;
  END IF;

  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب رفض التحويل' USING ERRCODE = '23514'; END IF;
  -- not received: reverse the receipt (same effect as fin_private.reverse, authorised here by transfers.verify)
  FOR al IN SELECT * FROM public.fin_allocations WHERE document_id = d.id AND status = 'active' ORDER BY reservation_id FOR UPDATE LOOP
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'تحويل لم يصل — ' || d.ref
     WHERE id = al.id;
  END LOOP;
  rv := fin_private.insert_doc(gen_random_uuid(), 'reversal', 'posted', d.party_id, d.supplier_party_id, d.cash_account_id, NULL,
                               d.payment_method_id, d.currency, d.amount, today, d.transfer_ref, d.counterparty_name,
                               'عكس ' || d.ref || ' — تحويل لم يصل', btrim(_note), '[]', d.id);
  FOR mv IN SELECT cash_account_id, direction, amount FROM public.fin_cash_movements WHERE document_id = d.id ORDER BY cash_account_id LOOP
    a := fin_private.lock_account(mv.cash_account_id);
    PERFORM fin_private.move(rv.id, a, (-mv.direction)::smallint, mv.amount, today);
  END LOOP;
  UPDATE public.fin_documents SET status = 'reversed' WHERE id = d.id;
  IF fin_private.customer_credit(d.party_id, d.currency) < 0 THEN
    RAISE EXCEPTION 'لا يمكن الرفض: جزء من المبلغ تم رده للعميل؛ اعكس سند الرد أولًا' USING ERRCODE = '23514';
  END IF;
  UPDATE public.fin_transfer_checks SET status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(),
         note = left(btrim(_note), 1000), reversal_document_id = rv.id
   WHERE document_id = _doc;
  PERFORM ops_private.res_event(t.reservation_id, 'transfer_rejected', NULL, NULL, btrim(_note),
    jsonb_build_object('document', d.ref, 'amount', d.amount, 'currency', d.currency, 'transfer_ref', d.transfer_ref, 'reversal', rv.ref));
END $$;

-- ---------------------------------------------------------------- reads
CREATE FUNCTION ops_private.hb_transfers(_status text, _q text) RETURNS TABLE(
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
         pr.full_name, d.created_at, d.created_by = auth.uid(),
         r.id, r.ref, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         h.name, h.cover_path, s.check_in, s.check_out,
         CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END,
         rp.full_name, t.reviewed_at, t.note, rv.ref
  FROM public.fin_transfer_checks t
  JOIN public.fin_documents d ON d.id = t.document_id
  JOIN public.reservations r ON r.id = t.reservation_id
  JOIN public.parties pa ON pa.id = r.customer_party_id
  LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
  LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
  LEFT JOIN public.profiles pr ON pr.id = d.created_by
  LEFT JOIN public.profiles rp ON rp.id = t.reviewed_by
  LEFT JOIN public.fin_documents rv ON rv.id = t.reversal_document_id
  WHERE (_status IS NULL OR _status = '' OR
         (CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END) = _status)
    AND (nq = '' OR lower(d.transfer_ref) LIKE '%' || nq || '%' OR lower(r.ref) LIKE '%' || nq || '%'
         OR lower(pa.name) LIKE '%' || nq || '%' OR lower(d.ref) LIKE '%' || nq || '%' OR d.amount::text LIKE nq || '%')
  ORDER BY (t.status = 'pending') DESC, d.created_at DESC
  LIMIT 500;
END $$;

-- per booking: open and rejected transfers (for badges on the booking board)
CREATE FUNCTION ops_private.hb_flags() RETURNS TABLE(reservation_id uuid, pending_transfers int, rejected_transfers int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على حجوزات الفنادق' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT t.reservation_id,
         count(*) FILTER (WHERE t.status = 'pending' AND d.status = 'posted')::int,
         count(*) FILTER (WHERE t.status = 'rejected')::int
  FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
  GROUP BY t.reservation_id;
END $$;

-- booking detail: transfer status per payment + rejected transfers
CREATE OR REPLACE FUNCTION ops_private.hb_detail(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; s public.reservation_stays; mon record; out jsonb;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على حجوزات الفنادق' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'حجز الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  SELECT jsonb_build_object(
    'reservation_id', r.id, 'ref', r.ref, 'stage', b.stage, 'notes', r.notes, 'created_at', r.created_at,
    'created_by_name', (SELECT full_name FROM public.profiles WHERE id = r.created_by),
    'customer', (SELECT jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                   'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1))
                 FROM public.parties p WHERE p.id = r.customer_party_id),
    'hotel', (SELECT jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone, 'address', h.address, 'cover_path', h.cover_path)
              FROM public.accommodations h WHERE h.id = s.accommodation_id),
    'check_in', s.check_in, 'check_out', s.check_out, 'nights', s.check_out - s.check_in, 'meal_plan', s.meal_plan,
    'currency', mon.currency, 'due', mon.due, 'paid', mon.paid, 'outstanding', mon.due - mon.paid,
    'hotel_confirmation_no', s.hotel_confirmation_no, 'today', ops_private.hb_today(),
    'names_complete', ops_private.hb_names_complete(s.id),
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
                      'check', tc.status, 'checked_by', cp.full_name, 'checked_at', tc.reviewed_at) ORDER BY al.created_at), '[]')
                 FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
                 LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                 LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
                 LEFT JOIN public.profiles pr ON pr.id = d.created_by
                 LEFT JOIN public.fin_transfer_checks tc ON tc.document_id = d.id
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
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', e.event, 'reason', e.reason, 'details', e.details,
                      'at', e.created_at, 'by', pr.full_name) ORDER BY e.created_at DESC), '[]')
               FROM public.reservation_events e LEFT JOIN public.profiles pr ON pr.id = e.actor_id WHERE e.reservation_id = r.id)
  ) INTO out;
  RETURN out;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.hb_pending_transfers(uuid)', 'ops_private.hb_verify_transfer(uuid, boolean, text)',
                           'ops_private.hb_transfers(text, text)', 'ops_private.hb_flags()']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

CREATE FUNCTION public.transfer_verify(_doc uuid, _received boolean, _note text DEFAULT '') RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_verify_transfer(_doc, _received, _note) $$;
CREATE FUNCTION public.transfer_checks(_status text DEFAULT 'pending', _q text DEFAULT '') RETURNS TABLE(
  document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
  account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
  reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
  check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.hb_transfers(_status, _q) $$;
CREATE FUNCTION public.hotel_booking_flags() RETURNS TABLE(reservation_id uuid, pending_transfers int, rejected_transfers int)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.hb_flags() $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.transfer_verify(uuid, boolean, text)', 'public.transfer_checks(text, text)', 'public.hotel_booking_flags()']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
