DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  d2 := replace(d, '''_guests'', rm->''guests''));', '''_guests'', rm->''guests'', ''sell_unit'', rm->''sell_unit''));');
  IF d2 = d THEN RAISE EXCEPTION 'ub_create patch did not match'; END IF;
  EXECUTE d2;
END $m$;