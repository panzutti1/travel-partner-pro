-- «التنبيهات والقرارات» (migration 20261129200000): rollback-only. Run as a general manager.
-- K1 «حجز خلص ومش مقفول» = the completion board's executed-not-settled bookings past the threshold (threshold 0 here)
-- K2 «مورد ليه فلوس كتير» Σ = Σ payable on the completion board for finished bookings (threshold 0, all EGP-converted)
-- K3 a decision on an alert: shown with the alert, the employee sees it (no amounts), closed with its outcome once only
-- K4 refusals: a past review date, an unknown threshold, someone without strategy.alerts (board, decision, close)
-- K5 nothing outside the GM's thresholds / decisions changes: the eight kinds are present, keys are filled
DO $t$
DECLARE gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                     WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  emp uuid := (SELECT p.id FROM public.profiles p WHERE p.is_active AND NOT coalesce(p.is_demo, false)
                 AND NOT EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id AND a.role_code = 'general_manager')
               LIMIT 1);
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  b jsonb; c jsonb; d jsonb; m jsonb; n int; n2 int; s numeric; s2 numeric; ok boolean; k text; did uuid;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM public.strategy_alert_settings_save('unclosed_booking', '{"after_days": 0}'::jsonb, true);
  PERFORM public.strategy_alert_settings_save('supplier_owed', '{"after_days": 0, "min_amount": 0}'::jsonb, true);
  b := public.strategy_alert_board(NULL);
  c := public.strategy_completion()->'bookings';

  SELECT count(*) INTO n FROM jsonb_array_elements(c) x
   WHERE (x->>'ops_done')::boolean AND NOT (x->>'fin_settled')::boolean AND (x->>'last_day')::date <= today;
  IF n <> jsonb_array_length(b->'unclosed_booking') THEN RAISE EXCEPTION 'K1 % vs %', n, jsonb_array_length(b->'unclosed_booking'); END IF;

  SELECT coalesce(sum((y->>'payable')::numeric * strat_private.fx_on(y->>'currency', today)), 0) INTO s
    FROM jsonb_array_elements(c) x, jsonb_array_elements(x->'suppliers') y
   WHERE (x->>'last_day')::date <= today AND (y->>'payable')::numeric > 0.005;
  SELECT coalesce(sum((x->>'owed')::numeric), 0) INTO s2 FROM jsonb_array_elements(b->'supplier_owed') x;
  IF abs(s - s2) > 1 THEN RAISE EXCEPTION 'K2 % vs %', s, s2; END IF;

  FOREACH k IN ARRAY ARRAY['stopped_customer', 'debt', 'delayed_target', 'falling_margin',
                           'unclosed_booking', 'falling_sales', 'supplier_owed', 'cost_loss'] LOOP
    IF jsonb_typeof(b->k) <> 'array' THEN RAISE EXCEPTION 'K5 % missing', k; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(b->k) x WHERE coalesce(x->>'key', '') = '') THEN
      RAISE EXCEPTION 'K5 % without key', k;
    END IF;
  END LOOP;

  -- K3 on the first supplier alert (threshold at 0, so there is one): one open decision per item, shown with the alert,
  --    «unknown» (null) once that alert is switched off, the employee sees a neutral topic only, closed once, audited
  d := public.strategy_decision_save('supplier_owed', b->'supplier_owed'->0->>'key', b->'supplier_owed'->0->>'supplier',
         b->'supplier_owed'->0, 'نحول له الأسبوع ده', emp, today + 3);
  did := (d->>'id')::uuid;
  ok := false;
  BEGIN PERFORM public.strategy_decision_save('supplier_owed', b->'supplier_owed'->0->>'key', 'x', NULL, 'قرار تاني', NULL, today);
  EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K3 two open decisions'; END IF;
  b := public.strategy_alert_board(NULL);
  SELECT x INTO m FROM jsonb_array_elements(b->'decisions') x WHERE x->>'id' = did::text;
  IF m IS NULL OR m->>'status' <> 'open' OR (m->>'late')::boolean OR NOT (m->>'alert_active')::boolean THEN
    RAISE EXCEPTION 'K3 board %', m;
  END IF;
  PERFORM public.strategy_alert_settings_save('supplier_owed', '{}'::jsonb, false);
  b := public.strategy_alert_board(NULL);
  SELECT x INTO m FROM jsonb_array_elements(b->'decisions') x WHERE x->>'id' = did::text;
  IF m->'alert_active' <> 'null'::jsonb THEN RAISE EXCEPTION 'K3 switched off %', m->'alert_active'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  m := public.my_strategy_decisions();
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(m) x WHERE x->>'id' = did::text AND x->>'topic' = 'supplier') THEN
    RAISE EXCEPTION 'K3 employee %', m;
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(m) x WHERE x ? 'snapshot' OR x ? 'outcome' OR x ? 'kind') THEN
    RAISE EXCEPTION 'K3 employee sees too much';
  END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  d := public.strategy_decision_close(did, 'اتحول له المبلغ', false);
  IF d->>'status' <> 'closed' THEN RAISE EXCEPTION 'K3 close %', d; END IF;
  ok := false;
  BEGIN PERFORM public.strategy_decision_close(did, 'تاني', false); EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K3 closed twice'; END IF;
  SELECT count(*) INTO n2 FROM public.audit_log WHERE entity = 'strat_decisions' AND entity_id = did;
  IF n2 <> 2 THEN RAISE EXCEPTION 'K3 audit %', n2; END IF;

  -- K4
  ok := false;
  BEGIN PERFORM public.strategy_decision_save('oops', 'k', 'x', NULL, 'قرار', NULL, today); EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K4 unknown kind'; END IF;
  ok := false;
  BEGIN PERFORM public.strategy_decision_save('general', '', 'x', NULL, 'قرار قديم', NULL, today - 1);
  EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K4 past date'; END IF;
  ok := false;
  BEGIN PERFORM public.strategy_alert_settings_save('cost_loss', '{"oops": 1}'::jsonb, true);
  EXCEPTION WHEN invalid_parameter_value THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K4 unknown key'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  ok := false;
  BEGIN PERFORM public.strategy_alert_board(NULL); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K4 board not refused'; END IF;
  ok := false;
  BEGIN PERFORM public.strategy_decision_save('general', '', 'x', NULL, 'قرار', NULL, today); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'K4 save not refused'; END IF;
  IF jsonb_array_length(public.my_strategy_decisions()) <> 0 THEN RAISE EXCEPTION 'K4 stranger sees decisions'; END IF;

  RAISE EXCEPTION 'R:K1-K5 ok | unclosed %, supplier_owed (%), cost_loss %, falling_sales %',
    n, s2, jsonb_array_length(b->'cost_loss'), jsonb_array_length(b->'falling_sales');
END $t$;
