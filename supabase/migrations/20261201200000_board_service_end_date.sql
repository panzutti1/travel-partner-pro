-- «شيت كل الحجوزات»: الخروج = الدخول and 0 nights on every hotel booked outside (owner 2026-12-01: «فيه غلطة في
-- تاريخ الـ checkin والـ checkout»). `ops_private.booking_board` took both dates of a SERVICE line from its one
-- `service_date`, so an outside hotel (all six live bookings today) showed check-out = check-in, nights 0, on the
-- sheet, the booking cards and every list built on the board. Now the end of a service line is its own last day when
-- it has one: an outside hotel's `details.check_out`, a round trip's `details.return_date` — only when it is a real
-- date on or after the start. The start, the sections and everything else are unchanged (a guarded text replace of
-- that one expression). No DROP, no DELETE.
CREATE OR REPLACE FUNCTION ops_private.svc_end_date(_start date, _details jsonb)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public'
AS $$
DECLARE k text; v date;
BEGIN
  IF _start IS NULL THEN RETURN NULL; END IF;
  FOREACH k IN ARRAY ARRAY['check_out', 'return_date'] LOOP
    BEGIN
      v := nullif(btrim(coalesce(_details->>k, '')), '')::date;
      IF v IS NOT NULL AND v >= _start THEN RETURN v; END IF;
    EXCEPTION WHEN others THEN NULL;  -- not a date: try the next key
    END;
  END LOOP;
  RETURN _start;
END $$;
REVOKE ALL ON FUNCTION ops_private.svc_end_date(date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.svc_end_date(date, jsonb) TO authenticated;

DO $mig$
DECLARE d text; old text := 'coalesce(s.check_out, e.service_date) AS ed';
        new text := 'coalesce(s.check_out, ops_private.svc_end_date(e.service_date, e.details)) AS ed';
BEGIN
  d := pg_get_functiondef('ops_private.booking_board(text,text)'::regprocedure);
  IF position(old IN d) = 0 THEN RAISE EXCEPTION 'booking_board changed: % not found', old; END IF;
  EXECUTE replace(d, old, new);
END $mig$;
