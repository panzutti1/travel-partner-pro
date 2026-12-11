-- «عند المورد» everywhere: whenever a booking's rest is to be paid at the supplier (customer_pay_way = 'hotel'),
-- the supplier collection plan follows what the customer still owes — whatever screen or step set it
-- (create booking, price approval after a hold, edits of rooms/transfers/extras, cheques, installments, room moves).
-- Before: only «ميعاد الدفع» on the booking page planned it; create-booking and other paths left a label only
-- (e.g. R26-00038: 5,300 shown as owed to us and the full cost shown as owed to the supplier).

-- 1) one sync rule
CREATE OR REPLACE FUNCTION ops_private.pay_way_hotel_sync(_res uuid, _was_hotel boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE w text; st text; pl public.reservation_payment_plans; mon record; rec numeric; left_ numeric; target numeric;
BEGIN
  SELECT coalesce(r.customer_pay_way, '') INTO w FROM public.reservations r WHERE r.id = _res;
  IF NOT FOUND THEN RETURN; END IF;
  IF w <> 'hotel' AND NOT _was_hotel THEN RETURN; END IF;
  SELECT hb.stage INTO st FROM public.hotel_bookings hb WHERE hb.reservation_id = _res LIMIT 1;
  IF st IS NULL OR st = 'cancelled' THEN RETURN; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res;
  IF pl.hotel_document_id IS NOT NULL THEN RETURN; END IF;           -- already recorded at the supplier
  rec := ops_private.sup_collect_recorded(_res);
  IF w = 'hotel' THEN
    SELECT * INTO mon FROM ops_private.hb_money(_res);
    left_ := greatest(fin_private.cust_due(_res, mon.currency) - fin_private.cust_paid(_res, mon.currency), 0);
    target := round(rec + left_, 2);                                  -- the whole rest goes to the supplier
  ELSE
    target := rec;                                                    -- moved away from «عند المورد»
  END IF;
  IF abs(coalesce(pl.hotel_amount, 0) - target) <= 0.005 THEN RETURN; END IF;
  IF pl.reservation_id IS NULL AND target <= 0.005 THEN RETURN; END IF;
  PERFORM set_config('vx.collect_sync', 'on', true);
  PERFORM ops_private.supplier_collect_set(_res, target);
  PERFORM set_config('vx.collect_sync', '', true);
END $fn$;
REVOKE ALL ON FUNCTION ops_private.pay_way_hotel_sync(uuid, boolean) FROM PUBLIC, anon, authenticated;

-- 2) supplier_collect_set: the server's own sync (inside a trigger) may run it for any user who changed the booking
DO $do$
DECLARE d text := pg_get_functiondef('ops_private.supplier_collect_set(uuid,numeric)'::regprocedure);
        o text := 'IF NOT (public.access_can(''hotel_bookings.manage'') OR public.access_can(''receipts.create'')) THEN';
BEGIN
  IF position(o IN d) = 0 THEN RAISE EXCEPTION 'supplier_collect_set changed — review before patching'; END IF;
  EXECUTE replace(d, o, 'IF NOT ((pg_trigger_depth() > 0 AND current_setting(''vx.collect_sync'', true) = ''on'')'
                        || ' OR public.access_can(''hotel_bookings.manage'') OR public.access_can(''receipts.create'')) THEN');
END $do$;

-- 3) triggers: run at commit (deferred), after every write of the step is in; never break the user's step
CREATE OR REPLACE FUNCTION ops_private.pay_way_hotel_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $fn$
DECLARE rid uuid; was boolean := false; j jsonb;
BEGIN
  j := to_jsonb(NEW);
  IF TG_TABLE_NAME = 'reservations' THEN
    rid := (j->>'id')::uuid;
    was := TG_OP = 'UPDATE' AND coalesce(OLD.customer_pay_way, '') = 'hotel';
  ELSIF TG_TABLE_NAME = 'reservation_stay_rooms' THEN
    SELECT s.reservation_id INTO rid FROM public.reservation_stays s WHERE s.id = (j->>'stay_id')::uuid;
  ELSE
    rid := (j->>'reservation_id')::uuid;
  END IF;
  IF rid IS NULL THEN RETURN NULL; END IF;
  IF NOT was AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = rid AND r.customer_pay_way = 'hotel') THEN
    RETURN NULL;
  END IF;
  BEGIN
    PERFORM ops_private.pay_way_hotel_sync(rid, was);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'pay_way_hotel_sync % skipped: %', rid, SQLERRM;
  END;
  RETURN NULL;
END $fn$;
REVOKE ALL ON FUNCTION ops_private.pay_way_hotel_trg() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE OF customer_pay_way, status ON public.reservations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();
CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE ON public.hotel_bookings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();
CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE ON public.reservation_stays
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();
CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE ON public.reservation_stay_rooms
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();
CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE ON public.reservation_transfers
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();
CREATE CONSTRAINT TRIGGER pay_way_hotel_sync AFTER INSERT OR UPDATE ON public.reservation_extras
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.pay_way_hotel_trg();