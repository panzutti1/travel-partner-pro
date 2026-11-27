-- «اطلب استثناء من المدير العام» at check-in (owner 2026-11-27: «طلب الاستثناء مش بيظهر للمدير العام … لما المدير
-- العام يوافق يتسكن على طول ولو موافقش يفضل متعلق في كشف التسكين»).
--  * the employee whose check-in is refused for money asks; the request keeps the very check-in he tried (the rooms
--    or the whole booking, the note, what the customer paid at the hotel);
--  * it shows on the GM desk («الحجوزات» → «استثناء تسكين») and the GMs get an inbox notice;
--  * approve → the exception is granted (per room, or the whole booking) and the check-in runs at once with the
--    employee's data; if it still stops (another reason) the approval stays and both are told why;
--  * reject (reason required) → nothing changes, the booking stays in «كشف الوصول»; the employee is told;
--  * one waiting request per booking; the employee can withdraw it. Requests are never deleted.
-- Money is untouched: an exception only lets the rooms in — what the customer owes stays on his statement.
-- Also: amendment decisions now notify through the workspace inbox (`ops_private.notify`) — the old
-- `public.notifications` table is the legacy app's.

CREATE TABLE IF NOT EXISTS public.checkin_exception_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  marks jsonb,
  collected numeric,
  note text NOT NULL DEFAULT '',
  reason text NOT NULL,
  short numeric,
  currency text,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  requested_by uuid DEFAULT auth.uid(),
  requested_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '',
  result text NOT NULL DEFAULT ''
);
ALTER TABLE public.checkin_exception_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkin_exception_requests FROM PUBLIC, anon, authenticated;
CREATE UNIQUE INDEX IF NOT EXISTS checkin_exception_requests_one_pending
  ON public.checkin_exception_requests(reservation_id) WHERE status = 'pending';

CREATE OR REPLACE FUNCTION ops_private.checkin_exception_requests_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'طلبات استثناء التسكين مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF OLD.status <> 'pending'
     OR (to_jsonb(NEW) - 'status' - 'decided_by' - 'decided_at' - 'decision_note' - 'result')
        <> (to_jsonb(OLD) - 'status' - 'decided_by' - 'decided_at' - 'decision_note' - 'result') THEN
    RAISE EXCEPTION 'طلب استثناء التسكين اتقفل' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER checkin_exception_requests_guard BEFORE UPDATE OR DELETE ON public.checkin_exception_requests
  FOR EACH ROW EXECUTE FUNCTION ops_private.checkin_exception_requests_guard();

-- the general managers (they decide check-in exceptions)
CREATE OR REPLACE FUNCTION ops_private.gm_users()
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(array_agg(DISTINCT a.user_id), '{}')
    FROM public.access_assignments a
    JOIN public.access_permissions g ON g.role_code = a.role_code
    JOIN public.profiles p ON p.id = a.user_id AND p.is_active
   WHERE g.permission = 'transfer_requests.approve'
$$;

-- the caller made / follows / helps on this booking (a GM then can't decide its exception)
CREATE OR REPLACE FUNCTION ops_private.res_is_mine(_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND auth.uid() IN (r.created_by, r.owner_id))
      OR EXISTS (SELECT 1 FROM public.reservation_helpers h WHERE h.reservation_id = _reservation AND h.user_id = auth.uid() AND h.removed_at IS NULL)
$$;

CREATE OR REPLACE FUNCTION ops_private.checkin_ex_json(x public.checkin_exception_requests)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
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
    'can_decide', public.access_can('transfer_requests.approve') AND NOT ops_private.res_is_mine(x.reservation_id))
  FROM public.reservations r WHERE r.id = x.reservation_id
$$;

