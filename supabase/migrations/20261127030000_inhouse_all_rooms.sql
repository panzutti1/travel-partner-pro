-- «الإقامة الحالية» shows every room of every booking that isn't cancelled (owner 2026-11-27: «حتى الغرف اللي
-- ما سكنتش لسه أو حتى لم يتأكد من المورد تظهر في الإقامة الحالية عادي، لما يتلغي حجز بس تتشال، غير كده الغرف
-- تفضل على طول حتى لو اكتملت»). Read-only views: no money, no stage, no table changes.
-- 1) inhouse_base: a booking counts all its booked rooms again (not only the rooms marked in).
CREATE OR REPLACE FUNCTION ops_private.inhouse_base()
 RETURNS TABLE(reservation_id uuid, ref text, group_id uuid, hotel_id uuid, hotel_name text, supplier_name text, customer_name text, lead_guest text, check_in date, check_out date, stage text, op_status text, supplier_status text, rooms integer, guests integer, room_types text, confirmation_no text, in_date date, out_date date, no_show_at timestamp with time zone, no_show_note text, auto_no_show boolean, checked_in_at timestamp with time zone, checked_out_at timestamp with time zone)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT r.id, r.ref, r.group_id, s.accommodation_id, h.name, sp.name, cu.name, r.lead_guest, s.check_in, s.check_out, b.stage,
    CASE WHEN b.stage = 'cancelled' OR s.status = 'cancelled' THEN 'cancelled'
         WHEN b.checked_out_at IS NOT NULL THEN 'checked_out'
         WHEN b.stage = 'checked_in' THEN 'in_house'
         -- rooms checked in one by one (the booking waits for its final check-in): in house, not «لم يسكن»
         WHEN ma.n_in > 0 THEN CASE WHEN s.check_out <= ops_private.hb_today() THEN 'checked_out' ELSE 'in_house' END
         WHEN b.no_show_at IS NOT NULL OR (b.stage = 'confirmed' AND s.check_in < ops_private.hb_today()) THEN 'no_show'
         WHEN b.stage = 'hotel_confirmation' THEN 'pending_supplier'
         WHEN b.stage = 'confirmed' THEN 'upcoming'
         ELSE 'awaiting' END,
    CASE WHEN b.stage IN ('confirmed', 'checked_in') THEN 'confirmed'
         WHEN b.stage = 'hotel_confirmation' THEN 'pending' ELSE 'not_sent' END,
    (CASE WHEN b.stage = 'checked_in' AND b.occ_rooms IS NOT NULL THEN b.occ_rooms ELSE coalesce(rm.rooms, 0) END)::int,
    (CASE WHEN b.stage = 'checked_in' AND b.occ_guests IS NOT NULL THEN b.occ_guests
          ELSE coalesce(nullif(r.adults + r.children, 0), nullif(gc.n, 0), rm.rooms, 0) END)::int,
    coalesce(rm.types, ''), s.hotel_confirmation_no,
    (coalesce(b.checked_in_at, ma.first_in) AT TIME ZONE 'Africa/Cairo')::date,
    coalesce((b.checked_out_at AT TIME ZONE 'Africa/Cairo')::date,
             CASE WHEN b.stage <> 'checked_in' AND ma.n_in > 0 AND s.check_out <= ops_private.hb_today() THEN s.check_out END),
    b.no_show_at, b.no_show_note,
    (b.no_show_at IS NULL AND b.stage = 'confirmed' AND s.check_in < ops_private.hb_today() AND ma.n_in = 0),
    coalesce(b.checked_in_at, ma.first_in), b.checked_out_at
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.parties sp ON sp.id = s.supplier_party_id
  LEFT JOIN public.parties cu ON cu.id = r.customer_party_id
  LEFT JOIN LATERAL (SELECT sum(x.qty) AS rooms, string_agg(x.room_type_code || ' ×' || x.qty, '، ' ORDER BY x.room_type_code) AS types
                       FROM public.reservation_stay_rooms x WHERE x.stay_id = s.id) rm ON true
  LEFT JOIN LATERAL (SELECT count(*) AS n FROM public.reservation_guests g WHERE g.stay_id = s.id) gc ON true
  LEFT JOIN LATERAL (SELECT count(*) FILTER (WHERE a.status = 'in')::int AS n_in,
                            min(a.marked_at) FILTER (WHERE a.status = 'in') AS first_in
                       FROM public.hotel_room_arrivals a WHERE a.reservation_id = r.id) ma ON true
  WHERE b.kind = 'hotel'
