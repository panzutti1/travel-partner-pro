-- rollback-only: a schedule with part «عند المورد» lowers the planned collection at the supplier, so the part to us can be paid
BEGIN;
DO $t$
DECLARE rid uuid; acc uuid; hot numeric; r jsonb; due numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'e4902204-e23b-4e4e-b899-d18a0564ec87', 'role', 'authenticated')::text, true);
  SELECT r2.id INTO rid FROM reservations r2 JOIN hotel_bookings h ON h.reservation_id = r2.id
   WHERE h.stage IN ('confirmed', 'hotel_confirmation')
     AND (SELECT count(*) FROM reservations g WHERE g.group_id = r2.group_id) <= 1
     AND (SELECT m.paid FROM ops_private.hb_money(r2.id) m) = 0 AND (SELECT m.due FROM ops_private.hb_money(r2.id) m) > 1000 AND (SELECT m.currency FROM ops_private.hb_money(r2.id) m) = 'EGP'
     AND NOT EXISTS (SELECT 1 FROM reservation_payment_plans p WHERE p.reservation_id = r2.id AND p.hotel_document_id IS NOT NULL)
   LIMIT 1;
  IF rid IS NULL THEN RAISE EXCEPTION 'R:ok (no booking to try)'; END IF;
  SELECT m.due INTO due FROM ops_private.hb_money(rid) m;
  PERFORM public.booking_set_customer_due(rid, ops_private.hb_today() + 1, 'hotel');          -- all at the hotel
  PERFORM public.booking_set_customer_installments(rid, jsonb_build_array(
    jsonb_build_object('date', ops_private.hb_today(), 'amount', 500, 'way', 'transfer', 'note', ''),
    jsonb_build_object('date', ops_private.hb_today() + 1, 'amount', due - 500, 'way', 'hotel', 'note', '')), '');
  SELECT hotel_amount INTO hot FROM reservation_payment_plans WHERE reservation_id = rid;
  IF abs(hot - (due - 500)) > 0.01 THEN RAISE EXCEPTION 'plan not synced: %', hot; END IF;
  SELECT id INTO acc FROM cash_accounts WHERE kind = 'bank' AND is_active AND currency = 'EGP' AND code NOT LIKE 'NET-%' LIMIT 1;
  r := public.booking_group_pay(gen_random_uuid(), rid, jsonb_build_object('payments', jsonb_build_array(
    jsonb_build_object('account_id', acc, 'method_id', (SELECT id FROM payment_methods WHERE code = 'bank_transfer'), 'amount', 500, 'transfer_ref', 'T1'))));
  PERFORM public.booking_set_customer_due(rid, ops_private.hb_today() + 1, 'transfer');       -- all to us now
  SELECT hotel_amount INTO hot FROM reservation_payment_plans WHERE reservation_id = rid;
  IF hot > 0.005 THEN RAISE EXCEPTION 'single way did not clear the hotel part: %', hot; END IF;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
