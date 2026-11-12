-- «كشف حساب العميل» names the hotel only: no intermediary company, no channel, no cost. ROLLBACK-ONLY.
-- Needs the «(تجربة)» test customer and company. Expected: agent f | cost f | channel f | title «فندق برا — الغردقة»
-- | ledger line «تست أحمد — فندق برا» || supplier side keeps cost t
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','ch.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c3333333-3333-4333-8333-333333333333','authenticated','authenticated','ch.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales'),('c3333333-3333-4333-8333-333333333333','system_administrator');
SELECT set_config('t.c',(SELECT id::text FROM parties WHERE name='شركة عميل (تجربة)'),true),
       set_config('t.a',(SELECT id::text FROM parties WHERE name='شركة النيل للفنادق (تجربة)'),true);
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE cust uuid := current_setting('t.c')::uuid; ag uuid := current_setting('t.a')::uuid;
 base jsonb; st jsonb; sp jsonb; ent text; t date := ops_private.hb_today();
BEGIN
  base := jsonb_build_object('currency','EGP','notes','','customer_id',cust,'passengers',jsonb_build_array(jsonb_build_object('name','تست أحمد','phone','','type','adult')));
  PERFORM public.unified_booking_create(base || jsonb_build_object('idem_key',gen_random_uuid(),'lines',jsonb_build_array(jsonb_build_object(
     'type','external_hotel','channel','intermediary','hotel_id','','hotel_name','فندق برا','supplier_id',ag,'city','الغردقة','address','',
     'check_in',t+10,'check_out',t+12,'meal_plan','AI','currency','EGP',
     'room_lines',jsonb_build_array(jsonb_build_object('room','دبل','qty',1,'cost_night',700,'sell_night',1000))))));
  PERFORM set_config('request.jwt.claim.sub', 'c3333333-3333-4333-8333-333333333333', true);
  st := public.party_statement_detail(cust,'customer','EGP',NULL,NULL);
  sp := public.party_statement_detail(ag,'supplier','EGP',NULL,NULL);
  SELECT string_agg(x::text, ' ;; ') INTO ent FROM public.fin_party_statement(cust,'customer','EGP') x;
  RAISE EXCEPTION 'CUSTOMER agent: % | cost: % | channel: % | title: % | ledger: % || SUPPLIER keeps cost: %',
    st::text LIKE '%النيل%', st::text LIKE '%cost%', st::text LIKE '%intermediary%', st->'bookings'->0->'lines'->0->>'title', ent,
    sp::text LIKE '%cost_night%';
END $$;
ROLLBACK;
