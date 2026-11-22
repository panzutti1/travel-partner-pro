-- rollback-only: check-in is refused while the customer still owes (cash customer), allowed once paid or covered by
-- a planned collection at the supplier. Picks live confirmed bookings; raises R:... with what it saw.
DO $$
DECLARE rid uuid; out text := ''; msg text; mon record;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  FOR rid IN SELECT b.reservation_id FROM hotel_bookings b JOIN reservations r ON r.id = b.reservation_id
              JOIN parties p ON p.id = r.customer_party_id
             WHERE b.stage = 'confirmed' AND p.payment_mode <> 'credit' LIMIT 6 LOOP
    SELECT * INTO mon FROM ops_private.hb_money(rid);
    BEGIN
      PERFORM ops_private.hb_check_in(rid, '');
      out := out || E'\n' || rid || ' left ' || (mon.due - mon.paid - ops_private.sup_collect_planned(rid)) || ' -> allowed (or refused for another reason)';
    EXCEPTION WHEN OTHERS THEN
      GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
      out := out || E'\n' || rid || ' left ' || (mon.due - mon.paid - ops_private.sup_collect_planned(rid)) || ' -> ' || msg;
    END;
  END LOOP;
  RAISE EXCEPTION 'R:%', out;
END $$;
