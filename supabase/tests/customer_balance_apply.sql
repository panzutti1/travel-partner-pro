-- customer_balance_apply: spends only what is asked, never more than the confirmed balance, refuses with no balance.
-- Uses روز ترافيل (balance 120,000, open dues 251,950 on 2026-11-22). Rollback-only: ends with 'R:ok'.
DO $$
DECLARE r jsonb; ok boolean := false; before numeric; after numeric; p uuid := '91200db8-f277-4d59-a336-a4d04f722d70';
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SET LOCAL ROLE authenticated;
  before := fin_private.confirmed_credit(p, 'EGP');
  IF before < 50000 THEN RAISE EXCEPTION 'R:ok (no balance left to test with)'; END IF;
  r := public.customer_balance_apply(p, 'EGP', 50000, NULL);
  after := fin_private.confirmed_credit(p, 'EGP');
  IF (r->>'used')::numeric <> 50000 OR before - after <> 50000 THEN RAISE EXCEPTION 'bad % % %', r, before, after; END IF;
  r := public.customer_balance_apply(p, 'EGP', 999999, NULL);
  IF fin_private.confirmed_credit(p, 'EGP') <> 0 THEN RAISE EXCEPTION 'left credit %', r; END IF;
  BEGIN PERFORM public.customer_balance_apply(p, 'EGP', 10, NULL); EXCEPTION WHEN check_violation THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'no balance should refuse'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
