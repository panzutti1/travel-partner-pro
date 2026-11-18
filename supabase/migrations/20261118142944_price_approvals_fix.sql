-- price_approval_decide / price_approval_request: variable names no longer clash with columns.
CREATE OR REPLACE FUNCTION ops_private.price_approval_decide(_id uuid, _approve boolean, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals; v_note text := left(btrim(coalesce(_note, '')), 500); sent boolean := false;
BEGIN
  IF NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'الموافقة على البيع بأقل من الحد الأدنى للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.price_approvals WHERE id = _id FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = '23503'; END IF;
  IF a.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT _approve AND v_note = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض للموظف' USING ERRCODE = '23514'; END IF;
  UPDATE public.price_approvals SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), note = v_note WHERE id = _id;
  PERFORM ops_private.res_event(a.reservation_id, CASE WHEN _approve THEN 'price_approved' ELSE 'price_rejected' END,
    NULL, NULL, v_note, jsonb_build_object('approval', _id));
  IF _approve THEN
    sent := ops_private.hb_direct_send(a.reservation_id, 'المدير العام وافق على السعر — اتبعت للمورد');
    IF sent AND (coalesce((a.line->>'supplier_confirmed')::boolean, false) OR btrim(coalesce(a.line->>'confirmation_no', '')) <> '') THEN
      PERFORM ops_private.hb_hotel_confirm(a.reservation_id, coalesce(a.line->>'confirmation_no', ''));
    END IF;
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, 'sent', sent);
END $$;

/** Ask again (after a refusal, with a new reason). */
CREATE OR REPLACE FUNCTION ops_private.price_approval_request(_reservation uuid, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE why text := left(btrim(coalesce(_reason, '')), 500); v_id uuid; h text;
BEGIN
  PERFORM ops_private.hb_require();
  IF why = '' THEN RAISE EXCEPTION 'اكتب السبب للمدير العام' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage = 'awaiting') THEN
    RAISE EXCEPTION 'الحجز ده اتبعت للمورد خلاص' USING ERRCODE = '23514';
  END IF;
  h := ops_private.price_hold(_reservation);
  IF h = 'pending' THEN RAISE EXCEPTION 'فيه طلب مستني المدير العام خلاص' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)
  SELECT _reservation, r.group_id, why,
         coalesce((SELECT issues FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1), ''),
         ops_private.price_snapshot(_reservation),
         coalesce((SELECT line FROM public.price_approvals WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1), '{}')
    FROM public.reservations r WHERE r.id = _reservation
  RETURNING price_approvals.id INTO v_id;
  PERFORM ops_private.res_event(_reservation, 'price_approval_requested', NULL, NULL, why, '{}');
  RETURN v_id;
END $$;

