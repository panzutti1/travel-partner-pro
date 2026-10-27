-- Phase 3 acceptance: rates, quoting, pricing requests, reservations. ROLLBACK-ONLY.
-- Figures follow the company's Excel (row 3), entered as explicit room prices since the rate calendar (2026-10-26):
-- sell DBL 7185, TBL 10777.50, child 1796.25; cost DBL 6630, TBL 9885, child 1657.50.
-- Sequences (reservation / pricing request / hotel codes) advance during the run.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','b1111111-1111-4111-8111-111111111111','authenticated','authenticated','p3.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b2222222-2222-4222-8222-222222222222','authenticated','authenticated','p3.ops@test.invalid','{"full_name":"Ops"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b3333333-3333-4333-8333-333333333333','authenticated','authenticated','p3.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','b4444444-4444-4444-8444-444444444444','authenticated','authenticated','p3.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('b1111111-1111-4111-8111-111111111111','sales'), ('b2222222-2222-4222-8222-222222222222','operations'),
 ('b3333333-3333-4333-8333-333333333333','purchasing'), ('b4444444-4444-4444-8444-444444444444','general_manager');
-- master data (as owner, bypassing RLS)
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'لا فيه', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'Galala AquaPark Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'ايوتا للنقل', id, true, '{transport}' FROM public.party_categories WHERE code_prefix='TRN';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,tax_id,commercial_registration) SELECT '', 'Galala AquaPark', 'contracted', id, 'T3-901', 'CR3-901' FROM public.parties WHERE name='Galala AquaPark Hotel';
-- hotel documents fixture (required before cost prices since 2026-10-27)
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('Galala AquaPark');
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/test.pdf', 'test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('Galala AquaPark');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='لا فيه'),true);
SELECT set_config('t.h',(SELECT id::text FROM public.parties WHERE name='Galala AquaPark Hotel'),true);
SELECT set_config('t.tr',(SELECT id::text FROM public.parties WHERE name='ايوتا للنقل'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='Galala AquaPark'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.r','',true);
SET LOCAL ROLE authenticated;

-- ---------------- contracting enters rates
SELECT set_config('request.jwt.claim.sub','b3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE ok boolean; s uuid;
BEGIN
  -- seasons with explicit room prices (Excel figures: DBL 7185 → TBL 10777.50, child 1796.25; cost TBL 9885, child 1657.50)
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,child_price)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-01','2026-08-31',1657.50) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price)
    SELECT s, id, CASE code WHEN 'DBL' THEN 6630 WHEN 'TBL' THEN 9885 END FROM public.room_types WHERE code IN ('DBL','TBL');
  ok:=false; BEGIN
    INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to)
    VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-20','2026-09-10');
  EXCEPTION WHEN exclusion_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 01 overlapping active rate rejected',true);
  INSERT INTO public.transfer_rates(kind,route_from,route_to,currency,valid_from,valid_to,price_per_seat)
  VALUES ('sell','القاهرة','طابا','EGP','2026-08-01','2026-08-31',525);
END $$;

-- ---------------- sell prices are set by finance / GM (sell_prices.manage), not contracting
SELECT set_config('request.jwt.claim.sub','b4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE s uuid;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,child_price)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-08-01','2026-08-31',1796.25) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price)
    SELECT s, id, CASE code WHEN 'DBL' THEN 7185 WHEN 'TBL' THEN 10777.50 END FROM public.room_types WHERE code IN ('DBL','TBL');
END $$;

