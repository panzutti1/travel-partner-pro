-- «أداء الموظفين» (migration 20261129150000): rollback-only. Run as a general manager (request.jwt.claims sub).
-- S1 Σ employees' sales / bookings = the company's (executive rule)
-- S2 Σ employees' booking profit + additions = the company's realized profit
-- S3 Σ confirmed collections = the company's; Σ owed = the company's receivables
-- S4 Σ new customers = the company's
-- S5 the side panel's month = the employee's row
-- S6 someone without strategy.staff is refused
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := date_trunc('month', today)::date; d1 date := (date_trunc('month', today) + interval '1 month - 1 day')::date;
  r jsonb; d jsonb; m jsonb; top jsonb; ok boolean;
  s numeric; b numeric; p numeric; c numeric; o numeric; n numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.strategy_staff(d0, d1);
  SELECT sum((x->>'sales')::numeric), sum((x->>'bookings')::numeric), sum((x->>'profit')::numeric),
         sum((x->>'collections')::numeric), sum((x->>'owed')::numeric), sum((x->>'new_customers')::numeric)
    INTO s, b, p, c, o, n FROM jsonb_array_elements(r->'staff') x;
  PERFORM strat_private.plan_load();
  IF abs(coalesce(s, 0) - strat_private.plan_actual('sales', NULL, NULL, d0, d1, today)) > 0.05 THEN RAISE EXCEPTION 'S1 sales %', s; END IF;
  IF coalesce(b, 0) <> strat_private.plan_actual('bookings', NULL, NULL, d0, d1, today) THEN RAISE EXCEPTION 'S1 bookings %', b; END IF;
  IF abs(coalesce(p, 0) + (r->>'additions')::numeric - strat_private.plan_actual('profit', NULL, NULL, d0, d1, today)) > 0.05 THEN
    RAISE EXCEPTION 'S2 profit % + %', p, r->>'additions'; END IF;
  IF abs(coalesce(c, 0) - strat_private.plan_actual('collections', NULL, NULL, d0, d1, today)) > 0.05 THEN RAISE EXCEPTION 'S3 coll %', c; END IF;
  IF abs(coalesce(o, 0) - strat_private.plan_actual('receivables', NULL, NULL, d0, d1, today)) > 1 THEN RAISE EXCEPTION 'S3 owed %', o; END IF;
  IF coalesce(n, 0) <> strat_private.plan_actual('new_customers', NULL, NULL, d0, d1, today) THEN RAISE EXCEPTION 'S4 new %', n; END IF;

  top := r->'staff'->0;
  IF top IS NOT NULL AND top->>'id' IS NOT NULL THEN
    d := public.strategy_staff_detail((top->>'id')::uuid, d0, d1);
    SELECT x INTO m FROM jsonb_array_elements(d->'months') x WHERE (x->>'month')::date = d0;
    IF abs((m->>'sales')::numeric - (top->>'sales')::numeric) > 0.05 OR abs((m->>'profit')::numeric - (top->>'profit')::numeric) > 0.05
       OR (m->>'bookings')::int <> (top->>'bookings')::int OR (m->>'new_customers')::int <> (top->>'new_customers')::int THEN
      RAISE EXCEPTION 'S5 month % vs row %', m, top;
    END IF;
  END IF;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.strategy_staff(d0, d1); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'S6 not refused'; END IF;

  RAISE EXCEPTION 'R:S1-S6 ok | sales % bookings % profit % (+add %) coll % owed % new % | staff % | panel %', s, b, p, r->>'additions', c, o, n,
    (SELECT jsonb_agg(jsonb_build_object('n', x->>'name', 'mgmt', x->'management', 's', x->'sales')) FROM jsonb_array_elements(r->'staff') x),
    jsonb_build_object('customers', jsonb_array_length(d->'customers'), 'open', jsonb_array_length(d->'open'), 'services', d->'services');
END $t$;
