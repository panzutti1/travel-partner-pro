-- rollback-only: the GM cancels a party with no movement and brings it back; a party with bookings is refused;
-- an editor can't change the status or cancel
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; ed uuid; pid uuid; busy uuid; r jsonb; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT p.id INTO pid FROM parties p WHERE NOT p.is_demo AND p.status = 'active' AND cardinality(ops_private.party_archive_blockers(p.id)) = 0 LIMIT 1;
  SELECT p.id INTO busy FROM parties p WHERE EXISTS (SELECT 1 FROM reservations r WHERE r.customer_party_id = p.id) LIMIT 1;
  IF (public.party_archive_check(busy)->>'ok')::boolean THEN RAISE EXCEPTION 'busy party ok?'; END IF;
  BEGIN PERFORM public.party_archive(busy, 'تجربة'); RAISE EXCEPTION 'busy archived';
  EXCEPTION WHEN check_violation THEN NULL; END;
  r := public.party_archive(pid, 'متسجل غلط');
  IF (SELECT status FROM parties WHERE id = pid) <> 'archived' THEN RAISE EXCEPTION 'not archived'; END IF;
  SELECT count(*) INTO n FROM jsonb_array_elements(public.supplier_directory()) x WHERE x->>'id' = pid::text;
  IF n <> 0 THEN RAISE EXCEPTION 'still in supplier list'; END IF;
  r := public.party_restore(pid);
  IF (SELECT status FROM parties WHERE id = pid) <> 'active' THEN RAISE EXCEPTION 'not restored'; END IF;
  SELECT a.user_id INTO ed FROM access_assignments a JOIN access_permissions g ON g.role_code = a.role_code AND g.permission = 'customers.edit'
   WHERE NOT EXISTS (SELECT 1 FROM access_assignments b JOIN access_permissions h ON h.role_code = b.role_code AND h.permission = 'customers.classify'
                      WHERE b.user_id = a.user_id) LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', ed, 'role', 'authenticated')::text, true);
  BEGIN UPDATE parties SET status = 'inactive' WHERE id = pid; RAISE EXCEPTION 'editor changed status';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  BEGIN PERFORM public.party_archive(pid, 'تجربة'); RAISE EXCEPTION 'editor archived';
  EXCEPTION WHEN insufficient_privilege THEN NULL; END;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
