-- Owner 2026-11-22: the voucher never shows who provides the service (driver / supplier) for transport, flights, umrah,
-- visas, day trips, or any outside booking. Only a registered hotel bought direct (channel = 'direct') keeps its own
-- name, because the supplier IS the hotel. `voucher_data` becomes a wrapper (original renamed `voucher_data_base`, no DROP).
ALTER FUNCTION ops_private.voucher_data(uuid) RENAME TO voucher_data_base;

CREATE OR REPLACE FUNCTION ops_private.voucher_data(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v jsonb; keep boolean;
BEGIN
  v := ops_private.voucher_data_base(_reservation);
  IF v IS NULL OR jsonb_typeof(v->'service') <> 'object' THEN RETURN v; END IF;
  SELECT e.service_kind = 'hotel' AND coalesce(e.details->>'channel', '') = 'direct' INTO keep
    FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.reservation_id = _reservation;
  IF NOT coalesce(keep, false) THEN
    v := jsonb_set(v, '{service,provider}', 'null'::jsonb);
  END IF;
  RETURN v;
END $$;
