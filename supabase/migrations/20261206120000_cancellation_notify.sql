-- A cancelled booking's money waits for finance / the GM in «الإلغاء» (hb_cancel_settle → cancellation_settlements
-- pending). Owner 2026-12-06 («تتأكد في توصيلها للمدير وردها كمان»): nobody was told — the GM and finance now get a
-- notification when a settlement waits, and the employee who cancelled gets one when it is closed; the booking shows
-- where it stands (public.booking_cancellation). Additions only: no existing function changes.

CREATE OR REPLACE FUNCTION ops_private.cancellation_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ref text; who uuid[];
BEGIN
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = NEW.reservation_id;
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    who := ARRAY(SELECT DISTINCT u FROM unnest(ops_private.gm_users() || ops_private.perm_users('receipts.create')) u);
    PERFORM ops_private.notify(who, NEW.created_by, 'booking_update',
      'إلغاء مستني تسوية الفلوس — ' || coalesce(ref, ''),
      concat_ws(' · ', nullif(btrim(coalesce(NEW.reason, '')), ''),
        'غرامة العميل المقترحة ' || coalesce(NEW.proposed_customer_fee, 0)::text || ' ' || NEW.currency),
      '/gm-desk?tab=cancels', NEW.reservation_id);
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status = 'done' AND NEW.created_by IS NOT NULL THEN
    PERFORM ops_private.notify(ARRAY[NEW.created_by], NEW.decided_by, 'booking_update',
      'اتقفلت تسوية إلغاء ' || coalesce(ref, ''),
      concat_ws(' · ',
        CASE WHEN NEW.way = 'refund' THEN 'الفلوس هترجع للعميل ' || coalesce(NEW.refund_amount, 0)::text || ' ' || NEW.currency
             ELSE 'الفلوس فضلت رصيد للعميل' END,
        nullif(btrim(coalesce(NEW.note, '')), '')),
      '/booking-stages?quick=' || NEW.reservation_id, NEW.reservation_id);
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ops_private.cancellation_notify() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS cancellation_notify ON public.cancellation_settlements;
CREATE TRIGGER cancellation_notify AFTER INSERT OR UPDATE OF status ON public.cancellation_settlements
  FOR EACH ROW EXECUTE FUNCTION ops_private.cancellation_notify();

-- where a booking's cancellation stands, for whoever sees the booking (no cost figures)
CREATE OR REPLACE FUNCTION public.booking_cancellation(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cancellation_settlements;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RETURN NULL; END IF;
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation;
  IF c.reservation_id IS NULL THEN RETURN NULL; END IF;
  RETURN jsonb_build_object(
    'status', c.status, 'currency', c.currency, 'paid', c.paid, 'reason', c.reason,
    'customer_fee', c.proposed_customer_fee, 'supplier_fee', c.proposed_supplier_fee,
    'way', c.way, 'refund_amount', c.refund_amount, 'note', c.note,
    'created_at', c.created_at, 'by', (SELECT p.full_name FROM public.profiles p WHERE p.id = c.created_by),
    'decided_at', c.decided_at, 'decided_by', (SELECT p.full_name FROM public.profiles p WHERE p.id = c.decided_by));
END $$;
REVOKE ALL ON FUNCTION public.booking_cancellation(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_cancellation(uuid) TO authenticated;
