-- «اعمل مقاصة» spends the customer side on his open bookings for every customer (it relied on
-- apply_customer_balance, which only runs for credit customers, so a cash customer's netting stayed as balance).
CREATE OR REPLACE FUNCTION ops_private.party_netting(_key uuid, _party uuid, _currency text, _amount numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; acc public.cash_accounts; m uuid; rc public.fin_documents; sp public.fin_documents;
        owed numeric; due record; left_amt numeric; amt numeric;
BEGIN
  IF NOT (public.access_can('receipts.create') AND public.access_can('supplier_payments.create') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'المقاصة للحسابات' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب بيان المقاصة' USING ERRCODE = '23514'; END IF;
  rc := fin_private.existing(_key, 'receipt');
  IF rc.id IS NOT NULL THEN RETURN fin_private.result(rc, true); END IF;
  p := fin_private.lock_party(_party, NULL);
  IF NOT (p.is_customer AND p.is_supplier) THEN RAISE EXCEPTION 'المقاصة لجهة عميل ومورد في نفس الوقت' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.check_amount(_amount);
  SELECT coalesce(sum(o.owed), 0) INTO owed FROM ops_private.supplier_open_dues(p.id, _currency) o;
  IF _amount > owed THEN
    RAISE EXCEPTION 'المبلغ أكبر من المستحق لهذا المورد على الحجوزات (% %)', owed, _currency USING ERRCODE = '23514';
  END IF;
  acc := ops_private.net_account(_currency);
  SELECT id INTO m FROM public.payment_methods WHERE code = 'netting';
  rc := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, acc.id, NULL, m, _currency, _amount, ops_private.hb_today(),
                               '', '', 'مقاصة: ' || btrim(_note), '', '[]', NULL);
  PERFORM fin_private.move(rc.id, acc, 1::smallint, _amount, rc.doc_date);
  sp := fin_private.insert_doc(gen_random_uuid(), 'supplier_payment', 'posted', p.id, NULL, acc.id, NULL, m, _currency, _amount,
                               ops_private.hb_today(), '', '', 'مقاصة: ' || btrim(_note), '', '[]', NULL);
  PERFORM fin_private.move(sp.id, acc, (-1)::smallint, _amount, sp.doc_date);
  left_amt := _amount;
  FOR due IN SELECT * FROM ops_private.supplier_open_dues(p.id, _currency) LOOP
    EXIT WHEN left_amt <= 0;
    amt := least(left_amt, due.owed);
    PERFORM fin_private.alloc(sp, due.reservation_id, amt, 'مقاصة مع رصيد العميل');
    left_amt := left_amt - amt;
  END LOOP;
  -- the customer side goes on his open bookings, oldest first; what they can't take stays as his balance
  left_amt := _amount;
  FOR due IN SELECT * FROM ops_private.customer_open_dues(p.id, _currency) LOOP
    EXIT WHEN left_amt <= 0.005;
    amt := least(left_amt, due.owed);
    CONTINUE WHEN amt <= 0;
    PERFORM fin_private.alloc(rc, due.reservation_id, amt, 'مقاصة مع اللي ليه كمورد');
    left_amt := left_amt - amt;
  END LOOP;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_netting', 'parties', p.id,
          jsonb_build_object('amount', _amount, 'currency', _currency, 'receipt', rc.ref, 'supplier_payment', sp.ref, 'note', btrim(_note)));
  RETURN fin_private.result(rc, false) || jsonb_build_object('supplier_payment', sp.ref);
END $$;
