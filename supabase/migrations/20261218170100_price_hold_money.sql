-- Money paid on a booking whose price waits for the general manager (owner 2026-12-18: «الفلوس اللي تتدفع على حجز
-- مستني موافقتك تتحجز على الحجز ده نفسه، ومحدش يصرفها في حتة تانية لحد ما توافق أو ترفض؟ ولو رفضت، تبقى رصيد؟ اوافق»).
-- While a price is held (`price_held_sells` status 'held': the asked price is not counted on the customer yet), a
-- payment on that booking could not be allocated to it, so it was booked as the customer's balance — R26-00085
-- (40,000) — and since the auto-offset (2026-12-14) such a balance would be spent by itself on his OTHER bookings.
--
-- Now:
--  * what such a payment leaves unallocated is HELD for that booking (`price_hold_money`, one row per receipt), out of
--    the customer's spendable balance (`fin_private.confirmed_credit` leaves it out, like `booking_overpaid` pending),
--    so neither the auto-offset nor «اخصم من رصيده» can take it;
--  * the GM approves (`price_hold_restore` turns the held prices to 'restored' / 'replaced') → it is allocated to that
--    booking at once, up to what it owes; anything above stays his balance (the usual overpay rule);
--  * the GM refuses, or the booking is cancelled → it is released and becomes his balance.
-- Additions + guarded text replaces of `hb_record_payment` / `booking_group_pay_base` (one PERFORM each) and a new
-- body for `fin_private.confirmed_credit` (same formula + the held money).

CREATE TABLE IF NOT EXISTS public.price_hold_money (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'applied', 'released')),
  applied numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  done_at timestamptz,
  note text NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS price_hold_money_res ON public.price_hold_money (reservation_id) WHERE status = 'held';
CREATE INDEX IF NOT EXISTS price_hold_money_party ON public.price_hold_money (party_id, currency) WHERE status = 'held';
ALTER TABLE public.price_hold_money ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.price_hold_money FROM PUBLIC, anon, authenticated;

-- money held for a booking whose price waits for the GM (posted receipts only; a transfer still waiting for finance is
-- not in the confirmed balance anyway, so it is not taken off it)
CREATE OR REPLACE FUNCTION ops_private.price_hold_held(_party uuid, _currency text)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT coalesce(sum(h.amount), 0) FROM public.price_hold_money h JOIN public.fin_documents d ON d.id = h.document_id
   WHERE h.party_id = _party AND h.currency = _currency AND h.status = 'held' AND d.status = 'posted'
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = d.id AND t.status = 'pending')
$function$;

CREATE OR REPLACE FUNCTION fin_private.confirmed_credit(_party uuid, _currency text)
 RETURNS numeric
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT y.c - least(ops_private.overpaid_held(_party, _currency) + ops_private.price_hold_held(_party, _currency), greatest(y.c, 0))
    FROM (SELECT x.raw - least(fin_private.adj_total(_party, 'customer', _currency), greatest(x.raw, 0)) AS c
            FROM (SELECT fin_private.confirmed_credit_raw(_party, _currency) raw) x) y
$function$;

-- a payment left part of a receipt unallocated: if one of the bookings paid has a price waiting for the GM, hold it there
CREATE OR REPLACE FUNCTION ops_private.price_hold_capture(_doc public.fin_documents, _rids uuid[], _extra numeric)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE rid uuid; amt numeric := round(coalesce(_extra, 0), 2);
BEGIN
  IF amt <= 0.005 OR _doc.id IS NULL THEN RETURN 0; END IF;
  SELECT x.id INTO rid FROM unnest(_rids) WITH ORDINALITY AS x(id, n)
   WHERE EXISTS (SELECT 1 FROM public.price_held_sells h WHERE h.reservation_id = x.id AND h.status = 'held')
   ORDER BY x.n LIMIT 1;
  IF rid IS NULL THEN RETURN 0; END IF;
  amt := least(amt, round(_doc.amount - fin_private.doc_allocated(_doc.id), 2));
  IF amt <= 0.005 THEN RETURN 0; END IF;
  INSERT INTO public.price_hold_money(reservation_id, party_id, document_id, currency, amount)
  VALUES (rid, _doc.party_id, _doc.id, _doc.currency, amt);
  PERFORM ops_private.res_event(rid, 'price_hold_money', NULL, NULL,
    amt || ' ' || _doc.currency || ' اتحجزت على الحجز ده لحد قرار المدير العام في السعر',
    jsonb_build_object('amount', amt, 'currency', _doc.currency, 'receipt', _doc.ref));
  RETURN amt;
END $function$;

