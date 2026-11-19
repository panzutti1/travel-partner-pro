-- «عميل جديد» with its kind and the data we need (owner 2026-11-19). Additive: a new function; the quick
-- add of «إنشاء حجز» (booking_customer_add) is unchanged. On an existing customer only empty fields are filled.
CREATE OR REPLACE FUNCTION ops_private.customer_create(_kind text, _name text, _phone text, _extra jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, ''));
        digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g'); pid uuid; cat uuid;
        p public.parties; existed boolean := false; dup text;
        x jsonb := CASE WHEN jsonb_typeof(_extra) = 'object' THEN _extra ELSE '{}'::jsonb END;
        v_email text := lower(btrim(coalesce(x->>'email', '')));
        v_legal text := left(btrim(coalesce(x->>'legal_name', '')), 200);
        v_tax text := left(btrim(coalesce(x->>'tax_id', '')), 40);
        v_cr text := left(btrim(coalesce(x->>'commercial_registration', '')), 40);
        v_addr text := left(btrim(coalesce(x->>'address', '')), 500);
        v_notes text := left(btrim(coalesce(x->>'notes', '')), 2000);
        v_cname text := left(btrim(coalesce(x->>'contact_name', '')), 120);
        v_cphone text := left(btrim(coalesce(x->>'contact_phone', '')), 40);
        v_cjob text := left(btrim(coalesce(x->>'contact_job', '')), 500);
        v_phone2 text := left(btrim(coalesce(x->>'phone2', '')), 40);
BEGIN
  IF NOT (public.access_can('customers.create') OR public.access_can('hotel_bookings.manage')) THEN
    RAISE EXCEPTION 'مش مسموحلك تضيف عملاء' USING ERRCODE = '42501';
  END IF;
  IF _kind IS NULL OR _kind NOT IN ('company', 'authority', 'individual') THEN
    RAISE EXCEPTION 'اختار نوع العميل: شركة / هيئة / فرد' USING ERRCODE = '22023';
  END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب الاسم' USING ERRCODE = '23514'; END IF;
  IF length(digits) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح' USING ERRCODE = '23514'; END IF;
  IF v_email <> '' AND v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'الإيميل مش مكتوب صح' USING ERRCODE = '23514'; END IF;
  IF v_cphone <> '' AND length(regexp_replace(v_cphone, '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'رقم المسؤول مش صحيح' USING ERRCODE = '23514'; END IF;
  IF v_phone2 <> '' AND length(regexp_replace(v_phone2, '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'الرقم التاني مش صحيح' USING ERRCODE = '23514'; END IF;

  IF _kind = 'individual' THEN
    SELECT q.id, q.name INTO pid, dup FROM public.parties q JOIN public.party_contacts c ON c.party_id = q.id
     WHERE q.is_customer AND q.status = 'active' AND c.is_active AND regexp_replace(c.phone, '\D', '', 'g') = digits
     ORDER BY (q.name_key = public.md_name_key(nm)) DESC, q.created_at LIMIT 1;
    IF pid IS NOT NULL AND public.md_name_key(dup) <> public.md_name_key(nm) THEN
      RAISE EXCEPTION 'الرقم ده مسجل باسم «%»', dup USING ERRCODE = '23505';
    END IF;
    existed := pid IS NOT NULL;
    pid := coalesce(pid, ops_private.ub_person(nm, ph, 'EGP'));
  ELSE
    SELECT * INTO p FROM public.parties
     WHERE NOT is_individual AND name_key = public.md_name_key(nm) AND status = 'active'
     ORDER BY is_customer DESC, created_at LIMIT 1;
    IF p.id IS NOT NULL THEN
      existed := true;
      pid := p.id;
      IF NOT p.is_customer THEN UPDATE public.parties SET is_customer = true WHERE id = pid; END IF;
    ELSE
      SELECT id INTO cat FROM public.party_categories WHERE is_active AND code_prefix = 'CRP' ORDER BY sort_order LIMIT 1;
      IF cat IS NULL THEN RAISE EXCEPTION 'لا يوجد تصنيف «الجهات والمؤسسات» للعملاء' USING ERRCODE = '23514'; END IF;
      INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes, org_kind)
      VALUES ('', left(nm, 200), cat, true, 'EGP', '', CASE WHEN _kind = 'authority' THEN 'authority' END)
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', '', left(ph, 40), v_email, true);
    END IF;
  END IF;

  -- fill what is empty (never overwrite what an existing customer already has)
  UPDATE public.parties t SET
    legal_name = CASE WHEN coalesce(t.legal_name, '') = '' THEN v_legal ELSE t.legal_name END,
    tax_id = CASE WHEN coalesce(t.tax_id, '') = '' THEN v_tax ELSE t.tax_id END,
    commercial_registration = CASE WHEN coalesce(t.commercial_registration, '') = '' THEN v_cr ELSE t.commercial_registration END,
    address = CASE WHEN coalesce(t.address, '') = '' THEN v_addr ELSE t.address END,
    notes = CASE WHEN v_notes <> '' AND (coalesce(t.notes, '') = '' OR t.notes LIKE 'أُضيف من «إنشاء حجز»%') THEN v_notes ELSE t.notes END
  WHERE t.id = pid;
  IF v_email <> '' AND NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pid AND c.is_active AND lower(c.email) = v_email) THEN
    UPDATE public.party_contacts c SET email = v_email
     WHERE c.id = (SELECT c2.id FROM public.party_contacts c2 WHERE c2.party_id = pid AND c2.is_active AND coalesce(c2.email, '') = ''
                    ORDER BY c2.is_primary DESC, c2.created_at LIMIT 1);
    IF NOT FOUND THEN
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'other', '', '', v_email, false);
    END IF;
  END IF;
  IF v_phone2 <> '' AND NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pid AND c.is_active
                                     AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(v_phone2, '\D', '', 'g')) THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, notes, is_primary)
    VALUES (pid, 'other', '', v_phone2, 'رقم تاني / واتساب', false);
  END IF;
  IF _kind <> 'individual' AND (v_cname <> '' OR v_cphone <> '')
     AND NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pid AND c.is_active AND v_cphone <> ''
                      AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(v_cphone, '\D', '', 'g')) THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, notes, is_primary)
    VALUES (pid, 'management', v_cname, v_cphone, v_cjob, false);
  END IF;

  SELECT * INTO p FROM public.parties WHERE id = pid;
  RETURN jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_individual', p.is_individual,
    'kind', ops_private.customer_kind(p), 'existed', existed,
    'phone', coalesce((SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active
                        AND coalesce(c.phone, '') <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1), ph));
END $function$;

CREATE OR REPLACE FUNCTION public.customer_create(_kind text, _name text, _phone text, _extra jsonb)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_create(_kind, _name, _phone, _extra) $function$;
REVOKE ALL ON FUNCTION ops_private.customer_create(text, text, text, jsonb) FROM public, anon;
REVOKE ALL ON FUNCTION public.customer_create(text, text, text, jsonb) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.customer_create(text, text, text, jsonb) TO authenticated;
GRANT USAGE ON SCHEMA ops_private TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.customer_create(text, text, text, jsonb) TO authenticated;
