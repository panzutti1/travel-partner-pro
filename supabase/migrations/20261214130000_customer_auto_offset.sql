-- Customer auto-offset («مقاصة تلقائية» لكل عميل لوحده) — owner 2026-12-14.
-- A customer's CONFIRMED, unallocated money (receipts / confirmed transfers / credit left by a cancellation)
-- is spent by itself on HIS OWN open bookings, same currency, earliest service first (the order of
-- ops_private.customer_open_dues, the same one «اخصم من رصيده» uses). Never mixes two customers.
-- Additions only: no existing function is changed. Existing credit-customer logic (apply_customer_balance) stays.
--
-- Runs at COMMIT (deferred constraint triggers) so it sees the final state of the transaction: a receipt that
-- the cashier allocates to a booking in the same call is never taken away from it; only what stays free is spent.
-- Triggers: (a) receipt posted / transfer confirmed, (b) new / un-drafted booking, (c) allocation released
-- from a CANCELLED booking. Errors are swallowed with a WARNING (never block a payment or a booking).

CREATE OR REPLACE FUNCTION ops_private.customer_auto_offset(_party uuid, _currency text, _skip uuid DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE o record; left_ numeric; got numeric; used numeric := 0;
BEGIN
  IF _party IS NULL OR _currency IS NULL THEN RETURN 0; END IF;
  PERFORM fin_private.lock_party(_party, NULL);
  left_ := fin_private.confirmed_credit(_party, _currency);
  IF left_ <= 0.005 THEN RETURN 0; END IF;
  FOR o IN SELECT * FROM ops_private.customer_open_dues(_party, _currency) d
            WHERE _skip IS NULL OR d.reservation_id <> _skip LOOP
    EXIT WHEN left_ <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, o.owed));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'مقاصة تلقائية من رصيد العميل',
              jsonb_build_object('amount', got, 'currency', _currency, 'auto', true), auth.uid());
    END IF;
  END LOOP;
  RETURN used;
END $function$;

-- every currency the customer holds free money in
CREATE OR REPLACE FUNCTION ops_private.customer_auto_offset_all(_party uuid, _skip uuid DEFAULT NULL)
RETURNS numeric
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE c record; used numeric := 0;
BEGIN
  IF _party IS NULL THEN RETURN 0; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party AND is_customer) THEN RETURN 0; END IF;
  FOR c IN SELECT DISTINCT currency FROM public.fin_documents
            WHERE party_id = _party AND kind = 'receipt' AND status = 'posted' LOOP
    used := used + ops_private.customer_auto_offset(_party, c.currency, _skip);
  END LOOP;
  RETURN used;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.customer_auto_offset_trg()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE pid uuid; skip uuid := NULL; j jsonb; flag text;
BEGIN
  j := to_jsonb(NEW);
  IF TG_TABLE_NAME = 'fin_documents' THEN
    pid := (j->>'party_id')::uuid;
  ELSIF TG_TABLE_NAME = 'fin_transfer_checks' THEN
    SELECT d.party_id INTO pid FROM public.fin_documents d WHERE d.id = (j->>'document_id')::uuid;
  ELSIF TG_TABLE_NAME = 'fin_allocations' THEN
    -- only money freed by a CANCELLED booking (a manual re-target by finance stays manual)
    IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings b
                    WHERE b.reservation_id = (j->>'reservation_id')::uuid AND b.stage = 'cancelled') THEN
      RETURN NULL;
    END IF;
    SELECT d.party_id INTO pid FROM public.fin_documents d WHERE d.id = (j->>'document_id')::uuid;
    skip := (j->>'reservation_id')::uuid;
  ELSIF TG_TABLE_NAME = 'reservations' THEN
    pid := (j->>'customer_party_id')::uuid;
  ELSIF TG_TABLE_NAME = 'hotel_bookings' THEN
    SELECT r.customer_party_id INTO pid FROM public.reservations r WHERE r.id = (j->>'reservation_id')::uuid;
  END IF;
  IF pid IS NULL THEN RETURN NULL; END IF;
  -- once per customer per transaction (all deferred triggers fire at commit, on the final state)
  flag := 'vx.co_' || md5(pid::text || coalesce(skip::text, ''));
  IF coalesce(current_setting(flag, true), '') = '1' THEN RETURN NULL; END IF;
  PERFORM set_config(flag, '1', true);
  BEGIN
    PERFORM ops_private.customer_auto_offset_all(pid, skip);
  EXCEPTION WHEN others THEN
    RAISE WARNING 'customer auto offset % skipped: %', pid, SQLERRM;
  END;
  RETURN NULL;
END $function$;

DROP TRIGGER IF EXISTS cust_offset_on_receipt ON public.fin_documents;
CREATE CONSTRAINT TRIGGER cust_offset_on_receipt AFTER INSERT OR UPDATE ON public.fin_documents
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.kind = 'receipt' AND NEW.status = 'posted' AND NEW.party_id IS NOT NULL)
  EXECUTE FUNCTION ops_private.customer_auto_offset_trg();

DROP TRIGGER IF EXISTS cust_offset_on_transfer ON public.fin_transfer_checks;
CREATE CONSTRAINT TRIGGER cust_offset_on_transfer AFTER UPDATE ON public.fin_transfer_checks
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status = 'confirmed' AND OLD.status IS DISTINCT FROM 'confirmed')
  EXECUTE FUNCTION ops_private.customer_auto_offset_trg();

DROP TRIGGER IF EXISTS cust_offset_on_release ON public.fin_allocations;
CREATE CONSTRAINT TRIGGER cust_offset_on_release AFTER UPDATE ON public.fin_allocations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (OLD.status = 'active' AND NEW.status = 'released')
  EXECUTE FUNCTION ops_private.customer_auto_offset_trg();

DROP TRIGGER IF EXISTS cust_offset_on_booking ON public.hotel_bookings;
CREATE CONSTRAINT TRIGGER cust_offset_on_booking AFTER INSERT ON public.hotel_bookings
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  EXECUTE FUNCTION ops_private.customer_auto_offset_trg();

DROP TRIGGER IF EXISTS cust_offset_on_reservation ON public.reservations;
CREATE CONSTRAINT TRIGGER cust_offset_on_reservation AFTER INSERT OR UPDATE OF status ON public.reservations
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW
  WHEN (NEW.status <> 'draft' AND NEW.status <> 'cancelled')
  EXECUTE FUNCTION ops_private.customer_auto_offset_trg();

REVOKE ALL ON FUNCTION ops_private.customer_auto_offset(uuid, text, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.customer_auto_offset_all(uuid, uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.customer_auto_offset_trg() FROM PUBLIC, anon, authenticated;
