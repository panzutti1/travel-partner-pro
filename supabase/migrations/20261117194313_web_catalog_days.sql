-- web_catalog: days / nights are a program's length only for umrah / hajj (a day trip's program.days = weekdays it runs).
CREATE FUNCTION pg_temp.rep(_fn regprocedure, _old text, _new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(_fn);
BEGIN
  IF position(_old IN d) = 0 THEN RAISE EXCEPTION 'pattern not found in %', _fn; END IF;
  EXECUTE replace(d, _old, _new);
END $$;
SELECT pg_temp.rep('public.web_catalog()'::regprocedure,
  $o$'days', o.program->'days', 'nights', o.program->'nights',$o$,
  $n$'days', CASE WHEN o.kind IN ('umrah', 'hajj') THEN o.program->'days' END, 'nights', CASE WHEN o.kind IN ('umrah', 'hajj') THEN o.program->'nights' END,
        'weekdays', CASE WHEN o.kind = 'daytrip' THEN o.program->'days' END, 'start_time', o.program->>'start_time',$n$);
