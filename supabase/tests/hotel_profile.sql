-- Hotel display page («صفحة الفندق للعرض»): details, amenities, location, gallery and cover. ROLLBACK-ONLY.
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','f5111111-1111-4111-8111-111111111111','authenticated','authenticated','hp.contract@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','f5222222-2222-4222-8222-222222222222','authenticated','authenticated','hp.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES
 ('f5111111-1111-4111-8111-111111111111','purchasing'), ('f5222222-2222-4222-8222-222222222222','sales');
INSERT INTO public.accommodations(code,name,contract_mode,stars,tax_id,commercial_registration)
  VALUES ('', 'HP Palm', 'contracted', 5, 'THP-1', 'CRHP-1');
SELECT set_config('t.h',(SELECT id::text FROM public.accommodations WHERE name='HP Palm'),true);
INSERT INTO storage.objects(bucket_id, name) VALUES
  ('hotel-photos', current_setting('t.h') || '/photo-a.jpg'), ('hotel-photos', current_setting('t.h') || '/photo-b.jpg');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN coalesce(_cond, false) THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
CREATE FUNCTION pg_temp.err(_sql text) RETURNS text LANGUAGE plpgsql AS $$ BEGIN EXECUTE _sql; RETURN NULL; EXCEPTION WHEN OTHERS THEN RETURN SQLERRM; END $$;
CREATE FUNCTION pg_temp.cover() RETURNS text LANGUAGE sql SECURITY DEFINER AS $$
  SELECT cover_path FROM public.accommodations WHERE id = current_setting('t.h')::uuid $$;

SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('01 sales cannot edit the hotel details',
  pg_temp.err(format($f$SELECT public.hotel_profile_save(%L, '{"description":"x"}')$f$, current_setting('t.h'))) LIKE '%للتعاقدات%');

SELECT set_config('request.jwt.claim.sub', 'f5111111-1111-4111-8111-111111111111', true);
SELECT pg_temp.ok('02 contracting saves description, amenities (deduped), location and times',
  (SELECT p->>'description' = 'فندق على البحر' AND p->'amenities' = '["beach", "pool", "wifi"]'::jsonb
          AND (p->>'latitude')::numeric = 27.2579 AND p->>'check_in_time' = '14:00' AND p->>'highlights' = 'على البحر'
     FROM public.hotel_profile_save(current_setting('t.h')::uuid,
       '{"description":" فندق على البحر ","highlights":"على البحر","amenities":["wifi","pool","beach","wifi"],"latitude":27.2579,"longitude":33.8116,"check_in_time":"14:00","check_out_time":"12:00"}') p));
SELECT pg_temp.ok('03 a bad amenity key and half a location are refused',
  pg_temp.err(format($f$SELECT public.hotel_profile_save(%L, '{"amenities":["Wi Fi!"]}')$f$, current_setting('t.h'))) LIKE '%المميزات%'
  AND pg_temp.err(format($f$SELECT public.hotel_profile_save(%L, '{"latitude":27}')$f$, current_setting('t.h'))) LIKE '%الطول والعرض%');
SELECT pg_temp.ok('04 keys left out are kept',
  (SELECT p->>'description' = 'فندق على البحر' AND p->>'check_out_time' = '12:00'
     FROM public.hotel_profile_save(current_setting('t.h')::uuid, '{"map_url":"https://maps.app.goo.gl/abc"}') p));

SELECT pg_temp.ok('05 a photo outside the hotel folder or not uploaded is refused',
  pg_temp.err(format($f$SELECT public.hotel_photo_add(%L, 'other/x.jpg')$f$, current_setting('t.h'))) LIKE '%مسار%'
  AND pg_temp.err(format($f$SELECT public.hotel_photo_add(%L, %L)$f$, current_setting('t.h'), current_setting('t.h') || '/nope.jpg')) LIKE '%مترفعتش%');
SELECT set_config('t.a', public.hotel_photo_add(current_setting('t.h')::uuid, current_setting('t.h') || '/photo-a.jpg', 'الواجهة')::text, true);
SELECT set_config('t.b', public.hotel_photo_add(current_setting('t.h')::uuid, current_setting('t.h') || '/photo-b.jpg', 'الدبل',
  (SELECT id FROM public.room_types WHERE code = 'DBL'))::text, true);
SELECT pg_temp.ok('06 the first photo becomes the cover; the gallery keeps the order and the room',
  pg_temp.cover() = current_setting('t.h') || '/photo-a.jpg'
  AND (SELECT jsonb_array_length(p->'photos') = 2 AND p->'photos'->0->>'caption' = 'الواجهة' AND p->'photos'->1->>'room' IS NOT NULL
         FROM public.hotel_profile(current_setting('t.h')::uuid) p));
SELECT public.hotel_photos_order(current_setting('t.h')::uuid, ARRAY[current_setting('t.b')::uuid, current_setting('t.a')::uuid]);
SELECT public.hotel_photo_set(current_setting('t.b')::uuid, '{"cover":true}');
SELECT pg_temp.ok('07 reorder and set cover',
  pg_temp.cover() = current_setting('t.h') || '/photo-b.jpg'
  AND (SELECT p->'photos'->0->>'id' = current_setting('t.b') FROM public.hotel_profile(current_setting('t.h')::uuid) p));
SELECT public.hotel_photo_set(current_setting('t.b')::uuid, '{"active":false}');
SELECT pg_temp.ok('08 hiding the cover photo moves the cover to the next one; nothing is deleted',
  pg_temp.cover() = current_setting('t.h') || '/photo-a.jpg'
  AND (SELECT jsonb_array_length(p->'photos') = 1 FROM public.hotel_profile(current_setting('t.h')::uuid) p)
  AND (SELECT count(*) = 2 FROM public.accommodation_photos WHERE accommodation_id = current_setting('t.h')::uuid));

SELECT set_config('request.jwt.claim.sub', 'f5222222-2222-4222-8222-222222222222', true);
SELECT pg_temp.ok('09 sales reads the display page (not editable)',
  (SELECT p->>'name' = 'HP Palm' AND NOT (p->>'can_edit')::boolean AND jsonb_array_length(p->'amenities') = 3
     FROM public.hotel_profile(current_setting('t.h')::uuid) p));

DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
