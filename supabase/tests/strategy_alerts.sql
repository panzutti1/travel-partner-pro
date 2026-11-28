-- Executive alerts (migration 20261128190000). Rollback-only: ends with RAISE 'R:…' so nothing stays.
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND NOT p.is_demo ORDER BY p.created_at LIMIT 1);
  o jsonb; s jsonb; e jsonb; ok text[] := '{}';
BEGIN
  -- A1 nobody else
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  BEGIN PERFORM public.strategy_alerts(NULL); RAISE EXCEPTION 'A1 expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'A1'::text; END;
  BEGIN PERFORM public.strategy_alert_settings_save('debt', '{"min_amount": 1}', true); RAISE EXCEPTION 'A1b expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'A1b'::text; END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  -- A2 shape + defaults
  o := public.strategy_alerts(NULL);
  IF NOT (o ? 'stopped_customer' AND o ? 'debt' AND o ? 'falling_margin' AND o ? 'delayed_target') THEN
    RAISE EXCEPTION 'A2 keys %', o; END IF;
  IF (o->'settings'->'debt'->'settings'->>'min_amount')::numeric <> 1000 THEN RAISE EXCEPTION 'A2 default'; END IF;
  IF (o->>'delayed_target_active')::boolean THEN RAISE EXCEPTION 'A2 target active'; END IF;
  ok := ok || 'A2'::text;

  -- A3 every debt item is really above the limit or overdue, and above the minimum
  FOR e IN SELECT * FROM jsonb_array_elements(o->'debt') LOOP
    IF (e->>'owed')::numeric < 1000 THEN RAISE EXCEPTION 'A3 min %', e; END IF;
    IF NOT ((e->>'over_limit')::boolean OR (e->>'overdue')::numeric >= 1000) THEN RAISE EXCEPTION 'A3 why %', e; END IF;
    IF e->>'mode' = 'cash' AND (e->>'over_limit')::boolean THEN RAISE EXCEPTION 'A3 cash limit %', e; END IF;
  END LOOP;
  ok := ok || 'A3'::text;

  -- A4 stopped customers: companies only, inactive ≥ 45 days, ≥ 2 bookings
  FOR e IN SELECT * FROM jsonb_array_elements(o->'stopped_customer') LOOP
    IF (e->>'days')::int < 45 OR (e->>'bookings')::int < 2 OR e->>'segment' = 'individual' THEN
      RAISE EXCEPTION 'A4 %', e; END IF;
  END LOOP;
  ok := ok || 'A4'::text;

  -- A5 thresholds change the answer; a 0-day minimum drop shows any drop, an off switch empties the list
  s := public.strategy_alert_settings_save('stopped_customer', '{"inactive_days": 1, "min_bookings": 1}', true);
  IF (s->'settings'->>'inactive_days')::int <> 1 OR (s->'settings'->>'lookback_days')::int <> 180 THEN
    RAISE EXCEPTION 'A5 merge %', s; END IF;
  IF jsonb_array_length(public.strategy_alerts(NULL)->'stopped_customer') < jsonb_array_length(o->'stopped_customer') THEN
    RAISE EXCEPTION 'A5 looser should not show fewer'; END IF;
  PERFORM public.strategy_alert_settings_save('stopped_customer', '{}', false);
  IF jsonb_array_length(public.strategy_alerts(NULL)->'stopped_customer') <> 0 THEN RAISE EXCEPTION 'A5 off'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.audit_log WHERE action = 'strategy_alert_settings' AND actor_id = gm) THEN
    RAISE EXCEPTION 'A5 audit'; END IF;
  ok := ok || 'A5'::text;

  -- A6 bad input refused
  BEGIN PERFORM public.strategy_alert_settings_save('debt', '{"x": 1}', true); RAISE EXCEPTION 'A6 key';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_alert_settings_save('debt', '{"min_amount": -5}', true); RAISE EXCEPTION 'A6 neg';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  BEGIN PERFORM public.strategy_alert_settings_save('nope', '{}', true); RAISE EXCEPTION 'A6 kind';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ok := ok || 'A6'::text;

  RAISE EXCEPTION 'R:% stopped=% debt=% margin=%', array_to_string(ok, ','),
    jsonb_array_length(o->'stopped_customer'), jsonb_array_length(o->'debt'), jsonb_array_length(o->'falling_margin');
END $t$;
