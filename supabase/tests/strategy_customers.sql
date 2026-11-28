-- «تحليل العملاء» (migration 20261129130000): rollback-only. Run as a general manager (request.jwt.claims sub).
-- C1 Σ customers' sales = the company's sales (plan_actual, the executive rule)
-- C2 Σ customers' profit + supplier-side additions = the company's realized profit
-- C3 Σ customers' confirmed collections = the company's
-- C4 Σ booking-level owed = the company's receivables
-- C5 the side panel's month = the customer's own figures
-- C6 previous window: month to date, closed month, quarter to date, custom days
-- C7 someone without strategy.customers is refused
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := date_trunc('month', today)::date; d1 date := (date_trunc('month', today) + interval '1 month - 1 day')::date;
  r jsonb; d jsonb; m jsonb; top jsonb; w record; ok boolean;
  s numeric; p numeric; c numeric; o numeric; cs numeric; cp numeric; cc numeric; co numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.strategy_customers(d0, d1);

  PERFORM strat_private.plan_load();
  cs := strat_private.plan_actual('sales', NULL, NULL, d0, d1, today);
  cp := strat_private.plan_actual('profit', NULL, NULL, d0, d1, today);
  cc := strat_private.plan_actual('collections', NULL, NULL, d0, d1, today);
  co := strat_private.plan_actual('receivables', NULL, NULL, d0, d1, today);
  SELECT sum((x->>'sales')::numeric), sum((x->>'profit')::numeric), sum((x->>'collections')::numeric),
         sum((x->>'owed_bookings')::numeric)
    INTO s, p, c, o FROM jsonb_array_elements(r->'customers') x;
  IF abs(coalesce(s, 0) - cs) > 0.05 THEN RAISE EXCEPTION 'C1 sales % vs %', s, cs; END IF;
  IF abs(coalesce(p, 0) + (r->>'supplier_additions')::numeric - cp) > 0.05 THEN RAISE EXCEPTION 'C2 profit % + % vs %', p, r->>'supplier_additions', cp; END IF;
  IF abs(coalesce(c, 0) - cc) > 0.05 THEN RAISE EXCEPTION 'C3 collections % vs %', c, cc; END IF;
  IF abs(coalesce(o, 0) - co) > 1 THEN RAISE EXCEPTION 'C4 owed % vs %', o, co; END IF;

  top := r->'customers'->0;
  IF top IS NOT NULL THEN
    d := public.strategy_customer_detail((top->>'id')::uuid, d0, d1);
    SELECT x INTO m FROM jsonb_array_elements(d->'months') x WHERE (x->>'month')::date = d0;
    IF abs((m->>'sales')::numeric - (top->>'sales')::numeric) > 0.05
       OR abs((m->>'profit')::numeric - (top->>'profit')::numeric) > 0.05 THEN
      RAISE EXCEPTION 'C5 month % vs customer %', m, top;
    END IF;
  END IF;

  SELECT * INTO w FROM strat_private.prev_window('2026-11-01', '2026-11-30', '2026-11-29');
  IF (w.p0, w.p1) IS DISTINCT FROM ('2026-10-01'::date, '2026-10-29'::date) THEN RAISE EXCEPTION 'C6 month to date %', w; END IF;
  SELECT * INTO w FROM strat_private.prev_window('2026-10-01', '2026-10-31', '2026-11-29');
  IF (w.p0, w.p1) IS DISTINCT FROM ('2026-09-01'::date, '2026-09-30'::date) THEN RAISE EXCEPTION 'C6 closed month %', w; END IF;
  SELECT * INTO w FROM strat_private.prev_window('2026-10-01', '2026-12-31', '2026-11-29');
  IF (w.p0, w.p1) IS DISTINCT FROM ('2026-07-01'::date, '2026-08-29'::date) THEN RAISE EXCEPTION 'C6 quarter %', w; END IF;
  SELECT * INTO w FROM strat_private.prev_window('2026-11-10', '2026-11-19', '2026-11-29');
  IF (w.p0, w.p1) IS DISTINCT FROM ('2026-10-31'::date, '2026-11-09'::date) THEN RAISE EXCEPTION 'C6 custom %', w; END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.strategy_customers(d0, d1); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'C7 not refused'; END IF;

  RAISE EXCEPTION 'R:C1-C7 ok | sales % profit % (+supplier %) coll % owed % | top %', s, p, r->>'supplier_additions', c, o, top->>'name';
END $t$;