-- the employee asks (the check-in he tried, waiting for the GM)
CREATE OR REPLACE FUNCTION ops_private.checkin_exception_request(_reservation uuid, _marks jsonb, _reason text, _note text, _collected numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text; why text := btrim(coalesce(_reason, '')); mk jsonb; cov jsonb; per jsonb; sh numeric; x public.checkin_exception_requests;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st NOT IN ('hotel_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'الاستثناء لحجز مستني التسكين' USING ERRCODE = '23514';
  END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب سبب الاستثناء للمدير العام' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.checkin_exception_requests WHERE reservation_id = _reservation AND status = 'pending') THEN
    RAISE EXCEPTION 'فيه طلب استثناء مستني المدير العام على الحجز ده' USING ERRCODE = '23514';
  END IF;
  IF _collected IS NOT NULL AND _collected < 0 THEN RAISE EXCEPTION 'المبلغ غلط' USING ERRCODE = '22023'; END IF;
  IF _marks IS NOT NULL AND jsonb_typeof(_marks) = 'array' AND jsonb_array_length(_marks) > 0 THEN
    SELECT jsonb_agg(DISTINCT jsonb_build_object('room_type_id', m->>'room_type_id', 'unit_idx', (m->>'unit_idx')::int, 'status', 'in'))
      INTO mk FROM jsonb_array_elements(_marks) m;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(mk) m
                WHERE NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ops_private.checkin_units(_reservation)) u
                                   WHERE u->>'room_type_id' = m->>'room_type_id' AND (u->>'unit_idx')::int = (m->>'unit_idx')::int)) THEN
      RAISE EXCEPTION 'غرفة / فرد غير موجود في الحجز' USING ERRCODE = '22023';
    END IF;
  END IF;
  -- what is missing (info for the GM): the rooms asked for, or every room of this line not covered
  cov := ops_private.checkin_coverage(_reservation, coalesce(mk, '[]'::jsonb));
  SELECT p INTO per FROM jsonb_array_elements(cov->'periods') p WHERE p->>'reservation_id' = _reservation::text OR p->>'id' = _reservation::text LIMIT 1;
  SELECT sum((u->>'short')::numeric) INTO sh FROM jsonb_array_elements(coalesce(per->'units', '[]')) u
   WHERE NOT (u->>'eligible')::boolean
     AND (mk IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(mk) m
                                 WHERE m->>'room_type_id' = u->>'room_type_id' AND (m->>'unit_idx')::int = (u->>'unit_idx')::int));
  INSERT INTO public.checkin_exception_requests(reservation_id, marks, collected, note, reason, short, currency)
  VALUES (_reservation, mk, _collected, left(btrim(coalesce(_note, '')), 500), left(why, 500), sh, cov->>'currency')
  RETURNING * INTO x;
  PERFORM ops_private.res_event(_reservation, 'checkin_exception_requested', NULL, NULL, why,
    jsonb_build_object('request', x.id, 'marks', mk, 'short', sh));
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update',
    'طلب استثناء تسكين — ' || (SELECT ref FROM public.reservations WHERE id = _reservation),
    why, '/gm-desk?tab=bookings', _reservation);
  RETURN ops_private.checkin_ex_json(x);
END $$;

