
-- In-House: additive columns only (no data removed). Actual check-out + a snapshot of rooms/guests at check-in.
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS checked_out_at timestamptz,
  ADD COLUMN IF NOT EXISTS checked_out_by uuid,
  ADD COLUMN IF NOT EXISTS occ_rooms integer,
  ADD COLUMN IF NOT EXISTS occ_guests integer;

-- Snapshot of what actually checked in (history stays right if the booking is edited later).
CREATE OR REPLACE FUNCTION ops_private.hb_occ_snapshot() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.kind = 'hotel' AND NEW.stage = 'checked_in' AND (TG_OP = 'INSERT' OR OLD.stage IS DISTINCT FROM 'checked_in') THEN
    NEW.occ_rooms := (SELECT coalesce(sum(qty), 0) FROM public.reservation_stay_rooms WHERE stay_id = NEW.stay_id);
    NEW.occ_guests := coalesce(
      nullif((SELECT r.adults + r.children FROM public.reservations r WHERE r.id = NEW.reservation_id), 0),
      nullif((SELECT count(*) FROM public.reservation_guests g WHERE g.stay_id = NEW.stay_id), 0),
      NEW.occ_rooms);
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS hb_occ_snapshot ON public.hotel_bookings;
CREATE TRIGGER hb_occ_snapshot BEFORE INSERT OR UPDATE ON public.hotel_bookings
  FOR EACH ROW EXECUTE FUNCTION ops_private.hb_occ_snapshot();

