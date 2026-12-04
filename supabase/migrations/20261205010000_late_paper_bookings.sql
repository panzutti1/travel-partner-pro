-- Bookings written on paper on a day off (owner 2026-12-05: «موظف بيكون أجازة … بيسجلها على ورقة ولما ييجي
-- الشركة يوم الحد بيحطها في السيستم … السيستم مش بيرضى عشان ممكن يكون checkin امبارح»).
-- A new service may start up to 3 days back, only with a note saying when it was written; the booking is marked
-- «اتسجل متأخر» and the GM gets an inbox item. The booking itself is created exactly as before (ops_private.ub_create).

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS late_entry_note text,
  ADD COLUMN IF NOT EXISTS late_entry_at timestamptz,
  ADD COLUMN IF NOT EXISTS late_entry_by uuid REFERENCES public.profiles(id);

CREATE OR REPLACE FUNCTION ops_private.ub_create_late(_payload jsonb)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  today date := ops_private.hb_today();
  first date;
  note text := btrim(coalesce(_payload->>'late_note', ''));
  res jsonb;
  ids uuid[];
  refs text;
BEGIN
  SELECT min(d) INTO first
    FROM (SELECT nullif(x->>'check_in', '')::date AS d FROM jsonb_array_elements(coalesce(_payload->'lines', '[]')) x
          UNION ALL
          SELECT nullif(x->>'service_date', '')::date FROM jsonb_array_elements(coalesce(_payload->'lines', '[]')) x) s;
  IF first IS NOT NULL AND first < today THEN
    IF first < today - 3 THEN
      RAISE EXCEPTION 'تاريخ الخدمة فات أكتر من 3 أيام — كلّم المدير العام' USING ERRCODE = '22023';
    END IF;
    IF length(note) < 3 THEN
      RAISE EXCEPTION 'الحجز ده تاريخه فات — اكتب اتعمل على ورق يوم كام' USING ERRCODE = '22023';
    END IF;
  END IF;

  res := ops_private.ub_create(_payload);

  IF first IS NOT NULL AND first < today AND NOT coalesce((res->>'replayed')::boolean, false) THEN
    SELECT array_agg((b->>'id')::uuid), string_agg(b->>'ref', '، ')
      INTO ids, refs
      FROM jsonb_array_elements(coalesce(res->'bookings', '[]')) b;
    UPDATE public.reservations
       SET late_entry_note = left(note, 500), late_entry_at = now(), late_entry_by = auth.uid()
     WHERE id = ANY(ids);
    IF ids IS NOT NULL THEN
      PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update',
        'حجز اتسجل متأخر — ' || coalesce(refs, ''),
        'بيبدأ ' || to_char(first, 'YYYY-MM-DD') || ' — ' || note,
        '/booking-stages?open=' || ids[1], ids[1]);
    END IF;
  END IF;
  RETURN res;
END $function$;

REVOKE ALL ON FUNCTION ops_private.ub_create_late(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ub_create_late(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.unified_booking_create(_payload jsonb)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.ub_create_late(_payload) $function$;

-- the booking page line «باعه / جابه» also shows «اتسجل متأخر»
CREATE OR REPLACE FUNCTION ops_private.booking_people(_reservation uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('sold_by', r.sold_by, 'sold_name', s.full_name, 'sourced_by', r.sourced_by,
           'sourced_name', b.full_name, 'created_name', c.full_name,
           'can_edit', public.access_can('reservations.assign'),
           'late_note', r.late_entry_note, 'late_at', r.late_entry_at)
    FROM public.reservations r
    LEFT JOIN public.profiles s ON s.id = r.sold_by
    LEFT JOIN public.profiles b ON b.id = r.sourced_by
    LEFT JOIN public.profiles c ON c.id = r.created_by
   WHERE r.id = _reservation AND ops_private.res_visible(r.id)
$function$;