-- ---------------- sales: sees sell only, quotes, creates reservation
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; n int; q jsonb; res jsonb; sid uuid;
BEGIN
  SELECT count(*) INTO n FROM public.stay_rates WHERE kind='cost';
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=0 THEN 'PASS' ELSE 'FAIL' END)||' 02 sales cannot read cost rates',true);
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-08-01','2026-08-04','','EGP');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN (q->'sell'->'TBL'->>'avg')::numeric=10777.50 AND (q->'sell'->'_child'->>'total')::numeric=5388.75
     AND q->'cost' = 'null'::jsonb AND (q->>'cost_found')::boolean THEN 'PASS' ELSE 'FAIL' END)||' 03 quote: room prices per night, child 3 nights, cost hidden but found ('||coalesce(q->'sell'->'TBL'->>'avg','-')||')',true);
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-08-30','2026-09-02','','EGP');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN NOT (q->'sell'->'TBL'->>'complete')::boolean AND jsonb_array_length(q->'issues')>0 THEN 'PASS' ELSE 'FAIL' END)||' 04 nights without a season are flagged (no invented price)',true);
  res := public.reservation_create(current_setting('t.c')::uuid,'agency','wael mohammed',3,1);
  PERFORM set_config('t.res',res->>'id',true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN res->>'ref' ~ '^R26-[0-9]{5}$' THEN 'PASS' ELSE 'FAIL' END)||' 05 reservation created '||(res->>'ref'),true);
  sid := public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-01','2026-08-04','','EGP',
           jsonb_build_array(jsonb_build_object('room_type_id',current_setting('t.tbl'),'qty',1)), 1);
  PERFORM set_config('t.s1',sid::text,true);
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id=sid AND sell_total=37721.25 AND cost_total IS NULL;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 06 stay total (10777.50+1796.25)×3 = 37721.25; cost hidden from sales',true);
  ok:=false; BEGIN
    PERFORM public.reservation_add_stay((res->>'id')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-10','2026-08-13','','EGP',
           jsonb_build_array(jsonb_build_object('room_type_id',current_setting('t.tbl'),'qty',1,'sell_unit',9500)), 0, NULL, 0, 0, '', 'عرض خاص');
  EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 07 sales cannot sell below the approved rate',true);
END $$;

-- ---------------- general manager: sees cost, approves a lower price with a reason
SELECT set_config('request.jwt.claim.sub','b4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE n int; sid uuid; ok boolean;
BEGIN
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id=current_setting('t.s1')::uuid AND cost_total=34627.50;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 08 cost (9885+1657.50)×3 = 34627.50 visible to GM',true);
  ok:=false; BEGIN
    PERFORM public.reservation_add_stay(current_setting('t.res')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-10','2026-08-13','','EGP',
           jsonb_build_array(jsonb_build_object('room_type_id',current_setting('t.tbl'),'qty',1,'sell_unit',9500)));
  EXCEPTION WHEN check_violation THEN ok:=true; END;
  sid := public.reservation_add_stay(current_setting('t.res')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid, '2026-08-10','2026-08-13','','EGP',
           jsonb_build_array(jsonb_build_object('room_type_id',current_setting('t.tbl'),'qty',1,'sell_unit',9500)), 0, NULL, 0, 0, '', 'سعر شركة لا فيه الخاص');
  PERFORM set_config('t.s2',sid::text,true);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok AND sid IS NOT NULL THEN 'PASS' ELSE 'FAIL' END)||' 09 lower price needs a written reason; approved with reason',true);
END $$;

-- ---------------- rate change does not touch booked lines (GM edits the sell price)
SELECT set_config('request.jwt.claim.sub','b4444444-4444-4444-8444-444444444444',true);
UPDATE public.stay_rate_rooms SET weekday_price = 12000 WHERE rate_id IN (SELECT id FROM public.stay_rates WHERE kind='sell' AND accommodation_id=current_setting('t.x')::uuid);
DO $$ DECLARE v numeric; p numeric;
BEGIN
  SELECT sell_unit INTO v FROM public.reservation_stay_rooms WHERE stay_id=current_setting('t.s1')::uuid;
  SELECT max(weekday_price) INTO p FROM public.stay_rate_rooms WHERE rate_id IN (SELECT id FROM public.stay_rates WHERE kind='sell' AND accommodation_id=current_setting('t.x')::uuid);
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v=10777.50 AND p=12000 THEN 'PASS' ELSE 'FAIL' END)||' 10 price frozen on the booking after rate change ('||v||', rate now '||p||')',true);
END $$;

