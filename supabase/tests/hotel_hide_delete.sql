-- Rollback-only: hiding (hotels.manage) vs deleting = archive (hotels.delete, general manager only).
BEGIN;
DO $$
DECLARE hid uuid; buyer uuid; gm uuid; r jsonb; n int := 0; ok boolean;
BEGIN
  SELECT a.user_id INTO buyer FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'purchasing' AND p.is_active
     AND NOT EXISTS (SELECT 1 FROM access_assignments g WHERE g.user_id = a.user_id AND g.role_code = 'general_manager') LIMIT 1;
  SELECT a.user_id INTO gm FROM access_assignments a JOIN profiles p ON p.id = a.user_id
   WHERE a.role_code = 'general_manager' AND p.is_active LIMIT 1;
  INSERT INTO accommodations (code, name, contract_mode, status) VALUES ('', 'فندق تجربة إخفاء', 'contracted', 'active') RETURNING id INTO hid;

  PERFORM set_config('request.jwt.claim.sub', buyer::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', buyer, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.hotel_set_status(hid, 'inactive');
  IF r->>'status' = 'inactive' THEN n := n + 1; ELSE RAISE 'hide failed %', r; END IF;          -- 1 contracting hides
  r := public.hotel_set_status(hid, 'active');
  IF r->>'status' = 'active' THEN n := n + 1; ELSE RAISE 'show failed %', r; END IF;            -- 2 and shows again
  ok := false; BEGIN PERFORM public.hotel_set_status(hid, 'archived'); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF ok THEN n := n + 1; ELSE RAISE 'contracting deleted'; END IF;                               -- 3 contracting can't delete
  ok := false; BEGIN UPDATE accommodations SET status = 'archived' WHERE id = hid; EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF ok THEN n := n + 1; ELSE RAISE 'table update archived'; END IF;                             -- 4 nor through the table
  ok := false; BEGIN PERFORM public.hotel_set_status(hid, 'archived', true); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF ok THEN n := n + 1; ELSE RAISE 'dry delete allowed'; END IF;                                -- 5 dry delete refused too
  RESET ROLE;
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SET LOCAL ROLE authenticated;
  r := public.hotel_set_status(hid, 'archived', true);
  IF r->>'status' = 'active' AND (r->>'live_bookings')::int = 0 THEN n := n + 1; ELSE RAISE 'dry %', r; END IF; -- 6 dry run
  r := public.hotel_set_status(hid, 'archived');
  IF r->>'status' = 'archived' THEN n := n + 1; ELSE RAISE 'gm delete %', r; END IF;          -- 7 GM deletes
  r := public.hotel_set_status(hid, 'active');
  IF r->>'status' = 'active' THEN n := n + 1; ELSE RAISE 'gm restore %', r; END IF;           -- 8 GM restores
  RESET ROLE;
  IF (SELECT count(*) FROM accommodations WHERE id = hid) = 1 THEN n := n + 1; END IF;          -- 9 row never deleted
  RAISE 'R:% passed', n;
END $$;
ROLLBACK;
