-- Requirements and booking documents: contracting lists, the checklist per traveller, uploads replace,
-- a visa is confirmed only with the visa uploaded. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e7111111-1111-4111-8111-111111111111','authenticated','authenticated','bd.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e7222222-2222-4222-8222-222222222222','authenticated','authenticated','bd.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e7333333-3333-4333-8333-333333333333','authenticated','authenticated','bd.purch@test.invalid','{"full_name":"Contracting"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e7111111-1111-4111-8111-111111111111','sales'), ('e7222222-2222-4222-8222-222222222222','finance'),
 ('e7333333-3333-4333-8333-333333333333','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'BD شركة كريديت', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='TA';
SELECT set_config('t.cc',(SELECT id::text FROM public.parties WHERE name='BD شركة كريديت'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
-- a file in the bucket (the browser uploads it in real life)
CREATE FUNCTION pg_temp.file(_r text, _n text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  INSERT INTO storage.objects(bucket_id, name) VALUES ('booking-docs', _r || '/' || _n) RETURNING name $$;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub','e7333333-3333-4333-8333-333333333333',true);
SELECT set_config('t.s', public.service_supplier_save(NULL, 'BD Visa Co', '0101 777 3333', '', false,
  '[{"kind":"visa","countries":["السعودية"]}]')::text, true);
SELECT public.service_requirement_save('{"kind":"visa","country":"السعودية"}', '[{"label":"كشف حساب بنكي","per":"booking"}]');
SELECT public.service_requirement_save(jsonb_build_object('kind','visa','party_id',current_setting('t.s')), '[{"label":"خطاب جهة العمل","per":"person"}]');

SELECT set_config('request.jwt.claim.sub','e7111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.ok('01 the booking team cannot change requirements',
  pg_temp.err($q$SELECT public.service_requirement_save('{"kind":"visa"}', '[]')$q$) LIKE '%للتعاقدات%');

SELECT set_config('request.jwt.claim.sub','e7222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.customer_set_credit(current_setting('t.cc')::uuid, 'credit', 20000); END $$;
SELECT set_config('request.jwt.claim.sub','e7111111-1111-4111-8111-111111111111',true);
SELECT set_config('t.v', (public.service_booking_create(current_setting('t.s')::uuid, 'visa', 'تأشيرة السعودية', ops_private.hb_today() + 10,
  '{"country":"السعودية","visa_type":"سياحية"}', 2, '["MONA ALI","AHMED ALI"]', 'EGP', 3000, 3600, current_setting('t.cc')::uuid, NULL, ''))->>'id', true);

SELECT pg_temp.ok('02 checklist: general visa papers per traveller + Saudi bank statement + the supplier''s extra',
  (public.booking_docs(current_setting('t.v')::uuid)->>'need')::int = 7
  AND (public.booking_docs(current_setting('t.v')::uuid)->>'have')::int = 0,
  (public.booking_docs(current_setting('t.v')::uuid)->>'need'));

SELECT set_config('t.req', (SELECT x->>'id' FROM jsonb_array_elements(public.booking_docs(current_setting('t.v')::uuid)->'items') x
                            WHERE x->>'label' = 'صورة جواز السفر' AND (x->>'guest_no')::int = 2), true);
SELECT public.booking_doc_add(current_setting('t.v')::uuid, jsonb_build_object('requirement_id', current_setting('t.req'),
  'guest_no', 2, 'path', pg_temp.file(current_setting('t.v'), 'p2.jpg'), 'file_name', 'p2.jpg', 'mime', 'image/jpeg', 'size', 1000));
SELECT public.booking_doc_add(current_setting('t.v')::uuid, jsonb_build_object('requirement_id', current_setting('t.req'),
  'guest_no', 2, 'path', pg_temp.file(current_setting('t.v'), 'p2b.jpg'), 'file_name', 'p2b.jpg'));
SELECT pg_temp.ok('03 uploading again replaces the file; the traveller''s name is kept',
  (public.booking_docs(current_setting('t.v')::uuid)->>'have')::int = 1
  AND (SELECT count(*) FROM jsonb_array_elements(public.booking_docs(current_setting('t.v')::uuid)->'files') f
        WHERE f->>'guest_name' = 'AHMED ALI' AND f->>'file_name' = 'p2b.jpg') = 1);
SELECT pg_temp.ok('04 a file outside the booking''s folder is refused',
  pg_temp.err(format($q$SELECT public.booking_doc_add(%L, '{"path":"x/y.jpg"}')$q$, current_setting('t.v'))) LIKE '%ارفعه تاني%');

SELECT pg_temp.ok('05 the visa can''t be confirmed before the visa is uploaded',
  pg_temp.err(format('SELECT public.hotel_booking_hotel_confirm(%L, %L)', current_setting('t.v'), 'V-1')) LIKE '%ارفع التأشيرة%');
SELECT public.booking_doc_add(current_setting('t.v')::uuid, jsonb_build_object('doc_kind', 'result', 'label', 'التأشيرة',
  'path', pg_temp.file(current_setting('t.v'), 'visa.pdf'), 'file_name', 'visa.pdf', 'mime', 'application/pdf'));
SELECT pg_temp.ok('06 with the visa uploaded it is confirmed',
  pg_temp.err(format('SELECT public.hotel_booking_hotel_confirm(%L, %L)', current_setting('t.v'), 'V-1')) IS NULL
  AND (public.hotel_booking_detail(current_setting('t.v')::uuid)->>'stage') = 'confirmed');

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
