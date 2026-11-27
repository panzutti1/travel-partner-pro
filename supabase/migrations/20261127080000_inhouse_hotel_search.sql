-- «الإقامة الحالية»: the hotel picker becomes a search over EVERY active hotel, booked or not (owner
-- 2026-11-27: «search bar باسم الفندق … أي كان اسم الفندق حتى لو مش عليه حجز»), plus any hotel that has
-- bookings; each with its city for the search. Same function otherwise. Read-only.
CREATE OR REPLACE FUNCTION ops_private.inhouse_overview(_from date, _to date, _hotel uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE td date := ops_private.hb_today(); f date := coalesce(_from, ops_private.hb_today()); t date := coalesce(_to, coalesce(_from, ops_private.hb_today()));
  k jsonb; days jsonb; hotels jsonb;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  IF t < f THEN RAISE EXCEPTION 'تاريخ النهاية قبل البداية' USING ERRCODE = '22023'; END IF;
  IF t - f > 400 THEN RAISE EXCEPTION 'الفترة أطول من 400 يوم' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.inhouse_close();
  SELECT jsonb_build_object(
    'rooms_now', coalesce(sum(rooms) FILTER (WHERE op_status = 'in_house' AND in_date <= td AND check_out > td), 0),
    'guests_now', coalesce(sum(guests) FILTER (WHERE op_status = 'in_house' AND in_date <= td AND check_out > td), 0),
    'hotels_now', count(DISTINCT hotel_id) FILTER (WHERE op_status = 'in_house' AND in_date <= td AND check_out > td),
    'arrivals_expected', count(*) FILTER (WHERE op_status = 'upcoming' AND check_in BETWEEN greatest(f, td) AND t),
    'arrivals_expected_rooms', coalesce(sum(rooms) FILTER (WHERE op_status = 'upcoming' AND check_in BETWEEN greatest(f, td) AND t), 0),
    'arrivals_expected_guests', coalesce(sum(guests) FILTER (WHERE op_status = 'upcoming' AND check_in BETWEEN greatest(f, td) AND t), 0),
    'pending', count(*) FILTER (WHERE op_status = 'pending_supplier' AND check_in <= t AND check_out > f),
    'pending_rooms', coalesce(sum(rooms) FILTER (WHERE op_status = 'pending_supplier' AND check_in <= t AND check_out > f), 0),
    'pending_guests', coalesce(sum(guests) FILTER (WHERE op_status = 'pending_supplier' AND check_in <= t AND check_out > f), 0),
    'no_show', count(*) FILTER (WHERE op_status = 'no_show' AND check_in BETWEEN f AND t),
    'departures_today', count(*) FILTER (WHERE op_status = 'in_house' AND check_out = td)
  ) INTO k FROM ops_private.inhouse_base() WHERE _hotel IS NULL OR hotel_id = _hotel;
  SELECT coalesce(jsonb_agg(jsonb_build_object('day', day, 'rooms', rooms, 'guests', guests, 'exp_rooms', exp_rooms, 'exp_guests', exp_guests,
      'arrivals', arrivals, 'exp_arrivals', exp_arrivals, 'departures', departures, 'pending', pending_count,
      'pending_rooms', pending_rooms, 'pending_guests', pending_guests) ORDER BY day), '[]') INTO days
    FROM (SELECT day, sum(rooms) rooms, sum(guests) guests, sum(exp_rooms) exp_rooms, sum(exp_guests) exp_guests, sum(arrivals) arrivals,
                 sum(exp_arrivals) exp_arrivals, sum(departures) departures, sum(pending_rooms) pending_rooms,
                 sum(pending_guests) pending_guests, sum(pending_count) pending_count
            FROM ops_private.inhouse_daily(f, t, _hotel) GROUP BY day) x;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'city', coalesce(dd.name, '')) ORDER BY a.name), '[]') INTO hotels
    FROM public.accommodations a
    LEFT JOIN public.destinations dd ON dd.id = a.destination_id
   WHERE a.status = 'active'
      OR EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.accommodation_id = a.id)
      OR EXISTS (SELECT 1 FROM public.reservation_extras e WHERE e.service_kind = 'hotel' AND e.details->>'hotel_id' = a.id::text);
  RETURN jsonb_build_object('today', td, 'from', f, 'to', t, 'kpi', k, 'days', days, 'hotels', hotels);
END $function$;
