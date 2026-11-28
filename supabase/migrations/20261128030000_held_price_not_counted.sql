-- A price under the minimum / cost waits for the GM everywhere (owner 2026-11-28: «في الخارجي ما يسمعش في حساب العميل
-- إلا لما المدير يوافق … ما يقدرش يطلع فاوتشر ولا فاتورة … إلا لما المدير وافق … لو رفض يعدّل السعر أو يلغي الحجز»):
--  * a NEW service / outside line held for the GM is not owed by the customer meanwhile: its sell is set to the list
--    price of our own offer (simple offers) or 0, the asked price kept in `price_held_sells`; the GM's approval puts the
--    asked price back (then the booking goes to the supplier as before). Contracted hotels already book at full price
--    (migration 20261128010000). The customer's statement leaves a held booking out; balances / dues follow the 0.
--  * the snapshot the GM sees (and the minimum / cost check) still reads the asked price;
--  * vouchers are not issued (by hand or on confirmation) while a price waits or was refused;
--  * an edited price that is no longer under the limit clears the request (services too: 'service_repriced');
--    the held line is then «replaced» by that price. Cancelling uses the usual cancellation (fees, refund).
--  * fix: the old booking hold's recheck ignores amendment requests (it could clear one silently).
-- No financial history is rewritten: sells change only through these steps, every step is a booking event.

CREATE TABLE IF NOT EXISTS public.price_held_sells (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  extra_id uuid NOT NULL REFERENCES public.reservation_extras(id),
  asked_unit numeric NOT NULL,
  held_unit numeric NOT NULL,
  status text NOT NULL DEFAULT 'held' CHECK (status IN ('held', 'restored', 'replaced')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  done_at timestamptz
);
ALTER TABLE public.price_held_sells ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.price_held_sells FROM PUBLIC, anon, authenticated;
CREATE INDEX IF NOT EXISTS price_held_sells_res ON public.price_held_sells(reservation_id) WHERE status = 'held';

CREATE OR REPLACE FUNCTION ops_private.price_held_sells_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'السعر المحجوز للمدير مابيتمسحش' USING ERRCODE = '42501'; END IF;
  IF OLD.status <> 'held' OR (to_jsonb(NEW) - 'status' - 'done_at') <> (to_jsonb(OLD) - 'status' - 'done_at') THEN
    RAISE EXCEPTION 'السعر المحجوز اتقفل' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER price_held_sells_guard BEFORE UPDATE OR DELETE ON public.price_held_sells
  FOR EACH ROW EXECUTE FUNCTION ops_private.price_held_sells_guard();

-- a live line of this booking still waits with its price taken off the customer
CREATE OR REPLACE FUNCTION ops_private.price_held(_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.price_held_sells h JOIN public.reservation_extras e ON e.id = h.extra_id
                  WHERE h.reservation_id = _reservation AND h.status = 'held' AND e.status <> 'cancelled' AND e.sell_unit = h.held_unit)
$$;

-- a price waits for the GM (new booking held or refused, or an amendment waiting): no customer papers yet
CREATE OR REPLACE FUNCTION ops_private.price_waiting(_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT a.status IN ('pending', 'rejected') FROM public.price_approvals a
                    WHERE a.reservation_id = _reservation AND a.kind <> 'amend' ORDER BY a.requested_at DESC LIMIT 1), false)
      OR EXISTS (SELECT 1 FROM public.price_approvals a WHERE a.reservation_id = _reservation AND a.kind = 'amend' AND a.status = 'pending')
$$;

