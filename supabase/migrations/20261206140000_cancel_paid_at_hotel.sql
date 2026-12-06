-- Cancelling a booking the customer paid (partly) AT THE HOTEL («دفع عند المورد»; owner 2026-12-06, found by the
-- scenario tests: R26-00002 / R26-00017). Owner's rule: «الفندق بيرجعاه هو للعميل، مليش انا دعوة بيها» — the money the
-- hotel collected is between the hotel and the customer. Before:
--   * the direct payment stayed allocated on the cancelled booking, so the customer's account said we owe him what the
--     hotel holds (R26-00002: −11,100 instead of −1,100) and the hotel's account said it was paid that much;
--   * closing the settlement with any amount for the hotel failed («المبلغ أكبر من المستحق للمورد … (0)»): cancel_topup
--     tried to allocate our supplier payments on top of the hotel's own collection.
-- Now (ops_private.cancel_direct_trim): what the hotel collected stays on the cancelled booking only as far as it pays
-- the hotel's own fee out of the customer's fee — keep = least(collected, hotel fee − what we paid it, customer fee −
-- what the customer paid us); the rest leaves our books (the direct payment is reversed and posted again for the part
-- that stays, other bookings it covered keep their amounts). Run when the booking is cancelled (proposed fees) and again
-- when finance / the GM close it (final fees). cancel_topup counts that kept part as paid on both sides.
-- Owner's authorization for these financial functions: «أيوه صلّحهم» (2026-12-06).

CREATE OR REPLACE FUNCTION ops_private.cancel_direct_trim(_reservation uuid, _cur text, _cfee numeric, _sfee numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE h numeric; c numeric; s numeric; keep numeric; left_ numeric; doc public.fin_documents; nd public.fin_documents;
        mine numeric; take numeric; rest numeric; o record; sup uuid;
BEGIN
  SELECT coalesce(sum(amount), 0) INTO h FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'direct' AND currency = _cur;
  IF h <= 0.005 THEN RETURN 0; END IF;
  SELECT coalesce(sum(amount), 0) INTO c FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
  SELECT coalesce(sum(amount), 0) INTO s FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = _cur;
  keep := round(least(h, greatest(coalesce(_sfee, 0) - s, 0), greatest(coalesce(_cfee, 0) - c, 0)), 2);
  IF h - keep <= 0.005 THEN RETURN keep; END IF;
  left_ := keep;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR doc IN SELECT d.* FROM public.fin_documents d
              WHERE d.status = 'posted' AND d.kind = 'direct_payment'
                AND EXISTS (SELECT 1 FROM public.fin_allocations a WHERE a.document_id = d.id AND a.reservation_id = _reservation
                              AND a.status = 'active' AND a.side = 'direct' AND a.currency = _cur)
              ORDER BY d.doc_date, d.created_at FOR UPDATE LOOP
    SELECT coalesce(sum(amount), 0) INTO mine FROM public.fin_allocations
     WHERE document_id = doc.id AND reservation_id = _reservation AND status = 'active';
    take := least(mine, left_);
    left_ := left_ - take;
    -- the rest of the document (other bookings it paid, or not allocated yet) is posted again unchanged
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
  PERFORM set_config('vx.sys_alloc', '', true);
  PERFORM ops_private.res_event(_reservation, 'cancel_hotel_money', NULL, NULL,
    'فلوس العميل اللي مع الفندق بيرجعها الفندق للعميل مباشرة',
    jsonb_build_object('collected', h, 'kept_for_fee', keep, 'out_of_books', round(h - keep, 2), 'currency', _cur));
  RETURN keep;
END $$;
REVOKE ALL ON FUNCTION ops_private.cancel_direct_trim(uuid, text, numeric, numeric) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.cancel_topup(_reservation uuid, _cur text, _cfee numeric, _sfee numeric)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE have numeric; sup uuid; d public.fin_documents; free numeric; pool numeric; amt numeric; need numeric; direct numeric;
BEGIN
  -- what the hotel collected: only its fee out of the customer's fee stays on the booking (owner 2026-12-06)
  PERFORM ops_private.cancel_direct_trim(_reservation, _cur, _cfee, _sfee);
  SELECT coalesce(sum(amount), 0) INTO direct FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'direct' AND currency = _cur;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  SELECT coalesce(sum(amount), 0) INTO have FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
  IF _cfee > have + direct + 0.005 THEN
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'تسوية الإلغاء: إعادة حساب الغرامة'
     WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
    PERFORM ops_private.pay_use_balance(_reservation, _cfee - direct);
  END IF;

  SELECT t.supplier_party_id INTO sup FROM public.reservation_line_totals t
   WHERE t.reservation_id = _reservation AND t.currency = _cur AND t.supplier_party_id IS NOT NULL LIMIT 1;
  IF sup IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0) INTO have FROM public.fin_allocations
     WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier'
       AND supplier_party_id = sup AND currency = _cur;
    IF _sfee > have + direct + 0.005 THEN
      UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
             release_reason = 'تسوية الإلغاء: إعادة حساب اللي أخده المورد'
       WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier'
         AND supplier_party_id = sup AND currency = _cur;
      need := _sfee - direct;
      FOR d IN SELECT x.* FROM public.fin_documents x
                WHERE x.party_id = sup AND x.kind = 'supplier_payment' AND x.status = 'posted' AND x.currency = _cur
                  AND x.amount > fin_private.doc_allocated(x.id)
                ORDER BY (EXISTS (SELECT 1 FROM public.fin_allocations a
                                   WHERE a.document_id = x.id AND a.reservation_id = _reservation)) DESC,
                         x.doc_date, x.created_at LOOP
        EXIT WHEN need <= 0.005;
        free := d.amount - fin_private.doc_allocated(d.id);
        pool := fin_private.supplier_advance(sup, _cur);
        amt := least(free, pool, need);
        CONTINUE WHEN amt <= 0;
        PERFORM fin_private.alloc(d, _reservation, amt, 'اللي أخده المورد من الإلغاء');
        need := need - amt;
      END LOOP;
    END IF;
  END IF;
  PERFORM set_config('vx.sys_alloc', '', true);
END $function$;

-- cancelled at once: the hotel's collection leaves our books with the proposed fees already
CREATE OR REPLACE FUNCTION ops_private.hb_cancel_settle_trim(_reservation uuid, _reason text, _customer_fee numeric, _supplier_fee numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb; cur text;
BEGIN
  r := ops_private.hb_cancel_settle(_reservation, _reason, _customer_fee, _supplier_fee);
  SELECT currency INTO cur FROM public.cancellation_settlements WHERE reservation_id = _reservation;
  IF cur IS NOT NULL THEN
    PERFORM ops_private.cancel_direct_trim(_reservation, cur, coalesce(_customer_fee, 0), coalesce(_supplier_fee, 0));
  END IF;
  RETURN r;
END $function$;
REVOKE ALL ON FUNCTION ops_private.hb_cancel_settle_trim(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_cancel_settle_trim(uuid, text, numeric, numeric) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hotel_booking_cancel_settle(_reservation uuid, _reason text, _customer_fee numeric, _supplier_fee numeric)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  SELECT ops_private.hb_cancel_settle_trim(_reservation, _reason, _customer_fee, _supplier_fee) $function$;
