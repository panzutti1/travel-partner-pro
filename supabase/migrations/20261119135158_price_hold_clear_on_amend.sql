-- A booking held for the GM (under the minimum / cost / minimum profit) stayed «مستني موافقة المدير» after the
-- employee raised the price (owner 2026-11-19). Now any price change that brings it back to the minimum clears the
-- hold at once — whether the request is still pending or was refused — and the booking goes to the supplier as an
-- approval would (with the line's «اتأكد من المورد» flags).
CREATE OR REPLACE FUNCTION ops_private.price_recheck(_reservation uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals; sent boolean := false;
BEGIN
  SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1 FOR UPDATE;
  IF a.id IS NULL OR a.status NOT IN ('pending', 'rejected') OR NOT ops_private.price_ok(_reservation) THEN RETURN false; END IF;
  UPDATE public.price_approvals SET status = 'cleared' WHERE id = a.id;
  PERFORM ops_private.res_event(_reservation, 'price_cleared', NULL, NULL,
    'السعر اتعدّل ومبقاش أقل من الحد — مش محتاج موافقة المدير', jsonb_build_object('approval', a.id, 'was', a.status));
  IF EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage = 'awaiting') THEN
    BEGIN
      sent := ops_private.hb_direct_send(_reservation, 'السعر اتظبط — اتبعت للمورد');
      IF sent AND (coalesce((a.line->>'supplier_confirmed')::boolean, false) OR btrim(coalesce(a.line->>'confirmation_no', '')) <> '') THEN
        PERFORM ops_private.hb_hotel_confirm(_reservation, coalesce(a.line->>'confirmation_no', ''));
      END IF;
    EXCEPTION WHEN OTHERS THEN
      NULL; -- the hold is cleared; sending can still be done by hand
    END;
  END IF;
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION ops_private.price_recheck(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.price_recheck_on_event() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM ops_private.price_recheck(NEW.reservation_id);
  RETURN NULL;
END $$;
CREATE TRIGGER price_recheck_on_event AFTER INSERT ON public.reservation_events
  FOR EACH ROW WHEN (NEW.event IN ('hotel_amended', 'sell_amended', 'sell_agreed', 'rooms_changed', 'cost_recorded'))
  EXECUTE FUNCTION ops_private.price_recheck_on_event();

-- reading the hold also clears a pending one whose price is fine again after a change
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.price_hold'::regproc); n text;
BEGIN
  n := replace(s, $x$  IF a.status = 'pending' THEN RETURN 'pending'; END IF;
$x$, '');
  n := replace(n, $x$e.created_at > a.decided_at$x$, $x$e.created_at > coalesce(a.decided_at, a.requested_at)$x$);
  n := replace(n, $x$  RETURN 'rejected';
END$x$, $x$  RETURN a.status;
END$x$);
  IF n = s THEN RAISE EXCEPTION 'price_hold not patched'; END IF;
  EXECUTE n;
END $do$;
