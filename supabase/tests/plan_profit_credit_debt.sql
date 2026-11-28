-- Migration 20261129110000: the plan's profit / margin equal «القيادة التنفيذية», and the debt alert counts the opening
-- balance still owed by credit customers. Rollback-only: ends with RAISE 'R:…'.
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND NOT p.is_demo ORDER BY p.created_at LIMIT 1);
  d0 date := date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date;
  d1 date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  o jsonb; r jsonb; e jsonb; x numeric; y numeric; ok text[] := '{}';
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  o := public.strategy_overview(d0, d1);
  PERFORM strat_private.plan_load();
  -- Q1 profit = profit_realized of the executive page
  x := strat_private.plan_actual('profit', NULL, NULL, d0, d1, d1);
  IF abs(x - (o->'profit'->>'profit_realized')::numeric) > 0.005 THEN
    RAISE EXCEPTION 'Q1 profit % vs %', x, o->'profit'->>'profit_realized'; END IF;
  ok := ok || 'Q1'::text;
  -- Q2 margin = profit_realized ÷ recognized revenue
  y := strat_private.plan_actual('margin', NULL, NULL, d0, d1, d1);
  IF (o->'finance'->>'revenue_recognized')::numeric > 0
     AND abs(y - round(100 * (o->'profit'->>'profit_realized')::numeric / (o->'finance'->>'revenue_recognized')::numeric, 2)) > 0.01 THEN
    RAISE EXCEPTION 'Q2 margin % vs %/%', y, o->'profit'->>'profit_realized', o->'finance'->>'revenue_recognized'; END IF;
  ok := ok || 'Q2'::text;
  -- Q3 debt alert: owed includes the opening part; credit over-limit uses it; no demo customer
  r := public.strategy_alerts(NULL);
  FOR e IN SELECT * FROM jsonb_array_elements(r->'debt') LOOP
    IF (e->>'opening_owed')::numeric > (e->>'owed')::numeric + 0.005 THEN RAISE EXCEPTION 'Q3 parts %', e; END IF;
    IF EXISTS (SELECT 1 FROM public.parties WHERE id = (e->>'customer_id')::uuid AND is_demo) THEN RAISE EXCEPTION 'Q3 demo %', e; END IF;
    IF NOT ((e->>'over_limit')::boolean OR (e->>'overdue')::numeric >= 1000) THEN RAISE EXCEPTION 'Q3 why %', e; END IF;
  END LOOP;
  ok := ok || 'Q3'::text;
  RAISE EXCEPTION 'R:% | profit % margin % | debt %', array_to_string(ok, ','), x, y,
    (SELECT jsonb_agg(jsonb_build_object('c', e2->>'customer', 'owed', e2->'owed', 'opening', e2->'opening_owed', 'why', e2->'reason'))
       FROM jsonb_array_elements(r->'debt') e2);
END $t$;
