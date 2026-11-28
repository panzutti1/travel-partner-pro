-- «ضفت مظهرش على الغرفة ومفيش حاجة اتغيرت» (owner 2026-11-28): extending a checked-in room books the extra
-- nights as their own period on the same booking (one stay has one set of dates), so the room's row kept its old
-- check-out and the owner extended the same room twice (R26-00808-3 and -4, both 30/11 → 1/12).
--  1) every room / unit now carries its live extension (`extended_to`, `extended_ref`, `extended_id`), shown on
--     the room's row;
--  2) a second extension over nights already extended is refused; one past them starts where the last one ends.

-- the room's latest extension still alive (its booking not cancelled)
CREATE OR REPLACE FUNCTION ops_private.unit_extension(_reservation uuid, _room_type uuid, _unit integer)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('out', z.o, 'ref', z.ref, 'id', z.id)
    FROM (SELECT (ev.details->'to'->>'out')::date AS o, r2.ref, r2.id
            FROM public.reservation_events ev
            JOIN public.reservations r2 ON r2.ref = ev.details->>'new_booking'
            JOIN public.hotel_bookings b2 ON b2.reservation_id = r2.id AND b2.stage <> 'cancelled'
           WHERE ev.reservation_id = _reservation AND ev.event = 'room_extended'
             AND ev.details->>'room_type' = _room_type::text AND (ev.details->>'unit')::int = _unit
           ORDER BY 1 DESC LIMIT 1) z
$function$;

REVOKE ALL ON FUNCTION ops_private.unit_extension(uuid, uuid, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.unit_extension(uuid, uuid, integer) TO authenticated;

-- the rooms list with each room's extension
CREATE OR REPLACE FUNCTION ops_private.room_arrivals_with_ext(_reservation uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE rows jsonb := ops_private.hb_room_arrivals(_reservation); out jsonb := '[]'; x jsonb; ext jsonb;
BEGIN
  FOR x IN SELECT value FROM jsonb_array_elements(coalesce(rows, '[]')) LOOP
    ext := ops_private.unit_extension(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int);
    out := out || jsonb_build_array(CASE WHEN ext IS NULL THEN x
             ELSE x || jsonb_build_object('extended_to', ext->'out', 'extended_ref', ext->'ref', 'extended_id', ext->'id') END);
  END LOOP;
  RETURN out;
END $function$;

REVOKE ALL ON FUNCTION ops_private.room_arrivals_with_ext(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.room_arrivals_with_ext(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_room_arrivals(_reservation uuid)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.room_arrivals_with_ext(_reservation) $function$;

-- no second extension over the same nights
DO $mig$
DECLARE d text; n text; guard text;
BEGIN
  guard := $g$
    IF (ops_private.unit_extension(_reservation, _room_type, _unit)->>'out')::date >= _out THEN
      RAISE EXCEPTION 'الغرفة دي ممددة بالفعل لحد % (%) — مفيش تمديد جديد',
        to_char((ops_private.unit_extension(_reservation, _room_type, _unit)->>'out')::date, 'DD/MM/YYYY'),
        ops_private.unit_extension(_reservation, _room_type, _unit)->>'ref' USING ERRCODE = '23514';
    ELSIF (ops_private.unit_extension(_reservation, _room_type, _unit)->>'out')::date > _in THEN
      _in := (ops_private.unit_extension(_reservation, _room_type, _unit)->>'out')::date;  -- بعد آخر تمديد
    END IF;$g$;

  d := pg_get_functiondef('ops_private.hb_room_move_stay(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d,
$a$      _in := st.check_out;  -- تمديد: الليالي الزيادة بس، على نفس الحجز
    END IF;
  END IF;$a$,
$a$      _in := st.check_out;  -- تمديد: الليالي الزيادة بس، على نفس الحجز
    END IF;
  END IF;
  IF _in >= st.check_out AND EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation
       AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in') THEN$a$ || guard || $a$
  END IF;$a$);
  IF n = d THEN RAISE EXCEPTION 'hb_room_move_stay: anchor not found'; END IF;
  EXECUTE n;

  d := pg_get_functiondef('ops_private.hb_room_move(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d,
$a$      _in := old_out;  -- تمديد
    END IF;
  END IF;$a$,
$a$      _in := old_out;  -- تمديد
    END IF;
  END IF;
  IF is_in AND hotel AND _in >= old_out THEN$a$ || guard || $a$
  END IF;$a$);
  IF n = d THEN RAISE EXCEPTION 'hb_room_move: anchor not found'; END IF;
  EXECUTE n;
END $mig$;
