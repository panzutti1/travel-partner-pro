-- «الإقامة الحالية» (owner 2026-12-02: «لو هو عمل تشيك آوت برضو الغرفة تفضل موجودة … في حالة الإلغاء أو تعديل يطبق»).
-- Read-only: no money, no stage, no table data changes.
-- 1) An outside hotel bought through an intermediary often has no hotel id even when the hotel is registered
--    (R26-00001/00002/00009 «بانوراما نعمه هايتس»): the hotel filter and «فنادق فيها نزلاء» missed them.
--    inhouse_base now falls back to the ONE registered hotel with exactly that name (no match / two matches = none).
-- 2) The calendar counted every confirmed booking as an occupied room. Now:
--      rooms / guests / arrivals   = actually stayed (checked in, from the check-in day to the real check-out day —
--                                     an early exit stops the count; checked-out stays keep their days),
--      exp_rooms / exp_guests      = actually stayed + confirmed bookings not arrived yet (op_status upcoming),
--      exp_arrivals                = upcoming bookings arriving that day,
--      no-show never counts as occupied; cancelled never shows; amendments are read live.
-- 3) «فنادق فيها نزلاء دلوقتي» counts an unregistered hotel by its name; the report's arrivals include expected ones
--    and its «لم يسكن» works for unregistered hotels too.

CREATE OR REPLACE FUNCTION ops_private.inhouse_hotel_by_name(_name text)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT CASE WHEN count(*) = 1 THEN min(a.id::text)::uuid END
    FROM public.accommodations a
   WHERE coalesce(btrim(_name), '') <> ''
     AND lower(regexp_replace(btrim(a.name), '\s+', ' ', 'g')) = lower(regexp_replace(btrim(_name), '\s+', ' ', 'g'))
$function$;
REVOKE ALL ON FUNCTION ops_private.inhouse_hotel_by_name(text) FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE src text; n int;
  old_id text := $x$CASE WHEN coalesce(e.details->>'hotel_id', '') ~ '^[0-9a-f-]{36}$' THEN (e.details->>'hotel_id')::uuid END,$x$;
  new_id text := $x$coalesce(CASE WHEN coalesce(e.details->>'hotel_id', '') ~ '^[0-9a-f-]{36}$' THEN (e.details->>'hotel_id')::uuid END,
             ops_private.inhouse_hotel_by_name(e.details->>'hotel_name')),$x$;
BEGIN
  -- inhouse_base: hotel id of an outside hotel
  src := pg_get_functiondef('ops_private.inhouse_base()'::regprocedure);
  n := (length(src) - length(replace(src, old_id, ''))) / length(old_id);
  IF n <> 1 THEN RAISE EXCEPTION 'inhouse_base: expected 1 hotel id expression, found %', n; END IF;
  EXECUTE replace(src, old_id, new_id);

  -- inhouse_overview: hotels now, unregistered hotels by name
  src := pg_get_functiondef('ops_private.inhouse_overview(date, date, uuid)'::regprocedure);
  n := (length(src) - length(replace(src, 'count(DISTINCT hotel_id) FILTER', ''))) / length('count(DISTINCT hotel_id) FILTER');
  IF n <> 1 THEN RAISE EXCEPTION 'inhouse_overview: expected 1 hotels_now, found %', n; END IF;
  EXECUTE replace(src, 'count(DISTINCT hotel_id) FILTER', 'count(DISTINCT coalesce(hotel_id::text, hotel_name)) FILTER');

  -- inhouse_report: arrivals = actual + expected; no-show for unregistered hotels
  src := pg_get_functiondef('ops_private.inhouse_report(date, date, uuid)'::regprocedure);
  n := (length(src) - length(replace(src, 'sum(d.arrivals) arr', ''))) / length('sum(d.arrivals) arr');
  IF n <> 1 THEN RAISE EXCEPTION 'inhouse_report: expected 1 arrivals sum, found %', n; END IF;
  src := replace(src, 'sum(d.arrivals) arr', 'sum(d.arrivals + d.exp_arrivals) arr');
  n := (length(src) - length(replace(src, 'n.hotel_id = d.hotel_id AND', ''))) / length('n.hotel_id = d.hotel_id AND');
  IF n <> 1 THEN RAISE EXCEPTION 'inhouse_report: expected 1 no-show match, found %', n; END IF;
  src := replace(src, 'n.hotel_id = d.hotel_id AND',
                 'n.hotel_id IS NOT DISTINCT FROM d.hotel_id AND (d.hotel_id IS NOT NULL OR n.hotel_name = d.hotel_name) AND');
  EXECUTE src;
END $mig$;

CREATE OR REPLACE FUNCTION ops_private.inhouse_daily(_from date, _to date, _hotel uuid)
 RETURNS TABLE(day date, hotel_id uuid, hotel_name text, rooms bigint, guests bigint, exp_rooms bigint, exp_guests bigint, arrivals bigint, exp_arrivals bigint, departures bigint, pending_rooms bigint, pending_guests bigint, pending_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH b AS (SELECT *, op_status IN ('pending_supplier', 'awaiting') AS pend,
                    in_date IS NOT NULL AS stayed,
                    coalesce(out_date, check_out) AS end_day
               FROM ops_private.inhouse_base() WHERE op_status <> 'cancelled' AND (_hotel IS NULL OR hotel_id = _hotel)),
  d AS (SELECT g::date AS day FROM generate_series(_from, _to, interval '1 day') g)
  SELECT d.day, b.hotel_id, b.hotel_name,
    -- actually stayed: from the real check-in day to the real check-out day
    coalesce(sum(b.rooms) FILTER (WHERE b.stayed AND b.in_date <= d.day AND d.day < b.end_day), 0),
    coalesce(sum(b.guests) FILTER (WHERE b.stayed AND b.in_date <= d.day AND d.day < b.end_day), 0),
    -- expected: what stayed + confirmed bookings that have not arrived yet
    coalesce(sum(b.rooms) FILTER (WHERE (b.stayed AND b.in_date <= d.day AND d.day < b.end_day)
                                     OR (b.op_status = 'upcoming' AND b.check_in <= d.day AND d.day < b.check_out)), 0),
    coalesce(sum(b.guests) FILTER (WHERE (b.stayed AND b.in_date <= d.day AND d.day < b.end_day)
                                      OR (b.op_status = 'upcoming' AND b.check_in <= d.day AND d.day < b.check_out)), 0),
    count(*) FILTER (WHERE b.stayed AND b.in_date = d.day),
    count(*) FILTER (WHERE b.op_status = 'upcoming' AND b.check_in = d.day),
    count(*) FILTER (WHERE (b.stayed AND b.end_day = d.day) OR (b.op_status = 'upcoming' AND b.check_out = d.day)),
    coalesce(sum(b.rooms) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.guests) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    count(*) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out)
  FROM d CROSS JOIN b
  GROUP BY d.day, b.hotel_id, b.hotel_name
$function$;
