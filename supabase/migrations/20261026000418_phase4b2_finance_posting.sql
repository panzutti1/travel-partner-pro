-- Phase 4B (2/2): refunds, direct payments, transfers, opening balances, allocate/release, reversal, wrappers.

-- ---------------------------------------------------------------- refunds (from unallocated credit / advance only)
CREATE FUNCTION fin_private.record_refund(_key uuid, _side text, _party uuid, _account uuid, _method uuid, _amount numeric, _doc_date date,
  _transfer_ref text, _counterparty text, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; k text; avail numeric;
BEGIN
  IF _side = 'customer' THEN
    PERFORM fin_private.require('receipts.create', 'رد المبالغ للعملاء يحتاج صلاحية التحصيل'); k := 'customer_refund';
  ELSIF _side = 'supplier' THEN
    PERFORM fin_private.require('supplier_payments.create', 'استرداد المبالغ من الموردين يحتاج صلاحية الصرف'); k := 'supplier_refund';
  ELSE RAISE EXCEPTION 'نوع الرد غير صالح' USING ERRCODE = '22023'; END IF;
  d := fin_private.existing(_key, k);
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  PERFORM fin_private.lock_party(_party, _side);
  a := fin_private.active_account(_account, NULL);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);
  PERFORM fin_private.check_amount(_amount);
  avail := CASE WHEN _side = 'customer' THEN fin_private.customer_credit(_party, a.currency) ELSE fin_private.supplier_advance(_party, a.currency) END;
  IF _amount > avail THEN
    RAISE EXCEPTION '% (% %)', CASE WHEN _side = 'customer' THEN 'المبلغ أكبر من الرصيد الدائن غير المخصص للعميل'
                                    ELSE 'المبلغ أكبر من الدفعات المقدمة غير المخصصة لدى المورد' END,
      greatest(avail, 0), a.currency USING ERRCODE = '23514';
  END IF;
  d := fin_private.insert_doc(_key, k, 'posted', _party, NULL, a.id, NULL, _method, a.currency, _amount, _doc_date,
                              _transfer_ref, _counterparty, _notes, '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, (CASE WHEN _side = 'customer' THEN -1 ELSE 1 END)::smallint, d.amount, d.doc_date);
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- direct payment to supplier (no company cash)
CREATE FUNCTION fin_private.record_direct_payment(_key uuid, _customer uuid, _supplier uuid, _reservation uuid, _currency text, _amount numeric,
  _doc_date date, _method uuid, _transfer_ref text, _counterparty text, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents;
BEGIN
  PERFORM fin_private.require('receipts.create', 'تسجيل الدفع المباشر للمورد يحتاج صلاحية التحصيل');
  PERFORM fin_private.require('supplier_costs.view', 'تسجيل الدفع المباشر للمورد يحتاج صلاحية رؤية التكاليف');
  d := fin_private.existing(_key, 'direct_payment');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  IF _customer = _supplier THEN RAISE EXCEPTION 'العميل والمورد يجب أن يكونا طرفين مختلفين' USING ERRCODE = '23514'; END IF;
  IF _customer < _supplier THEN
    PERFORM fin_private.lock_party(_customer, 'customer'); PERFORM fin_private.lock_party(_supplier, 'supplier');
  ELSE
    PERFORM fin_private.lock_party(_supplier, 'supplier'); PERFORM fin_private.lock_party(_customer, 'customer');
  END IF;
  IF _method IS NOT NULL THEN PERFORM fin_private.check_method(_method, _transfer_ref, true); END IF;
  IF _reservation IS NULL THEN RAISE EXCEPTION 'الدفع المباشر يُسجل على حجز محدد' USING ERRCODE = '23514'; END IF;
  d := fin_private.insert_doc(_key, 'direct_payment', 'posted', _customer, _supplier, NULL, NULL, _method, _currency, _amount, _doc_date,
                              _transfer_ref, _counterparty, _notes, '', '[]', NULL);
  PERFORM fin_private.alloc(d, _reservation, d.amount, 'دفع مباشر للمورد');
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- account transfer / opening balance
CREATE FUNCTION fin_private.account_transfer(_key uuid, _from uuid, _to uuid, _amount numeric, _doc_date date, _transfer_ref text, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; b public.cash_accounts;
BEGIN
  PERFORM fin_private.require('cash_accounts.manage', 'التحويل بين الحسابات يحتاج صلاحية إدارة الخزائن');
  d := fin_private.existing(_key, 'account_transfer');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  IF _from IS NULL OR _to IS NULL OR _from = _to THEN RAISE EXCEPTION 'اختر حسابين مختلفين' USING ERRCODE = '23514'; END IF;
  IF _from < _to THEN a := fin_private.active_account(_from, NULL); b := fin_private.active_account(_to, a.currency);
  ELSE b := fin_private.active_account(_to, NULL); a := fin_private.active_account(_from, b.currency); END IF;
  d := fin_private.insert_doc(_key, 'account_transfer', 'posted', NULL, NULL, a.id, b.id, NULL, a.currency, _amount, _doc_date,
                              _transfer_ref, '', _notes, '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  PERFORM fin_private.move(d.id, b, 1::smallint, d.amount, d.doc_date);
  RETURN fin_private.result(d, false);
END $$;

CREATE FUNCTION fin_private.opening_balance(_key uuid, _account uuid, _amount numeric, _doc_date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts;
BEGIN
  PERFORM fin_private.require('cash_accounts.manage', 'الرصيد الافتتاحي يحتاج صلاحية إدارة الخزائن');
  d := fin_private.existing(_key, 'opening_balance');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  a := fin_private.active_account(_account, NULL);
  IF EXISTS (SELECT 1 FROM public.fin_cash_movements WHERE cash_account_id = a.id) THEN
    RAISE EXCEPTION 'الرصيد الافتتاحي يُسجل قبل أي حركة على الحساب' USING ERRCODE = '23514';
  END IF;
  d := fin_private.insert_doc(_key, 'opening_balance', 'posted', NULL, NULL, a.id, NULL, NULL, a.currency, _amount, _doc_date,
                              '', '', _notes, '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- allocate / release on existing documents
CREATE FUNCTION fin_private.allocate(_doc uuid, _reservation uuid, _amount numeric, _note text) RETURNS jsonb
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
  RETURN jsonb_build_object('id', aid, 'unallocated', d.amount - fin_private.doc_allocated(d.id));
END $$;

CREATE FUNCTION fin_private.release_allocation(_allocation uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE al public.fin_allocations; d public.fin_documents;
BEGIN
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب إلغاء التخصيص' USING ERRCODE = '23514'; END IF;
  SELECT * INTO al FROM public.fin_allocations WHERE id = _allocation;
  IF al.id IS NULL THEN RAISE EXCEPTION 'التخصيص غير موجود' USING ERRCODE = '23503'; END IF;
  IF al.side = 'direct' THEN RAISE EXCEPTION 'لا يُفك تخصيص الدفع المباشر؛ اعكس المستند بالكامل' USING ERRCODE = '23514'; END IF;
  IF al.side = 'customer' THEN PERFORM fin_private.require('receipts.create', 'إلغاء التخصيص يحتاج صلاحية التحصيل');
  ELSE PERFORM fin_private.require('supplier_payments.create', 'إلغاء التخصيص يحتاج صلاحية الصرف'); END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = al.document_id;
  PERFORM fin_private.lock_party(d.party_id, NULL);
  PERFORM 1 FROM public.fin_documents WHERE id = d.id FOR UPDATE;
  SELECT * INTO al FROM public.fin_allocations WHERE id = _allocation FOR UPDATE;
  IF al.status <> 'active' THEN RAISE EXCEPTION 'التخصيص ملغى بالفعل' USING ERRCODE = '23514'; END IF;
  UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(), release_reason = btrim(_reason)
  WHERE id = al.id;
  IF al.side = 'customer' THEN
    PERFORM ops_private.res_event(al.reservation_id, 'payment_released', NULL, NULL, btrim(_reason),
      jsonb_build_object('document', d.ref, 'amount', al.amount, 'currency', al.currency));
  END IF;
END $$;

-- ---------------------------------------------------------------- reversal
CREATE FUNCTION fin_private.reverse(_key uuid, _doc uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; rv public.fin_documents; al public.fin_allocations; m record; a public.cash_accounts;
        today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب العكس' USING ERRCODE = '23514'; END IF;
  rv := fin_private.existing(_key, 'reversal');
  IF rv.id IS NOT NULL THEN RETURN fin_private.result(rv, true); END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.id IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  IF NOT public.access_can_approve('transactions.approve', d.amount, d.currency) THEN
    RAISE EXCEPTION 'عكس المستندات المالية يحتاج صلاحية اعتماد المعاملات في حدود % %', d.amount, d.currency USING ERRCODE = '42501';
  END IF;
  IF d.kind = 'reversal' THEN RAISE EXCEPTION 'لا يمكن عكس قيد عكسي' USING ERRCODE = '23514'; END IF;
  IF d.party_id IS NOT NULL AND d.supplier_party_id IS NOT NULL THEN
    PERFORM fin_private.lock_party(least(d.party_id, d.supplier_party_id), NULL);
    PERFORM fin_private.lock_party(greatest(d.party_id, d.supplier_party_id), NULL);
  ELSIF d.party_id IS NOT NULL THEN PERFORM fin_private.lock_party(d.party_id, NULL);
  END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  IF d.status = 'reversed' THEN RAISE EXCEPTION 'تم عكس المستند من قبل' USING ERRCODE = '23514'; END IF;
  IF d.status <> 'posted' THEN RAISE EXCEPTION 'يُعكس المستند المُرحّل فقط؛ المسودة تُلغى' USING ERRCODE = '23514'; END IF;

  FOR al IN SELECT * FROM public.fin_allocations WHERE document_id = d.id AND status = 'active' ORDER BY reservation_id FOR UPDATE LOOP
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
      release_reason = 'عكس المستند ' || d.ref WHERE id = al.id;
    IF al.side IN ('customer','direct') THEN
      PERFORM ops_private.res_event(al.reservation_id, 'payment_released', NULL, NULL, btrim(_reason),
        jsonb_build_object('document', d.ref, 'amount', al.amount, 'currency', al.currency, 'reversal', true));
    END IF;
  END LOOP;

  rv := fin_private.insert_doc(_key, 'reversal', 'posted', d.party_id, d.supplier_party_id, d.cash_account_id, d.to_cash_account_id,
                               d.payment_method_id, d.currency, d.amount, today, d.transfer_ref, d.counterparty_name,
                               'عكس ' || d.ref, _reason, '[]', d.id);
  FOR m IN SELECT cash_account_id, direction, amount FROM public.fin_cash_movements WHERE document_id = d.id ORDER BY cash_account_id LOOP
    a := fin_private.lock_account(m.cash_account_id);
    PERFORM fin_private.move(rv.id, a, (-m.direction)::smallint, m.amount, today);
  END LOOP;
  UPDATE public.fin_documents SET status = 'reversed' WHERE id = d.id;

  IF d.kind = 'receipt' AND fin_private.customer_credit(d.party_id, d.currency) < 0 THEN
    RAISE EXCEPTION 'لا يمكن العكس: جزء من المبلغ تم رده للعميل؛ اعكس سند الرد أولًا' USING ERRCODE = '23514';
  END IF;
  IF d.kind = 'supplier_payment' AND fin_private.supplier_advance(d.party_id, d.currency) < 0 THEN
    RAISE EXCEPTION 'لا يمكن العكس: جزء من المبلغ استُرد من المورد؛ اعكس سند الاسترداد أولًا' USING ERRCODE = '23514';
  END IF;
  RETURN fin_private.result(rv, false);
END $$;

-- ---------------------------------------------------------------- grants + public wrappers
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['fin_private.lock_party(uuid,text)','fin_private.active_account(uuid,text)','fin_private.check_date(date)',
    'fin_private.insert_doc(uuid,text,text,uuid,uuid,uuid,uuid,uuid,text,numeric,date,text,text,text,text,jsonb,uuid)',
    'fin_private.alloc(public.fin_documents,uuid,numeric,text)','fin_private.apply_allocations(public.fin_documents,jsonb)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

DO $$
DECLARE
  defs text[][] := ARRAY[
    ARRAY['fin_record_receipt', '_key uuid, _customer uuid, _account uuid, _method uuid, _amount numeric, _doc_date date, _transfer_ref text DEFAULT '''', _counterparty text DEFAULT '''', _notes text DEFAULT '''', _allocations jsonb DEFAULT ''[]''', '_key, _customer, _account, _method, _amount, _doc_date, _transfer_ref, _counterparty, _notes, _allocations', 'jsonb', 'uuid,uuid,uuid,uuid,numeric,date,text,text,text,jsonb'],
    ARRAY['fin_record_supplier_payment', '_key uuid, _supplier uuid, _account uuid, _method uuid, _amount numeric, _doc_date date, _transfer_ref text DEFAULT '''', _counterparty text DEFAULT '''', _notes text DEFAULT '''', _allocations jsonb DEFAULT ''[]''', '_key, _supplier, _account, _method, _amount, _doc_date, _transfer_ref, _counterparty, _notes, _allocations', 'jsonb', 'uuid,uuid,uuid,uuid,numeric,date,text,text,text,jsonb'],
    ARRAY['fin_request_supplier_payment', '_key uuid, _supplier uuid, _currency text, _amount numeric, _notes text DEFAULT '''', _allocations jsonb DEFAULT ''[]''', '_key, _supplier, _currency, _amount, _notes, _allocations', 'jsonb', 'uuid,uuid,text,numeric,text,jsonb'],
    ARRAY['fin_post_supplier_payment', '_doc uuid, _account uuid, _method uuid, _doc_date date, _transfer_ref text DEFAULT '''', _counterparty text DEFAULT ''''', '_doc, _account, _method, _doc_date, _transfer_ref, _counterparty', 'jsonb', 'uuid,uuid,uuid,date,text,text'],
    ARRAY['fin_cancel_draft', '_doc uuid, _reason text', '_doc, _reason', 'void', 'uuid,text'],
    ARRAY['fin_record_refund', '_key uuid, _side text, _party uuid, _account uuid, _method uuid, _amount numeric, _doc_date date, _transfer_ref text DEFAULT '''', _counterparty text DEFAULT '''', _notes text DEFAULT ''''', '_key, _side, _party, _account, _method, _amount, _doc_date, _transfer_ref, _counterparty, _notes', 'jsonb', 'uuid,text,uuid,uuid,uuid,numeric,date,text,text,text'],
    ARRAY['fin_record_direct_payment', '_key uuid, _customer uuid, _supplier uuid, _reservation uuid, _currency text, _amount numeric, _doc_date date, _method uuid DEFAULT NULL, _transfer_ref text DEFAULT '''', _counterparty text DEFAULT '''', _notes text DEFAULT ''''', '_key, _customer, _supplier, _reservation, _currency, _amount, _doc_date, _method, _transfer_ref, _counterparty, _notes', 'jsonb', 'uuid,uuid,uuid,uuid,text,numeric,date,uuid,text,text,text'],
    ARRAY['fin_account_transfer', '_key uuid, _from uuid, _to uuid, _amount numeric, _doc_date date, _transfer_ref text DEFAULT '''', _notes text DEFAULT ''''', '_key, _from, _to, _amount, _doc_date, _transfer_ref, _notes', 'jsonb', 'uuid,uuid,uuid,numeric,date,text,text'],
    ARRAY['fin_opening_balance', '_key uuid, _account uuid, _amount numeric, _doc_date date, _notes text DEFAULT ''''', '_key, _account, _amount, _doc_date, _notes', 'jsonb', 'uuid,uuid,numeric,date,text'],
    ARRAY['fin_allocate', '_doc uuid, _reservation uuid, _amount numeric, _note text DEFAULT ''''', '_doc, _reservation, _amount, _note', 'jsonb', 'uuid,uuid,numeric,text'],
    ARRAY['fin_release_allocation', '_allocation uuid, _reason text', '_allocation, _reason', 'void', 'uuid,text'],
    ARRAY['fin_reverse', '_key uuid, _doc uuid, _reason text', '_key, _doc, _reason', 'jsonb', 'uuid,uuid,text']
  ];
  d text[];
BEGIN
  FOREACH d SLICE 1 IN ARRAY defs LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION fin_private.%s(%s) FROM PUBLIC, anon', replace(d[1], 'fin_', ''), d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION fin_private.%s(%s) TO authenticated, service_role', replace(d[1], 'fin_', ''), d[5]);
    EXECUTE format('CREATE FUNCTION public.%s(%s) RETURNS %s LANGUAGE sql SECURITY INVOKER SET search_path = public AS $f$ SELECT fin_private.%s(%s) $f$',
                   d[1], d[2], d[4], replace(d[1], 'fin_', ''), d[3]);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s(%s) FROM PUBLIC, anon', d[1], d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s(%s) TO authenticated, service_role', d[1], d[5]);
  END LOOP;
END $$;