$function$;

-- 2) per day: every booking that isn't cancelled is on the hotel for its booked nights (check-in ≤ day <
--    check-out), whatever its status (in, coming, not checked in, finished); bookings the supplier hasn't
--    confirmed yet (or not sent) stay apart as «مستنية المورد» (the screen adds them to the total).
CREATE OR REPLACE FUNCTION ops_private.inhouse_daily(_from date, _to date, _hotel uuid)
 RETURNS TABLE(day date, hotel_id uuid, hotel_name text, rooms bigint, guests bigint, exp_rooms bigint, exp_guests bigint, arrivals bigint, exp_arrivals bigint, departures bigint, pending_rooms bigint, pending_guests bigint, pending_count bigint)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  WITH b AS (SELECT *, op_status IN ('pending_supplier', 'awaiting') AS pend
               FROM ops_private.inhouse_base() WHERE op_status <> 'cancelled' AND (_hotel IS NULL OR hotel_id = _hotel)),
  d AS (SELECT g::date AS day FROM generate_series(_from, _to, interval '1 day') g)
  SELECT d.day, b.hotel_id, b.hotel_name,
    coalesce(sum(b.rooms) FILTER (WHERE NOT b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.guests) FILTER (WHERE NOT b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.rooms) FILTER (WHERE NOT b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.guests) FILTER (WHERE NOT b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    count(*) FILTER (WHERE NOT b.pend AND b.check_in = d.day),
    0::bigint,
    count(*) FILTER (WHERE NOT b.pend AND b.check_out = d.day),
    coalesce(sum(b.rooms) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.guests) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out), 0),
    count(*) FILTER (WHERE b.pend AND b.check_in <= d.day AND d.day < b.check_out)
  FROM d CROSS JOIN b
  GROUP BY d.day, b.hotel_id, b.hotel_name
$function$;

-- 3) the lists: every booking that isn't cancelled and whose stay touches the period.
CREATE OR REPLACE FUNCTION ops_private.inhouse_bookings(_from date, _to date, _hotel uuid, _status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE f date := coalesce(_from, ops_private.hb_today()); t date := coalesce(_to, coalesce(_from, ops_private.hb_today()));
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  IF t < f OR t - f > 400 THEN RAISE EXCEPTION 'الفترة غير صحيحة' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.inhouse_close();
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.check_in, x.hotel_name, x.ref), '[]') FROM (
    SELECT reservation_id, ref, group_id, hotel_id, hotel_name, supplier_name, customer_name, lead_guest, check_in, check_out, op_status,
           supplier_status, rooms, guests, room_types, confirmation_no, in_date, out_date, no_show_at, no_show_note, auto_no_show,
           checked_in_at, checked_out_at, (check_out - check_in) AS nights
      FROM ops_private.inhouse_base()
     WHERE op_status <> 'cancelled'
       AND (_hotel IS NULL OR hotel_id = _hotel)
       AND (_status IS NULL OR _status = '' OR op_status = _status)
       AND CASE WHEN op_status = 'no_show' AND _status = 'no_show' THEN check_in BETWEEN f AND t
                ELSE (check_in <= t AND greatest(check_out, check_in + 1) > f)
                     OR (in_date IS NOT NULL AND in_date <= t AND coalesce(out_date, check_out) > f) END
  ) x);
END $function$;
