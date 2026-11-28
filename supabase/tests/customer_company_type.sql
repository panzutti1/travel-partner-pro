-- Rollback-only checks for 20261128160000_customer_company_type (decision P4, owner 2026-11-28).
-- Run inside a transaction: BEGIN; \i supabase/tests/customer_company_type.sql; ROLLBACK;
-- Needs a booking-team user (`hotel_bookings.manage`, `customers.create`) and a General Manager
-- (`customers.classify`); set `request.jwt.claims` / the session role the way the other tests do.
DO $t$
DECLARE r jsonb; a uuid; b uuid; c uuid; ok boolean; seg text;
BEGIN
  -- 1) a new company needs its type
  BEGIN
    PERFORM public.booking_customer_add('company', 'شركة اختبار النوع ١', '01000000001');
    RAISE EXCEPTION 'R:fail 1 company without a type was accepted';
  EXCEPTION WHEN sqlstate '22023' THEN NULL; END;

  -- 2) «شركة سياحة» is stored as company + travel_agency, segment travel_agency
  r := public.booking_customer_add('travel_agency', 'شركة اختبار النوع ٢', '01000000002');
  a := (r->>'id')::uuid;
  IF r->>'kind' <> 'company' OR r->>'company_type' <> 'travel_agency' OR r->>'segment' <> 'travel_agency' THEN
    RAISE EXCEPTION 'R:fail 2 %', r;
  END IF;

  -- 3) «شركة لموظفيها» through the customers page
  r := public.customer_create('staff_travel', 'شركة اختبار النوع ٣', '01000000003', '{}'::jsonb);
  b := (r->>'id')::uuid;
  IF r->>'company_type' <> 'staff_travel' OR r->>'segment' <> 'staff_travel' THEN RAISE EXCEPTION 'R:fail 3 %', r; END IF;

  -- 4) authority and individual keep working, with their own segments
  r := public.customer_create('authority', 'هيئة اختبار النوع', '01000000004', '{}'::jsonb);
  IF r->>'kind' <> 'authority' OR r->>'segment' <> 'authority' OR r->>'company_type' IS NOT NULL THEN RAISE EXCEPTION 'R:fail 4 %', r; END IF;

  -- 5) an existing company with no type gets it once; an existing type is not changed by re-adding
  UPDATE public.parties SET company_type = NULL WHERE id = b;
  r := public.booking_customer_add('travel_agency', 'شركة اختبار النوع ٣', '01000000003');
  IF (r->>'existed')::boolean IS NOT TRUE OR r->>'company_type' <> 'travel_agency' THEN RAISE EXCEPTION 'R:fail 5a %', r; END IF;
  r := public.booking_customer_add('staff_travel', 'شركة اختبار النوع ٣', '01000000003');
  IF r->>'company_type' <> 'travel_agency' THEN RAISE EXCEPTION 'R:fail 5b re-adding changed the type %', r; END IF;

  -- 6) the constraint: an individual or an authority can't carry a company type
  BEGIN
    UPDATE public.parties SET org_kind = 'authority' WHERE id = a;
    RAISE EXCEPTION 'R:fail 6 authority with a company type was accepted';
  EXCEPTION WHEN check_violation THEN NULL; END;

  -- 7) changing the kind / type is for the General Manager only (run as the booking team here)
  BEGIN
    PERFORM public.customer_set_kind(a, 'staff_travel');
    ok := false;
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  IF NOT ok AND NOT public.access_can('customers.classify') THEN RAISE EXCEPTION 'R:fail 7'; END IF;

  -- 8) segment of an untyped company = unclassified
  INSERT INTO public.parties(code, name, is_customer, category_id)
  SELECT '', 'شركة اختبار من غير نوع', true, id FROM public.party_categories WHERE code_prefix = 'CRP' LIMIT 1
  RETURNING id INTO c;
  SELECT ops_private.customer_segment(p) INTO seg FROM public.parties p WHERE p.id = c;
  IF seg <> 'unclassified' THEN RAISE EXCEPTION 'R:fail 8 %', seg; END IF;

  RAISE NOTICE 'R:ok';
END $t$;
