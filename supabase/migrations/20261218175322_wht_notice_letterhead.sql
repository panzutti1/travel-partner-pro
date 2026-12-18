-- «إشعار خصم» letterhead (owner 2026-12-18, the company's paper notice + signature + stamp photos).
-- Additions only:
--   1. company_profile.wht_notice (jsonb): the notice's own letterhead — legal name, س.ت, ب.ض, city, footer lines, QR link,
--      and the paths of its logo / signature / stamp. Kept apart from the profile so vouchers / statements don't change.
--      Never seeded here: every installation types its own (owner's rule: no company data in code or migrations).
--   2. private bucket «wht-letterhead» for the logo / signature / stamp: read by whoever may see a notice
--      (ops_private.wht_can_see) or edit settings; written only with settings.edit. Never public (signature + stamp).
--   3. public.wht_letterhead_save(jsonb) — settings.edit, keys left out keep their value, audited by md_audit.
--   4. public.wht_supplier_tax_id_fill(party, tax_id) — the employee issuing a notice types the supplier's tax number when
--      the supplier has none: it is saved on the supplier and on his notices that were issued without one. A supplier
--      who already has a number keeps it (changed only from the supplier's data). Audited.

ALTER TABLE public.company_profile ADD COLUMN IF NOT EXISTS wht_notice jsonb NOT NULL DEFAULT '{}'::jsonb;

-- 2. bucket ------------------------------------------------------------------------------------------------------------
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('wht-letterhead', 'wht-letterhead', false, 2097152, ARRAY['image/png', 'image/jpeg', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.wht_letterhead_ok(_name text, _write boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _name ~ '^notice/[A-Za-z0-9._-]{1,120}$'
     AND (public.access_can('settings.edit') OR (NOT _write AND ops_private.wht_can_see()))
$$;
CREATE POLICY wht_letterhead_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'wht-letterhead' AND ops_private.wht_letterhead_ok(name, true));
CREATE POLICY wht_letterhead_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'wht-letterhead' AND ops_private.wht_letterhead_ok(name, false));

-- 3. save --------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION md_private.wht_letterhead_save(_p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur jsonb; nxt jsonb := '{}'::jsonb; k text; v text; out jsonb;
BEGIN
  IF NOT public.access_can('settings.edit') THEN
    RAISE EXCEPTION 'تعديل بيانات الشركة لمدير النظام فقط' USING ERRCODE = '42501';
  END IF;
  IF _p IS NULL OR jsonb_typeof(_p) <> 'object' THEN RAISE EXCEPTION 'بيانات غير صحيحة' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(c.wht_notice, '{}'::jsonb) INTO cur FROM public.company_profile c WHERE c.id;
  IF cur IS NULL THEN RAISE EXCEPTION 'احفظ بيانات الشركة الأول' USING ERRCODE = '23514'; END IF;
  FOREACH k IN ARRAY ARRAY['name', 'commercial_registration', 'tax_id', 'city', 'footer', 'qr',
                           'logo_path', 'signature_path', 'stamp_path'] LOOP
    IF _p ? k THEN
      v := btrim(coalesce(_p->>k, ''));
      IF k LIKE '%_path' AND v <> '' THEN
        IF v !~ '^notice/[A-Za-z0-9._-]{1,120}$' THEN RAISE EXCEPTION 'مسار الصورة غير صحيح' USING ERRCODE = '22023'; END IF;
        IF NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'wht-letterhead' AND o.name = v) THEN
          RAISE EXCEPTION 'الصورة مش مرفوعة' USING ERRCODE = '22023';
        END IF;
      END IF;
      IF k = 'footer' AND length(v) > 600 THEN RAISE EXCEPTION 'بيانات آخر الورقة طويلة (600 حرف بحد أقصى)' USING ERRCODE = '23514'; END IF;
      IF k <> 'footer' AND length(v) > 200 THEN RAISE EXCEPTION 'نص طويل' USING ERRCODE = '23514'; END IF;
      IF k = 'qr' AND v <> '' AND v !~* '^https?://' THEN RAISE EXCEPTION 'لينك الـQR لازم يبدأ بـ https://' USING ERRCODE = '23514'; END IF;
      nxt := nxt || jsonb_build_object(k, v);
    ELSIF cur ? k THEN
      nxt := nxt || jsonb_build_object(k, cur->k);
    END IF;
  END LOOP;
  UPDATE public.company_profile c SET wht_notice = nxt WHERE c.id RETURNING c.wht_notice INTO out;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION public.wht_letterhead_save(_p jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT md_private.wht_letterhead_save(_p) $$;

-- 4. supplier tax number typed on the notice ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops_private.wht_supplier_tax_id_fill(_party uuid, _tax_id text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; t text := btrim(coalesce(_tax_id, '')); saved boolean := false; n int;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  IF length(t) < 3 OR length(t) > 40 THEN RAISE EXCEPTION 'اكتب رقم التسجيل الضريبي صح' USING ERRCODE = '23514'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party AND is_supplier FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
  IF btrim(coalesce(p.tax_id, '')) = '' THEN
    UPDATE public.parties SET tax_id = t WHERE id = _party;
    saved := true;
  ELSIF btrim(p.tax_id) <> t THEN
    RAISE EXCEPTION 'المورد ده متسجل له رقم ضريبي % — لو عايز تغيّره غيّره من بيانات المورد', btrim(p.tax_id) USING ERRCODE = '23514';
  END IF;
  UPDATE public.wht_notices SET supplier_tax_id = t
   WHERE party_id = _party AND btrim(coalesce(supplier_tax_id, '')) = '';
  GET DIAGNOSTICS n = ROW_COUNT;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'wht_supplier_tax_id', 'parties', _party,
          jsonb_build_object('tax_id', t, 'saved_on_supplier', saved, 'notices', n));
  RETURN jsonb_build_object('tax_id', t, 'saved_on_supplier', saved, 'notices', n);
END $$;

CREATE OR REPLACE FUNCTION public.wht_supplier_tax_id_fill(_party uuid, _tax_id text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_supplier_tax_id_fill(_party, _tax_id) $$;

REVOKE EXECUTE ON FUNCTION ops_private.wht_letterhead_ok(text, boolean), md_private.wht_letterhead_save(jsonb),
  ops_private.wht_supplier_tax_id_fill(uuid, text),
  public.wht_letterhead_save(jsonb), public.wht_supplier_tax_id_fill(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.wht_letterhead_ok(text, boolean), md_private.wht_letterhead_save(jsonb),
  ops_private.wht_supplier_tax_id_fill(uuid, text),
  public.wht_letterhead_save(jsonb), public.wht_supplier_tax_id_fill(uuid, text) TO authenticated;
