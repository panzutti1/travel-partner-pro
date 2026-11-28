-- «لما بعمل تعديل في أي حاجة بعد ما يتسكن عادي أقدر أعمل تعديل حتى وهو في قيد التنفيذ لحد ما يروح مكتملة،
-- وتسمع في الحسابات وفي حساب العميل والمورد وكل حاجة» (owner 2026-11-28; error that started it: «الغرفة دي اتسكنت —
-- مينفعش تغيّر تاريخها»).
--
-- «قيد التنفيذ» = checked in and the service hasn't ended yet (end ≥ today, Cairo) — the manifest's «running» phase;
-- «مكتملة» = it ended. While running, the booking's own editors now work as before check-in: outside hotel
-- amendment, services, room names / phones / notes, the rooming sheet, room info. (Contracted `hb_amend` already
-- allowed it; its follow-up `hb_room_contacts` did not, so the save failed.) Cancelling and switching to another
-- hotel stay before check-in only. Money follows as for any amendment: totals → statements / payables /
-- `hb_release_over`, and the books through `ledger_sync` (recognition = wanted − already posted per line).
--
-- A room already checked in keeps its arrival: a later check-out becomes an extension from the old check-out
-- (same booking, as «مدّد ليلة» did), an earlier one is «خروج مبكر» (GM approval) — said instead of refused.

CREATE OR REPLACE FUNCTION ops_private.hb_end_date(_reservation uuid)
RETURNS date
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT coalesce(s.check_out, ops_private.as_date(e.details->>'check_out'), ops_private.as_date(e.details->>'return_date'),
                  e.service_date)
    FROM public.hotel_bookings b
    LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
    LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.reservation_id = _reservation
$function$;

-- the editors' lock: before check-in as always, or checked in and still running
CREATE OR REPLACE FUNCTION ops_private.hb_lock_live(_reservation uuid)
RETURNS public.hotel_bookings
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings;
BEGIN
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting', 'hotel_confirmation', 'confirmed', 'checked_in']);
  IF b.stage = 'checked_in' AND coalesce(ops_private.hb_end_date(_reservation), ops_private.hb_today()) < ops_private.hb_today() THEN
    RAISE EXCEPTION 'الخدمة دي خلصت (مكتملة) — مينفعش تتعدّل' USING ERRCODE = '23514';
  END IF;
  RETURN b;
END $function$;

