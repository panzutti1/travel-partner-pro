-- How much a customer / supplier did with us in units (owner 2026-11-20: «koll al 2rkam … 2wal ma afta7»):
-- rooms, room-nights and people / seats of services, live (not cancelled) bookings only. Read-only.
CREATE OR REPLACE FUNCTION ops_private.party_volume(_party uuid, _side text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE s_rooms numeric; s_rn numeric; e_rooms numeric; e_rn numeric; e_persons numeric; t_seats numeric;
BEGIN
  IF _side = 'customer' THEN
    IF NOT (public.access_can('customers.view') OR public.access_can('hotel_bookings.manage')
            OR public.access_can('receipts.create') OR public.access_can('finance.view')) THEN
      RAISE EXCEPTION 'مش مسموحلك' USING ERRCODE = '42501';
    END IF;
  ELSIF _side = 'supplier' THEN
    IF NOT (public.access_can('suppliers.view') OR public.access_can('hotel_bookings.manage')
            OR public.access_can('finance.view') OR public.access_can('hotels.manage')) THEN
      RAISE EXCEPTION 'مش مسموحلك' USING ERRCODE = '42501';
    END IF;
  ELSE
    RAISE EXCEPTION 'side' USING ERRCODE = '22023';
  END IF;

  SELECT coalesce(sum(rr.qty), 0), coalesce(sum(rr.qty * greatest(s.nights, 0)), 0) INTO s_rooms, s_rn
    FROM public.reservation_stays s
    JOIN public.reservations r ON r.id = s.reservation_id
    JOIN public.reservation_stay_rooms rr ON rr.stay_id = s.id
   WHERE s.status <> 'cancelled' AND r.status NOT IN ('cancelled', 'draft')
     AND CASE WHEN _side = 'customer' THEN r.customer_party_id = _party ELSE s.supplier_party_id = _party END;

  SELECT coalesce(sum(CASE WHEN e.service_kind = 'hotel' THEN q.qty END), 0),
         coalesce(sum(CASE WHEN e.service_kind = 'hotel' THEN q.qty * q.nights END), 0),
         coalesce(sum(CASE WHEN e.service_kind <> 'hotel' THEN coalesce(e.persons, 0) END), 0)
    INTO e_rooms, e_rn, e_persons
    FROM public.reservation_extras e
    JOIN public.reservations r ON r.id = e.reservation_id
    CROSS JOIN LATERAL (
      SELECT coalesce((SELECT sum(coalesce(nullif(l->>'qty', '')::numeric, 1))
                         FROM jsonb_array_elements(CASE WHEN jsonb_typeof(e.details->'room_lines') = 'array'
                                                        THEN e.details->'room_lines' ELSE '[]'::jsonb END) l), 0) AS qty,
             greatest(coalesce(nullif(e.details->>'nights', '')::numeric, 0), 0) AS nights
    ) q
   WHERE e.status <> 'cancelled' AND r.status NOT IN ('cancelled', 'draft')
     AND CASE WHEN _side = 'customer' THEN r.customer_party_id = _party ELSE e.supplier_party_id = _party END;

  SELECT coalesce(sum(t.seats), 0) INTO t_seats
    FROM public.reservation_transfers t
    JOIN public.reservations r ON r.id = t.reservation_id
   WHERE t.status <> 'cancelled' AND r.status NOT IN ('cancelled', 'draft')
     AND CASE WHEN _side = 'customer' THEN r.customer_party_id = _party ELSE t.supplier_party_id = _party END;

  RETURN jsonb_build_object('rooms', s_rooms + e_rooms, 'room_nights', s_rn + e_rn,
                            'persons', e_persons + t_seats);
END $function$;

CREATE OR REPLACE FUNCTION public.party_volume(_party uuid, _side text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.party_volume(_party, _side) $function$;
REVOKE ALL ON FUNCTION ops_private.party_volume(uuid, text) FROM public, anon;
REVOKE ALL ON FUNCTION public.party_volume(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_volume(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.party_volume(uuid, text) TO authenticated;
