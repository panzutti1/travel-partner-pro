-- «سعر الشركة» keys (seat_price, ticket_price…) are what the supplier charges us: also off the customer's detail.
CREATE OR REPLACE FUNCTION ops_private.customer_safe_details(_d jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $f$
  SELECT coalesce(jsonb_object_agg(k, v), '{}'::jsonb)
    FROM jsonb_each(coalesce(_d, '{}'::jsonb)) AS e(k, v)
   WHERE k !~* '(cost|margin|floor|profit|supplier|channel|child_policy|agreed)'
     AND NOT (k ~* '_price$' AND k !~* 'sell')
$f$;
