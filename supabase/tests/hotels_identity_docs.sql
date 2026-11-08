-- Hotel identity (tax number / commercial registration), documents and new room types. ROLLBACK-ONLY.
-- 13/13 passed live on 2026-11-08 (papers optional since then).
BEGIN;
INSERT INTO auth.users(instance_id,id,aud,role,email,raw_user_meta_data,created_at,updated_at) VALUES
 ('00000000-0000-0000-0000-000000000000','a3333333-3333-4333-8333-333333333333','authenticated','authenticated','e.purch@test.invalid','{"full_name":"Contracting"}',now(),now()),
 ('00000000-0000-0000-0000-000000000000','a1111111-1111-4111-8111-111111111111','authenticated','authenticated','e.sales@test.invalid','{"full_name":"Sales"}',now(),now());
INSERT INTO public.access_assignments(user_id,role_code) VALUES ('a3333333-3333-4333-8333-333333333333','purchasing'),('a1111111-1111-4111-8111-111111111111','sales');
SELECT set_config('t.r','',true);
CREATE FUNCTION pg_temp.ok(_n text, _cond boolean, _info text DEFAULT '') RETURNS void LANGUAGE sql AS $$
  SELECT set_config('t.r', current_setting('t.r') || E'\n' || CASE WHEN _cond THEN 'PASS ' ELSE 'FAIL ' END || _n || CASE WHEN coalesce(_info,'') <> '' THEN ' (' || _info || ')' ELSE '' END, true) $$;
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','a3333333-3333-4333-8333-333333333333',true);
DO $$ DECLARE ok boolean := false; e text; h uuid; n int; s uuid; rt uuid; k text;
BEGIN
  -- tax number / registration / papers are optional since 2026-11-08 (owner's decision)
  BEGIN INSERT INTO public.accommodations(code,name,contract_mode) VALUES ('','E Paperless','contracted'); ok := true;
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('01 new hotel without tax/CR saves (optional)', ok, e);
  INSERT INTO public.accommodations(code,name,contract_mode,tax_id,commercial_registration) VALUES ('','E Coral','contracted','٢٠٠-٣٠٠-٤٠٠','CR 55 12') RETURNING id INTO h;
  PERFORM set_config('t.h', h::text, true);
  PERFORM pg_temp.ok('02 hotel saved; Arabic digits and dashes normalised', (SELECT tax_key FROM public.accommodations WHERE id=h) = '200300400', (SELECT tax_key||'/'||cr_key FROM public.accommodations WHERE id=h));
  ok := false;
  BEGIN INSERT INTO public.accommodations(code,name,contract_mode,tax_id,commercial_registration) VALUES ('','E Coral Beach Resort','contracted','200 300 400','X1');
  EXCEPTION WHEN unique_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('03 same tax number under another name rejected, names the hotel', ok AND e LIKE '%E Coral%', e);
  ok := false;
  BEGIN INSERT INTO public.accommodations(code,name,contract_mode,tax_id,commercial_registration) VALUES ('','E Other','contracted','999','cr5512');
  EXCEPTION WHEN unique_violation THEN ok := true; GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('04 same commercial registration rejected', ok, e);
  SELECT count(*) INTO n FROM public.hotel_find_duplicates('e coral', '', '', NULL);
  PERFORM pg_temp.ok('05 live duplicate check finds by name / tax', n = 1 AND (SELECT match FROM public.hotel_find_duplicates('', '200300400', '', NULL)) = 'tax');
  ok := false;
  BEGIN UPDATE public.accommodations SET tax_id = '' WHERE id = (SELECT id FROM public.accommodations WHERE name = 'E Paperless'); ok := true;
  EXCEPTION WHEN others THEN NULL; END;
  PERFORM pg_temp.ok('06 an empty tax number is allowed (optional)', ok);
  ok := false;
  BEGIN INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to) VALUES ('cost',h,public.hotel_ensure_supplier(h),'EGP','2027-01-01','2027-01-31'); ok := true;
  EXCEPTION WHEN others THEN GET STACKED DIAGNOSTICS e = MESSAGE_TEXT; END;
  PERFORM pg_temp.ok('07 cost prices allowed before documents (optional)', ok, e);
  FOREACH k IN ARRAY ARRAY['commercial_register','tax_card','contract'] LOOP
    INSERT INTO storage.objects(bucket_id, name, owner) VALUES ('hotel-documents', h || '/' || k || '/f.pdf', auth.uid());
    INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name, mime_type, size_bytes) VALUES (h, k, h || '/' || k || '/f.pdf', 'f.pdf', 'application/pdf', 100);
  END LOOP;
  ok := false;
  BEGIN INSERT INTO public.accommodation_documents(accommodation_id, kind, storage_path, file_name) VALUES (h, 'other', h || '/other/ghost.pdf', 'ghost.pdf');
  EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('08 document row needs an uploaded file', ok);
  PERFORM pg_temp.ok('09 documents complete', cardinality(public.hotel_missing_documents(h)) = 0);
  INSERT INTO public.stay_rates(kind,accommodation_id,supplier_party_id,currency,valid_from,valid_to) VALUES ('cost',h,public.hotel_ensure_supplier(h),'EGP','2026-12-01','2026-12-31') RETURNING id INTO s;
  PERFORM pg_temp.ok('10 cost price allowed after documents; supplier account got the tax number',
    s IS NOT NULL AND (SELECT p.tax_id FROM public.parties p JOIN public.accommodations a ON a.supplier_party_id = p.id WHERE a.id = h) = '٢٠٠-٣٠٠-٤٠٠');
  INSERT INTO public.room_types(code, name_ar, base_occupancy, sort_order, is_active) VALUES ('ZQ9','رباعية تجربة',4,100,true) RETURNING id INTO rt;
  INSERT INTO public.accommodation_room_types(accommodation_id, room_type_id) VALUES (h, rt);
  PERFORM pg_temp.ok('11 contracting adds a new room type and links it', rt IS NOT NULL);
END $$;
SELECT set_config('request.jwt.claim.sub','a1111111-1111-4111-8111-111111111111',true);
DO $$ DECLARE n int; ok boolean := false;
BEGIN
  SELECT count(*) INTO n FROM public.accommodation_documents;
  BEGIN INSERT INTO public.room_types(code, name_ar, base_occupancy, sort_order, is_active) VALUES ('X9','x',2,100,true); EXCEPTION WHEN insufficient_privilege THEN ok := true; END;
  PERFORM pg_temp.ok('12 sales sees no hotel documents and cannot add room types', n = 0 AND ok, n::text);
  PERFORM pg_temp.ok('13 anyone can see what is missing (not the files)', cardinality(public.hotel_missing_documents(current_setting('t.h')::uuid)) = 0);
END $$;
RESET ROLE;
DO $$ BEGIN RAISE EXCEPTION 'RESULTS:%', current_setting('t.r'); END $$;
ROLLBACK;
