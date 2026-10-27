-- Managers (transactions.approve: general manager, system administrator) may confirm/reject transfers they
-- recorded themselves; other finance staff still need a second person.
CREATE OR REPLACE FUNCTION ops_private.hb_verify_transfer(_doc uuid, _received boolean, _note text) RETURNS void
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
  PERFORM fin_private.lock_party(d.party_id, NULL);
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  SELECT * INTO t FROM public.fin_transfer_checks WHERE document_id = _doc FOR UPDATE;
  IF t.document_id IS NULL THEN RAISE EXCEPTION 'هذا المستند ليس تحويلًا ينتظر التأكيد' USING ERRCODE = '23503'; END IF;
  IF t.status <> 'pending' OR d.status <> 'posted' THEN
    RAISE EXCEPTION 'تمت مراجعة هذا التحويل من قبل' USING ERRCODE = '23514';
  END IF;
  IF d.created_by = auth.uid() AND NOT public.access_can('transactions.approve') THEN
    RAISE EXCEPTION 'لا يمكن تأكيد تحويل سجلته بنفسك؛ يراجعه موظف حسابات آخر أو المدير' USING ERRCODE = '42501';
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

-- "own" now means "you recorded it and may not review it"
CREATE OR REPLACE FUNCTION ops_private.hb_transfers(_status text, _q text) RETURNS TABLE(
  document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
  account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
  reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
  check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, '')))); mgr boolean := public.access_can('transactions.approve');
BEGIN
  IF NOT public.access_can('transfers.verify') THEN RAISE EXCEPTION 'تأكيد التحويلات للحسابات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT d.id, d.ref, d.doc_date, d.amount, d.currency::text, ca.name, ca.bank_name, ca.account_number, pm.name_ar, d.transfer_ref,
         pr.full_name, d.created_at, d.created_by = auth.uid() AND NOT mgr,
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
