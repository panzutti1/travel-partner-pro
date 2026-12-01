-- «تعديل بيانات العميل» = the same form as «عميل جديد» (owner 2026-12-01: «لما بيجي يعدل بيانات العملاء … مش بيجيب
-- نفس البيانات اللي بتتفتح ساعة ما بيعمل إضافة»). The old edit (generic parties form) had no phone, second number,
-- e-mail, contact person or kind, so what was typed at creation never showed. One call saves everything the creation
-- form holds, overwriting (an emptied box clears it; contacts are deactivated, never deleted):
--   name, phone (the main contact), second number, e-mail, address, legal name / tax / CR (companies and authorities),
--   the person we deal with, notes, «المدير العام · مسؤول الحجوزات · المحاسب» (through `key_contacts_save`),
--   the kind through `customer_set_kind` (so only `customers.classify` — the GM — may change it; a person stays a
--   person and a company never becomes one), and the advanced settings (category of the same family, currency,
--   payment terms, status, credit limit — the last one still guarded by `party_credit_guard`, finance only).
CREATE OR REPLACE FUNCTION ops_private.customer_update(_party uuid, _kind text, _name text, _phone text,
                                                       _extra jsonb, _adv jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.parties;
  x jsonb := CASE WHEN jsonb_typeof(_extra) = 'object' THEN _extra ELSE '{}'::jsonb END;
  a jsonb := CASE WHEN jsonb_typeof(_adv) = 'object' THEN _adv ELSE '{}'::jsonb END;
  nm text := left(btrim(coalesce(_name, '')), 200);
  ph text := left(btrim(coalesce(_phone, '')), 40);
  digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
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
  want_ind boolean := _kind = 'individual';
  cur_kind text;
  cid uuid;
  dup text;
  cat_ind boolean;
BEGIN
  IF NOT public.access_can('customers.edit') THEN
    RAISE EXCEPTION 'تعديل بيانات العملاء مش من صلاحيتك' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_kind, '') NOT IN ('travel_agency', 'staff_travel', 'company', 'authority', 'individual') THEN
    RAISE EXCEPTION 'اختار نوع العميل' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL OR NOT p.is_customer THEN RAISE EXCEPTION 'العميل غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب الاسم' USING ERRCODE = '23514'; END IF;
  IF length(digits) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح' USING ERRCODE = '23514'; END IF;
  IF v_email <> '' AND v_email !~* '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'الإيميل مش مكتوب صح' USING ERRCODE = '23514';
  END IF;
  IF v_phone2 <> '' AND length(regexp_replace(v_phone2, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'الرقم التاني مش صحيح' USING ERRCODE = '23514';
  END IF;
  IF v_cphone <> '' AND length(regexp_replace(v_cphone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'رقم المسؤول مش صحيح' USING ERRCODE = '23514';
  END IF;
  IF want_ind <> p.is_individual THEN
    RAISE EXCEPTION 'مينفعش تحوّل فرد لشركة أو هيئة أو العكس — سجّله عميل جديد' USING ERRCODE = '23514';
  END IF;

  -- the kind: only when it really changes, and then through the GM's own function (it checks `customers.classify`)
  IF NOT p.is_individual THEN
    cur_kind := CASE WHEN p.org_kind = 'authority' THEN 'authority' ELSE coalesce(p.company_type, 'company') END;
    IF _kind <> cur_kind AND NOT (_kind = 'company' AND p.org_kind IS DISTINCT FROM 'authority') THEN
      PERFORM ops_private.customer_set_kind(_party, _kind);
    END IF;
  END IF;

  -- a person is told apart by his phone: it can't belong to another person
  IF p.is_individual THEN
    SELECT q.name INTO dup FROM public.parties q JOIN public.party_contacts c ON c.party_id = q.id
     WHERE q.id <> p.id AND q.is_customer AND q.is_individual AND q.status = 'active' AND c.is_active
       AND regexp_replace(c.phone, '\D', '', 'g') = digits
     LIMIT 1;
    IF dup IS NOT NULL THEN RAISE EXCEPTION 'الرقم ده مسجل باسم «%»', dup USING ERRCODE = '23505'; END IF;
  END IF;

  UPDATE public.parties SET
    name = nm,
    address = v_addr,
    notes = v_notes,
    legal_name = CASE WHEN is_individual THEN legal_name ELSE v_legal END,
    tax_id = CASE WHEN is_individual THEN tax_id ELSE v_tax END,
    commercial_registration = CASE WHEN is_individual THEN commercial_registration ELSE v_cr END
  WHERE id = _party;

  -- the main number: the primary contact that is not one of the three people, else the first such contact with a phone
  SELECT id INTO cid FROM public.party_contacts
   WHERE party_id = _party AND is_active AND role IS NULL
   ORDER BY is_primary DESC, (coalesce(phone, '') <> '') DESC, created_at LIMIT 1;
  IF cid IS NULL THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (_party, 'reservations', CASE WHEN p.is_individual THEN nm ELSE '' END, ph, v_email, true)
    RETURNING id INTO cid;
  ELSE
    UPDATE public.party_contacts SET phone = ph, email = v_email,
           name = CASE WHEN p.is_individual THEN nm ELSE name END
     WHERE id = cid;
  END IF;
  UPDATE public.party_contacts SET is_primary = (id = cid)
   WHERE party_id = _party AND is_active AND is_primary IS DISTINCT FROM (id = cid);
  -- an e-mail kept on its own contact at creation (no name, no phone) now lives on the main contact
  UPDATE public.party_contacts SET is_active = false
   WHERE party_id = _party AND is_active AND id <> cid AND role IS NULL
     AND coalesce(name, '') = '' AND coalesce(phone, '') = '' AND coalesce(email, '') <> '';

  -- second number / WhatsApp
  SELECT id INTO cid FROM public.party_contacts
   WHERE party_id = _party AND is_active AND role IS NULL AND NOT is_primary
     AND department = 'other' AND notes = 'رقم تاني / واتساب'
   ORDER BY created_at LIMIT 1;
  IF v_phone2 <> '' AND cid IS NULL THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, notes, is_primary)
    VALUES (_party, 'other', '', v_phone2, 'رقم تاني / واتساب', false);
  ELSIF v_phone2 <> '' THEN
    UPDATE public.party_contacts SET phone = v_phone2 WHERE id = cid;
  ELSIF cid IS NOT NULL THEN
    UPDATE public.party_contacts SET is_active = false WHERE id = cid;
  END IF;

  IF NOT p.is_individual THEN
    -- the person we deal with
    SELECT id INTO cid FROM public.party_contacts
     WHERE party_id = _party AND is_active AND role IS NULL AND NOT is_primary AND department = 'management'
     ORDER BY created_at LIMIT 1;
    IF (v_cname <> '' OR v_cphone <> '') AND cid IS NULL THEN
      INSERT INTO public.party_contacts(party_id, department, name, phone, notes, is_primary)
      VALUES (_party, 'management', v_cname, v_cphone, v_cjob, false);
    ELSIF v_cname <> '' OR v_cphone <> '' THEN
      UPDATE public.party_contacts SET name = v_cname, phone = v_cphone, notes = v_cjob WHERE id = cid;
    ELSIF cid IS NOT NULL THEN
      UPDATE public.party_contacts SET is_active = false WHERE id = cid;
    END IF;
    -- «المدير العام · مسؤول الحجوزات · المحاسب»: all three, as typed (empty = removed)
    PERFORM ops_private.key_contacts_save(_party, NULL, jsonb_build_object(
      'gm', jsonb_build_object('name', coalesce(x->>'gm_name', ''), 'phone', coalesce(x->>'gm_phone', '')),
      'reservations_head', jsonb_build_object('name', coalesce(x->>'rh_name', ''), 'phone', coalesce(x->>'rh_phone', '')),
      'accountant', jsonb_build_object('name', coalesce(x->>'acc_name', ''), 'phone', coalesce(x->>'acc_phone', ''))));
  END IF;

  -- «إعدادات متقدمة» (only the keys sent)
  IF a ? 'category_id' AND nullif(a->>'category_id', '') IS NOT NULL
     AND (a->>'category_id')::uuid IS DISTINCT FROM p.category_id THEN
    SELECT code_prefix = 'IND' INTO cat_ind FROM public.party_categories WHERE id = (a->>'category_id')::uuid AND is_active;
    IF cat_ind IS NULL THEN RAISE EXCEPTION 'الفئة غير موجودة أو موقوفة' USING ERRCODE = '23503'; END IF;
    IF cat_ind <> p.is_individual THEN
      RAISE EXCEPTION 'الفئة دي لنوع عميل تاني (فرد / شركة)' USING ERRCODE = '23514';
    END IF;
    UPDATE public.parties SET category_id = (a->>'category_id')::uuid WHERE id = _party;
  END IF;
  IF a ? 'default_currency' AND btrim(coalesce(a->>'default_currency', '')) <> '' THEN
    IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = upper(btrim(a->>'default_currency'))) THEN
      RAISE EXCEPTION 'العملة مش معروفة' USING ERRCODE = '23514';
    END IF;
    UPDATE public.parties SET default_currency = upper(btrim(a->>'default_currency')) WHERE id = _party;
  END IF;
  IF a ? 'payment_terms_days' THEN
    IF coalesce(nullif(a->>'payment_terms_days', '')::int, 0) < 0 THEN
      RAISE EXCEPTION 'مدة السداد مش صحيحة' USING ERRCODE = '23514';
    END IF;
    UPDATE public.parties SET payment_terms_days = coalesce(nullif(a->>'payment_terms_days', '')::int, 0) WHERE id = _party;
  END IF;
  IF a ? 'status' THEN
    IF a->>'status' NOT IN ('active', 'inactive', 'archived') THEN
      RAISE EXCEPTION 'حالة غير معروفة' USING ERRCODE = '22023';
    END IF;
    UPDATE public.parties SET status = a->>'status' WHERE id = _party;
  END IF;
  IF a ? 'credit_limit' THEN  -- guarded by md_private.party_credit_guard (finance only) when it changes
    UPDATE public.parties SET credit_limit = nullif(a->>'credit_limit', '')::numeric WHERE id = _party;
  END IF;

  SELECT * INTO p FROM public.parties WHERE id = _party;
  RETURN jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'kind', ops_private.customer_kind(p),
                            'company_type', p.company_type);
END $function$;

CREATE OR REPLACE FUNCTION public.customer_update(_party uuid, _kind text, _name text, _phone text,
                                                  _extra jsonb DEFAULT '{}'::jsonb, _adv jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_update(_party, _kind, _name, _phone, _extra, _adv) $function$;

REVOKE ALL ON FUNCTION ops_private.customer_update(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_update(uuid, text, text, text, jsonb, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.customer_update(uuid, text, text, text, jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_update(uuid, text, text, text, jsonb, jsonb) TO authenticated;
