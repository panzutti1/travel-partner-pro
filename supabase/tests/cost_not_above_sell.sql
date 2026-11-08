-- Cost never above the selling price (owner's decision 2026-11-08). ROLLBACK-ONLY.
-- The guard is a deferred constraint trigger; SET CONSTRAINTS ALL IMMEDIATE makes it fire per statement here.
-- Hotel weekend = Thu+Fri. Sell Aug: DBL 2000 / weekend 2500. Cost Aug: DBL 1500 / 1900.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e1111111-1111-4111-8111-111111111111','authenticated','authenticated','cs.sales@test.invalid','{"full_name":"Sales"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e3333333-3333-4333-8333-333333333333','authenticated','authenticated','cs.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e4444444-4444-4444-8444-444444444444','authenticated','authenticated','cs.gm@test.invalid','{"full_name":"GM"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e1111111-1111-4111-8111-111111111111','sales'), ('e3333333-3333-4333-8333-333333333333','purchasing'), ('e4444444-4444-4444-8444-444444444444','general_manager');
INSERT INTO public.parties(code,name,category_id,is_customer) SELECT '', 'H عميل', id, true FROM public.party_categories WHERE code_prefix='TA';
INSERT INTO public.parties(code,name,category_id,is_supplier,supplier_types) SELECT '', 'H Sea View Hotel', id, true, '{hotel}' FROM public.party_categories WHERE code_prefix='HTL';
INSERT INTO public.accommodations(code,name,contract_mode,supplier_party_id,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'H Sea View', 'contracted', p.id, (SELECT id FROM public.destinations WHERE name='الغردقة'), 4, 'TH-901', 'CRH-901' FROM public.parties p WHERE p.name='H Sea View Hotel';
INSERT INTO public.accommodations(code,name,contract_mode,destination_id,stars,tax_id,commercial_registration)
  SELECT '', 'H No Rates', 'on_request', (SELECT id FROM public.destinations WHERE name='الغردقة'), 5, 'TH-902', 'CRH-902';
-- hotel documents fixture (required before cost prices since 2026-10-27)
INSERT INTO storage.objects(bucket_id, name) SELECT 'hotel-documents', a.id || '/' || k || '/test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('H Sea View');
INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name)
  SELECT a.id, k, a.id || '/' || k || '/test.pdf', 'test.pdf'
  FROM public.accommodations a, unnest(ARRAY['commercial_register','tax_card','contract']) k WHERE a.name IN ('H Sea View');
SELECT set_config('t.c',(SELECT id::text FROM public.parties WHERE name='H عميل'),true);
SELECT set_config('t.h',(SELECT id::text FROM public.parties WHERE name='H Sea View Hotel'),true);
SELECT set_config('t.x',(SELECT id::text FROM public.accommodations WHERE name='H Sea View'),true);
SELECT set_config('t.dbl',(SELECT id::text FROM public.room_types WHERE code='DBL'),true);
SELECT set_config('t.tbl',(SELECT id::text FROM public.room_types WHERE code='TBL'),true);
SELECT set_config('t.gov',(SELECT id::text FROM public.governorates WHERE name='البحر الأحمر'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.rooms(_dbl int, _tbl int) RETURNS jsonb LANGUAGE sql AS $$
  SELECT jsonb_agg(x) FROM (SELECT jsonb_build_object('room_type_id', current_setting('t.dbl'), 'qty', _dbl) x WHERE _dbl > 0
                            UNION ALL SELECT jsonb_build_object('room_type_id', current_setting('t.tbl'), 'qty', _tbl) WHERE _tbl > 0) q $$;
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ DECLARE c uuid; s uuid; ok boolean; msg text;
  dbl uuid := current_setting('t.dbl')::uuid;
BEGIN
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to,meal_plan)
  VALUES ('cost',current_setting('t.x')::uuid,current_setting('t.h')::uuid,'EGP','2026-08-01','2026-08-31','BB') RETURNING id INTO c;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES (c,dbl,1500,1900);
  INSERT INTO public.stay_rates(kind,accommodation_id,currency,valid_from,valid_to,meal_plan,cost_rate_id)
  VALUES ('sell',current_setting('t.x')::uuid,'EGP','2026-08-01','2026-08-31','BB',c) RETURNING id INTO s;
  INSERT INTO public.stay_rate_rooms(rate_id,room_type_id,weekday_price,weekend_price) VALUES (s,dbl,2000,2500);
  PERFORM pg_temp.ok('01 cost below sell saves', true);

  ok := false;
  BEGIN INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price) VALUES (c,dbl,'2026-08-10',16000);
  EXCEPTION WHEN check_violation THEN ok := true; msg := SQLERRM; END;
  PERFORM pg_temp.ok('02 a cost special date above the sell price is refused', ok AND msg LIKE 'التكلفة (16000%أعلى من سعر البيع (2000%', msg);

  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price) VALUES (c,dbl,'2026-08-10',2000);
  PERFORM pg_temp.ok('03 cost equal to the sell price saves', true);

  ok := false;
  BEGIN UPDATE public.stay_rate_rooms SET weekend_price = 2600 WHERE rate_id = c AND room_type_id = dbl;
  EXCEPTION WHEN check_violation THEN ok := true; msg := SQLERRM; END;
  PERFORM pg_temp.ok('04 a cost weekend price above the sell weekend price is refused', ok AND msg LIKE '%2600%2500%', msg);

  ok := false;
  BEGIN UPDATE public.stay_rate_rooms SET weekday_price = 1400 WHERE rate_id = s AND room_type_id = dbl;
  EXCEPTION WHEN check_violation THEN ok := true; msg := SQLERRM; END;
  PERFORM pg_temp.ok('05 lowering the sell price under the cost is refused', ok AND msg LIKE 'سعر البيع (1400%أقل من التكلفة (1500%', msg);

  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price) VALUES (s,dbl,'2026-08-11',2600);
  INSERT INTO public.stay_rate_dates(rate_id,room_type_id,rate_date,price) VALUES (c,dbl,'2026-08-11',2400);
  ok := false;
  BEGIN DELETE FROM public.stay_rate_dates WHERE rate_id = s AND rate_date = '2026-08-11';
  EXCEPTION WHEN check_violation THEN ok := true; msg := SQLERRM; END;
  PERFORM pg_temp.ok('06 removing a sell special date that would leave the cost above is refused', ok, msg);

  ok := false;
  BEGIN UPDATE public.stay_rates SET status = 'archived' WHERE id = s;
    UPDATE public.stay_rate_rooms SET weekday_price = 9000 WHERE rate_id = c AND room_type_id = dbl; ok := true;
  EXCEPTION WHEN others THEN msg := SQLERRM; END;
  PERFORM pg_temp.ok('07 an archived sell season no longer limits the cost', ok, msg);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'COST NOT ABOVE SELL RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
