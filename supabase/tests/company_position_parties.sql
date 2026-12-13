-- ROLLBACK-ONLY test of company_position_parties / cp_sup_live (owner 2026-12-13): run it AFTER the migration text in the same call
-- (migration + this block); it always ends with RAISE EXCEPTION 'R:...' so nothing persists.
-- Checks: the rows add up to the boxes of the page, the supplier rows follow the supplier page's formula, non-GM is refused.
DO $t$
DECLARE r jsonb; p jsonb; n jsonb; out text := ''; a numeric; b numeric; denied boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  r := ops_private.company_position_parties();
  p := ops_private.company_position(30);
  n := p->'now';
  SELECT sum((x->>'debt')::numeric) INTO a FROM jsonb_array_elements(r->'customers') x;
  b := (n->'assets'->>'customers')::numeric + (n->'assets'->>'customers_opening')::numeric;
  out := out || 'cust_debt ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  SELECT sum((x->>'credit')::numeric) INTO a FROM jsonb_array_elements(r->'customers') x;
  b := (n->'liabilities'->>'customers_credit')::numeric;
  out := out || 'cust_credit ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  SELECT sum((x->>'owed')::numeric) INTO a FROM jsonb_array_elements(r->'suppliers') x;
  b := (n->'liabilities'->>'suppliers_owed')::numeric + (n->'liabilities'->>'suppliers_opening')::numeric;
  out := out || 'sup_owed ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  SELECT sum((x->>'held')::numeric) INTO a FROM jsonb_array_elements(r->'suppliers') x;
  b := (n->'assets'->>'suppliers_held')::numeric;
  out := out || 'sup_held ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  SELECT sum((x->>'insurance')::numeric) INTO a FROM jsonb_array_elements(r->'suppliers') x;
  b := (p->>'insurance')::numeric;
  out := out || 'sup_ins ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  SELECT sum(((x->>'advance')::numeric)) INTO a FROM jsonb_array_elements(r->'suppliers') x;
  out := out || 'sup_advance_total ' || coalesce(a,0) || E'\n';
  SELECT sum((x->>'net')::numeric) INTO a FROM jsonb_array_elements(r->'suppliers') x;
  b := (n->'assets'->>'suppliers_held')::numeric - (n->'liabilities'->>'suppliers_owed')::numeric - (n->'liabilities'->>'suppliers_opening')::numeric;
  out := out || 'sup_net ' || coalesce(a,0) || ' vs ' || b || CASE WHEN abs(coalesce(a,0)-b) < 0.01 THEN ' OK' ELSE ' DIFF' END || E'\n';
  out := out || 'today_point ' || (SELECT x::text FROM jsonb_array_elements(p->'series') x ORDER BY x->>'day' DESC LIMIT 1) || E'\n';
  out := out || 'stella ' || coalesce((SELECT x::text FROM jsonb_array_elements(r->'suppliers') x WHERE x->>'name' LIKE 'ستيلا سى%' LIMIT 1), 'NONE') || E'\n';
  out := out || 'bantu ' || coalesce((SELECT x::text FROM jsonb_array_elements(r->'suppliers') x WHERE x->>'name' LIKE 'بانتو%' LIMIT 1), 'NONE') || E'\n';
  out := out || 'rows customers=' || jsonb_array_length(r->'customers') || ' suppliers=' || jsonb_array_length(r->'suppliers') || E'\n';
  out := out || 'first_customer ' || (r->'customers'->0)::text || E'\n' || 'first_supplier ' || (r->'suppliers'->0)::text || E'\n';
  PERFORM set_config('request.jwt.claims', '{"sub":"ee115521-5bb9-473b-a97c-9de212895aa1","role":"authenticated"}', true);
  BEGIN PERFORM ops_private.company_position_parties(); EXCEPTION WHEN insufficient_privilege THEN denied := true; END;
  out := out || 'non_gm_denied ' || denied;
  RAISE EXCEPTION 'R:%', out;
END $t$;
