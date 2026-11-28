-- The GM approves a check-in exception on his own booking too (owner 2026-11-27: «أنا مدير عام … أوافق لنفسي
-- عادي، ليه لازم مدير تاني؟»). 20261127030000 refused it when the booking was made / followed / helped on by the
-- deciding GM («لازم يوافق عليه مدير عام تاني»); that check is gone from the decision and from `can_decide`.
-- Deciding still needs `transfer_requests.approve` (the GM). `res_is_mine` stays (no longer used here).

CREATE OR REPLACE FUNCTION ops_private.checkin_ex_json(x checkin_exception_requests)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object(
    'id', x.id, 'reservation_id', x.reservation_id, 'status', x.status,
    'whole', x.marks IS NULL, 'reason', x.reason, 'note', x.note, 'collected', x.collected,
    'short', x.short, 'currency', x.currency, 'at', x.requested_at, 'decided_at', x.decided_at,
    'decision_note', x.decision_note, 'result', x.result,
    'by', (SELECT full_name FROM public.profiles WHERE id = x.requested_by),
    'decided_by', (SELECT full_name FROM public.profiles WHERE id = x.decided_by),
    'ref', r.ref, 'customer', (SELECT name FROM public.parties WHERE id = r.customer_party_id),
    'title', coalesce((SELECT ac.name FROM public.hotel_bookings hb JOIN public.reservation_stays s ON s.id = hb.stay_id
                         JOIN public.accommodations ac ON ac.id = s.accommodation_id WHERE hb.reservation_id = r.id),
                      (SELECT coalesce(e.details->>'hotel_name', e.description) FROM public.reservation_extras e
                        WHERE e.reservation_id = r.id AND e.status <> 'cancelled' ORDER BY e.created_at LIMIT 1)),
    'start', ops_private.hb_start(r.id),
    'rooms', CASE WHEN x.marks IS NULL THEN '[]'::jsonb ELSE coalesce((
      SELECT jsonb_agg(concat(u->>'name', ' ', (u->>'unit_idx')::int + 1,
                              CASE WHEN coalesce(u->>'guest', '') <> '' THEN ' (' || (u->>'guest') || ')' END)
                       ORDER BY u->>'name', (u->>'unit_idx')::int)
        FROM jsonb_array_elements(ops_private.checkin_units(x.reservation_id)) u
       WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(x.marks) m
                      WHERE m->>'room_type_id' = u->>'room_type_id' AND (m->>'unit_idx')::int = (u->>'unit_idx')::int)), '[]') END,
    'can_decide', public.access_can('transfer_requests.approve'))
  FROM public.reservations r WHERE r.id = x.reservation_id
$function$;

CREATE OR REPLACE FUNCTION ops_private.checkin_exception_decide(_id uuid, _approve boolean, _note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE x public.checkin_exception_requests; v_note text := left(btrim(coalesce(_note, '')), 500);
  res text := ''; done boolean := false; m jsonb; ref text; link text; cnote text;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'استثناء التسكين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO x FROM public.checkin_exception_requests WHERE id = _id FOR UPDATE;
  IF x.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT _approve AND v_note = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض للموظف' USING ERRCODE = '23514'; END IF;
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = x.reservation_id;
  link := '/booking-stages?open=' || x.reservation_id;
  cnote := coalesce(nullif(x.note, ''), 'استثناء من المدير العام: ' || x.reason);

  IF _approve THEN
    IF x.marks IS NULL THEN
      PERFORM public.checkin_exception_grant(x.reservation_id, NULL, NULL, x.reason);
    ELSE
      FOR m IN SELECT * FROM jsonb_array_elements(x.marks) LOOP
        PERFORM public.checkin_exception_grant(x.reservation_id, (m->>'room_type_id')::uuid, (m->>'unit_idx')::int, x.reason);
      END LOOP;
    END IF;
    BEGIN
      IF x.marks IS NULL THEN
        PERFORM public.hotel_booking_check_in_collect(x.reservation_id, cnote, x.collected);
        done := true;
      ELSE
        IF coalesce(x.collected, 0) > 0 THEN
          PERFORM public.hotel_room_mark_collect(x.reservation_id, x.marks, x.collected, cnote);
        ELSE
          PERFORM public.hotel_room_mark(x.reservation_id, x.marks);
        END IF;
        done := true;
        IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.hotel_room_arrivals(x.reservation_id)) a
                        WHERE coalesce(a->>'status', '') <> 'in') THEN
          BEGIN
            PERFORM public.hotel_booking_check_in(x.reservation_id, cnote);
          EXCEPTION WHEN OTHERS THEN
            res := 'الغرف اتسكنت، بس تأكيد تسكين الحجز كله ماتمش: ' || SQLERRM;
          END;
        END IF;
      END IF;
    EXCEPTION WHEN OTHERS THEN
      done := false;
      res := 'اتوافق على الاستثناء بس التسكين ماتمش: ' || SQLERRM;
    END;
    IF done AND res = '' THEN res := 'اتسكن'; END IF;
  END IF;

  UPDATE public.checkin_exception_requests
     SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), decision_note = v_note, result = res
   WHERE id = _id;
  PERFORM ops_private.res_event(x.reservation_id,
    CASE WHEN _approve THEN 'checkin_exception_approved' ELSE 'checkin_exception_rejected' END,
    NULL, NULL, coalesce(nullif(v_note, ''), res), jsonb_build_object('request', _id, 'result', res));
  PERFORM ops_private.notify(ARRAY[x.requested_by], auth.uid(), 'booking_update',
    CASE WHEN NOT _approve THEN 'المدير العام رفض استثناء تسكين ' || ref
         WHEN res = 'اتسكن' THEN 'المدير العام وافق — ' || ref || ' اتسكن'
         ELSE 'المدير العام وافق على استثناء ' || ref END,
    CASE WHEN NOT _approve THEN 'السبب: ' || v_note || ' — الحجز فاضل في كشف الوصول'
         ELSE res END, link, x.reservation_id);
  RETURN jsonb_build_object('status', CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, 'checked_in', done, 'result', res);
END $function$;