-- the GM decides; approve = grant + check in now with the employee's data
CREATE OR REPLACE FUNCTION ops_private.checkin_exception_decide(_id uuid, _approve boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x public.checkin_exception_requests; v_note text := left(btrim(coalesce(_note, '')), 500);
  res text := ''; done boolean := false; m jsonb; ref text; link text; cnote text;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'استثناء التسكين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO x FROM public.checkin_exception_requests WHERE id = _id FOR UPDATE;
  IF x.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  IF ops_private.res_is_mine(x.reservation_id) THEN
    RAISE EXCEPTION 'الحجز ده إنت عامله أو ماسكه — استثناء التسكين لازم يوافق عليه مدير عام تاني' USING ERRCODE = '42501';
  END IF;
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
    -- the check-in the employee tried; if it still stops the approval stays and the reason is reported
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
        -- every room / person in now → the booking itself is checked in too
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
END $$;

CREATE OR REPLACE FUNCTION ops_private.checkin_exception_withdraw(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x public.checkin_exception_requests;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO x FROM public.checkin_exception_requests WHERE id = _id FOR UPDATE;
  IF x.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF x.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.checkin_exception_requests SET status = 'withdrawn', decided_by = auth.uid(), decided_at = now() WHERE id = _id;
  PERFORM ops_private.res_event(x.reservation_id, 'checkin_exception_withdrawn', NULL, NULL, 'اتسحب طلب استثناء التسكين',
    jsonb_build_object('request', _id));
END $$;

-- the booking's latest request while it matters: waiting, or decided and the booking still not checked in
CREATE OR REPLACE FUNCTION ops_private.checkin_exception_get(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x public.checkin_exception_requests;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO x FROM public.checkin_exception_requests WHERE reservation_id = _reservation ORDER BY requested_at DESC LIMIT 1;
  IF x.id IS NULL OR x.status = 'withdrawn' THEN RETURN NULL; END IF;
  IF x.status <> 'pending' AND EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage = 'checked_in') THEN
    RETURN NULL;
  END IF;
  RETURN ops_private.checkin_ex_json(x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.checkin_exceptions_waiting()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN ops_private.hb_can_view() THEN coalesce(
    (SELECT jsonb_agg(reservation_id) FROM public.checkin_exception_requests WHERE status = 'pending'), '[]') ELSE '[]'::jsonb END
$$;

CREATE OR REPLACE FUNCTION public.checkin_exception_request(_reservation uuid, _marks jsonb, _reason text, _note text DEFAULT '', _collected numeric DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.checkin_exception_request(_reservation, _marks, _reason, _note, _collected) $$;
CREATE OR REPLACE FUNCTION public.checkin_exception_decide(_id uuid, _approve boolean, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.checkin_exception_decide(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.checkin_exception_withdraw(_id uuid)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.checkin_exception_withdraw(_id) $$;
CREATE OR REPLACE FUNCTION public.checkin_exception_get(_reservation uuid)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.checkin_exception_get(_reservation) $$;
CREATE OR REPLACE FUNCTION public.checkin_exceptions_waiting()
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.checkin_exceptions_waiting() $$;

REVOKE ALL ON FUNCTION ops_private.checkin_exception_request(uuid, jsonb, text, text, numeric), ops_private.checkin_exception_decide(uuid, boolean, text),
  ops_private.checkin_exception_withdraw(uuid), ops_private.checkin_exception_get(uuid), ops_private.checkin_exceptions_waiting(),
  ops_private.checkin_ex_json(public.checkin_exception_requests), ops_private.gm_users(), ops_private.res_is_mine(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.checkin_exception_request(uuid, jsonb, text, text, numeric), public.checkin_exception_decide(uuid, boolean, text),
  public.checkin_exception_withdraw(uuid), public.checkin_exception_get(uuid), public.checkin_exceptions_waiting() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_exception_request(uuid, jsonb, text, text, numeric), public.checkin_exception_decide(uuid, boolean, text),
  public.checkin_exception_withdraw(uuid), public.checkin_exception_get(uuid), public.checkin_exceptions_waiting() TO authenticated;

-- the GM desk: «استثناء تسكين»
DO $mig$
DECLARE d text := pg_get_functiondef('ops_private.gm_inbox()'::regprocedure);
  old text := E'  RETURN out;\nEND';
BEGIN
  IF (length(d) - length(replace(d, old, ''))) / length(old) <> 1 THEN RAISE EXCEPTION 'checkin_exception_requests: gm_inbox changed'; END IF;
  EXECUTE replace(d, old, E'  IF public.access_can(''transfer_requests.approve'') THEN\n'
    || E'    out := out || jsonb_build_object(''checkin_ex'', coalesce((SELECT jsonb_agg(ops_private.checkin_ex_json(x) ORDER BY x.requested_at)\n'
    || E'      FROM public.checkin_exception_requests x WHERE x.status = ''pending''), ''[]''::jsonb));\n'
    || E'  END IF;\n\n' || old);
END $mig$;

-- amendment decisions: the employee is told in the workspace inbox too (owner: notices weren't reaching him)
DO $mig$
DECLARE d text := pg_get_functiondef('ops_private.price_amend_decide(public.price_approvals,boolean,text)'::regprocedure);
BEGIN
  IF position('PERFORM public._notify(a.requested_by, ''price_approval'',' IN d) = 0 THEN
    RAISE EXCEPTION 'checkin_exception_requests: price_amend_decide changed';
  END IF;
  d := replace(d, 'link, NULL);', 'link, NULL); PERFORM ops_private.notify(ARRAY[a.requested_by], auth.uid(), ''booking_update'', ''تعديل '' || ref, ''افتح الحجز'', link, a.reservation_id);');
  EXECUTE d;
END $mig$;
