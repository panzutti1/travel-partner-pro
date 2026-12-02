-- rollback-only: a sales employee registers a transport company from «إنشاء حجز» once; it shows on any route
BEGIN;
DO $t$
DECLARE u uuid; r jsonb; r2 jsonb; n int;
BEGIN
  SELECT a.user_id INTO u FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'sales' AND p.is_active LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
  r := public.transport_quick_add('نقل تجربة السريع', '01001112223', 'أحمد');
  r2 := public.transport_quick_add('نقل  تجربة السريع', '01001112223', '');
  IF (r->>'id') <> (r2->>'id') OR NOT (r2->>'existing')::boolean THEN RAISE EXCEPTION 'second call made another'; END IF;
  SELECT count(*) INTO n FROM public.service_suppliers('transport', '', '', 'أسوان', 'الأقصر') WHERE party_id = (r->>'id')::uuid;
  IF n <> 1 THEN RAISE EXCEPTION 'not found on a route'; END IF;
  BEGIN
    PERFORM public.transport_quick_add('نقل تاني', '12', '');
    RAISE EXCEPTION 'phone not checked';
  EXCEPTION WHEN check_violation THEN NULL;
  END;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
