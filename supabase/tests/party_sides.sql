-- rollback-only: «غيّر النوع» — make a supplier a customer, take a side away only when nothing is open, GM only.
DO $$
DECLARE gm uuid; ed uuid; pid uuid; busy uuid; j jsonb; ok text := ''; r record;
BEGIN
  SELECT a.user_id INTO gm FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   WHERE p.is_active AND a.role_code = 'general_manager' LIMIT 1;
  SELECT a.user_id INTO ed FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   JOIN public.access_permissions g ON g.role_code = a.role_code AND g.permission IN ('suppliers.edit', 'customers.edit')
   WHERE p.is_active AND NOT EXISTS (SELECT 1 FROM public.access_assignments b JOIN public.access_permissions h
          ON h.role_code = b.role_code WHERE b.user_id = a.user_id AND h.permission = 'customers.classify') LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  -- a new supplier (hotel agent), then a customer too
  pid := public.supplier_company_save(NULL, jsonb_build_object('name', 'مورد اختبار النوع ' || gen_random_uuid(),
           'phone', '01020203030', 'agent', true, 'services', '[]'::jsonb));
  j := public.party_make_customer(pid, 'staff_travel');
  SELECT * INTO r FROM public.parties WHERE id = pid;
  IF NOT (r.is_customer AND r.is_supplier AND r.company_type = 'staff_travel') THEN RAISE EXCEPTION 'FAIL make customer'; END IF;
  ok := ok || 'supplier → customer too; ';
  BEGIN
    PERFORM public.party_make_customer(pid, 'authority');
    RAISE EXCEPTION 'FAIL made a customer twice';
  EXCEPTION WHEN check_violation THEN ok := ok || 'twice refused; ';
  END;

  -- nothing open: the customer side may go, then the supplier side can't (it is the only one left)
  j := public.party_side_check(pid, 'customer');
  IF jsonb_array_length(j->'blockers') <> 0 THEN RAISE EXCEPTION 'FAIL blockers %', j; END IF;
  PERFORM public.party_side_remove(pid, 'customer', 'اتسجل غلط');
  IF (SELECT is_customer FROM public.parties WHERE id = pid) THEN RAISE EXCEPTION 'FAIL not removed'; END IF;
  ok := ok || 'side removed; ';
  BEGIN
    PERFORM public.party_side_remove(pid, 'supplier', 'تجربة');
    RAISE EXCEPTION 'FAIL removed the only side';
  EXCEPTION WHEN check_violation THEN ok := ok || 'only side kept; ';
  END;

  -- a customer with a live booking can't lose that side
  SELECT r2.customer_party_id INTO busy FROM public.reservations r2 JOIN public.hotel_bookings h ON h.reservation_id = r2.id
   WHERE h.stage::text IN ('awaiting', 'hotel_confirmation', 'confirmed') LIMIT 1;
  IF busy IS NOT NULL THEN
    j := public.party_side_check(busy, 'customer');
    IF jsonb_array_length(j->'blockers') = 0 THEN RAISE EXCEPTION 'FAIL live booking not seen'; END IF;
    ok := ok || 'live booking blocks; ';
  END IF;

  -- not the GM
  IF ed IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ed, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.party_side_remove(pid, 'supplier', 'تجربة');
      RAISE EXCEPTION 'FAIL non-GM removed a side';
    EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'GM only';
    END;
  END IF;
  PERFORM set_config('t.r', ok, true);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULT:%', current_setting('t.r'); END $$;
