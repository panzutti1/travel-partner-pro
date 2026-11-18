-- A customer discount under the minimum selling price needs the GM (owner 2026-11-18). ROLLBACK-ONLY.
-- Uses «رواية ان اكوا بارك» (DBL sell season Nov–Dec 2026 with minimum = list price).
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c7777777-7777-4777-8777-777777777777','authenticated','authenticated','dm.sales@test.invalid','{"full_name":"DM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c7777777-7777-4777-8777-777777777777','sales');
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c7777777-7777-4777-8777-777777777777', true);
DO $$ DECLARE base jsonb; ln jsonb; e1 text; e3 text; res jsonb; x jsonb;
BEGIN
  base := jsonb_build_object('currency', 'EGP', 'notes', '', 'customer_id', (SELECT id FROM parties WHERE name='شركة عميل (تجربة)'),
    'passengers', jsonb_build_array(jsonb_build_object('name', 'DM أحمد', 'phone', '', 'type', 'adult')),
    'payment', jsonb_build_object('due_date', ops_private.hb_today() + 5));
  ln := jsonb_build_object('type', 'hotel', 'hotel_id', (SELECT id FROM accommodations WHERE name = 'رواية ان اكوا بارك'),
      'check_in', '2026-12-14', 'check_out', '2026-12-16', 'meal_plan', 'AI', 'currency', 'EGP',
      'rooms', jsonb_build_array(jsonb_build_object('room_type_id', (SELECT id FROM room_types WHERE code = 'DBL' LIMIT 1),
        'qty', 1, 'guests', jsonb_build_array(jsonb_build_array(0)))));
  BEGIN
    PERFORM public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'lines', jsonb_build_array(
      ln || jsonb_build_object('addons', jsonb_build_object('extras', jsonb_build_array(jsonb_build_object('name','عشاء','cost',300,'sell',1000)),
                                                         'customer_discount', 500)))));
    e1 := 'booked';
  EXCEPTION WHEN others THEN e1 := SQLERRM; END;
  res := public.unified_booking_create(base || jsonb_build_object('idem_key', gen_random_uuid(), 'below_reason', 'عميل دايم',
     'lines', jsonb_build_array(ln || jsonb_build_object('addons', jsonb_build_object('customer_discount', 500)))));
  x := public.price_approval_get((res->'bookings'->0->>'id')::uuid);
  RAISE EXCEPTION 'R:% / %', CASE WHEN e1 LIKE '%أقل من الحد الأدنى للبيع%محتاج موافقة المدير العام%' THEN 'PASS 01 discount under the minimum, no reason → refused' ELSE 'FAIL 01 ' || e1 END,
    CASE WHEN jsonb_array_length(res->'held') = 1 AND x->>'hold' = 'pending' AND x->>'issues' LIKE '%بعد خصم العميل%'
         THEN 'PASS 02 with a reason → held for the GM' ELSE 'FAIL 02 ' || coalesce(x::text, '') END;
END $$;
ROLLBACK;
