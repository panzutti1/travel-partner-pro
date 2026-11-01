-- Transport seats needn't be the booking's passengers: a service line may carry `seat_names`
-- (one name per seat). Then the seat count is the number of persons and the names go on the
-- booking; passengers whose name matches a seat stay linked in reservation_guests.
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  patched := replace(src,
    $q$      persons := cardinality(members);
      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m);$q$,
    $q$      persons := cardinality(members);
      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m);
      IF jsonb_typeof(ln->'seat_names') = 'array' AND jsonb_array_length(ln->'seat_names') > 0 THEN
        IF jsonb_array_length(ln->'seat_names') > 999 THEN
          RAISE EXCEPTION 'عدد الكراسي كبير جدًا' USING ERRCODE = '22023';
        END IF;
        names := ARRAY(SELECT left(btrim(x), 120) FROM jsonb_array_elements_text(ln->'seat_names') x);
        persons := cardinality(names);
      END IF;$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ub_create'; END IF;
  EXECUTE patched;
END $$;
