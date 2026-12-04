-- «طلب تحويل» from the bookings sheet (owner 2026-12-05): a deadline on a transfer request, and the state of
-- every booking's supplier money for the sheet's button. Additions only; tr_create (one open request per
-- booking group and supplier, amount ≤ what is still owed) is unchanged and still decides.

ALTER TABLE public.transfer_requests ADD COLUMN IF NOT EXISTS pay_by date;
COMMENT ON COLUMN public.transfer_requests.pay_by IS 'آخر ميعاد للتحويل (اختياري) — يكتبه طالب التحويل';

-- set / clear the deadline: the requester while pending, the GM / finance until it is paid
CREATE OR REPLACE FUNCTION ops_private.tr_pay_by_set(_id uuid, _date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.transfer_requests; today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = '23503'; END IF;
  IF NOT ((q.requested_by = auth.uid() AND q.status = 'pending')
          OR (ops_private.tr_manager() AND q.status IN ('pending', 'approved'))) THEN
    RAISE EXCEPTION 'مينفعش تغيّر ميعاد الطلب ده' USING ERRCODE = '42501';
  END IF;
  IF _date IS NOT NULL AND _date < today AND _date IS DISTINCT FROM q.pay_by THEN
    RAISE EXCEPTION 'آخر ميعاد للتحويل لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
  END IF;
  IF _date IS DISTINCT FROM q.pay_by THEN
    UPDATE public.transfer_requests SET pay_by = _date WHERE id = q.id;
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'transfer_request_pay_by', 'transfer_requests', q.id,
            jsonb_build_object('ref', q.ref, 'from', q.pay_by, 'to', _date));
  END IF;
  RETURN jsonb_build_object('id', q.id, 'pay_by', _date);
END $$;

-- the deadlines of requests the caller may see (same rule as the list / tr_wht)
CREATE OR REPLACE FUNCTION ops_private.tr_pay_by(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'pay_by', q.pay_by)), '[]')
  FROM public.transfer_requests q
  WHERE q.id = ANY (_ids) AND q.pay_by IS NOT NULL AND auth.uid() IS NOT NULL
    AND (ops_private.tr_manager() OR q.requested_by = auth.uid())
$$;

-- per booking line of the sheet: its supplier, what can still be asked, the open request, the default deadline
CREATE OR REPLACE FUNCTION ops_private.booking_deposit_status(_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE rid uuid; l record; q public.transfer_requests; room numeric; st text; out jsonb := '[]'; due date; sname text;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  IF cardinality(_ids) > 400 THEN RAISE EXCEPTION 'حجوزات كتير' USING ERRCODE = '22023'; END IF;
  FOREACH rid IN ARRAY coalesce(_ids, '{}') LOOP
    SELECT * INTO l FROM ops_private.tr_booking_line(rid);
    CONTINUE WHEN l.ref IS NULL OR l.supplier IS NULL;
    q := NULL; room := NULL; st := 'ok';
    SELECT q2.* INTO q FROM public.transfer_requests q2 JOIN public.reservations rr ON rr.id = q2.reservation_id
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = rid)
       AND q2.purpose = 'supplier_deposit' AND q2.status IN ('pending', 'approved')
       AND q2.party_id = l.supplier AND q2.currency::text = l.currency
     ORDER BY q2.created_at LIMIT 1;
    IF l.stage = 'cancelled' AND NOT EXISTS (SELECT 1 FROM public.cancellation_settlements cs
                                             WHERE cs.reservation_id = rid AND cs.status = 'done') THEN
      st := 'cancelled';
    ELSE
      BEGIN
        room := ops_private.tr_deposit_room(rid, NULL);
        IF room IS NULL THEN st := 'no_cost'; END IF;
      EXCEPTION WHEN others THEN st := 'mixed'; room := NULL;
      END;
    END IF;
    SELECT p.name, coalesce(b.supplier_due_date, coalesce(s.check_in, e.service_date) - coalesce(p.payment_due_days, 3))
      INTO sname, due
      FROM public.hotel_bookings b
      LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
      LEFT JOIN public.parties p ON p.id = l.supplier
     WHERE b.reservation_id = rid;
    out := out || jsonb_build_array(jsonb_build_object(
      'reservation_id', rid, 'ref', l.ref, 'supplier_id', l.supplier, 'supplier', sname, 'currency', l.currency,
      'status', st, 'room', round(coalesce(room, 0), 2), 'due', due,
      'open', CASE WHEN q.id IS NULL THEN NULL ELSE jsonb_build_object(
        'id', q.id, 'ref', q.ref, 'status', q.status, 'amount', q.amount, 'pay_by', q.pay_by,
        'mine', q.requested_by = auth.uid()) END));
  END LOOP;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION ops_private.tr_pay_by_set(uuid, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.tr_pay_by(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.booking_deposit_status(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.tr_pay_by_set(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.tr_pay_by(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.booking_deposit_status(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.transfer_request_pay_by_set(_id uuid, _date date)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.tr_pay_by_set(_id, _date) $$;
CREATE OR REPLACE FUNCTION public.transfer_requests_pay_by(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.tr_pay_by(_ids) $$;
CREATE OR REPLACE FUNCTION public.booking_deposit_status(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.booking_deposit_status(_ids) $$;
REVOKE ALL ON FUNCTION public.transfer_request_pay_by_set(uuid, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_requests_pay_by(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_deposit_status(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_request_pay_by_set(uuid, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_requests_pay_by(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.booking_deposit_status(uuid[]) TO authenticated;
