-- rollback-only: an outside hotel under cost waits for the GM without being owed; vouchers refused; approve / refuse / reprice / cancel
BEGIN;
DO $t$
DECLARE emp text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; gm2 text := 'e4902204-e23b-4e4e-b899-d18a0564ec87';
  c text; a text; base jsonb; res jsonb; rid uuid; t date := ops_private.hb_today(); e text;
BEGIN
  SELECT id::text INTO c FROM parties WHERE name = 'شركة عميل (تجربة)';
  SELECT id::text INTO a FROM parties WHERE name = 'شركة النيل للفنادق (تجربة)';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', c,
    'passengers', jsonb_build_array(jsonb_build_object('name', 'PA أحمد', 'phone', '', 'type', 'adult')),
    'lines', jsonb_build_array(jsonb_build_object('type', 'external_hotel', 'channel', 'intermediary', 'hotel_id', '', 'hotel_name', 'PA Lagoon',
      'supplier_id', a, 'city', 'الغردقة', 'address', '', 'check_in', t + 20, 'check_out', t + 22, 'meal_plan', 'AI', 'currency', 'EGP',
      'room_lines', jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 600)))),
    'payment', jsonb_build_object('due_date', t + 5));
  -- held: nothing owed, GM sees the asked price, no voucher, not on the statement
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم'));
  rid := (res->'bookings'->0->>'id')::uuid;
  ASSERT (ops_private.hb_money(rid)).due = 0, 'held line owed';
  ASSERT (ops_private.price_snapshot(rid)->>'sell')::numeric = 1200, 'snapshot';
  ASSERT jsonb_array_length(public.price_waiting_ids(ARRAY[rid])) = 1, 'waiting ids';
  BEGIN PERFORM public.voucher_issue(rid, true, NULL, 'ar', '{}'::jsonb, NULL); e := 'issued';
  EXCEPTION WHEN OTHERS THEN e := SQLERRM; END;
  ASSERT e LIKE 'السعر مستني%', 'voucher not refused';
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.party_statement_detail(c::uuid, 'customer', 'EGP', NULL, NULL)->'bookings') b
                      WHERE b->>'id' = rid::text), 'on statement';
  -- approved: owed, sent, on the statement
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM public.price_approval_decide((SELECT id FROM price_approvals WHERE reservation_id = rid AND status = 'pending'), true, '');
  ASSERT (ops_private.hb_money(rid)).due = 1200, 'approved not owed';
  ASSERT (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'hotel_confirmation', 'not sent';
  ASSERT NOT ops_private.price_waiting(rid), 'still waiting';
  -- refused then repriced above the limits: cleared and owed
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم'));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM public.price_approval_decide((SELECT id FROM price_approvals WHERE reservation_id = rid AND status = 'pending'), false, 'لا');
  ASSERT ops_private.price_waiting(rid) AND (ops_private.hb_money(rid)).due = 0, 'refused';
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  PERFORM public.hotel_booking_amend_external(rid, (base->'lines'->0) || jsonb_build_object('room_lines',
    jsonb_build_array(jsonb_build_object('room', 'دبل', 'qty', 1, 'cost_night', 700, 'sell_night', 1000))), 'تعديل السعر');
  ASSERT (ops_private.hb_money(rid)).due = 2000 AND NOT ops_private.price_waiting(rid), 'reprice';
  ASSERT (SELECT status FROM price_held_sells WHERE reservation_id = rid) = 'replaced', 'row';
  -- refused then cancelled the usual way
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم'));
  rid := (res->'bookings'->0->>'id')::uuid;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm2, 'role', 'authenticated')::text, true);
  PERFORM public.price_approval_decide((SELECT id FROM price_approvals WHERE reservation_id = rid AND status = 'pending'), false, 'لا');
  PERFORM set_config('request.jwt.claims', json_build_object('sub', emp, 'role', 'authenticated')::text, true);
  PERFORM public.hotel_booking_cancel_settle(rid, 'المدير رفض السعر', 0, 0);
  ASSERT (SELECT stage FROM hotel_bookings WHERE reservation_id = rid) = 'cancelled', 'cancel';
  RAISE NOTICE 'held_price_not_counted: ok';
END $t$;
ROLLBACK;
