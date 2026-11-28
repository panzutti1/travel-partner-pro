-- Rollback-only: a hotel amendment under cost waits for the GM; the booking stays as it was until approval.
BEGIN;
DO $t$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; r uuid := 'a265f47f-607a-4ab8-83ec-86d5a769acc2';
  p jsonb; s record; res jsonb; err text; due0 numeric; due1 numeric; a record; out text := ''; g jsonb; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  SELECT st.check_in, st.check_out, st.meal_plan, st.id INTO s FROM public.reservation_stays st JOIN public.hotel_bookings hb ON hb.stay_id = st.id WHERE hb.reservation_id = r;
  p := jsonb_build_object('check_in', s.check_in, 'check_out', s.check_out, 'meal_plan', s.meal_plan,
        'rooms', (SELECT jsonb_agg(jsonb_build_object('room_type_id', sr.room_type_id, 'qty', sr.qty, 'guest_names', sr.guest_names)) FROM public.reservation_stay_rooms sr WHERE sr.stay_id = s.id),
        'addons', jsonb_build_object('extras', '[]'::jsonb, 'customer_discount', 30000, 'supplier_discount', 0));
  due0 := (ops_private.hb_money(r)).due;
  BEGIN PERFORM public.hotel_booking_amend(r, p, 'تجربة'); EXCEPTION WHEN OTHERS THEN err := SQLERRM; END;
  out := out || '1 no reason: ' || coalesce(left(err, 60), 'NO ERROR') || E'\n';
  res := public.hotel_booking_amend(r, p || '{"below_reason":"عميل مهم"}', 'تجربة');
  due1 := (ops_private.hb_money(r)).due;
  SELECT * INTO a FROM public.price_approvals WHERE reservation_id = r ORDER BY requested_at DESC LIMIT 1;
  out := out || '2 held=' || (res->>'held') || ' due ' || due0 || '->' || due1 || ' kind=' || a.kind || ' st=' || a.status || ' proposed sell=' || coalesce(a.proposed->>'sell','?') || ' hold=' || ops_private.price_hold(r) || E'\n';
  err := NULL;
  BEGIN PERFORM public.hotel_booking_amend(r, p || '{"below_reason":"x"}', 'تجربة'); EXCEPTION WHEN OTHERS THEN err := SQLERRM; END;
  out := out || '3 second: ' || coalesce(left(err, 50), 'NO ERROR') || E'\n';
  g := public.price_amend_get(r);
  out := out || '4 get status=' || (g->>'status') || ' disc=' || (g->'addons'->>'customer_discount') || ' in GM desk=' || (SELECT count(*) FROM jsonb_array_elements(public.gm_inbox()->'prices') x WHERE x->>'id' = a.id::text) || E'\n';
  res := public.price_approval_decide(a.id, false, 'الخصم كبير');
  SELECT count(*) INTO n FROM public.notifications WHERE user_id = gm::uuid AND kind = 'price_approval' AND created_at > now() - interval '1 minute';
  out := out || '5 reject: ' || (res->>'status') || ' due=' || (ops_private.hb_money(r)).due || ' notif=' || n || ' get=' || coalesce(public.price_amend_get(r)->>'status','null') || E'\n';
  PERFORM public.price_amend_withdraw(a.id);
  out := out || '6 withdraw: get=' || coalesce(public.price_amend_get(r)->>'status','null') || E'\n';
  res := public.hotel_booking_amend(r, p || '{"below_reason":"تاني"}', 'تجربة');
  res := public.price_approval_decide((res->>'approval')::uuid, true, '');
  out := out || '7 approve: ' || (res->>'status') || ' due=' || (ops_private.hb_money(r)).due || ' hold=' || ops_private.price_hold(r) || ' get=' || coalesce(public.price_amend_get(r)->>'status','null') || E'\n';
  p := jsonb_set(p, '{addons,customer_discount}', '35000');
  res := public.hotel_booking_amend(r, p || '{"below_reason":"تالت"}', 'تجربة');
  UPDATE public.reservation_stays SET meal_plan = CASE WHEN meal_plan = 'BB' THEN 'HB' ELSE 'BB' END WHERE id = s.id;
  res := public.price_approval_decide((res->>'approval')::uuid, true, '');
  out := out || '8 stale: ' || (res->>'status') || ' due=' || (ops_private.hb_money(r)).due || ' get=' || coalesce(public.price_amend_get(r)->>'status','null');
  RAISE EXCEPTION 'R:%', out;
END $t$;
ROLLBACK;