-- One row per hotel booking with its operational status (derived from the existing stage; nothing stored twice).
CREATE OR REPLACE FUNCTION ops_private.inhouse_base()
RETURNS TABLE(reservation_id uuid, ref text, group_id uuid, hotel_id uuid, hotel_name text, supplier_name text,
  customer_name text, lead_guest text, check_in date, check_out date, stage text, op_status text, supplier_status text,
  rooms integer, guests integer, room_types text, confirmation_no text, in_date date, out_date date,
  no_show_at timestamptz, no_show_note text, auto_no_show boolean, checked_in_at timestamptz, checked_out_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT r.id, r.ref, r.group_id, s.accommodation_id, h.name, sp.name, cu.name, r.lead_guest, s.check_in, s.check_out, b.stage,
    CASE WHEN b.stage = 'cancelled' OR s.status = 'cancelled' THEN 'cancelled'
         WHEN b.checked_out_at IS NOT NULL THEN 'checked_out'
         WHEN b.stage = 'checked_in' THEN 'in_house'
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
    (b.checked_in_at AT TIME ZONE 'Africa/Cairo')::date, (b.checked_out_at AT TIME ZONE 'Africa/Cairo')::date,
    b.no_show_at, b.no_show_note,
    (b.no_show_at IS NULL AND b.stage = 'confirmed' AND s.check_in < ops_private.hb_today()),
    b.checked_in_at, b.checked_out_at
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.parties sp ON sp.id = s.supplier_party_id
  LEFT JOIN public.parties cu ON cu.id = r.customer_party_id
  LEFT JOIN LATERAL (SELECT sum(x.qty) AS rooms, string_agg(x.room_type_code || ' ×' || x.qty, '، ' ORDER BY x.room_type_code) AS types
                       FROM public.reservation_stay_rooms x WHERE x.stay_id = s.id) rm ON true
  LEFT JOIN LATERAL (SELECT count(*) AS n FROM public.reservation_guests g WHERE g.stay_id = s.id) gc ON true
  WHERE b.kind = 'hotel'
$$;

-- Guests leave by themselves on the departure day (noon, Cairo); an early departure is recorded by hotel_booking_check_out.
CREATE OR REPLACE FUNCTION ops_private.inhouse_close() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n integer := 0; x record;
BEGIN
  FOR x IN
    UPDATE public.hotel_bookings b
       SET checked_out_at = ((s.check_out + time '12:00') AT TIME ZONE 'Africa/Cairo')
      FROM public.reservation_stays s
     WHERE s.id = b.stay_id AND b.kind = 'hotel' AND b.stage = 'checked_in' AND b.checked_out_at IS NULL
       AND s.check_out <= ops_private.hb_today()
    RETURNING b.reservation_id, b.stay_id
  LOOP
    PERFORM ops_private.res_event(x.reservation_id, 'checked_out', 'stay', x.stay_id, 'تلقائي يوم المغادرة', '{"auto":true}');
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_check_out(_reservation uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation AND kind = 'hotel' FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF b.stage <> 'checked_in' THEN RAISE EXCEPTION 'تسجيل المغادرة بعد التسكين فقط' USING ERRCODE = '23514'; END IF;
  IF b.checked_out_at IS NOT NULL THEN RAISE EXCEPTION 'تم تسجيل المغادرة قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET checked_out_at = now(), checked_out_by = auth.uid() WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'checked_out', 'stay', b.stay_id, coalesce(_note, ''), '{}');
END $$;

CREATE OR REPLACE FUNCTION ops_private.inhouse_daily(_from date, _to date, _hotel uuid)
RETURNS TABLE(day date, hotel_id uuid, hotel_name text, rooms bigint, guests bigint, exp_rooms bigint, exp_guests bigint,
  arrivals bigint, exp_arrivals bigint, departures bigint, pending_rooms bigint, pending_guests bigint, pending_count bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH t AS (SELECT ops_private.hb_today() td),
  b AS (SELECT * FROM ops_private.inhouse_base() WHERE op_status NOT IN ('cancelled', 'awaiting') AND (_hotel IS NULL OR hotel_id = _hotel)),
  d AS (SELECT g::date AS day FROM generate_series(_from, _to, interval '1 day') g)
  SELECT d.day, b.hotel_id, b.hotel_name,
    coalesce(sum(b.rooms) FILTER (WHERE b.op_status IN ('in_house', 'checked_out') AND d.day <= t.td AND b.in_date <= d.day
              AND d.day < coalesce(b.out_date, greatest(b.check_out, b.in_date))), 0),
    coalesce(sum(b.guests) FILTER (WHERE b.op_status IN ('in_house', 'checked_out') AND d.day <= t.td AND b.in_date <= d.day
              AND d.day < coalesce(b.out_date, greatest(b.check_out, b.in_date))), 0),
    coalesce(sum(b.rooms) FILTER (WHERE d.day >= t.td AND ((b.op_status = 'upcoming' AND b.check_in <= d.day AND d.day < b.check_out)
              OR (b.op_status = 'in_house' AND d.day > t.td AND d.day < b.check_out))), 0),
    coalesce(sum(b.guests) FILTER (WHERE d.day >= t.td AND ((b.op_status = 'upcoming' AND b.check_in <= d.day AND d.day < b.check_out)
              OR (b.op_status = 'in_house' AND d.day > t.td AND d.day < b.check_out))), 0),
    count(*) FILTER (WHERE b.op_status IN ('in_house', 'checked_out') AND b.in_date = d.day AND d.day <= t.td),
    count(*) FILTER (WHERE b.op_status = 'upcoming' AND b.check_in = d.day AND d.day >= t.td),
    count(*) FILTER (WHERE b.op_status IN ('in_house', 'checked_out') AND coalesce(b.out_date, b.check_out) = d.day),
    coalesce(sum(b.rooms) FILTER (WHERE b.op_status = 'pending_supplier' AND b.check_in <= d.day AND d.day < b.check_out), 0),
    coalesce(sum(b.guests) FILTER (WHERE b.op_status = 'pending_supplier' AND b.check_in <= d.day AND d.day < b.check_out), 0),
    count(*) FILTER (WHERE b.op_status = 'pending_supplier' AND b.check_in <= d.day AND d.day < b.check_out)
  FROM d CROSS JOIN t CROSS JOIN b
  GROUP BY d.day, b.hotel_id, b.hotel_name
$$;

CREATE OR REPLACE FUNCTION ops_private.inhouse_overview(_from date, _to date, _hotel uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name), '[]') INTO hotels
    FROM public.accommodations a WHERE EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.accommodation_id = a.id);
  RETURN jsonb_build_object('today', td, 'from', f, 'to', t, 'kpi', k, 'days', days, 'hotels', hotels);
END $$;

CREATE OR REPLACE FUNCTION ops_private.inhouse_bookings(_from date, _to date, _hotel uuid, _status text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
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
     WHERE op_status NOT IN ('cancelled', 'awaiting')
       AND (_hotel IS NULL OR hotel_id = _hotel)
       AND (_status IS NULL OR _status = '' OR op_status = _status)
       AND CASE WHEN op_status = 'no_show' THEN check_in BETWEEN f AND t
                ELSE (check_in <= t AND check_out > f) OR (in_date IS NOT NULL AND in_date <= t AND coalesce(out_date, check_out) > f) END
  ) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.inhouse_report(_from date, _to date, _hotel uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f date := coalesce(_from, ops_private.hb_today()); t date := coalesce(_to, coalesce(_from, ops_private.hb_today())); td date := ops_private.hb_today();
  actual_days integer;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  IF t < f OR t - f > 400 THEN RAISE EXCEPTION 'الفترة غير صحيحة' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.inhouse_close();
  actual_days := greatest(0, least(t, td) - f + 1);
  RETURN jsonb_build_object('from', f, 'to', t, 'days', t - f + 1, 'actual_days', actual_days, 'hotels', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('hotel_id', hotel_id, 'hotel', hotel_name,
        'room_nights', rn, 'guest_nights', gn, 'exp_room_nights', ern, 'exp_guest_nights', egn,
        'avg_rooms', CASE WHEN actual_days > 0 THEN round(rn::numeric / actual_days, 1) ELSE 0 END,
        'avg_guests', CASE WHEN actual_days > 0 THEN round(gn::numeric / actual_days, 1) ELSE 0 END,
        'arrivals', arr, 'departures', dep, 'pending', pend, 'no_show', ns) ORDER BY hotel_name), '[]')
    FROM (
      SELECT d.hotel_id, d.hotel_name, sum(d.rooms) rn, sum(d.guests) gn, sum(d.exp_rooms) ern, sum(d.exp_guests) egn,
             sum(d.arrivals) arr, sum(d.departures) dep, max(d.pending_count) pend,
             (SELECT count(*) FROM ops_private.inhouse_base() n WHERE n.hotel_id = d.hotel_id AND n.op_status = 'no_show' AND n.check_in BETWEEN f AND t) ns
        FROM ops_private.inhouse_daily(f, t, _hotel) d GROUP BY d.hotel_id, d.hotel_name) z));
