-- rollback-only: an employee is refused the team list, the GM is not; the employee still reads his own card.
DO $$
DECLARE emp uuid; gm uuid; ok text := '';
BEGIN
  SELECT a.user_id INTO emp FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   WHERE p.is_active AND a.role_code = 'sales'
     AND NOT EXISTS (SELECT 1 FROM public.access_assignments b JOIN public.access_permissions g ON g.role_code = b.role_code
                      WHERE b.user_id = a.user_id AND g.permission = 'kpis.view_all') LIMIT 1;
  SELECT a.user_id INTO gm FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   WHERE p.is_active AND a.role_code = 'general_manager' LIMIT 1;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  BEGIN
    PERFORM * FROM public.kpi_team('sales', NULL, true);
    RAISE EXCEPTION 'FAIL: employee read the team';
  EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'employee refused; ';
  END;
  IF (public.kpi_person(NULL, NULL, 3)->>'user_id')::uuid <> emp THEN RAISE EXCEPTION 'FAIL: own card'; END IF;
  ok := ok || 'own card ok; ';
  BEGIN
    PERFORM public.kpi_person(gm, NULL, 3);
    RAISE EXCEPTION 'FAIL: employee read the GM card';
  EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'other card refused; ';
  END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  IF (SELECT count(*) FROM public.kpi_team('sales', NULL, true)) = 0 THEN RAISE EXCEPTION 'FAIL: GM sees nobody'; END IF;
  ok := ok || 'GM sees the team';
  PERFORM set_config('t.r', ok, true);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULT:%', current_setting('t.r'); END $$;
