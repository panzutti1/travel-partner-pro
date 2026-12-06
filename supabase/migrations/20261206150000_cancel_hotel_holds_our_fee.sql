-- Follow-up of 20261206140000_cancel_paid_at_hotel (owner 2026-12-06 on R26-00017: «يبقى هنا على المورد لينا 1000 عشان
-- هو الخد الفلوس كلها»): when the hotel collected the customer's money, the WHOLE customer fee is paid out of it — the
-- hotel keeps its own fee, and OUR part of the fee stays with the hotel as money it owes us (not on the customer).
--   keep  = least(collected, hotel fee − what we paid it, customer fee − what the customer paid us)  → stays a direct payment
--   ours  = least(collected − keep, customer fee − what the customer paid us − keep)                  → the hotel owes it to us
-- «ours» is booked like a netting (the NET-<CUR> internal account, balance always 0): a receipt from the customer
-- allocated to the cancelled booking (his fee is paid) and a supplier payment to the hotel left unallocated (our balance
-- with the hotel = it owes us). Everything happens when finance / the GM close the cancellation (final fees): the cancel
-- itself is back to the plain `ops_private.hb_cancel_settle` (the proposed fees can still change).

CREATE OR REPLACE FUNCTION ops_private.cancel_direct_trim(_reservation uuid, _cur text, _cfee numeric, _sfee numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE h numeric; c numeric; s numeric; keep numeric; ours numeric; left_ numeric; doc public.fin_documents; nd public.fin_documents;
        mine numeric; take numeric; rest numeric; o record; r public.reservations; sup uuid; acc public.cash_accounts; m uuid;
        rc public.fin_documents; sp public.fin_documents;
BEGIN
  SELECT coalesce(sum(amount), 0) INTO h FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'direct' AND currency = _cur;
  IF h <= 0.005 THEN RETURN 0; END IF;
  SELECT coalesce(sum(amount), 0) INTO c FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
  SELECT coalesce(sum(amount), 0) INTO s FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = _cur;
  keep := round(least(h, greatest(coalesce(_sfee, 0) - s, 0), greatest(coalesce(_cfee, 0) - c, 0)), 2);
  ours := round(least(h - keep, greatest(coalesce(_cfee, 0) - c - keep, 0)), 2);
  IF h - keep <= 0.005 THEN RETURN keep; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  left_ := keep;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR doc IN SELECT d.* FROM public.fin_documents d
              WHERE d.status = 'posted' AND d.kind = 'direct_payment'
                AND EXISTS (SELECT 1 FROM public.fin_allocations a WHERE a.document_id = d.id AND a.reservation_id = _reservation
                              AND a.status = 'active' AND a.side = 'direct' AND a.currency = _cur)
              ORDER BY d.doc_date, d.created_at FOR UPDATE LOOP
    sup := doc.supplier_party_id;
    SELECT coalesce(sum(amount), 0) INTO mine FROM public.fin_allocations
     WHERE document_id = doc.id AND reservation_id = _reservation AND status = 'active';
    take := least(mine, left_);
    left_ := left_ - take;
    rest := doc.amount - mine;
    CREATE TEMP TABLE IF NOT EXISTS vx_trim_others(rid uuid, amount numeric) ON COMMIT DROP;
    DELETE FROM vx_trim_others WHERE true;
    INSERT INTO vx_trim_others SELECT reservation_id, amount FROM public.fin_allocations
     WHERE document_id = doc.id AND reservation_id <> _reservation AND status = 'active';
    PERFORM ops_private.wht_doc_undo(md5(doc.id::text || ':cancel-trim:' || _reservation::text || ':' || now()::text)::uuid, doc.id,
      'إلغاء الحجز: فلوس العميل اللي مع الفندق بيرجعها الفندق للعميل');
    IF rest + take > 0.005 THEN
      nd := fin_private.insert_doc(gen_random_uuid(), 'direct_payment', 'posted', doc.party_id, doc.supplier_party_id, NULL, NULL,
              doc.payment_method_id, doc.currency, round(rest + take, 2), doc.doc_date, doc.transfer_ref, doc.counterparty_name,
              doc.notes || ' — بعد إلغاء الحجز', '', '[]', NULL);
      FOR o IN SELECT * FROM vx_trim_others LOOP
        PERFORM fin_private.alloc(nd, o.rid, o.amount, 'دفع مباشر للمورد');
      END LOOP;
      IF take > 0.005 THEN PERFORM fin_private.alloc(nd, _reservation, take, 'اللي الفندق خده من غرامة الإلغاء'); END IF;
      UPDATE public.reservation_payment_plans SET hotel_document_id = nd.id WHERE hotel_document_id = doc.id;
    ELSE
      UPDATE public.reservation_payment_plans SET hotel_document_id = NULL WHERE hotel_document_id = doc.id;
    END IF;
  END LOOP;
  -- our part of the customer's fee is with the hotel: the customer paid it, the hotel owes it to us
  IF ours > 0.005 AND sup IS NOT NULL THEN
    acc := ops_private.net_account(_cur);
    SELECT id INTO m FROM public.payment_methods WHERE code = 'netting';
    rc := fin_private.insert_doc(md5(_reservation::text || ':cancel-hotel-fee:receipt')::uuid, 'receipt', 'posted', r.customer_party_id, NULL,
            acc.id, NULL, m, _cur, ours, ops_private.hb_today(), '', '',
            'غرامة إلغاء ' || r.ref || ' — اتدفعت للفندق ونصيبنا عنده', '', '[]', NULL);
    PERFORM fin_private.move(rc.id, acc, 1::smallint, ours, rc.doc_date);
    sp := fin_private.insert_doc(md5(_reservation::text || ':cancel-hotel-fee:supplier')::uuid, 'supplier_payment', 'posted', sup, NULL,
            acc.id, NULL, m, _cur, ours, ops_private.hb_today(), '', '',
            'نصيبنا من غرامة إلغاء ' || r.ref || ' — مع الفندق (عليه لينا)', '', '[]', NULL);
    PERFORM fin_private.move(sp.id, acc, (-1)::smallint, ours, sp.doc_date);
    PERFORM fin_private.alloc(rc, _reservation, ours, 'غرامة الإلغاء اللي الفندق حصّلها');
  END IF;
  PERFORM set_config('vx.sys_alloc', '', true);
  PERFORM ops_private.res_event(_reservation, 'cancel_hotel_money', NULL, NULL,
    'فلوس العميل اللي مع الفندق بيرجعها الفندق للعميل مباشرة',
    jsonb_build_object('collected', h, 'kept_for_hotel_fee', keep, 'hotel_owes_us', ours,
                       'out_of_books', round(h - keep - ours, 2), 'currency', _cur));
  RETURN keep;
END $$;
REVOKE ALL ON FUNCTION ops_private.cancel_direct_trim(uuid, text, numeric, numeric) FROM PUBLIC, anon, authenticated;

-- the cancel itself: the plain function again (the decision does the hotel part with the final fees)
CREATE OR REPLACE FUNCTION public.hotel_booking_cancel_settle(_reservation uuid, _reason text, _customer_fee numeric, _supplier_fee numeric)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.hb_cancel_settle(_reservation, _reason, _customer_fee, _supplier_fee) $function$;
REVOKE EXECUTE ON FUNCTION ops_private.hb_cancel_settle_trim(uuid, text, numeric, numeric) FROM authenticated;
