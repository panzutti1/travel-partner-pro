-- rollback-only: arrival into a chosen cashbox on a booking without terms, recorded at check-in, once
BEGIN;
DO $t$
DECLARE rid uuid; box uuid; n int; amt numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'e4902204-e23b-4e4e-b899-d18a0564ec87', 'role', 'authenticated')::text, true);
  SELECT r.id INTO rid FROM reservations r JOIN hotel_bookings h ON h.reservation_id = r.id
   WHERE h.stage = 'confirmed' AND (SELECT m.due - m.paid FROM ops_private.hb_money(r.id) m) > 2000
     AND (SELECT m.currency FROM ops_private.hb_money(r.id) m) = 'EGP' LIMIT 1;
  IF rid IS NULL THEN RAISE EXCEPTION 'R:ok (no booking to try)'; END IF;
  SELECT id INTO box FROM cash_accounts WHERE kind = 'cashbox' AND is_active AND currency = 'EGP' AND code NOT LIKE 'NET-%' LIMIT 1;
  PERFORM set_config('vx.arrival_box', box::text, true);
  PERFORM ops_private.pay_plan_set(rid, 1500, 0);
  PERFORM set_config('vx.arrival_box', '', true);
  UPDATE hotel_bookings SET stage = 'checked_in' WHERE reservation_id = rid;
  PERFORM ops_private.arrival_on_checkin(rid);  -- a second time records nothing
  SELECT count(*), sum(d.amount) INTO n, amt FROM fin_transfer_checks c JOIN fin_documents d ON d.id = c.document_id
   WHERE c.reservation_id = rid AND c.kind = 'cashbox' AND d.cash_account_id = box AND c.status::text = 'pending';
  IF n <> 1 OR amt <> 1500 THEN RAISE EXCEPTION 'expected one pending 1500, got % / %', n, amt; END IF;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
