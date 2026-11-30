-- «رؤية الشركة» (migration 20261130090000): rollback-only. Run as a general manager.
-- V1 empty at first read (or the saved one), can_manage for the GM
-- V2 save trims, drops blank / duplicate values, keeps order; audited
-- V3 refusals: too long vision / mission, a value over 40 letters, more than 12 values, an employee without strategy.manage
-- V4 an employee without strategy.view can't read it; the table is closed to direct reads
DO $t$
DECLARE gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
                     WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1);
  emp uuid := (SELECT p.id FROM public.profiles p WHERE p.is_active AND NOT coalesce(p.is_demo, false)
                 AND NOT EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id AND a.role_code = 'general_manager')
               LIMIT 1);
  r jsonb; ok boolean; n int;
BEGIN
  IF gm IS NULL THEN RAISE EXCEPTION 'setup: no active general manager'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.strategy_vision();
  IF NOT (r->>'can_manage')::boolean THEN RAISE EXCEPTION 'V1 can_manage'; END IF;

  SELECT count(*) INTO n FROM public.audit_log WHERE action = 'strategy_vision';
  r := public.strategy_vision_save('  رؤية  ', 'رسالة', ARRAY['الجودة', ' ', 'الابتكار', 'الجودة ', NULL]);
  IF r->>'vision' <> 'رؤية' OR r->'values' <> '["الجودة","الابتكار"]'::jsonb THEN RAISE EXCEPTION 'V2 %', r; END IF;
  IF (SELECT count(*) FROM public.audit_log WHERE action = 'strategy_vision') <> n + 1 THEN RAISE EXCEPTION 'V2 audit'; END IF;
  IF public.strategy_vision()->>'mission' <> 'رسالة' THEN RAISE EXCEPTION 'V2 read back'; END IF;

  ok := false; BEGIN PERFORM public.strategy_vision_save(repeat('x', 201), '', '{}'); EXCEPTION WHEN others THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'V3 vision length'; END IF;
  ok := false; BEGIN PERFORM public.strategy_vision_save('', repeat('x', 301), '{}'); EXCEPTION WHEN others THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'V3 mission length'; END IF;
  ok := false; BEGIN PERFORM public.strategy_vision_save('', '', ARRAY[repeat('x', 41)]); EXCEPTION WHEN others THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'V3 value length'; END IF;
  ok := false; BEGIN PERFORM public.strategy_vision_save('', '', (SELECT array_agg('v' || g) FROM generate_series(1, 13) g)); EXCEPTION WHEN others THEN ok := true; END;
  IF NOT ok THEN RAISE EXCEPTION 'V3 13 values'; END IF;

  IF emp IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  END IF;
  -- an employee holding strategy.manage by a concrete grant is not a refusal case
  IF emp IS NOT NULL AND NOT public.access_can('strategy.manage') THEN
    ok := false; BEGIN PERFORM public.strategy_vision_save('x', 'y', '{}'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
    IF NOT ok THEN RAISE EXCEPTION 'V3 employee save'; END IF;
    IF NOT public.access_can('strategy.view') THEN
      ok := false; BEGIN PERFORM public.strategy_vision(); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
      IF NOT ok THEN RAISE EXCEPTION 'V4 employee read'; END IF;
    END IF;
  END IF;
  IF has_table_privilege('authenticated', 'public.strat_vision', 'SELECT') THEN RAISE EXCEPTION 'V4 table open'; END IF;
  RAISE EXCEPTION 'R:ok';
END $t$;