CREATE OR REPLACE FUNCTION ops_private.price_waiting_ids(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN ops_private.hb_can_view() THEN coalesce(
    (SELECT jsonb_agg(x) FROM unnest(_ids) x WHERE ops_private.price_waiting(x)), '[]') ELSE '[]'::jsonb END
$$;
CREATE OR REPLACE FUNCTION public.price_waiting_ids(_ids uuid[])
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.price_waiting_ids(_ids) $$;

-- the held lines of a new booking: the customer owes the list price of our offer (simple offers) or nothing
CREATE OR REPLACE FUNCTION ops_private.price_hold_lines(_held uuid[], _rids uuid[], _lines jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE h uuid; ln jsonb; e public.reservation_extras; lst numeric;
BEGIN
  FOREACH h IN ARRAY coalesce(_held, '{}') LOOP
    ln := _lines->(array_position(_rids, h) - 1);
    FOR e IN SELECT * FROM public.reservation_extras WHERE reservation_id = h AND status <> 'cancelled' FOR UPDATE LOOP
      lst := 0;
      IF nullif(ln->>'offer_id', '') IS NOT NULL THEN
        SELECT CASE WHEN o.program IS NOT NULL AND o.program <> '{}'::jsonb THEN 0
                    WHEN o.pricing = 'booking' THEN round(o.sell_price / greatest(e.qty, 1), 2)
                    ELSE o.sell_price END
          INTO lst FROM public.service_offers o WHERE o.id = (ln->>'offer_id')::uuid;
        lst := coalesce(lst, 0);
      END IF;
      CONTINUE WHEN lst >= e.sell_unit;
      INSERT INTO public.price_held_sells(reservation_id, extra_id, asked_unit, held_unit) VALUES (h, e.id, e.sell_unit, lst);
      UPDATE public.reservation_extras SET sell_unit = lst WHERE id = e.id;
      PERFORM ops_private.res_event(h, 'price_held', 'extra', e.id,
        'السعر مستني موافقة المدير العام — مش محسوب على العميل لسه', jsonb_build_object('asked', e.sell_unit, 'held', lst));
    END LOOP;
  END LOOP;
END $$;

-- the GM approved: the asked price is the booking's price now
CREATE OR REPLACE FUNCTION ops_private.price_hold_restore(_reservation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE h public.price_held_sells;
BEGIN
  FOR h IN SELECT * FROM public.price_held_sells WHERE reservation_id = _reservation AND status = 'held' FOR UPDATE LOOP
    UPDATE public.reservation_extras SET sell_unit = h.asked_unit
     WHERE id = h.extra_id AND status <> 'cancelled' AND sell_unit = h.held_unit;
    UPDATE public.price_held_sells SET status = 'restored', done_at = now() WHERE id = h.id;
    PERFORM ops_private.res_event(_reservation, 'price_restored', 'extra', h.extra_id,
      'المدير العام وافق — السعر بقى محسوب على العميل', jsonb_build_object('asked', h.asked_unit));
  END LOOP;
END $$;

REVOKE ALL ON FUNCTION ops_private.price_held(uuid), ops_private.price_waiting(uuid), ops_private.price_waiting_ids(uuid[]),
  ops_private.price_hold_lines(uuid[], uuid[], jsonb), ops_private.price_hold_restore(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.price_waiting_ids(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.price_waiting_ids(uuid[]) TO authenticated;

DO $mig$
DECLARE d text; old text;
BEGIN
  -- ub_create: take the held lines off the customer before the payments are spread
  d := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  old := E'  paid := ops_private.ub_pay(rids, _p->''lines''';
  IF (length(d) - length(replace(d, old, ''))) / length(old) <> 1 THEN RAISE EXCEPTION 'held_price: ub_create changed'; END IF;
  EXECUTE replace(d, old, E'  PERFORM ops_private.price_hold_lines(held, rids, _p->''lines'');\n' || old);

  -- the snapshot / minimum check read the asked price while it is held
  d := pg_get_functiondef('ops_private.price_snapshot(uuid)'::regprocedure);
  old := E'''sell'', (SELECT sum(sell_total) FROM public.reservation_line_totals WHERE reservation_id = _reservation AND status <> ''cancelled''),';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: price_snapshot changed'; END IF;
  EXECUTE replace(d, old, E'''sell'', (SELECT sum(sell_total) FROM public.reservation_line_totals WHERE reservation_id = _reservation AND status <> ''cancelled'')\n'
    || E'      + coalesce((SELECT sum((h.asked_unit - h.held_unit) * e.qty) FROM public.price_held_sells h JOIN public.reservation_extras e ON e.id = h.extra_id\n'
    || E'                   WHERE h.reservation_id = _reservation AND h.status = ''held'' AND e.status <> ''cancelled'' AND e.sell_unit = h.held_unit), 0),');

  -- the GM approves a new booking: the asked price comes back before it is sent
  d := pg_get_functiondef('ops_private.price_approval_decide(uuid,boolean,text)'::regprocedure);
  old := E'  IF _approve THEN\n    sent := ops_private.hb_direct_send(';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: price_approval_decide changed'; END IF;
  EXECUTE replace(d, old, E'  IF _approve THEN\n    PERFORM ops_private.price_hold_restore(a.reservation_id);\n    sent := ops_private.hb_direct_send(');

  -- a price edited above the limit clears the request; the held line was replaced by it. Amendment requests aren't touched.
  d := pg_get_functiondef('ops_private.price_recheck(uuid)'::regprocedure);
  old := 'SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1 FOR UPDATE;';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: price_recheck changed'; END IF;
  d := replace(d, old, 'SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation AND kind <> ''amend'' ORDER BY requested_at DESC LIMIT 1 FOR UPDATE;');
  old := E'  UPDATE public.price_approvals SET status = ''cleared'' WHERE id = a.id;\n';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: price_recheck clear changed'; END IF;
  EXECUTE replace(d, old, old || E'  UPDATE public.price_held_sells SET status = ''replaced'', done_at = now() WHERE reservation_id = _reservation AND status = ''held'';\n');

  -- the customer's statement leaves a held booking out until the GM approves
  d := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
  old := E'    rid := (b->>''id'')::uuid; plan := 0; full_ := 0;\n';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: party_statement_detail changed'; END IF;
  EXECUTE replace(d, old, old || E'    CONTINUE WHEN _side = ''customer'' AND ops_private.price_held(rid);\n');

  -- no voucher while a price waits: by hand refused, on confirmation skipped
  d := pg_get_functiondef('ops_private.voucher_on_stage()'::regprocedure);
  old := E'IF NEW.stage = ''confirmed'' AND OLD.stage NOT IN (''confirmed'',''checked_in'') THEN';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: voucher_on_stage changed'; END IF;
  EXECUTE replace(d, old, E'IF NEW.stage = ''confirmed'' AND OLD.stage NOT IN (''confirmed'',''checked_in'') AND NOT ops_private.price_waiting(NEW.reservation_id) THEN');

  d := pg_get_functiondef('ops_private.voucher_issue(uuid,boolean,text,text,jsonb,jsonb)'::regprocedure);
  old := E'  IF _kind IS NOT NULL AND _kind NOT IN (';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'held_price: voucher_issue changed'; END IF;
  EXECUTE replace(d, old, E'  IF ops_private.price_waiting(_reservation) OR (_whole_trip AND EXISTS (\n'
    || E'       SELECT 1 FROM public.reservations x WHERE x.group_id = (SELECT group_id FROM public.reservations WHERE id = _reservation)\n'
    || E'          AND x.group_id IS NOT NULL AND ops_private.price_waiting(x.id))) THEN\n'
    || E'    RAISE EXCEPTION ''السعر مستني موافقة المدير العام — الفاوتشر بيطلع بعد ما يوافق'' USING ERRCODE = ''23514'';\n'
    || E'  END IF;\n' || old);
END $mig$;

-- a service repriced by hand rechecks the hold too
CREATE OR REPLACE TRIGGER price_recheck_on_event AFTER INSERT ON public.reservation_events FOR EACH ROW
  WHEN (new.event = ANY (ARRAY['hotel_amended', 'sell_amended', 'sell_agreed', 'rooms_changed', 'cost_recorded', 'service_repriced']))
  EXECUTE FUNCTION ops_private.price_recheck_on_event();
