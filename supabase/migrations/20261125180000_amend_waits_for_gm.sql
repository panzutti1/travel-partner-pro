-- A hotel amendment under the minimum / under cost waits for the GM (owner 2026-11-25):
--  * the booking stays exactly as it was (customer due, supplier, voucher, refunds untouched): the change is
--    stored on the request (payload + the hotel-booking reason) and rolled back;
--  * GM approves → the stored change runs then, only if the booking did not change since the request
--    (a payment or another amendment) — otherwise the request goes back to the employee to send again;
--  * GM rejects → the employee who asked gets a notification; on the booking: «عدّل الخصم» / «إلغي الخصم»;
--  * while a request waits nobody amends the booking (withdraw it first).
-- No history is rewritten: requests are append-only (the guard trigger), withdrawn requests become 'cleared'.

ALTER TABLE public.price_approvals
  ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'booking',
  ADD COLUMN IF NOT EXISTS payload jsonb,
  ADD COLUMN IF NOT EXISTS amend_why text,
  ADD COLUMN IF NOT EXISTS amend_fn text,
  ADD COLUMN IF NOT EXISTS base_sig text,
  ADD COLUMN IF NOT EXISTS proposed jsonb;

-- what the money of a booking hangs on: when this changes, an approved amendment is not applied blindly
CREATE OR REPLACE FUNCTION ops_private.amend_base_sig(_reservation uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT md5(concat_ws('|',
    (SELECT m::text FROM ops_private.hb_money(_reservation) m),
    ops_private.price_snapshot(_reservation)::text,
    (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _reservation),
    (SELECT string_agg(concat_ws(',', s.id, s.check_in, s.check_out, s.meal_plan, s.status, s.addons::text,
              (SELECT string_agg(rm.room_type_id || ':' || rm.qty, ';' ORDER BY rm.room_type_id, rm.qty)
                 FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id)), '#' ORDER BY s.id)
       FROM public.reservation_stays s WHERE s.reservation_id = _reservation),
    (SELECT string_agg(concat_ws(',', e.id, e.status, e.qty, e.sell_unit, e.service_date, e.details::text), '#' ORDER BY e.id)
       FROM public.reservation_extras e WHERE e.reservation_id = _reservation)))
$$;

-- hb_amend / hb_amend_external: under «defer» the hit is kept for the caller (which rolls the change back);
-- under «apply» (the GM approved) the change goes through with no new request
DO $mig$
DECLARE f text; d text; old text := E'  IF coalesce(current_setting(''vx.below_hit'', true), '''') <> '''' THEN\n    INSERT INTO public.price_approvals';
  add text := E'  IF coalesce(current_setting(''vx.below_hit'', true), '''') <> '''' AND coalesce(current_setting(''vx.below_defer'', true), '''') = ''on'' THEN\n'
           || E'    PERFORM set_config(''vx.below_held'', btrim(current_setting(''vx.below_hit'', true), E''\\n''), true);\n'
           || E'    PERFORM set_config(''vx.below_hit'', '''', true);\n'
           || E'  ELSIF coalesce(current_setting(''vx.below_hit'', true), '''') <> '''' AND coalesce(current_setting(''vx.below_apply'', true), '''') = ''on'' THEN\n'
           || E'    PERFORM set_config(''vx.below_hit'', '''', true);\n'
           || E'  END IF;\n';
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.hb_amend(uuid,jsonb,text)', 'ops_private.hb_amend_external(uuid,jsonb,text)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF (length(d) - length(replace(d, old, ''))) / length(old) <> 1 THEN
      RAISE EXCEPTION 'amend_waits_for_gm: % has no single approval block', f;
    END IF;
    EXECUTE replace(d, old, add || old);
  END LOOP;
END $mig$;

-- the old «price hold» (a new booking not sent before the GM) ignores amendment requests
DO $mig$
DECLARE f text; d text; old text := 'WHERE reservation_id = _reservation ORDER BY requested_at DESC';
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.price_hold(uuid)', 'ops_private.price_approval_get(uuid)', 'ops_private.price_approval_request(uuid,text)'] LOOP
    d := pg_get_functiondef(f::regprocedure);
    IF position(old IN d) = 0 THEN RAISE EXCEPTION 'amend_waits_for_gm: % changed', f; END IF;
    EXECUTE replace(d, old, 'WHERE reservation_id = _reservation AND kind <> ''amend'' ORDER BY requested_at DESC');
  END LOOP;
  d := pg_get_functiondef('ops_private.price_holds()'::regprocedure);
  old := 'WHERE status IN (''pending'', ''rejected'') ORDER BY';
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'amend_waits_for_gm: price_holds changed'; END IF;
  EXECUTE replace(d, old, 'WHERE status IN (''pending'', ''rejected'') AND kind <> ''amend'' ORDER BY');
END $mig$;

-- amend, or (under the minimum with a reason) keep it as a request and leave the booking as it was
CREATE OR REPLACE FUNCTION ops_private.hb_amend_or_hold(_fn text, _reservation uuid, _p jsonb, _why text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb; held text := ''; prop text := ''; sig text; v_id uuid; g uuid; m record;
BEGIN
  PERFORM ops_private.hb_require();
  IF EXISTS (SELECT 1 FROM public.price_approvals WHERE reservation_id = _reservation AND kind = 'amend' AND status = 'pending') THEN
    RAISE EXCEPTION 'فيه تعديل مستني موافقة المدير العام على الحجز ده — اسحب الطلب الأول لو عايز تعدّل' USING ERRCODE = '23514';
  END IF;
  sig := ops_private.amend_base_sig(_reservation);
  BEGIN
    PERFORM set_config('vx.below_defer', 'on', true);
    PERFORM set_config('vx.below_held', '', true);
    IF _fn = 'external' THEN
      r := ops_private.hb_amend_external(_reservation, _p, _why);
    ELSE
      r := ops_private.hb_amend(_reservation, _p, _why);
      PERFORM ops_private.hb_room_contacts(_reservation, _p->'rooms');
    END IF;
    held := coalesce(current_setting('vx.below_held', true), '');
    IF held <> '' THEN
      -- everything the amendment did is undone; the request keeps what it would have been
      RAISE EXCEPTION USING ERRCODE = 'P0V01', MESSAGE = held, DETAIL = ops_private.price_snapshot(_reservation)::text;
    END IF;
    PERFORM set_config('vx.below_defer', '', true);
    RETURN r;
  EXCEPTION WHEN SQLSTATE 'P0V01' THEN
    GET STACKED DIAGNOSTICS held = MESSAGE_TEXT, prop = PG_EXCEPTION_DETAIL;
  END;
  PERFORM set_config('vx.below_defer', '', true);
  PERFORM set_config('vx.below_reason', '', true);
  SELECT group_id INTO g FROM public.reservations WHERE id = _reservation;
  INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line, kind, payload, amend_why, amend_fn, base_sig, proposed)
  VALUES (_reservation, g, left(btrim(coalesce(_p->>'below_reason', '')), 500), held, ops_private.price_snapshot(_reservation), '{}',
          'amend', _p, coalesce(_why, ''), CASE WHEN _fn = 'external' THEN 'external' ELSE 'hotel' END, sig, nullif(prop, '')::jsonb)
  RETURNING id INTO v_id;
  PERFORM ops_private.res_event(_reservation, 'price_approval_requested', NULL, NULL, left(btrim(coalesce(_p->>'below_reason', '')), 500),
    jsonb_build_object('issues', held, 'via', 'amend', 'approval', v_id));
  SELECT * INTO m FROM ops_private.hb_money(_reservation) m;
  RETURN jsonb_build_object('changed', false, 'held', true, 'approval', v_id, 'issues', held, 'due', m.due,
    'stage', (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _reservation));
END $$;

CREATE OR REPLACE FUNCTION public.hotel_booking_amend(_reservation uuid, _p jsonb, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.hb_amend_or_hold('hotel', _reservation, _p, _reason)
$$;

CREATE OR REPLACE FUNCTION public.hotel_booking_amend_external(_reservation uuid, _line jsonb, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.hb_amend_or_hold('external', _reservation, _line, _reason)
$$;

-- the GM decides: an amendment runs only now, and only on the booking as it was asked on
CREATE OR REPLACE FUNCTION ops_private.price_amend_decide(a public.price_approvals, _approve boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb; link text := '/booking-stages?open=' || a.reservation_id; ref text;
BEGIN
  SELECT x.ref INTO ref FROM public.reservations x WHERE x.id = a.reservation_id;
  IF _approve AND ops_private.amend_base_sig(a.reservation_id) IS DISTINCT FROM a.base_sig THEN
    UPDATE public.price_approvals SET status = 'rejected', decided_by = auth.uid(), decided_at = now(),
           note = 'الحجز اتغير من وقت الطلب (دفعة أو تعديل) — التعديل ماتنفذش، ابعته تاني' WHERE id = a.id;
    PERFORM ops_private.res_event(a.reservation_id, 'price_rejected', NULL, NULL, 'الحجز اتغير من وقت الطلب', jsonb_build_object('approval', a.id, 'stale', true));
    PERFORM public._notify(a.requested_by, 'price_approval', 'تعديل ' || ref || ' محتاج يتبعت تاني',
      'الحجز اتغير من وقت ما طلبت الموافقة — افتح الحجز وابعت التعديل تاني', link, NULL);
    RETURN jsonb_build_object('status', 'stale');
  END IF;
  IF _approve THEN
    PERFORM set_config('vx.below_apply', 'on', true);
    IF a.amend_fn = 'external' THEN
      r := ops_private.hb_amend_external(a.reservation_id, a.payload, a.amend_why);
    ELSE
      r := ops_private.hb_amend(a.reservation_id, a.payload, a.amend_why);
      PERFORM ops_private.hb_room_contacts(a.reservation_id, a.payload->'rooms');
    END IF;
    PERFORM set_config('vx.below_apply', '', true);
  END IF;
  UPDATE public.price_approvals SET status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         decided_by = auth.uid(), decided_at = now(), note = _note WHERE id = a.id;
  PERFORM ops_private.res_event(a.reservation_id, CASE WHEN _approve THEN 'price_approved' ELSE 'price_rejected' END,
    NULL, NULL, _note, jsonb_build_object('approval', a.id, 'via', 'amend', 'requested_by', a.requested_by));
  PERFORM public._notify(a.requested_by, 'price_approval',
    CASE WHEN _approve THEN 'المدير العام وافق على تعديل ' || ref ELSE 'المدير العام رفض تعديل ' || ref END,
    CASE WHEN _approve THEN 'التعديل اتنفذ على الحجز' ELSE 'السبب: ' || _note || ' — افتح الحجز: عدّل الخصم أو إلغيه' END, link, NULL);
  RETURN jsonb_build_object('status', CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, 'result', r);
END $$;

DO $mig$
DECLARE d text := pg_get_functiondef('ops_private.price_approval_decide(uuid,boolean,text)'::regprocedure);
  old text := E'  IF NOT _approve AND v_note = '''' THEN RAISE EXCEPTION ''اكتب سبب الرفض للموظف'' USING ERRCODE = ''23514''; END IF;\n';
BEGIN
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'amend_waits_for_gm: price_approval_decide changed'; END IF;
  EXECUTE replace(d, old, old || E'  IF a.kind = ''amend'' THEN RETURN ops_private.price_amend_decide(a, _approve, v_note); END IF;\n');
END $mig$;

-- the request on the booking: kind and what it would become
DO $mig$
DECLARE d text := pg_get_functiondef('ops_private.price_approval_json(price_approvals)'::regprocedure);
  old text := 'SELECT jsonb_build_object(''id'', a.id,';
BEGIN
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'amend_waits_for_gm: price_approval_json changed'; END IF;
  EXECUTE replace(d, old, 'SELECT jsonb_build_object(''kind'', a.kind, ''proposed'', CASE WHEN a.proposed IS NULL THEN NULL ELSE a.proposed - CASE WHEN public.access_can(''supplier_costs.view'') THEN '''' ELSE ''cost'' END END, ''id'', a.id,');
END $mig$;

-- the open amendment request of a booking (waiting, or rejected and not yet handled)
CREATE OR REPLACE FUNCTION ops_private.price_amend_get(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.price_approvals WHERE reservation_id = _reservation AND kind = 'amend'
   ORDER BY requested_at DESC LIMIT 1;
  IF a.id IS NULL OR a.status NOT IN ('pending', 'rejected') THEN RETURN NULL; END IF;
  RETURN ops_private.price_approval_json(a) || jsonb_build_object(
    'addons', a.payload->'addons', 'amend_why', a.amend_why,
    'can_decide', public.access_can('discounts.approve'),
    'can_withdraw', public.access_can('hotel_bookings.manage'));
END $$;

-- «اسحب الطلب» / «إلغي الخصم»: the request closes, the booking stays on its old price
CREATE OR REPLACE FUNCTION ops_private.price_amend_withdraw(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.price_approvals;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO a FROM public.price_approvals WHERE id = _id FOR UPDATE;
  IF a.id IS NULL OR a.kind <> 'amend' THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = '23503'; END IF;
  IF a.status NOT IN ('pending', 'rejected') THEN RAISE EXCEPTION 'الطلب ده اتقفل قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.price_approvals SET status = 'cleared' WHERE id = _id;
  PERFORM ops_private.res_event(a.reservation_id, 'price_approval_withdrawn', NULL, NULL,
    CASE WHEN a.status = 'pending' THEN 'الموظف سحب طلب التعديل' ELSE 'الخصم اتلغى — الحجز على سعره القديم' END,
    jsonb_build_object('approval', _id));
END $$;

CREATE OR REPLACE FUNCTION public.price_amend_get(_reservation uuid)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.price_amend_get(_reservation) $$;
CREATE OR REPLACE FUNCTION public.price_amend_withdraw(_id uuid)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.price_amend_withdraw(_id) $$;

REVOKE ALL ON FUNCTION ops_private.hb_amend_or_hold(text, uuid, jsonb, text), ops_private.price_amend_decide(public.price_approvals, boolean, text),
  ops_private.price_amend_get(uuid), ops_private.price_amend_withdraw(uuid), ops_private.amend_base_sig(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.price_amend_get(uuid), public.price_amend_withdraw(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.price_amend_get(uuid), public.price_amend_withdraw(uuid) TO authenticated;
