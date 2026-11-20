-- The customer's statement detail drops every cost / profit key of a service's details (margin_floor holds
-- cost + profit, seat / ticket costs…), not only the named ones. Patches party_statement_detail in place.
CREATE OR REPLACE FUNCTION ops_private.customer_safe_details(_d jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$
  SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    FROM jsonb_each(coalesce(_d, '{}'::jsonb)) AS e(k, v)
   WHERE k !~* '(cost|margin|floor|profit|supplier|channel|child_policy|agreed)'
$f$;
REVOKE ALL ON FUNCTION ops_private.customer_safe_details(jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_safe_details(jsonb) TO authenticated;

DO $$
DECLARE d text := pg_get_functiondef('ops_private.party_statement_detail'::regproc);
        old text := $o$(coalesce(e.details, '{}') - 'channel' - 'supplier_id' - 'supplier_name' - 'cost' - 'cost_total' - 'addons_cost' - 'children_cost' - 'child_policy')$o$;
BEGIN
  IF strpos(d, old) = 0 THEN RAISE EXCEPTION 'party_statement_detail: expression not found'; END IF;
  EXECUTE replace(d, old, 'ops_private.customer_safe_details(e.details)');
END $$;
