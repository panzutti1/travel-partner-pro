-- rollback-only: pages per role + exceptions (run after 20261201170000)
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; emp uuid; u record; oldv text[]; newv text[]; r jsonb; ok boolean;
BEGIN
  SELECT p.id INTO emp FROM public.profiles p WHERE p.full_name = 'بسمة الشريف' AND p.is_active;
  -- 1. nobody's menu changes: the pages each active employee sees = the old rule (one of the menu permissions)
  FOR u IN SELECT p.id, p.full_name FROM public.profiles p WHERE p.is_active
             AND NOT EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id AND a.role_code = 'general_manager') LOOP
    SELECT coalesce(array_agg(DISTINCT pg.key ORDER BY pg.key), '{}') INTO oldv
      FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms)
      JOIN public.access_assignments a ON a.role_code = g.role_code WHERE a.user_id = u.id;
    PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', u.id, 'role', 'authenticated')::text, true);
    SELECT coalesce(array_agg(x ORDER BY x), '{}') INTO newv FROM jsonb_array_elements_text(public.access_my_pages()->'visible') x;
    IF oldv IS DISTINCT FROM newv THEN RAISE EXCEPTION 'menu changed for %: % vs %', u.full_name, oldv, newv; END IF;
    IF (public.access_my_pages()->>'all')::boolean THEN RAISE EXCEPTION '% sees all', u.full_name; END IF;
  END LOOP;
  -- 2. an employee cannot open the admin screen
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', emp, 'role', 'authenticated')::text, true);
  BEGIN PERFORM public.access_pages_admin(); RAISE EXCEPTION 'employee opened admin'; EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  IF public.access_can('finance.view') THEN RAISE EXCEPTION 'already has finance.view'; END IF;
  -- 3. the general manager allows «متابعة التحصيل» to her → page visible + finance.view granted; then denies «كشف الوصول»
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  IF NOT (public.access_my_pages()->>'all')::boolean THEN RAISE EXCEPTION 'gm not all'; END IF;
  r := public.access_user_page_set(emp, 'finance:/receivables', 'allow');
  r := public.access_user_page_set(emp, 'arrivals:/manifest', 'deny');
  BEGIN PERFORM public.access_user_page_set(gm, 'arrivals:/manifest', 'deny'); RAISE EXCEPTION 'gm denied'; EXCEPTION WHEN check_violation THEN NULL; END;
  BEGIN PERFORM public.access_role_pages_set('general_manager', '{}'); RAISE EXCEPTION 'gm role changed'; EXCEPTION WHEN check_violation THEN NULL; END;
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', emp, 'role', 'authenticated')::text, true);
  r := public.access_my_pages();
  IF NOT (r->'visible' ? 'finance:/receivables') OR (r->'visible' ? 'arrivals:/manifest') OR NOT (r->'extra' ? 'finance.view') THEN
    RAISE EXCEPTION 'exceptions not applied %', r;
  END IF;
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'grant missing'; END IF;
  IF NOT public.access_can('hotel_bookings.manage') THEN RAISE EXCEPTION 'deny removed a permission'; END IF;
  -- 4. a role edit: operations loses «كشف الوصول», reported with its people, logged
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  r := public.access_role_pages_set('operations',
         ARRAY(SELECT page_key FROM public.access_role_pages WHERE role_code = 'operations' AND page_key <> 'arrivals:/manifest'));
  IF r->'removed' <> '["arrivals:/manifest"]'::jsonb OR (r->>'users')::int < 1 THEN RAISE EXCEPTION 'role set %', r; END IF;
  IF jsonb_array_length(public.access_pages_admin()->'log') < 3 THEN RAISE EXCEPTION 'log missing'; END IF;
  -- 5. back to the role: the grant goes with the page
  r := public.access_user_page_set(emp, 'finance:/receivables', NULL);
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', emp, 'role', 'authenticated')::text, true);
  IF public.access_can('finance.view') THEN RAISE EXCEPTION 'grant stayed'; END IF;
  -- a NULL page is ignored; the admin read carries each role's permissions (for the «هتتفتح فاضية» mark)
  PERFORM set_config('request.jwt.claims', jsonb_build_object('sub', gm, 'role', 'authenticated')::text, true);
  IF public.access_role_pages_set('sales', ARRAY(SELECT page_key FROM public.access_role_pages WHERE role_code = 'sales') || ARRAY[NULL::text])->>'users' IS NULL THEN
    RAISE EXCEPTION 'null page';
  END IF;
  IF NOT (public.access_pages_admin()->'roles'->0 ? 'perms') THEN RAISE EXCEPTION 'perms missing'; END IF;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
