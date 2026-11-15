-- With no traveller list, a service line still counts one person (names come later or from its seats)
DO $do$
DECLARE d text := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
        old text := $o$      det := CASE WHEN jsonb_typeof(ln->'details') = 'object' THEN ln->'details' ELSE '{}' END;$o$;
        new text := $n$      IF persons = 0 THEN persons := 1; END IF;  -- no traveller list (optional since 2026-11-15)
      det := CASE WHEN jsonb_typeof(ln->'details') = 'object' THEN ln->'details' ELSE '{}' END;$n$;
BEGIN
  IF strpos(d, old) = 0 OR strpos(d, old) <> length(d) - strpos(reverse(d), reverse(old)) - length(old) + 2 THEN
    RAISE EXCEPTION 'ub_create: service details line not found once';
  END IF;
  EXECUTE replace(d, old, new);
END $do$;
