-- rollback-only: party_net adds up, keeps unconfirmed transfers owed, and is refused without costs (raises R:ok)
DO $$
DECLARE n jsonb; c jsonb; pid uuid; denied boolean := false;
BEGIN
  SELECT id INTO pid FROM parties WHERE is_customer AND is_supplier
   ORDER BY (SELECT count(*) FROM reservations r WHERE r.customer_party_id = parties.id) DESC LIMIT 1;
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
  n := public.party_net(pid);
  FOR c IN SELECT * FROM jsonb_array_elements(n->'currencies') LOOP
    IF (c->>'net')::numeric <> (c->>'cust_owes')::numeric + (c->>'our_balance')::numeric
                                - (c->>'sup_owed')::numeric - (c->>'cust_credit')::numeric THEN
      RAISE EXCEPTION 'R:net %', c;
    END IF;
    IF (c->>'nettable')::numeric > least((c->>'cust_owes')::numeric - (c->>'cust_pending')::numeric, (c->>'sup_owed')::numeric) + 0.005
      THEN RAISE EXCEPTION 'R:nettable %', c; END IF;
  END LOOP;
  -- a sales employee (no supplier costs) is refused
  PERFORM set_config('request.jwt.claims', '{"sub":"7bb5e679-2845-409c-8c53-5360abe139dd","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', '7bb5e679-2845-409c-8c53-5360abe139dd', true);
  BEGIN PERFORM public.party_net(pid); EXCEPTION WHEN insufficient_privilege THEN denied := true; END;
  IF NOT denied THEN RAISE EXCEPTION 'R:sales should be refused'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
