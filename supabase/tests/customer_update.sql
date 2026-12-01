-- rollback-only: «تعديل العميل» saves the same data «عميل جديد» takes, and keeps the old rules.
DO $$
DECLARE gm uuid; ed uuid; c jsonb; pid uuid; ind uuid; ok text := ''; r record; n int;
BEGIN
  SELECT a.user_id INTO gm FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   WHERE p.is_active AND a.role_code = 'general_manager' LIMIT 1;
  -- an editor who may not change the kind
  SELECT a.user_id INTO ed FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
   JOIN public.access_permissions g ON g.role_code = a.role_code AND g.permission = 'customers.edit'
   WHERE p.is_active AND NOT EXISTS (SELECT 1 FROM public.access_assignments b JOIN public.access_permissions h
          ON h.role_code = b.role_code WHERE b.user_id = a.user_id AND h.permission IN ('customers.classify', 'receipts.create'))
   LIMIT 1;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);

  c := public.customer_create('travel_agency', 'شركة اختبار التعديل ' || gen_random_uuid(), '01011112222',
         '{"phone2":"01033334444","email":"a@x.com","address":"القاهرة","legal_name":"قانوني","tax_id":"111",
           "contact_name":"سامي","contact_phone":"01055556666","contact_job":"مدير","notes":"ن"}'::jsonb);
  pid := (c->>'id')::uuid;
  PERFORM public.party_key_contacts_save(pid, '{"gm":{"name":"المدير","phone":"01077778888"}}'::jsonb, NULL);

  c := public.customer_update(pid, 'authority', 'هيئة اختبار ' || gen_random_uuid(), '01099990000',
         '{"phone2":"","email":"b@y.com","address":"الجيزة","legal_name":"","tax_id":"222",
           "contact_name":"منى","contact_phone":"","contact_job":"","notes":"",
           "gm_name":"","gm_phone":"","acc_name":"محاسب","acc_phone":"01012121212"}'::jsonb,
         '{"payment_terms_days":"15"}'::jsonb);
  SELECT * INTO r FROM public.parties WHERE id = pid;
  IF r.org_kind <> 'authority' OR r.company_type IS NOT NULL THEN RAISE EXCEPTION 'FAIL kind %/%', r.org_kind, r.company_type; END IF;
  IF r.address <> 'الجيزة' OR r.legal_name <> '' OR r.tax_id <> '222' OR r.notes <> '' OR r.payment_terms_days <> 15 THEN
    RAISE EXCEPTION 'FAIL party fields'; END IF;
  ok := ok || 'party fields + kind; ';
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_active AND is_primary AND role IS NULL
                  AND phone = '01099990000' AND email = 'b@y.com') THEN RAISE EXCEPTION 'FAIL main contact'; END IF;
  SELECT count(*) INTO n FROM public.party_contacts WHERE party_id = pid AND is_active AND is_primary;
  IF n <> 1 THEN RAISE EXCEPTION 'FAIL primaries %', n; END IF;
  IF EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_active AND notes = 'رقم تاني / واتساب') THEN
    RAISE EXCEPTION 'FAIL phone2 not cleared'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_active AND department = 'management'
                  AND role IS NULL AND name = 'منى' AND phone = '') THEN RAISE EXCEPTION 'FAIL contact person'; END IF;
  IF EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_active AND role = 'gm') THEN
    RAISE EXCEPTION 'FAIL gm not cleared'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_active AND role = 'accountant'
                  AND name = 'محاسب') THEN RAISE EXCEPTION 'FAIL accountant'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND NOT is_active AND notes = 'رقم تاني / واتساب') THEN
    RAISE EXCEPTION 'FAIL phone2 deleted instead of deactivated'; END IF;
  ok := ok || 'contacts; ';

  -- a person stays a person
  c := public.customer_create('individual', 'فرد اختبار ' || gen_random_uuid(), '01131313131', '{}'::jsonb);
  ind := (c->>'id')::uuid;
  BEGIN
    PERFORM public.customer_update(ind, 'travel_agency', 'x y', '01131313131', '{}'::jsonb, '{}'::jsonb);
    RAISE EXCEPTION 'FAIL person became a company';
  EXCEPTION WHEN check_violation THEN ok := ok || 'person stays; ';
  END;
  PERFORM public.customer_update(ind, 'individual', 'فرد اتعدل', '01131313132', '{"email":"p@x.com"}'::jsonb, '{}'::jsonb);
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = ind AND is_active AND is_primary
                  AND name = 'فرد اتعدل' AND phone = '01131313132') THEN RAISE EXCEPTION 'FAIL person contact'; END IF;
  ok := ok || 'person edited; ';

  -- an editor without classify / finance rights
  IF ed IS NOT NULL THEN
    PERFORM set_config('request.jwt.claims', json_build_object('sub', ed, 'role', 'authenticated')::text, true);
    BEGIN
      PERFORM public.customer_update(pid, 'travel_agency', r.name, '01099990000', '{}'::jsonb, '{}'::jsonb);
      RAISE EXCEPTION 'FAIL editor changed the kind';
    EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'kind = GM only; ';
    END;
    BEGIN
      PERFORM public.customer_update(pid, 'authority', r.name, '01099990000', '{}'::jsonb, '{"credit_limit":"5000"}'::jsonb);
      RAISE EXCEPTION 'FAIL editor set the credit limit';
    EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'credit = finance only; ';
    END;
    PERFORM public.customer_update(pid, 'authority', r.name, '01099990000', '{"address":"أسوان"}'::jsonb, '{}'::jsonb);
    IF (SELECT address FROM public.parties WHERE id = pid) <> 'أسوان' THEN RAISE EXCEPTION 'FAIL editor save'; END IF;
    ok := ok || 'editor saves';
  ELSE
    ok := ok || '(no plain editor to test)';
  END IF;
  PERFORM set_config('t.r', ok, true);
END $$;
DO $$ BEGIN RAISE EXCEPTION 'RESULT:%', current_setting('t.r'); END $$;
