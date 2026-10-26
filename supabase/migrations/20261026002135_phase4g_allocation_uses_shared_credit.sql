-- Found by the concurrency run: refunds draw on the party's shared unallocated credit, so an allocation
-- must also fit inside that credit (not just inside the document's own unallocated amount).
-- Otherwise a refund + an allocation of the same money could both succeed.
CREATE OR REPLACE FUNCTION fin_private.alloc(_doc public.fin_documents, _reservation uuid, _amount numeric, _note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; s text; sup uuid; due numeric; paid numeric; used numeric; aid uuid; pool numeric;
BEGIN
  PERFORM fin_private.check_amount(_amount);
  IF _doc.status <> 'posted' THEN RAISE EXCEPTION 'التخصيص متاح للمستندات المُرحّلة فقط' USING ERRCODE = '23514'; END IF;
  s := CASE _doc.kind WHEN 'receipt' THEN 'customer' WHEN 'supplier_payment' THEN 'supplier' WHEN 'direct_payment' THEN 'direct' END;
  IF s IS NULL THEN RAISE EXCEPTION 'هذا النوع من المستندات لا يُخصص على الحجوزات' USING ERRCODE = '23514'; END IF;
  IF s IN ('supplier','direct') AND NOT public.access_can('supplier_costs.view') THEN
    RAISE EXCEPTION 'التخصيص على مستحقات الموردين يحتاج صلاحية رؤية التكاليف' USING ERRCODE = '42501';
  END IF;

  SELECT * INTO r FROM public.reservations WHERE id = _reservation FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF r.status = 'draft' THEN
    RAISE EXCEPTION 'الحجز % ما زال مسودة؛ أرسله أولًا أو اترك المبلغ رصيدًا مقدمًا', r.ref USING ERRCODE = '23514';
  END IF;
  IF s IN ('customer','direct') AND r.customer_party_id <> _doc.party_id THEN
    RAISE EXCEPTION 'الحجز % يخص عميلًا آخر', r.ref USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE document_id = _doc.id AND reservation_id = r.id AND status = 'active') THEN
    RAISE EXCEPTION 'السند مخصص بالفعل على الحجز %؛ ألغِ التخصيص الحالي لتعديله', r.ref USING ERRCODE = '23505';
  END IF;
  used := fin_private.doc_allocated(_doc.id);
  IF used + _amount > _doc.amount THEN
    RAISE EXCEPTION 'المبلغ أكبر من المتبقي غير المخصص في السند (% %)', _doc.amount - used, _doc.currency USING ERRCODE = '23514';
  END IF;
  IF s = 'customer' THEN
    pool := fin_private.customer_credit(_doc.party_id, _doc.currency);
    IF _amount > pool THEN
      RAISE EXCEPTION 'رصيد العميل غير المخصص بعد المردودات أقل من المبلغ (% %)', greatest(pool, 0), _doc.currency USING ERRCODE = '23514';
    END IF;
  ELSIF s = 'supplier' THEN
    pool := fin_private.supplier_advance(_doc.party_id, _doc.currency);
    IF _amount > pool THEN
      RAISE EXCEPTION 'الدفعات المقدمة غير المخصصة لدى المورد بعد الاستردادات أقل من المبلغ (% %)', greatest(pool, 0), _doc.currency USING ERRCODE = '23514';
    END IF;
  END IF;

  IF s IN ('customer','direct') THEN
    IF NOT EXISTS (SELECT 1 FROM public.reservation_line_totals WHERE reservation_id = r.id AND currency = _doc.currency) THEN
      RAISE EXCEPTION 'الحجز % لا يحتوي بنودًا بعملة %', r.ref, _doc.currency USING ERRCODE = '23514';
    END IF;
    due := fin_private.cust_due(r.id, _doc.currency);
    paid := fin_private.cust_paid(r.id, _doc.currency);
    IF paid + _amount > due THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي على الحجز % (% %)', r.ref, greatest(due - paid, 0), _doc.currency USING ERRCODE = '23514';
    END IF;
  END IF;
  IF s IN ('supplier','direct') THEN
    sup := CASE WHEN s = 'direct' THEN _doc.supplier_party_id ELSE _doc.party_id END;
    IF NOT EXISTS (SELECT 1 FROM public.reservation_line_totals WHERE reservation_id = r.id AND supplier_party_id = sup AND currency = _doc.currency) THEN
      RAISE EXCEPTION 'الحجز % لا يحتوي بنودًا لهذا المورد بعملة %', r.ref, _doc.currency USING ERRCODE = '23514';
    END IF;
    due := fin_private.sup_due(r.id, sup, _doc.currency);
    IF due IS NULL THEN RAISE EXCEPTION 'سجّل تكلفة بنود هذا المورد على الحجز % أولًا', r.ref USING ERRCODE = '23514'; END IF;
    paid := fin_private.sup_paid(r.id, sup, _doc.currency);
    IF paid + _amount > due THEN
      RAISE EXCEPTION 'المبلغ أكبر من المستحق للمورد على الحجز % (% %)', r.ref, greatest(due - paid, 0), _doc.currency USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.fin_allocations(document_id, reservation_id, side, supplier_party_id, currency, amount, note)
  VALUES (_doc.id, r.id, s, sup, _doc.currency, _amount, btrim(coalesce(_note,'')))
  RETURNING id INTO aid;
  IF s IN ('customer','direct') THEN
    PERFORM ops_private.res_event(r.id, 'payment_allocated', NULL, NULL, '',
      jsonb_build_object('document', _doc.ref, 'kind', _doc.kind, 'amount', _amount, 'currency', _doc.currency));
  END IF;
  RETURN aid;
END $$;

REVOKE ALL ON FUNCTION fin_private.alloc(public.fin_documents,uuid,numeric,text) FROM PUBLIC, anon, authenticated;

-- Show the usable amount on documents too: the smaller of the document's own remainder and the party pool.
CREATE OR REPLACE FUNCTION fin_private.allocate(_doc uuid, _reservation uuid, _amount numeric, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; aid uuid;
BEGIN
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.id IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  IF d.kind = 'receipt' THEN PERFORM fin_private.require('receipts.create', 'التخصيص يحتاج صلاحية التحصيل');
  ELSIF d.kind = 'supplier_payment' THEN PERFORM fin_private.require('supplier_payments.create', 'التخصيص يحتاج صلاحية الصرف');
  ELSE RAISE EXCEPTION 'هذا المستند لا يُخصص يدويًا' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.lock_party(d.party_id, NULL);
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  aid := fin_private.alloc(d, _reservation, _amount, _note);
  RETURN jsonb_build_object('id', aid, 'unallocated', least(d.amount - fin_private.doc_allocated(d.id),
    CASE WHEN d.kind = 'receipt' THEN fin_private.customer_credit(d.party_id, d.currency) ELSE fin_private.supplier_advance(d.party_id, d.currency) END));
END $$;
