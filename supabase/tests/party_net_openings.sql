-- Rollback-only: every currency with an open opening balance / addition shows in party_net (owner 2026-12-02).
BEGIN;
DO $t$
DECLARE gm uuid; x record; n int := 0;
BEGIN
  SELECT user_id INTO gm FROM access_assignments WHERE role_code = 'general_manager' LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  FOR x IN SELECT DISTINCT a.party_id, a.currency::text AS cur, a.side FROM public.party_adjustments a WHERE a.cancelled_at IS NULL LOOP
    IF fin_private.adj_open(x.party_id, x.side, x.cur) > 0.005 THEN
      n := n + 1;
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.party_net(x.party_id)->'currencies') c
                      WHERE c->>'currency' = x.cur
                        AND CASE x.side WHEN 'customer' THEN (c->>'cust_owes')::numeric ELSE (c->>'sup_owed')::numeric END
                            >= fin_private.adj_open(x.party_id, x.side, x.cur) - 0.005) THEN
        RAISE EXCEPTION 'party % currency % side %: open adjustment missing from party_net', x.party_id, x.cur, x.side;
      END IF;
    END IF;
  END LOOP;
  RAISE NOTICE 'party_net_openings: ok (% checked)', n;
END $t$;
ROLLBACK;
