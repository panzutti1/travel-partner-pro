-- «إنشاء حجز» customer: company / individual, search by kind, add with name + phone. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','c1111111-1111-4111-8111-111111111111','authenticated','authenticated','cq.sales@test.invalid','{"full_name":"Booker"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','c2222222-2222-4222-8222-222222222222','authenticated','authenticated','cq.hr@test.invalid','{"full_name":"HR"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('c1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'c2222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('01 only the booking team', pg_temp.err($$SELECT public.booking_customer_add('company','CQ بنك','0100 555 0101')$$) LIKE '%فريق الحجز%');
SELECT set_config('request.jwt.claim.sub', 'c1111111-1111-4111-8111-111111111111', true);
DO $$ DECLARE a jsonb; b jsonb; f jsonb; i jsonb; e text;
BEGIN
  a := public.booking_customer_add('company', 'CQ بنك التعمير', '0100 555 0101');
  PERFORM pg_temp.ok('02 a new company: CRP, customer, its phone', a->>'code' LIKE 'CRP-%' AND (a->>'is_individual')::boolean = false
    AND a->>'phone' = '0100 555 0101' AND (a->>'existed')::boolean = false, a::text);
  b := public.booking_customer_add('company', 'cq  بنك التعمير', '0111 000 0000');
  PERFORM pg_temp.ok('03 the same name again returns that company', b->>'id' = a->>'id' AND (b->>'existed')::boolean, b::text);
  f := public.booking_customer_find('company', 'التعمير');
  PERFORM pg_temp.ok('04 search companies by part of the name', jsonb_array_length(f) >= 1 AND f->0->>'id' = a->>'id', f::text);
  PERFORM pg_temp.ok('05 an individual search never lists the company',
    NOT EXISTS (SELECT 1 FROM jsonb_array_elements(public.booking_customer_find('individual', 'التعمير')) x WHERE x->>'id' = a->>'id'));
  i := public.booking_customer_add('individual', 'CQ منى سامي', '01009998877');
  PERFORM pg_temp.ok('06 a new individual: IND', i->>'code' LIKE 'IND-%' AND (i->>'is_individual')::boolean, i::text);
  PERFORM pg_temp.ok('07 same name + phone = the same person', (public.booking_customer_add('individual', 'cq منى سامي', '0100 999 8877'))->>'id' = i->>'id');
  e := pg_temp.err($q$SELECT public.booking_customer_add('individual', 'CQ شخص تاني', '01009998877')$q$);
  PERFORM pg_temp.ok('08 a phone that belongs to another name is refused', e LIKE '%مسجل باسم%', e);
  PERFORM pg_temp.ok('09 search individuals by phone digits', EXISTS (SELECT 1 FROM jsonb_array_elements(public.booking_customer_find('individual', '0100999')) x WHERE x->>'id' = i->>'id'));
  e := pg_temp.err($q$SELECT public.booking_customer_add('company', 'CQ', '12')$q$);
  PERFORM pg_temp.ok('10 a phone is required', e LIKE '%تليفون%', e);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'BOOKING CUSTOMER RESULTS (rolled back):%', current_setting('t.r'); END $$;
ROLLBACK;