-- ---------------- submit, confirm, cancel
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE ok boolean; st text;
BEGIN
  PERFORM public.reservation_set_status(current_setting('t.res')::uuid,'submit');
  SELECT status INTO st FROM public.reservations WHERE id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='pending_confirmation' THEN 'PASS' ELSE 'FAIL' END)||' 11 submitted → pending confirmation',true);
  ok:=false; BEGIN PERFORM public.reservation_line_status('stay',current_setting('t.s1')::uuid,'confirmed','HC-1'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 12 sales cannot confirm with the hotel',true);
  ok:=false; BEGIN PERFORM public.reservation_remove_draft_line('stay',current_setting('t.s1')::uuid); EXCEPTION WHEN insufficient_privilege OR check_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 13 submitted lines cannot be deleted',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE ok boolean; st text;
BEGIN
  ok:=false; BEGIN PERFORM public.reservation_line_status('stay',current_setting('t.s1')::uuid,'confirmed',''); EXCEPTION WHEN check_violation THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 14 hotel confirmation number required',true);
  PERFORM public.reservation_line_status('stay',current_setting('t.s1')::uuid,'confirmed','HC-1');
  SELECT status INTO st FROM public.reservations WHERE id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='pending_confirmation' THEN 'PASS' ELSE 'FAIL' END)||' 15 partly confirmed stays pending',true);
  PERFORM public.reservation_line_status('stay',current_setting('t.s2')::uuid,'confirmed','HC-2');
  SELECT status INTO st FROM public.reservations WHERE id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='confirmed' THEN 'PASS' ELSE 'FAIL' END)||' 16 all lines confirmed → reservation confirmed',true);
  ok:=false; BEGIN PERFORM public.reservation_line_status('stay',current_setting('t.s2')::uuid,'cancelled','','العميل ألغى'); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 17 cancelling a confirmed line needs cancellation approval',true);
  ok:=false; BEGIN
    PERFORM public.reservation_add_transfer(current_setting('t.res')::uuid, current_setting('t.tr')::uuid,'2026-08-01',NULL,'القاهرة','العين السخنة',NULL,4,'EGP',600);
  EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 18 manual transfer price without a rate needs approval',true);
  PERFORM set_config('t.t1', public.reservation_add_transfer(current_setting('t.res')::uuid, current_setting('t.tr')::uuid,'2026-08-02',NULL,' القاهرة ','طابا',NULL,69,'EGP')::text, true);
  SELECT status INTO st FROM public.reservations WHERE id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='pending_confirmation' THEN 'PASS' ELSE 'FAIL' END)||' 19 new line on a confirmed booking → pending again',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b4444444-4444-4444-8444-444444444444',true);
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id=current_setting('t.t1')::uuid AND sell_total=36225 AND cost_total IS NULL;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 20 transfer 69 × 525 = 36225, cost pending (not invented)',true);
  PERFORM public.reservation_line_status('stay',current_setting('t.s2')::uuid,'cancelled','','العميل ألغى الإقامة الثانية',500);
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id=current_setting('t.s2')::uuid AND status='cancelled' AND sell_total=500;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 21 cancelled line keeps history and counts only its fee',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE n int;
BEGIN
  PERFORM public.reservation_set_cost('transfer', current_setting('t.t1')::uuid, '{"cost_per_seat":450}', 'سعر ايوتا المتفق عليه');
  SELECT count(*) INTO n FROM public.reservation_line_totals WHERE line_id=current_setting('t.t1')::uuid AND cost_total=31050;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 22 contracting records transfer cost 69 × 450 = 31050',true);
END $$;

