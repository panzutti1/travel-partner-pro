-- When the GM raises a cancellation fee above what was proposed, the extra
-- fee is now covered from money already paid, on both sides:
--  * customer: from his unused balance (incl. the payment that was on this booking)
--  * supplier: from what we already paid that supplier
-- Before: a payment can only have one active allocation per booking, so the
-- top-up silently failed. The cancelled booking then showed a debt in
-- «متابعة التحصيل» while the customer had balance, and «مستحقات الموردين»
-- asked us to pay the supplier again while he still held our money.
CREATE OR REPLACE FUNCTION ops_private.cancel_topup(_reservation uuid, _cur text, _cfee numeric, _sfee numeric)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $fn$
DECLARE have numeric; sup uuid; d public.fin_documents; free numeric; pool numeric; amt numeric; need numeric;
BEGIN
  PERFORM set_config('vx.sys_alloc', 'on', true);
  SELECT coalesce(sum(amount), 0) INTO have FROM public.fin_allocations
   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
  IF _cfee > have + 0.005 THEN
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'تسوية الإلغاء: إعادة حساب الغرامة'
     WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = _cur;
    PERFORM ops_private.pay_use_balance(_reservation, _cfee);
  END IF;

  SELECT t.supplier_party_id INTO sup FROM public.reservation_line_totals t
   WHERE t.reservation_id = _reservation AND t.currency = _cur AND t.supplier_party_id IS NOT NULL LIMIT 1;
  IF sup IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0) INTO have FROM public.fin_allocations
     WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier'
       AND supplier_party_id = sup AND currency = _cur;
    IF _sfee > have + 0.005 THEN
      UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
             release_reason = 'تسوية الإلغاء: إعادة حساب اللي أخده المورد'
       WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier'
         AND supplier_party_id = sup AND currency = _cur;
      need := _sfee;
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
END $fn$;
REVOKE ALL ON FUNCTION ops_private.cancel_topup(uuid, text, numeric, numeric) FROM PUBLIC, anon, authenticated;

DO $$
DECLARE src text := pg_get_functiondef('ops_private.cancellation_decide(uuid,numeric,numeric,text,jsonb,text)'::regprocedure);
        old_block text := $o$  owed := cfee - (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
                   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = c.currency);
  IF owed > 0 THEN
    BEGIN
      PERFORM set_config('vx.sys_alloc', 'on', true);
      PERFORM ops_private.pay_use_balance(_reservation, owed);
      PERFORM set_config('vx.sys_alloc', '', true);
    EXCEPTION WHEN others THEN PERFORM set_config('vx.sys_alloc', '', true);
    END;
  END IF;$o$;
BEGIN
  IF position(old_block IN src) = 0 THEN RAISE EXCEPTION 'cancellation_decide anchor not found'; END IF;
  EXECUTE replace(src, old_block, '  PERFORM ops_private.cancel_topup(_reservation, c.currency, cfee, sfee);');
END $$;
