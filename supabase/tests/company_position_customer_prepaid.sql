-- Rollback-only. Run AFTER the text of 20261214002500_company_position_customer_prepaid.sql in the same call.
-- Before the migration: CREATE TEMP TABLE cp_before AS SELECT ops_private.company_position(30) j; (GM claims set first)
DO $t$
DECLARE b jsonb; a jsonb; p jsonb; rows_debt numeric; rows_credit numeric; rows_pre numeric; r text; denied boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  SELECT j INTO b FROM cp_before;
  a := ops_private.company_position(30);
  p := ops_private.company_position_parties();
  SELECT sum((x->>'debt')::numeric), sum((x->>'credit')::numeric), sum((x->>'prepaid')::numeric)
    INTO rows_debt, rows_credit, rows_pre FROM jsonb_array_elements(p->'customers') x;
  r := format(E'BEFORE now: %s\nAFTER now: %s\nrows debt=%s credit=%s prepaid=%s\nbox customers+opening=%s | box credit+prepaid=%s | box prepaid=%s\n',
    b->'now', a->'now', rows_debt, rows_credit, rows_pre,
    (a->'now'->'assets'->>'customers')::numeric + (a->'now'->'assets'->>'customers_opening')::numeric,
    (a->'now'->'liabilities'->>'customers_credit')::numeric + (a->'now'->'liabilities'->>'customers_prepaid')::numeric,
    a->'now'->'liabilities'->>'customers_prepaid');
  r := r || format(E'today series point: %s\ntop prepaid rows: %s\n', (SELECT x FROM jsonb_array_elements(a->'series') x ORDER BY x->>'day' DESC LIMIT 1),
    (SELECT jsonb_agg(jsonb_build_object('n', x->>'name', 'debt', x->>'debt', 'prepaid', x->>'prepaid', 'credit', x->>'credit'))
       FROM (SELECT x FROM jsonb_array_elements(p->'customers') x ORDER BY (x->>'prepaid')::numeric DESC LIMIT 8) q));
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM ops_private.company_position_parties(); EXCEPTION WHEN insufficient_privilege THEN denied := true; END;
  RAISE EXCEPTION 'R:%non-GM denied=%', r, denied;
END $t$;
