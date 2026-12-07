-- «دفع كام عند الفندق / المورد؟» (owner 2026-12-07: «المفروض يدفع 18 … لو كتب دفع 20 فالـ 2000 زيادة دول يروحوا رصيد عند
-- العميل … لو جزء عندنا وجزء هناك يحسب الزيادة أوتوماتيك بالاتنين»). The check-in now always asks how much the customer
-- paid at the supplier, also when he owes nothing or the supplier's part was recorded before. What is left on the booking
-- (due − everything paid: to us + recorded at the supplier) is recorded as usual; the extra goes to his balance through
-- `ops_private.overpay_at_supplier` (20261207120000).
--   * `supplier_collect_record`: a booking with nothing left books the whole amount as extra straight away (before it
--     would reopen the recorded supplier part and leave it open).
--   * `hb_check_in_collect`: another amount typed at check-in after the supplier's part was recorded is recorded too.
-- Guarded text replaces. Owner's authorization required («tab2»).
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
  out := replace(src, $a$  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  IF pl.hotel_document_id IS NOT NULL THEN$a$, $b$  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  -- nothing left on the booking: all of it is extra = the customer's balance, the supplier owes it to us (owner 2026-12-07)
  SELECT * INTO mon FROM ops_private.hb_money(_res);
  IF amt > 0.005 AND fin_private.cust_due(_res, mon.currency) - fin_private.cust_paid(_res, mon.currency) <= 0.005 THEN
    PERFORM ops_private.overpay_at_supplier(_res, amt, _note);
    RETURN jsonb_build_object('recorded', true, 'amount', 0, 'extra', amt);
  END IF;
  IF pl.hotel_document_id IS NOT NULL THEN$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_collect_record changed (nothing left)'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('ops_private.hb_check_in_collect(uuid,text,numeric)'::regprocedure);
  out := replace(src, $a$  IF _collected IS NOT NULL AND pl.hotel_document_id IS NULL
     AND round(_collected, 2) <> round(greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(_reservation), 0), 2) THEN$a$,
  $b$  -- after the supplier's part was recorded, another amount paid there is recorded too (owner 2026-12-07)
  IF _collected IS NOT NULL AND (
       (pl.hotel_document_id IS NULL
        AND round(_collected, 2) <> round(greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(_reservation), 0), 2))
       OR (pl.hotel_document_id IS NOT NULL AND round(_collected, 2) > 0)) THEN$b$);
  IF out = src THEN RAISE EXCEPTION 'hb_check_in_collect changed'; END IF;
  EXECUTE out;
END $patch$;
