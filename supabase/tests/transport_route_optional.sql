-- rollback-only: a transport company with no route is saved and found on any route
BEGIN;
DO $t$
DECLARE pid uuid; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
  pid := public.service_supplier_save(NULL, 'نقل تجربة بلا خط', '01000000999', '', false,
           '[{"kind":"transport","route_from":"","route_to":""}]'::jsonb, '');
  SELECT count(*) INTO n FROM public.service_suppliers('transport', '', '', 'القاهرة', 'دهب') WHERE party_id = pid;
  IF n <> 1 THEN RAISE EXCEPTION 'routeless company not found on a route'; END IF;
  SELECT count(*) INTO n FROM public.service_suppliers('transport', '', '', '', '') WHERE party_id = pid;
  IF n <> 1 THEN RAISE EXCEPTION 'routeless company not listed'; END IF;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
