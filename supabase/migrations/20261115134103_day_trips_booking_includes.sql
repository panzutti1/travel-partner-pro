-- A booked day trip keeps what the trip includes / excludes and its end time in the booking details
-- (the tour voucher shows them; no prices).
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  patched := replace(src,
    $q$                                             'start_time', coalesce(off.program->>'start_time', ''),$q$,
    $q$                                             'start_time', coalesce(off.program->>'start_time', ''),
                                             'end_time', coalesce(off.program->>'end_time', ''),
                                             'includes', coalesce((SELECT string_agg(x, '، ') FROM jsonb_array_elements_text(off.program->'includes') x), ''),
                                             'excludes', coalesce((SELECT string_agg(x, '، ') FROM jsonb_array_elements_text(off.program->'excludes') x), ''),$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ub_create'; END IF;
  EXECUTE patched;
END $$;
