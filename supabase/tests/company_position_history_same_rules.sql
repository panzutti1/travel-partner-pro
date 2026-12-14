-- Rollback-only: the past days of «المركز المالي» use the same rules as today's cards.
-- Run after the migration text 20261214231907_company_position_history_same_rules, as a general manager
-- (set request.jwt.claims to a GM's sub first). Ran on production 2026-12-15 inside BEGIN … ROLLBACK.
BEGIN;
DO $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; h jsonb; live jsonb; hn numeric; ln numeric;
BEGIN
  h := ops_private.cp_at(today);
  live := public.company_position(366)->'now';
  -- customers: exactly the live rule
  IF (h->'assets'->>'customers')::numeric <> (live->'assets'->>'customers')::numeric
     OR (h->'liabilities'->>'customers_prepaid')::numeric <> (live->'liabilities'->>'customers_prepaid')::numeric THEN
    RAISE EXCEPTION 'customers differ: % vs %', h, live;
  END IF;
  -- the net of the rebuilt day equals the cards (suppliers may differ on both sides by netted unallocated money)
  SELECT sum(v::numeric) INTO hn FROM jsonb_each_text(h->'assets') e(k, v);
  hn := hn - (SELECT sum(v::numeric) FROM jsonb_each_text(h->'liabilities') e(k, v));
  SELECT sum(v::numeric) INTO ln FROM jsonb_each_text(live->'assets') e(k, v);
  ln := ln - (SELECT sum(v::numeric) FROM jsonb_each_text(live->'liabilities') e(k, v));
  IF abs(hn - ln) > 0.01 THEN RAISE EXCEPTION 'net differs: % vs %', hn, ln; END IF;
  -- the series ends on the cards
  IF (SELECT (x->>'net')::numeric FROM jsonb_array_elements(public.company_position(366)->'series') x ORDER BY x->>'day' DESC LIMIT 1) <> round(ln, 2) THEN
    RAISE EXCEPTION 'last point is not the cards';
  END IF;
  RAISE NOTICE 'company_position_history_same_rules: ok';
END $$;
ROLLBACK;
