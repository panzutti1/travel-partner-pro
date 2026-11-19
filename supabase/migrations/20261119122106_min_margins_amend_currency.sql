-- the line's currency lives on reservation_extras (already applied in the file above when replayed; kept for history)
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_amend_external'::regproc);
BEGIN
  IF position('r.currency' in s) > 0 THEN EXECUTE replace(s, 'r.currency', 'e.currency'); END IF;
END $do$;
