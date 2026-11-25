-- Rollback-only (run after 20261125060000_voucher_terms_not_hotel.sql): a transport voucher reads as transport —
-- no hotel check-in rule, the driver / vehicle / supervisor kept in its details; hotels keep their check-in.
DO $$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; res jsonb; rid uuid; sup uuid; cust uuid; v jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  SELECT id INTO sup FROM public.parties WHERE name = 'Blue Bus Demo';
  SELECT id INTO cust FROM public.parties WHERE is_customer AND is_active ORDER BY created_at LIMIT 1;
  res := public.unified_booking_create(jsonb_build_object('idem_key', gen_random_uuid(), 'currency', 'EGP',
    'payment', jsonb_build_object('due_date', current_date + 2), 'customer_id', cust,
    'passengers', jsonb_build_array(jsonb_build_object('name', 'تجربة راكب', 'phone', '01001112233', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'service', 'kind', 'transport', 'supplier_id', sup,
       'title', 'نقل القاهرة ← الغردقة', 'service_date', current_date + 3, 'currency', 'EGP', 'cost', 900, 'sell', 1200,
       'seat_names', '["تجربة راكب"]'::jsonb, 'passengers', '[0]'::jsonb,
       'details', jsonb_build_object('from','القاهرة','to','الغردقة','driver_name','سائق','driver_phone','01112223334',
                                     'vehicle_type','باص','supervisor_phone','01005556667')))));
  rid := (res->'bookings'->0->>'id')::uuid;
  v := public.voucher_preview(rid, false, NULL, 'ar', '{}'::jsonb);
  IF v->>'kind' <> 'transport' THEN RAISE EXCEPTION 'kind %', v->>'kind'; END IF;
  IF v->'terms' ? 'checkin' THEN RAISE EXCEPTION 'hotel check-in on a transport voucher'; END IF;
  IF v->'data'->'service'->'details'->>'driver_phone' <> '01112223334' THEN RAISE EXCEPTION 'driver missing'; END IF;
  IF NOT (ops_private.voucher_terms_for('hotel', 'ar') ? 'checkin') THEN RAISE EXCEPTION 'hotel lost its check-in'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
