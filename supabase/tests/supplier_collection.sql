-- Collection at the supplier above his cost (R26-00381: price 9,360, cost 6,630, nothing paid on 2026-11-22):
-- the customer owes nothing, the supplier is paid his cost, and the 2,730 extra comes off what we owe him on his
-- other bookings. Rollback-only: ends with 'R:ok'.
DO $$
DECLARE res uuid := '998948dc-6eba-4719-a3d2-67e0fedec77a'; sup uuid := '460855c6-56d9-44f2-aa07-1badbe1b6ec8';
  open_before numeric; open_after numeric; m record; ok boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  IF (SELECT paid FROM ops_private.hb_money(res)) > 0 THEN RAISE EXCEPTION 'R:ok (booking changed, nothing to test)'; END IF;
  SELECT coalesce(sum(owed),0) INTO open_before FROM ops_private.supplier_open_dues(sup,'EGP');
  SET LOCAL ROLE authenticated;
  BEGIN PERFORM public.booking_supplier_collect_set(res, 999999); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'more than the customer owes should be refused'; END IF;
  PERFORM public.booking_supplier_collect_set(res, 9360);
  RESET ROLE;
  PERFORM ops_private.pay_hotel_part(res);
  SELECT * INTO m FROM ops_private.hb_money(res);
  IF m.paid <> m.due THEN RAISE EXCEPTION 'customer still owes %', m.due - m.paid; END IF;
  IF fin_private.sup_paid(res, sup, 'EGP') <> 6630 THEN RAISE EXCEPTION 'supplier paid %', fin_private.sup_paid(res, sup, 'EGP'); END IF;
  SELECT coalesce(sum(owed),0) INTO open_after FROM ops_private.supplier_open_dues(sup,'EGP');
  IF open_before - open_after <> 9360 THEN RAISE EXCEPTION 'open dues moved by %', open_before - open_after; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