REVOKE ALL ON FUNCTION ops_private.hb_end_date(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.hb_lock_live(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_end_date(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.hb_lock_live(uuid) TO authenticated;

DO $mig$
DECLARE f text; d text; n text;
BEGIN
  -- 1) the editors take the live lock
  FOREACH f IN ARRAY ARRAY[
    'ops_private.hb_amend_external(uuid,jsonb,text)',
    'ops_private.svc_update(uuid,date,jsonb,integer,jsonb,numeric,numeric,text)',
    'ops_private.hb_room_contacts(uuid,jsonb)',
    'ops_private.hb_room_info_set(uuid,uuid,integer,text,text,text)',
    'ops_private.hb_room_info_set_stay(uuid,uuid,integer,text,text,text)',
    'ops_private.hb_rooming_import(uuid,jsonb)',
    'ops_private.ext_rooming_import(uuid,jsonb)',
    'ops_private.hb_set_rooms(uuid,jsonb,text)'
  ] LOOP
    d := pg_get_functiondef(f::regprocedure);
    n := replace(replace(d,
      $a$ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed'])$a$, $a$ops_private.hb_lock_live(_reservation)$a$),
      $a$ops_private.hb_lock(_reservation, ARRAY['awaiting', 'hotel_confirmation', 'confirmed'])$a$, $a$ops_private.hb_lock_live(_reservation)$a$);
    IF n = d THEN RAISE EXCEPTION '%: lock not found', f; END IF;
    EXECUTE n;
  END LOOP;

  -- 2) contracted room checked in: keep its arrival; later check-out → extension, earlier → «خروج مبكر»
  d := pg_get_functiondef('ops_private.hb_room_move_stay(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d,
$a$  IF _in < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الدخول الجديد فات' USING ERRCODE = '22023'; END IF;$a$,
$a$  IF _in < ops_private.hb_today() AND NOT EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation
       AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in') THEN
    RAISE EXCEPTION 'تاريخ الدخول الجديد فات' USING ERRCODE = '22023';
  END IF;$a$);
  n := replace(n,
$a$    RAISE EXCEPTION 'الغرفة دي اتسكنت — مينفعش تغيّر تاريخها' USING ERRCODE = '23514';
  END IF;$a$,
$a$    IF _in <> st.check_in THEN
      RAISE EXCEPTION 'الغرفة دي اتسكنت يوم % — تاريخ الدخول مايتغيرش، غيّر تاريخ الخروج بس', to_char(st.check_in, 'DD/MM/YYYY') USING ERRCODE = '23514';
    ELSIF _out < st.check_out THEN
      RAISE EXCEPTION 'الخروج قبل % يبقى «خروج مبكر» — سجّله من «خروج مبكر» (بيروح للمدير العام)', to_char(st.check_out, 'DD/MM/YYYY') USING ERRCODE = '23514';
    ELSIF _out > st.check_out THEN
      _in := st.check_out;  -- تمديد: الليالي الزيادة بس، على نفس الحجز
    END IF;
  END IF;$a$);
  IF n = d OR position('_in := st.check_out' in n) = 0 OR position('AND NOT EXISTS (SELECT 1 FROM public.hotel_room_arrivals w' in n) = 0 THEN
    RAISE EXCEPTION 'hb_room_move_stay: anchors not found';
  END IF;
  EXECUTE n;

  -- 3) the same for an outside hotel's room (a service's person executed keeps its date)
  d := pg_get_functiondef('ops_private.hb_room_move(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d,
$a$  IF _in < ops_private.hb_today() THEN RAISE EXCEPTION 'التاريخ الجديد فات' USING ERRCODE = '22023'; END IF;$a$,
$a$  IF _in < ops_private.hb_today() AND NOT EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation
       AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in') THEN
    RAISE EXCEPTION 'التاريخ الجديد فات' USING ERRCODE = '22023';
  END IF;$a$);
  n := replace(n,
$a$  IF is_in AND (NOT hotel OR _in < old_out) THEN RAISE EXCEPTION 'الوحدة دي اتنفذت — مينفعش تغيّر تاريخها' USING ERRCODE = '23514'; END IF;$a$,
$a$  IF is_in AND NOT hotel THEN RAISE EXCEPTION 'الفرد ده اتنفذ — مينفعش تغيّر تاريخه' USING ERRCODE = '23514'; END IF;
  IF is_in AND hotel AND _in < old_out THEN
    IF _in <> old_in THEN
      RAISE EXCEPTION 'الغرفة دي اتسكنت يوم % — تاريخ الدخول مايتغيرش، غيّر تاريخ الخروج بس', to_char(old_in, 'DD/MM/YYYY') USING ERRCODE = '23514';
    ELSIF _out < old_out THEN
      RAISE EXCEPTION 'الخروج قبل % يبقى «خروج مبكر» — سجّله من «خروج مبكر» (بيروح للمدير العام)', to_char(old_out, 'DD/MM/YYYY') USING ERRCODE = '23514';
    ELSIF _out > old_out THEN
      _in := old_out;  -- تمديد
    END IF;
  END IF;$a$);
  IF n = d OR position('_in := old_out' in n) = 0 OR position('AND NOT EXISTS (SELECT 1 FROM public.hotel_room_arrivals w' in n) = 0 THEN
    RAISE EXCEPTION 'hb_room_move: anchors not found';
  END IF;
  EXECUTE n;
END $mig$;
