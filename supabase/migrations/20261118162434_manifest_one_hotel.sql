-- Owner 2026-11-18: the same hotel may be booked contracted and outside; the arrivals report groups both under the
-- hotel (an outside hotel bought direct carries details.hotel_id) instead of the hotel's supplier account.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.booking_manifest'::regproc); n text;
BEGIN
  n := replace(s, $x$      'provider_id', coalesce(s.accommodation_id, e.supplier_party_id),$x$,
                  $x$      'provider_id', coalesce(s.accommodation_id,
                              CASE WHEN e.service_kind = 'hotel' AND coalesce(e.details->>'hotel_id', '') ~ '^[0-9a-f-]{36}$'
                                   THEN (e.details->>'hotel_id')::uuid END,
                              e.supplier_party_id),$x$);
  IF n = s THEN RAISE EXCEPTION 'booking_manifest not patched'; END IF;
  EXECUTE n;
END $do$;
