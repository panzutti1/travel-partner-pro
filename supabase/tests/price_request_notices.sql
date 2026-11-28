-- Rollback-only: price requests ring the GMs; a new-booking decision rings the employee; a contracted hotel booked
-- at the full price gets its discount only when the GM approves (owner 2026-11-28).
BEGIN;
DO $t$
DECLARE emp text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; gm2 text := 'e4902204-e23b-4e4e-b899-d18a0564ec87';
  base jsonb; ln jsonb; res jsonb; rid uuid; d0 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', (SELECT id FROM parties WHERE name='شركة عميل (تجربة)'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'DM أحمد', 'phone', '', 'type', 'adult')),
    'payment', jsonb_build_object('due_date', ops_private.hb_today() + 5));
  ln := jsonb_build_object('type', 'hotel', 'hotel_id', (SELECT id FROM accommodations WHERE name = 'رواية ان اكوا بارك'),
      'check_in', '2026-12-14', 'check_out', '2026-12-16', 'meal_plan', 'AI', 'currency', 'EGP',
      'rooms', jsonb_build_array(jsonb_build_object('room_type_id', (SELECT id FROM room_types WHERE code = 'DBL' LIMIT 1),
        'qty', 1, 'guests', jsonb_build_array(jsonb_build_array(0)))));
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(ln)));
  rid := (res->'bookings'->0->>'id')::uuid;
  d0 := (ops_private.hb_money(rid)).due;
  res := public.hotel_booking_price_request(rid, jsonb_build_object('extras', '[]'::jsonb, 'customer_discount', 3000, 'supplier_discount', 0), NULL, NULL, 'عميل دايم');
  IF NOT coalesce((res->>'held')::boolean, false) OR (ops_private.hb_money(rid)).due <> d0 THEN RAISE EXCEPTION 'not held at full price: %', res; END IF;
  IF NOT EXISTS (SELECT 1 FROM inbox_items WHERE reservation_id = rid AND user_id = gm2::uuid) THEN RAISE EXCEPTION 'GM not told'; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM public.price_approval_decide((SELECT id FROM price_approvals WHERE reservation_id = rid AND status = 'pending'), true, '');
  IF (ops_private.hb_money(rid)).due <> d0 - 3000 THEN RAISE EXCEPTION 'discount not applied on approval'; END IF;
END $t$;
ROLLBACK;
