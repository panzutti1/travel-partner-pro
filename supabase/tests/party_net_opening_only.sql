-- Rollback-only: a party that is customer AND supplier whose account is only an opening balance still gets its
-- currency in party_net (net bar + «كشف حساب موحّد»), and the net equals the customer's running statement.
BEGIN;
DO $t$
DECLARE gm uuid; p uuid; c jsonb; ledger numeric;
BEGIN
  SELECT user_id INTO gm FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT o.party_id INTO p FROM public.party_openings o JOIN public.parties x ON x.id = o.party_id
   WHERE x.is_customer AND x.is_supplier AND o.side = 'customer' AND o.kind = 'due' AND o.cancelled_at IS NULL
     AND NOT EXISTS (SELECT 1 FROM public.reservations r WHERE r.customer_party_id = o.party_id)
     AND NOT EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.supplier_party_id = o.party_id)
     AND NOT EXISTS (SELECT 1 FROM public.reservation_extras e WHERE e.supplier_party_id = o.party_id)
     AND o.currency = 'EGP' LIMIT 1;
  IF p IS NULL THEN RAISE NOTICE 'no opening-only party: skipped'; RETURN; END IF;
  c := (SELECT e FROM jsonb_array_elements(public.party_net(p)->'currencies') e WHERE e->>'currency' = 'EGP');
  IF c IS NULL THEN RAISE EXCEPTION 'opening-only party has no currency in party_net'; END IF;
  SELECT x.balance INTO ledger FROM public.fin_party_statement(p, 'customer', 'EGP') x ORDER BY x.entry_date DESC, x.balance LIMIT 1;
  IF round((c->>'net')::numeric, 2) <> round(coalesce(ledger, 0), 2) THEN
    RAISE EXCEPTION 'net % <> customer statement %', c->>'net', ledger;
  END IF;
  RAISE NOTICE 'party_net_opening_only: ok';
END $t$;
ROLLBACK;
