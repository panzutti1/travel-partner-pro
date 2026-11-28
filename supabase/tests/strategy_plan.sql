-- Strategy plan (migration 20261129020000). Rollback-only: ends with RAISE 'R:…' so nothing stays.
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND NOT p.is_demo ORDER BY p.created_at LIMIT 1);
  d0 date := date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date;
  d1 date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  m0 text := to_char(d0, 'YYYY-MM'); m1 text := to_char(d0 + interval '1 month', 'YYYY-MM');
  r jsonb; pl uuid; v1 uuid; v2 uuid; c jsonb; pr jsonb; ok text[] := '{}'; sales numeric;
BEGIN
  -- P1 nobody else
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  BEGIN PERFORM public.strategy_plan_create('x', d0, d0); RAISE EXCEPTION 'P1 create';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.strategy_plans(); RAISE EXCEPTION 'P1 list';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ok := ok || 'P1'::text;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  -- P2 create + save a draft whose split doesn't add up → approval refused (S7)
  r := public.strategy_plan_create('خطة تجربة', d0, (d0 + interval '1 month')::date);
  pl := (r->>'plan_id')::uuid; v1 := (r->>'version_id')::uuid;
  c := jsonb_build_object('objectives', jsonb_build_array(
         jsonb_build_object('metric', 'sales', 'weight', 60, 'months', jsonb_build_object(m0, 1000000, m1, 1000000),
           'allocations', jsonb_build_array(jsonb_build_object('dim', 'employee', 'ref', gm, 'label', 'المدير',
                                              'months', jsonb_build_object(m0, 900000, m1, 1000000)))),
         jsonb_build_object('metric', 'profit', 'weight', 40, 'months', jsonb_build_object(m0, 100000, m1, 100000))));
  r := public.strategy_plan_save(v1, c, NULL);
  IF jsonb_array_length(r->'errors') = 0 THEN RAISE EXCEPTION 'P2 expected S7 error %', r; END IF;
  BEGIN PERFORM public.strategy_plan_approve(v1, NULL); RAISE EXCEPTION 'P2 approve';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ok := ok || 'P2'::text;

  -- P3 fixed split → approved; progress measured; sales actual = overview's commercial sales
  c := jsonb_set(c, '{objectives,0,allocations,0,months}', jsonb_build_object(m0, 1000000, m1, 1000000));
  r := public.strategy_plan_save(v1, c, NULL);
  IF jsonb_array_length(r->'errors') > 0 THEN RAISE EXCEPTION 'P3 errors %', r; END IF;
  PERFORM public.strategy_plan_approve(v1, NULL);
  pr := public.strategy_plan_progress(pl, d1);
  IF pr->>'status' IS NULL OR jsonb_array_length(pr->'objectives') <> 2 OR (pr->'objectives'->0->>'state') IS DISTINCT FROM 'measured'
     OR jsonb_array_length(pr->'objectives'->0->'allocations') <> 1
     OR (pr->'objectives'->0->'allocations'->0->>'state') IS DISTINCT FROM 'measured' THEN RAISE EXCEPTION 'P3 progress %', pr; END IF;
  sales := (public.strategy_overview(d0, d1)->>'commercial_sales')::numeric;
  IF abs((pr->'objectives'->0->>'actual')::numeric - sales) > 0.005 THEN
    RAISE EXCEPTION 'P3 sales % vs %', pr->'objectives'->0->>'actual', sales; END IF;
  IF abs((pr->'objectives'->0->>'target_cum')::numeric
         - round(1000000.0 * extract(day FROM d1) / extract(day FROM (d0 + interval '1 month' - interval '1 day')), 2)) > 0.01 THEN
    RAISE EXCEPTION 'P3 pro rata %', pr->'objectives'->0->>'target_cum'; END IF;
  ok := ok || 'P3'::text;

  -- P4 an approved version is frozen
  BEGIN UPDATE public.strat_plan_versions SET content = '{"objectives": []}' WHERE id = v1; RAISE EXCEPTION 'P4 frozen';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v1, c, NULL); RAISE EXCEPTION 'P4 save';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  ok := ok || 'P4'::text;

  -- P5 revision: new draft, reason required, the first version stays as the original
  v2 := (public.strategy_plan_revise(pl)->>'version_id')::uuid;
  c := jsonb_set(c, '{objectives,0,months}', jsonb_build_object(m0, 500000, m1, 500000));
  c := jsonb_set(c, '{objectives,0,allocations,0,months}', jsonb_build_object(m0, 500000, m1, 500000));
  PERFORM public.strategy_plan_save(v2, c, NULL);
  BEGIN PERFORM public.strategy_plan_approve(v2, ''); RAISE EXCEPTION 'P5 reason';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.strategy_plan_approve(v2, 'تعديل للتجربة');
  pr := public.strategy_plan_progress(pl, d1);
  IF (pr->>'version')::int <> 2 OR (pr->'objectives'->0->>'original_target_cum')::numeric
       <= (pr->'objectives'->0->>'target_cum')::numeric THEN RAISE EXCEPTION 'P5 versions %', pr->'objectives'->0; END IF;
  IF (SELECT status FROM public.strat_plan_versions WHERE id = v1) <> 'superseded' THEN RAISE EXCEPTION 'P5 superseded'; END IF;
  ok := ok || 'P5'::text;

  -- P6 the employee sees only his own allocation
  r := public.my_strategy_targets(d1);
  IF jsonb_array_length(r->'plans') <> 1 OR (r->'plans'->0->'objectives'->0->'allocations'->0->>'ref') <> gm::text
     OR jsonb_array_length(r->'plans'->0->'objectives') <> 1 THEN RAISE EXCEPTION 'P6 %', r; END IF;
  ok := ok || 'P6'::text;

  -- P7 alert «هدف متأخر» is active now
  r := public.strategy_alerts(NULL);
  IF NOT (r->>'delayed_target_active')::boolean
     OR EXISTS (SELECT 1 FROM jsonb_array_elements(r->'delayed_target') e WHERE e->>'pct' IS NULL OR e->>'actual' IS NULL)
     THEN RAISE EXCEPTION 'P7 %', r->'delayed_target'; END IF;
  ok := ok || 'P7'::text;

  -- P8 bad content refused on save
  v2 := (public.strategy_plan_revise(pl)->>'version_id')::uuid;
  BEGIN PERFORM public.strategy_plan_save(v2, '{"objectives":[{"metric":"x","weight":10,"months":{}}]}', NULL); RAISE EXCEPTION 'P8 metric';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v2, jsonb_build_object('objectives', jsonb_build_array(jsonb_build_object(
          'metric', 'margin', 'weight', 10, 'months', jsonb_build_object(m0, 150)))), NULL); RAISE EXCEPTION 'P8 ratio';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v2, jsonb_build_object('objectives', jsonb_build_array(jsonb_build_object(
          'metric', 'receivables', 'weight', 10, 'months', '{}'::jsonb,
          'allocations', jsonb_build_array(jsonb_build_object('dim', 'employee', 'ref', gm))))), NULL); RAISE EXCEPTION 'P8 dim';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v2, jsonb_build_object('objectives', jsonb_build_array(jsonb_build_object(
          'metric', 'sales', 'months', '{}'::jsonb))), NULL); RAISE EXCEPTION 'P8 weight';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v2, jsonb_build_object('objectives', jsonb_build_array(jsonb_build_object(
          'metric', 'sales', 'weight', 100, 'months', '{}'::jsonb,
          'allocations', jsonb_build_array(jsonb_build_object('ref', gm))))), NULL); RAISE EXCEPTION 'P8 no dim';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_plan_save(v2, jsonb_build_object('objectives', jsonb_build_array(jsonb_build_object(
          'metric', 'bookings', 'weight', 100, 'months', '{}'::jsonb,
          'allocations', jsonb_build_array(jsonb_build_object('dim', 'service', 'ref', 'hotel'))))), NULL); RAISE EXCEPTION 'P8 bookings by service';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  PERFORM public.strategy_plan_discard(v2);
  ok := ok || 'P8'::text;

  -- P9 T3 / J3 pieces: receivables lower is better, not-due excluded, every change audited
  IF (strat_private.plan_ach('stock', 100, 0)->>'pct')::numeric <> 100
     OR (strat_private.plan_ach('stock', 100, 200)->>'pct')::numeric <> 50
     OR strat_private.plan_ach('sum', 0, 5)->>'state' <> 'not_due'
     OR strat_private.plan_target('sum', jsonb_build_object(m1, 10), d0, (d0 + interval '1 month')::date, d1) IS NOT NULL THEN
    RAISE EXCEPTION 'P9 rules'; END IF;
  IF (SELECT count(DISTINCT action) FROM public.audit_log WHERE actor_id = gm AND action LIKE 'strategy_plan_%'
        AND created_at >= now()) < 5 THEN RAISE EXCEPTION 'P9 audit'; END IF;
  ok := ok || 'P9'::text;

  RAISE EXCEPTION 'R:% | %', array_to_string(ok, ','), jsonb_build_object('ach', pr->'achievement', 'cov', pr->'coverage',
    'status', pr->'status', 'o', pr->'objectives', 'alert', r);
END $t$;
