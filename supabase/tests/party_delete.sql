-- rollback-only: the GM deletes a party with no movement for good (audit line kept); a party with bookings is refused
BEGIN;
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; pid uuid; busy uuid; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT p.id INTO pid FROM parties p WHERE NOT p.is_demo AND cardinality(ops_private.party_archive_blockers(p.id)) = 0 LIMIT 1;
  PERFORM public.party_delete(pid, 'تجربة مسح');
  IF EXISTS (SELECT 1 FROM parties WHERE id = pid) OR EXISTS (SELECT 1 FROM party_contacts WHERE party_id = pid) THEN
    RAISE EXCEPTION 'not deleted';
  END IF;
  SELECT count(*) INTO n FROM audit_log WHERE action = 'party_delete' AND entity_id = pid;
  IF n <> 1 THEN RAISE EXCEPTION 'no audit line'; END IF;
  SELECT p.id INTO busy FROM parties p WHERE EXISTS (SELECT 1 FROM reservations r WHERE r.customer_party_id = p.id) LIMIT 1;
  BEGIN PERFORM public.party_delete(busy, 'تجربة'); RAISE EXCEPTION 'busy deleted';
  EXCEPTION WHEN check_violation THEN NULL; END;
  RAISE EXCEPTION 'R:ok';
END $t$;
ROLLBACK;