END $$;

-- Public wrappers (invoker) over the SECURITY DEFINER functions, like the rest of the system.
CREATE OR REPLACE FUNCTION public.inhouse_overview(_from date DEFAULT NULL, _to date DEFAULT NULL, _hotel uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.inhouse_overview(_from, _to, _hotel) $$;
CREATE OR REPLACE FUNCTION public.inhouse_bookings(_from date DEFAULT NULL, _to date DEFAULT NULL, _hotel uuid DEFAULT NULL, _status text DEFAULT '') RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.inhouse_bookings(_from, _to, _hotel, _status) $$;
CREATE OR REPLACE FUNCTION public.inhouse_report(_from date DEFAULT NULL, _to date DEFAULT NULL, _hotel uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.inhouse_report(_from, _to, _hotel) $$;
CREATE OR REPLACE FUNCTION public.hotel_booking_check_out(_reservation uuid, _note text DEFAULT '') RETURNS void
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hb_check_out(_reservation, _note) $$;

REVOKE ALL ON FUNCTION ops_private.inhouse_base(), ops_private.inhouse_close(), ops_private.inhouse_daily(date,date,uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.inhouse_overview(date,date,uuid), public.inhouse_bookings(date,date,uuid,text), public.inhouse_report(date,date,uuid), public.hotel_booking_check_out(uuid,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.inhouse_overview(date,date,uuid), public.inhouse_bookings(date,date,uuid,text), public.inhouse_report(date,date,uuid), public.hotel_booking_check_out(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.inhouse_overview(date,date,uuid), ops_private.inhouse_bookings(date,date,uuid,text), ops_private.inhouse_report(date,date,uuid), ops_private.hb_check_out(uuid,text) TO authenticated;