-- apply (price approved: allocate to the booking up to what it owes) or release (refused / cancelled: his balance)
CREATE OR REPLACE FUNCTION ops_private.price_hold_settle(_res uuid, _apply boolean, _why text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE h public.price_hold_money; d public.fin_documents; mon record; amt numeric; total numeric := 0;
BEGIN
  FOR h IN SELECT * FROM public.price_hold_money WHERE reservation_id = _res AND status = 'held' ORDER BY created_at FOR UPDATE LOOP
    amt := 0;
    IF _apply THEN
      SELECT * INTO d FROM public.fin_documents WHERE id = h.document_id;
      SELECT * INTO mon FROM ops_private.hb_money(_res);
      IF d.status = 'posted' AND mon.currency = h.currency THEN
        amt := round(least(h.amount, d.amount - fin_private.doc_allocated(d.id), greatest(mon.due - mon.paid, 0)), 2);
        IF amt > 0.005 THEN
          PERFORM set_config('vx.sys_alloc', 'on', true);
          PERFORM fin_private.alloc(d, _res, amt, 'فلوس اتدفعت والسعر مستني المدير العام');
          PERFORM set_config('vx.sys_alloc', 'off', true);
        ELSE
          amt := 0;
        END IF;
      END IF;
    END IF;
    UPDATE public.price_hold_money
       SET status = CASE WHEN _apply THEN 'applied' ELSE 'released' END, applied = amt, done_at = now(),
           note = left(coalesce(_why, ''), 300)
     WHERE id = h.id;
    PERFORM ops_private.res_event(_res, CASE WHEN _apply THEN 'price_hold_applied' ELSE 'price_hold_released' END, NULL, NULL,
      CASE WHEN _apply
           THEN 'اتخصم ' || amt || ' ' || h.currency || ' على الحجز بعد موافقة المدير العام'
                || CASE WHEN h.amount - amt > 0.005 THEN ' — والباقي ' || round(h.amount - amt, 2) || ' رصيد للعميل' ELSE '' END
           ELSE h.amount || ' ' || h.currency || ' بقت رصيد للعميل — ' || coalesce(_why, '') END,
      jsonb_build_object('amount', h.amount, 'applied', amt, 'currency', h.currency));
    total := total + amt;
  END LOOP;
  RETURN total;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.price_hold_on_restore_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.price_held_sells h WHERE h.reservation_id = NEW.reservation_id AND h.status = 'held') THEN
    PERFORM ops_private.price_hold_settle(NEW.reservation_id, true, 'المدير العام وافق على السعر');
  END IF;
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.price_hold_on_reject_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM ops_private.price_hold_settle(NEW.reservation_id, false, 'المدير العام رفض السعر');
  RETURN NULL;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.price_hold_on_cancel_trg()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  PERFORM ops_private.price_hold_settle(NEW.reservation_id, false, 'الحجز اتلغى');
  RETURN NULL;
END $function$;

REVOKE ALL ON FUNCTION ops_private.price_hold_held(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.price_hold_capture(public.fin_documents, uuid[], numeric) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.price_hold_settle(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.price_hold_on_restore_trg() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.price_hold_on_reject_trg() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.price_hold_on_cancel_trg() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER price_hold_on_restore AFTER UPDATE OF status ON public.price_held_sells
  FOR EACH ROW WHEN (OLD.status = 'held' AND NEW.status <> 'held') EXECUTE FUNCTION ops_private.price_hold_on_restore_trg();
CREATE TRIGGER price_hold_on_reject AFTER UPDATE OF status ON public.price_approvals
  FOR EACH ROW WHEN (OLD.status = 'pending' AND NEW.status = 'rejected' AND NEW.kind = 'booking')
  EXECUTE FUNCTION ops_private.price_hold_on_reject_trg();
CREATE TRIGGER price_hold_on_cancel AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW WHEN (OLD.stage <> 'cancelled' AND NEW.stage = 'cancelled') EXECUTE FUNCTION ops_private.price_hold_on_cancel_trg();

-- the two payment paths hold what they leave unallocated on a booking whose price waits for the GM
DO $do$
DECLARE def text; a text; b text; n integer;
BEGIN
  def := pg_get_functiondef('ops_private.hb_record_payment(uuid,uuid,numeric,uuid,uuid,text,text,date,text)'::regprocedure);
  a := $a$  IF a.kind <> 'cashbox' THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id) VALUES (d.id, r.id, r.customer_party_id);$a$;
  b := $a$  -- a price waiting for the GM: what is left unallocated is held for that booking (owner 2026-12-18)
  PERFORM ops_private.price_hold_capture(d, (SELECT array_agg(g.id ORDER BY (g.id = r.id) DESC, g.ref) FROM public.reservations g
                                               WHERE coalesce(g.group_id, g.id) = coalesce(r.group_id, r.id)), d.amount - rem);
$a$ || a;
  n := (length(def) - length(replace(def, a, ''))) / length(a);
  IF n <> 1 OR position('price_hold_capture' IN def) > 0 THEN
    RAISE EXCEPTION 'hb_record_payment changed (anchor % times) — not patched', n;
  END IF;
  EXECUTE replace(def, a, b);

  def := pg_get_functiondef('ops_private.booking_group_pay_base(uuid,uuid,jsonb)'::regprocedure);
  a := $a$    total := total + physical_amount;$a$;
  b := $a$    -- a price waiting for the GM: what is left unallocated is held for that booking (owner 2026-12-18)
    perform ops_private.price_hold_capture(d, rids, left_cur);
$a$ || a;
  n := (length(def) - length(replace(def, a, ''))) / length(a);
  IF n <> 1 OR position('price_hold_capture' IN def) > 0 THEN
    RAISE EXCEPTION 'booking_group_pay_base changed (anchor % times) — not patched', n;
  END IF;
  EXECUTE replace(def, a, b);
END $do$;
