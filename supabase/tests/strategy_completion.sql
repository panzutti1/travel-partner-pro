-- «اكتمال الحجوزات» (migration 20261129180000): rollback-only. Run as a general manager.
-- K1 the three counts = «القيادة التنفيذية» over the whole history (measure().completion from the first booking)
-- K2 Σ customer owed ≤ the company's receivables (which also hold fully cancelled bookings with an approved fee)
-- K3 someone without strategy.completion is refused
DO $t$
DECLARE gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                     WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date; d0 date := date_trunc('month', today)::date;
  r jsonb; c jsonb; n int; ops int; fin int; bth int; owed numeric; ok boolean;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.strategy_completion();
  SELECT count(*), count(*) FILTER (WHERE (x->>'ops_done')::boolean), count(*) FILTER (WHERE (x->>'fin_settled')::boolean),
         count(*) FILTER (WHERE (x->>'ops_done')::boolean AND (x->>'fin_settled')::boolean),
         sum((x->>'customer_owed')::numeric)
    INTO n, ops, fin, bth, owed FROM jsonb_array_elements(r->'bookings') x;
  c := strat_private.measure(coalesce((r->>'data_since')::date, d0), today, today, true, true)->'completion';
  IF n <> (c->>'bookings')::int OR ops <> (c->>'ops_done')::int OR fin <> (c->>'fin_settled')::int OR bth <> (c->>'completed')::int THEN
    RAISE EXCEPTION 'K1 % % % % vs %', n, ops, fin, bth, c;
  END IF;
  PERFORM strat_private.plan_load();
  IF coalesce(owed, 0) > strat_private.plan_actual('receivables', NULL, NULL, d0, today, today) + 1 THEN
    RAISE EXCEPTION 'K2 owed %', owed;
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.strategy_completion(); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K3 not refused'; END IF;
  RAISE EXCEPTION 'R:K1-K3 ok | % bookings, ops %, fin %, both %, owed %', n, ops, fin, bth, owed;
END $t$;