-- ---------------- pricing request: sales → contracting → sales
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE v text; ok boolean;
BEGIN
  INSERT INTO public.pricing_requests(ref,customer_party_id,hotel_name,check_in,check_out,rooms,adults,status)
  VALUES ('', current_setting('t.c')::uuid, 'فندق غير متعاقد', '2026-09-01','2026-09-04','{"DBL":2}', 4, 'accepted')
  RETURNING id::text INTO v;
  PERFORM set_config('t.pr',v,true);
  SELECT status||' '||ref INTO v FROM public.pricing_requests WHERE id=current_setting('t.pr')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN v ~ '^new PR-[0-9]{5}$' THEN 'PASS' ELSE 'FAIL' END)||' 23 request created as new with generated ref ('||v||')',true);
  ok:=false; BEGIN
    PERFORM public.pricing_request_add_offer(current_setting('t.pr')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'EGP','',
      '2026-09-01','2026-09-03','2026-11-30', '{"DBL":5000}', NULL, '{"DBL":6000}', NULL);
  EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 24 sales cannot price requests',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE st text; opt uuid;
BEGIN
  PERFORM public.pricing_request_transition(current_setting('t.pr')::uuid,'start');
  opt := public.pricing_request_add_offer(current_setting('t.pr')::uuid, current_setting('t.x')::uuid, current_setting('t.h')::uuid,'EGP','',
      '2026-09-01','2026-09-03','2026-11-30', '{"DBL":5000}', NULL, '{"DBL":6000}', NULL,'عرض الفندق');
  PERFORM set_config('t.opt',opt::text,true);
  SELECT status INTO st FROM public.pricing_requests WHERE id=current_setting('t.pr')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='priced' THEN 'PASS' ELSE 'FAIL' END)||' 25 contracting prices the request',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE st text; q jsonb;
BEGIN
  PERFORM public.pricing_request_transition(current_setting('t.pr')::uuid,'accept','العميل وافق',current_setting('t.opt')::uuid);
  SELECT status INTO st FROM public.pricing_requests WHERE id=current_setting('t.pr')::uuid;
  q := public.quote_stay(current_setting('t.x')::uuid, current_setting('t.h')::uuid, current_setting('t.c')::uuid, '2026-09-01','2026-09-04','','EGP');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='accepted' AND q->'sell'->'_scopes' ? 'customer' AND (q->'sell'->'DBL'->>'avg')::numeric=6000
     THEN 'PASS' ELSE 'FAIL' END)||' 26 accepted price saved as customer-specific rate and reused by quotes',true);
END $$;

-- ---------------- search, history, completion
DO $$ DECLARE n int;
BEGIN
  SELECT count(*) INTO n FROM public.search_reservations('wael');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 27 search by lead guest',true);
  SELECT count(*) INTO n FROM public.search_reservations('HC-2');
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n=1 THEN 'PASS' ELSE 'FAIL' END)||' 28 search by hotel confirmation number',true);
  SELECT count(*) INTO n FROM public.reservation_events WHERE reservation_id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN n>=9 THEN 'PASS' ELSE 'FAIL' END)||' 29 history kept ('||n||' events)',true);
END $$;
SELECT set_config('request.jwt.claim.sub','b2222222-2222-4222-8222-222222222222',true);
DO $$ DECLARE st text;
BEGIN
  PERFORM public.reservation_line_status('transfer',current_setting('t.t1')::uuid,'confirmed','');
  PERFORM public.reservation_set_status(current_setting('t.res')::uuid,'complete');
  SELECT r.status || '/' || (SELECT s.status FROM public.reservation_stays s WHERE s.id=current_setting('t.s1')::uuid) INTO st FROM public.reservations r WHERE r.id=current_setting('t.res')::uuid;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN st='completed/completed' THEN 'PASS' ELSE 'FAIL' END)||' 30 past reservation completed with its lines ('||st||')',true);
END $$;
RESET ROLE;
SET LOCAL ROLE anon;
DO $$ DECLARE ok boolean;
BEGIN
  ok:=false; BEGIN PERFORM public.reservation_create(current_setting('t.c')::uuid); EXCEPTION WHEN insufficient_privilege THEN ok:=true; END;
  PERFORM set_config('t.r',current_setting('t.r')||E'\n'||(CASE WHEN ok THEN 'PASS' ELSE 'FAIL' END)||' 31 anonymous cannot create reservations',true);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'PHASE3 RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
