-- party_price_compare: the busiest supplier has items with positive units / averages; sales can't read costs.
-- Rollback-only: ends with 'R:ok'.
DO $$
DECLARE r jsonb; it jsonb; ok boolean := false;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SET LOCAL ROLE authenticated;
  r := public.party_price_compare((SELECT supplier_party_id FROM public.reservation_line_totals GROUP BY 1 ORDER BY count(*) DESC LIMIT 1));
  IF jsonb_array_length(r->'items') = 0 THEN RAISE EXCEPTION 'no items'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(r->'items') LOOP
    IF (it->'his'->>'avg')::numeric <= 0 OR (it->'his'->>'units')::numeric <= 0 THEN RAISE EXCEPTION 'bad avg %', it; END IF;
  END LOOP;
  RESET ROLE;
  PERFORM set_config('request.jwt.claims','{"sub":"7bb5e679-2845-409c-8c53-5360abe139dd","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','7bb5e679-2845-409c-8c53-5360abe139dd',true);
  SET LOCAL ROLE authenticated;
  BEGIN
    PERFORM public.party_price_compare((SELECT id FROM public.parties LIMIT 1));
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'sales could read costs'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
