-- Phase 4B: posting functions (receipts, payments, refunds, direct payments, transfers, opening
-- balances, allocations, reversals). Every function is one transaction: document + movement +
-- allocations succeed or fail together. Lock order: idempotency key → parties (id order) →
-- document → reservation → accounts (id order).

CREATE OR REPLACE FUNCTION fin_private.lock_party(_party uuid, _side text) RETURNS public.parties
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties;
BEGIN
  SELECT * INTO p FROM public.parties WHERE id = _party FOR NO KEY UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الطرف غير موجود' USING ERRCODE = '23503'; END IF;
  IF _side = 'customer' AND NOT p.is_customer THEN RAISE EXCEPTION 'هذا الطرف ليس عميلًا' USING ERRCODE = '23514'; END IF;
  IF _side = 'supplier' AND NOT p.is_supplier THEN RAISE EXCEPTION 'هذا الطرف ليس موردًا' USING ERRCODE = '23514'; END IF;
  IF _side IS NOT NULL AND p.status = 'archived' THEN RAISE EXCEPTION 'الطرف مؤرشف' USING ERRCODE = '23514'; END IF;
  RETURN p;
END $$;

CREATE FUNCTION fin_private.active_account(_account uuid, _currency text) RETURNS public.cash_accounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.cash_accounts;
BEGIN
  a := fin_private.lock_account(_account);
  IF NOT a.is_active THEN RAISE EXCEPTION 'الحساب/الخزينة موقوف' USING ERRCODE = '23514'; END IF;
  IF _currency IS NOT NULL AND a.currency <> _currency THEN
    RAISE EXCEPTION 'عملة الحساب (%) لا تطابق عملة المستند (%)', a.currency, _currency USING ERRCODE = '23514';
  END IF;
  RETURN a;
END $$;

CREATE FUNCTION fin_private.check_date(_date date) RETURNS date
LANGUAGE plpgsql STABLE SET search_path = public AS $$
BEGIN
  IF _date IS NULL THEN RAISE EXCEPTION 'أدخل التاريخ' USING ERRCODE = '22023'; END IF;
  IF _date > (now() AT TIME ZONE 'Africa/Cairo')::date THEN RAISE EXCEPTION 'لا يمكن تسجيل مستند بتاريخ مستقبلي' USING ERRCODE = '22023'; END IF;
  IF _date < date '2000-01-01' THEN RAISE EXCEPTION 'تاريخ غير صالح' USING ERRCODE = '22023'; END IF;
  RETURN _date;
END $$;

CREATE FUNCTION fin_private.insert_doc(_key uuid, _kind text, _status text, _party uuid, _supplier uuid, _account uuid, _to_account uuid,
  _method uuid, _currency text, _amount numeric, _date date, _transfer_ref text, _counterparty text, _notes text, _reason text,
  _planned jsonb, _reversal_of uuid) RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents;
BEGIN
  INSERT INTO public.fin_documents(ref, kind, status, party_id, supplier_party_id, cash_account_id, to_cash_account_id, payment_method_id,
    currency, amount, doc_date, transfer_ref, counterparty_name, notes, reason, planned_allocations, reversal_of, idempotency_key, posted_at, posted_by)
  VALUES (fin_private.next_ref(CASE _kind WHEN 'receipt' THEN 'RC' WHEN 'customer_refund' THEN 'CR' WHEN 'supplier_payment' THEN 'PY'
            WHEN 'supplier_refund' THEN 'SR' WHEN 'direct_payment' THEN 'DP' WHEN 'account_transfer' THEN 'TR'
            WHEN 'opening_balance' THEN 'OB' ELSE 'RV' END),
          _kind, _status, _party, _supplier, _account, _to_account, _method, _currency, fin_private.check_amount(_amount),
          fin_private.check_date(_date), btrim(coalesce(_transfer_ref,'')), btrim(coalesce(_counterparty,'')), btrim(coalesce(_notes,'')),
          btrim(coalesce(_reason,'')), coalesce(_planned,'[]'::jsonb), _reversal_of, _key,
          CASE WHEN _status = 'posted' THEN now() END, CASE WHEN _status = 'posted' THEN auth.uid() END)
  RETURNING * INTO d;
  RETURN d;
END $$;

