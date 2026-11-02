-- Supplier link: the team makes a link; the supplier (anon, no login) sees the request without prices,
-- uploads the visa into its own folder only, and that confirms the booking. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','e8111111-1111-4111-8111-111111111111','authenticated','authenticated','sl.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e8222222-2222-4222-8222-222222222222','authenticated','authenticated','sl.fin@test.invalid','{"full_name":"Finance"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','e8333333-3333-4333-8333-333333333333','authenticated','authenticated','sl.purch@test.invalid','{"full_name":"Contracting"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('e8111111-1111-4111-8111-111111111111','sales'), ('e8222222-2222-4222-8222-222222222222','finance'),
 ('e8333333-3333-4333-8333-333333333333','purchasing');
INSERT INTO public.parties(code,name,category_id,is_customer,default_currency) SELECT '', 'SL شركة كريديت', id, true, 'EGP' FROM public.party_categories WHERE code_prefix='TA';
SELECT set_config('t.cc',(SELECT id::text FROM public.parties WHERE name='SL شركة كريديت'),true);
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.stage(_r text) RETURNS text LANGUAGE sql SECURITY DEFINER AS $$ SELECT stage FROM public.hotel_bookings WHERE reservation_id = _r::uuid $$;
GRANT EXECUTE ON FUNCTION pg_temp.ok(text, boolean, text), pg_temp.err(text), pg_temp.stage(text) TO anon;
SET LOCAL ROLE authenticated;

SELECT set_config('request.jwt.claim.sub','e8333333-3333-4333-8333-333333333333',true);
SELECT set_config('t.s', public.service_supplier_save(NULL, 'SL Visa Co', '0101 777 4444', '', false,
  '[{"kind":"visa","countries":["السعودية"]}]')::text, true);
SELECT set_config('request.jwt.claim.sub','e8222222-2222-4222-8222-222222222222',true);
DO $$ BEGIN PERFORM public.customer_set_credit(current_setting('t.cc')::uuid, 'credit', 20000); END $$;
SELECT set_config('request.jwt.claim.sub','e8111111-1111-4111-8111-111111111111',true);
SELECT set_config('t.v', (public.service_booking_create(current_setting('t.s')::uuid, 'visa', 'تأشيرة السعودية', ops_private.hb_today() + 10,
  '{"country":"السعودية","seat_cost":"1500","seat_sell":"1800"}', 2, '["MONA ALI","AHMED ALI"]', 'EGP', 3000, 3600, current_setting('t.cc')::uuid, NULL, ''))->>'id', true);
SELECT set_config('t.tok', public.supplier_link_get(current_setting('t.v')::uuid), true);
SELECT pg_temp.ok('01 the same link comes back for the booking', public.supplier_link_get(current_setting('t.v')::uuid) = current_setting('t.tok'));

-- the supplier, no login
RESET ROLE;
SET LOCAL ROLE anon;
SELECT set_config('request.jwt.claim.sub', '', true);
SELECT pg_temp.ok('02 the supplier sees the request and the names, never the prices',
  (public.supplier_link_view(current_setting('t.tok'))->'people') = '["MONA ALI", "AHMED ALI"]'::jsonb
  AND NOT (public.supplier_link_view(current_setting('t.tok'))->'service'->'details') ? 'seat_cost'
  AND (public.supplier_link_view(current_setting('t.tok'))::text NOT LIKE '%3600%'));
SELECT pg_temp.ok('03 a wrong token shows nothing',
  pg_temp.err($q$SELECT public.supplier_link_view('0000')$q$) LIKE '%مش شغال%');
SELECT pg_temp.ok('04 the supplier cannot upload outside its own folder',
  pg_temp.err(format($q$INSERT INTO storage.objects(bucket_id, name) VALUES ('booking-docs', %L)$q$, current_setting('t.v') || '/x.pdf')) IS NOT NULL
  AND pg_temp.err($q$INSERT INTO storage.objects(bucket_id, name) VALUES ('booking-docs', 's/000000000000000000000000000000000000000000000000/x.pdf')$q$) IS NOT NULL);
SELECT pg_temp.ok('05 the supplier uploads the visa into its folder',
  pg_temp.err(format($q$INSERT INTO storage.objects(bucket_id, name) VALUES ('booking-docs', %L)$q$, 's/' || current_setting('t.tok') || '/visa.pdf')) IS NULL);
SELECT pg_temp.ok('06 submitting the visa confirms the booking',
  (public.supplier_link_submit(current_setting('t.tok'), 'SA-998877',
     jsonb_build_array(jsonb_build_object('path', 's/' || current_setting('t.tok') || '/visa.pdf', 'file_name', 'visa.pdf', 'mime', 'application/pdf')), 'تمام')->>'confirmed')::boolean
  AND pg_temp.stage(current_setting('t.v')) = 'confirmed');
SELECT pg_temp.ok('07 the supplier cannot call staff functions',
  pg_temp.err(format('SELECT public.supplier_link_get(%L)', current_setting('t.v'))) IS NOT NULL
  AND pg_temp.err(format('SELECT public.booking_docs(%L)', current_setting('t.v'))) IS NOT NULL);

RESET ROLE;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','e8111111-1111-4111-8111-111111111111',true);
SELECT pg_temp.ok('08 the team sees the visa as «من المورد» and the confirmation number',
  (SELECT count(*) FROM jsonb_array_elements(public.booking_docs(current_setting('t.v')::uuid)->'files') f
    WHERE f->>'doc_kind' = 'result' AND f->>'via' = 'supplier') = 1
  AND (public.hotel_booking_detail(current_setting('t.v')::uuid)->>'hotel_confirmation_no') = 'SA-998877');

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
