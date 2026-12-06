-- Rollback-only: a pending cancellation settlement notifies the GMs + finance, closing it notifies the employee.
BEGIN;
DO $t$
DECLARE rid uuid; emp uuid; gm uuid; n0 int; n1 int; n2 int; want int;
BEGIN
  SELECT r.id INTO rid FROM public.reservations r
   WHERE NOT EXISTS (SELECT 1 FROM public.cancellation_settlements c WHERE c.reservation_id = r.id) LIMIT 1;
  SELECT id INTO emp FROM public.profiles WHERE is_active AND NOT (id = ANY(ops_private.gm_users()))
     AND NOT (id = ANY(ops_private.perm_users('receipts.create'))) LIMIT 1;
  gm := (ops_private.gm_users())[1];
  want := cardinality(ARRAY(SELECT DISTINCT u FROM unnest(ops_private.gm_users() || ops_private.perm_users('receipts.create')) u));
  SELECT count(*) INTO n0 FROM public.inbox_items;
  INSERT INTO public.cancellation_settlements(reservation_id, currency, sell, cost, paid, supplier_paid,
    proposed_customer_fee, proposed_supplier_fee, reason, status, created_by)
  VALUES (rid, 'EGP', 1000, 800, 500, 0, 100, 50, 'اختبار', 'pending', emp);
  SELECT count(*) INTO n1 FROM public.inbox_items;
  IF n1 - n0 <> want THEN RAISE EXCEPTION 'pending: % notifications, want %', n1 - n0, want; END IF;
  UPDATE public.cancellation_settlements SET status = 'done', way = 'refund', refund_amount = 400, note = 'تمام',
         decided_by = gm, decided_at = now() WHERE reservation_id = rid;
  SELECT count(*) INTO n2 FROM public.inbox_items;
  IF n2 - n1 <> 1 THEN RAISE EXCEPTION 'done: % notifications, want 1', n2 - n1; END IF;
  RAISE NOTICE 'cancellation_notify ok';
END $t$;
ROLLBACK;