-- ---------------------------------------------------------------- allocation core
CREATE FUNCTION fin_private.alloc(_doc public.fin_documents, _reservation uuid, _amount numeric, _note text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; s text; sup uuid; due numeric; paid numeric; used numeric; aid uuid;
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

CREATE FUNCTION fin_private.apply_allocations(_doc public.fin_documents, _list jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE item jsonb;
BEGIN
  IF _list IS NULL OR _list = 'null'::jsonb THEN RETURN; END IF;
  IF jsonb_typeof(_list) <> 'array' THEN RAISE EXCEPTION 'قائمة التخصيص غير صالحة' USING ERRCODE = '22023'; END IF;
  FOR item IN SELECT e FROM jsonb_array_elements(_list) e ORDER BY e->>'reservation' LOOP
    IF (item->>'reservation') IS NULL OR (item->>'amount') IS NULL THEN RAISE EXCEPTION 'قائمة التخصيص غير صالحة' USING ERRCODE = '22023'; END IF;
    PERFORM fin_private.alloc(_doc, (item->>'reservation')::uuid, (item->>'amount')::numeric, item->>'note');
  END LOOP;
END $$;

-- ---------------------------------------------------------------- customer receipt
CREATE FUNCTION fin_private.record_receipt(_key uuid, _customer uuid, _account uuid, _method uuid, _amount numeric, _doc_date date,
  _transfer_ref text, _counterparty text, _notes text, _allocations jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts;
BEGIN
  PERFORM fin_private.require('receipts.create', 'تسجيل سندات القبض يحتاج صلاحية التحصيل');
  d := fin_private.existing(_key, 'receipt');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  PERFORM fin_private.lock_party(_customer, 'customer');
  a := fin_private.active_account(_account, NULL);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);
  d := fin_private.insert_doc(_key, 'receipt', 'posted', _customer, NULL, a.id, NULL, _method, a.currency, _amount, _doc_date,
                              _transfer_ref, _counterparty, _notes, '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  PERFORM fin_private.apply_allocations(d, _allocations);
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- supplier payment (posted directly)
CREATE FUNCTION fin_private.record_supplier_payment(_key uuid, _supplier uuid, _account uuid, _method uuid, _amount numeric, _doc_date date,
  _transfer_ref text, _counterparty text, _notes text, _allocations jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts;
BEGIN
  PERFORM fin_private.require('supplier_payments.create', 'صرف مدفوعات الموردين يحتاج صلاحية الصرف');
  d := fin_private.existing(_key, 'supplier_payment');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  PERFORM fin_private.lock_party(_supplier, 'supplier');
  a := fin_private.active_account(_account, NULL);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);
  d := fin_private.insert_doc(_key, 'supplier_payment', 'posted', _supplier, NULL, a.id, NULL, _method, a.currency, _amount, _doc_date,
                              _transfer_ref, _counterparty, _notes, '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  PERFORM fin_private.apply_allocations(d, _allocations);
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- supplier payment request (draft) → post / cancel
CREATE FUNCTION fin_private.request_supplier_payment(_key uuid, _supplier uuid, _currency text, _amount numeric, _notes text, _allocations jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; item jsonb; total numeric := 0;
BEGIN
  IF NOT (public.access_can('payment_requests.create') OR public.access_can('supplier_payments.create')) THEN
    RAISE EXCEPTION 'طلب صرف للمورد يحتاج صلاحية طلبات الدفع' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'supplier_payment');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  PERFORM fin_private.lock_party(_supplier, 'supplier');
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = _currency AND is_active) THEN
    RAISE EXCEPTION 'العملة غير متاحة' USING ERRCODE = '23503';
  END IF;
  IF _allocations IS NOT NULL AND jsonb_typeof(_allocations) <> 'array' THEN RAISE EXCEPTION 'قائمة التخصيص غير صالحة' USING ERRCODE = '22023'; END IF;
  FOR item IN SELECT e FROM jsonb_array_elements(coalesce(_allocations,'[]')) e LOOP
    IF NOT EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = (item->>'reservation')::uuid
                     AND t.supplier_party_id = _supplier AND t.currency = _currency) THEN
      RAISE EXCEPTION 'أحد الحجوزات لا يحتوي بنودًا لهذا المورد بنفس العملة' USING ERRCODE = '23514';
    END IF;
    total := total + fin_private.check_amount((item->>'amount')::numeric);
  END LOOP;
  IF total > _amount THEN RAISE EXCEPTION 'مجموع التخصيص أكبر من مبلغ الطلب' USING ERRCODE = '23514'; END IF;
  d := fin_private.insert_doc(_key, 'supplier_payment', 'draft', _supplier, NULL, NULL, NULL, NULL, _currency, _amount,
                              (now() AT TIME ZONE 'Africa/Cairo')::date, '', '', _notes, '', coalesce(_allocations,'[]'), NULL);
  RETURN fin_private.result(d, false);
END $$;

CREATE FUNCTION fin_private.post_supplier_payment(_doc uuid, _account uuid, _method uuid, _doc_date date, _transfer_ref text, _counterparty text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; pid uuid;
BEGIN
  PERFORM fin_private.require('supplier_payments.create', 'صرف مدفوعات الموردين يحتاج صلاحية الصرف');
  SELECT party_id INTO pid FROM public.fin_documents WHERE id = _doc;
  IF pid IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(pid, 'supplier');
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  IF d.kind <> 'supplier_payment' THEN RAISE EXCEPTION 'المستند ليس طلب صرف' USING ERRCODE = '23514'; END IF;
  IF d.status = 'posted' THEN RETURN fin_private.result(d, true); END IF;
  IF d.status <> 'draft' THEN RAISE EXCEPTION 'الطلب ليس مسودة' USING ERRCODE = '23514'; END IF;
  a := fin_private.active_account(_account, d.currency);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);
  UPDATE public.fin_documents SET status = 'posted', cash_account_id = a.id, payment_method_id = _method,
    doc_date = fin_private.check_date(_doc_date), transfer_ref = btrim(coalesce(_transfer_ref,'')),
    counterparty_name = btrim(coalesce(_counterparty,'')), posted_at = now(), posted_by = auth.uid()
  WHERE id = d.id RETURNING * INTO d;
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  PERFORM fin_private.apply_allocations(d, d.planned_allocations);
  RETURN fin_private.result(d, false);
END $$;

CREATE FUNCTION fin_private.cancel_draft(_doc uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents;
BEGIN
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  IF d.id IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  IF d.status <> 'draft' THEN RAISE EXCEPTION 'يمكن إلغاء المسودات فقط؛ المستند المُرحّل يُعكس' USING ERRCODE = '23514'; END IF;
  IF NOT (public.access_can('supplier_payments.create')
          OR (public.access_can('payment_requests.create') AND d.created_by = auth.uid())) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إلغاء هذا الطلب' USING ERRCODE = '42501';
  END IF;
  UPDATE public.fin_documents SET status = 'cancelled', reason = btrim(_reason), cancelled_at = now(), cancelled_by = auth.uid() WHERE id = d.id;
END $$;

