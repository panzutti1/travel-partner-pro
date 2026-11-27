-- «لم يسكن» / «الإقامة الحالية» read the room-by-room check-in (fix 2026-11-27).
-- A confirmed booking whose rooms were checked in one by one (hotel_room_arrivals status 'in') but that
-- still waits for its final «تأكيد التسكين» was listed as «لم يسكن» once its arrival day passed
-- (R26-00766-3: 34 rooms in) and was missing from «الإقامة الحالية». Now any room in = in house
-- (rooms = the rooms that went in; checked out from its check-out day), and only a booking with no room
-- in can be «لم يسكن». Read-only view: no money, no stage, no table changes.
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
    (CASE WHEN b.stage = 'checked_in' AND b.occ_rooms IS NOT NULL THEN b.occ_rooms
          WHEN b.stage <> 'checked_in' AND ma.n_in > 0 THEN ma.n_in
          ELSE coalesce(rm.rooms, 0) END)::int,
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
