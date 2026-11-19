-- «شركة» / «هيئة» / «فرد» (owner 2026-11-19). ROLLBACK-ONLY.
BEGIN;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
DO $$ DECLARE a jsonb; e text := ''; ind uuid; BEGIN
  a := public.booking_customer_add('authority', 'هيئة تجربة KK', '01001112223');
  e := e || E'\n' || CASE WHEN a->>'kind' = 'authority' THEN 'PASS' ELSE 'FAIL' END || ' 01 added as a هيئة';
  e := e || E'\n' || CASE WHEN jsonb_array_length(public.booking_customer_find('authority', 'هيئة تجربة KK')) = 1
                           AND jsonb_array_length(public.booking_customer_find('company', 'هيئة تجربة KK')) = 0
                     THEN 'PASS' ELSE 'FAIL' END || ' 02 found only under هيئة';
  a := public.customer_set_kind((a->>'id')::uuid, 'company');
  e := e || E'\n' || CASE WHEN a->>'kind' = 'company'
                           AND jsonb_array_length(public.booking_customer_find('company', 'هيئة تجربة KK')) = 1
                     THEN 'PASS' ELSE 'FAIL' END || ' 03 changed to شركة';
  SELECT id INTO ind FROM parties WHERE is_individual AND is_customer LIMIT 1;
  BEGIN PERFORM public.customer_set_kind(ind, 'authority'); e := e || E'\nFAIL 04 individual changed';
  EXCEPTION WHEN OTHERS THEN e := e || E'\nPASS 04 an individual stays فرد'; END;
  e := e || E'\n' || CASE WHEN (SELECT bool_and(x ? 'kind') FROM jsonb_array_elements(public.customer_directory()) x)
                     THEN 'PASS' ELSE 'FAIL' END || ' 05 the directory says the kind';
  RAISE EXCEPTION 'R:%', e;
END $$;
ROLLBACK;
