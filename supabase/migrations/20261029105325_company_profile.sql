-- Company profile (إعدادات الشركة): the buying company's name, logo, contacts, legal numbers, bank
-- details and document notes. One row. Everyone signed in reads it (sidebar, vouchers, invoices,
-- receipts); only settings.edit changes it, through public.company_profile_save.

CREATE TABLE IF NOT EXISTS public.company_profile (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  name text NOT NULL DEFAULT 'Valley X' CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  name_en text NOT NULL DEFAULT '' CHECK (length(name_en) <= 120),
  legal_name text NOT NULL DEFAULT '' CHECK (length(legal_name) <= 200),
  tagline text NOT NULL DEFAULT '' CHECK (length(tagline) <= 160),
  logo_path text CHECK (logo_path IS NULL OR logo_path ~ '^company/[A-Za-z0-9._-]{1,120}$'),
  brand_color text NOT NULL DEFAULT '#1F4A33' CHECK (brand_color ~ '^#[0-9A-Fa-f]{6}$'),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 60),
  whatsapp text NOT NULL DEFAULT '' CHECK (length(whatsapp) <= 30),
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 160),
  website text NOT NULL DEFAULT '' CHECK (length(website) <= 160),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 400),
  tax_id text NOT NULL DEFAULT '' CHECK (length(tax_id) <= 40),
  commercial_registration text NOT NULL DEFAULT '' CHECK (length(commercial_registration) <= 40),
  tourism_license text NOT NULL DEFAULT '' CHECK (length(tourism_license) <= 80),
  bank_details jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(bank_details) = 'array' AND jsonb_array_length(bank_details) <= 6),
  voucher_notes text NOT NULL DEFAULT '' CHECK (length(voucher_notes) <= 1500),
  invoice_notes text NOT NULL DEFAULT '' CHECK (length(invoice_notes) <= 1500),
  receipt_notes text NOT NULL DEFAULT '' CHECK (length(receipt_notes) <= 1500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

COMMENT ON TABLE public.company_profile IS 'One row: the company that uses this installation (name, logo, contacts, bank details, document notes).';

ALTER TABLE public.company_profile ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_profile FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.company_profile TO authenticated;
GRANT ALL ON public.company_profile TO service_role;

CREATE POLICY company_profile_read ON public.company_profile FOR SELECT TO authenticated USING (true);

CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.company_profile
  FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.company_profile
  FOR EACH ROW EXECUTE FUNCTION md_private.audit();

INSERT INTO public.company_profile (id, name, name_en, tagline)
VALUES (true, 'Valley X', 'Valley X', 'Travel operations')
ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION md_private.company_profile_save(_p jsonb)
RETURNS public.company_profile
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE
  out public.company_profile;
  banks jsonb := '[]'::jsonb;
  b jsonb;
BEGIN
  IF NOT public.access_can('settings.edit') THEN
    RAISE EXCEPTION 'تعديل بيانات الشركة لمدير النظام فقط' USING ERRCODE = '42501';
  END IF;
  IF _p IS NULL OR jsonb_typeof(_p) <> 'object' THEN
    RAISE EXCEPTION 'بيانات غير صحيحة' USING ERRCODE = '22023';
  END IF;
  IF btrim(coalesce(_p->>'name', '')) = '' THEN
    RAISE EXCEPTION 'اكتب اسم الشركة' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_p->>'brand_color', '#1F4A33') !~ '^#[0-9A-Fa-f]{6}$' THEN
    RAISE EXCEPTION 'اللون لازم يكون بصيغة ‎#RRGGBB' USING ERRCODE = '23514';
  END IF;
  IF _p ? 'bank_details' THEN
    IF jsonb_typeof(_p->'bank_details') <> 'array' OR jsonb_array_length(_p->'bank_details') > 6 THEN
      RAISE EXCEPTION 'الحسابات البنكية: 6 بحد أقصى' USING ERRCODE = '23514';
    END IF;
    FOR b IN SELECT * FROM jsonb_array_elements(_p->'bank_details') LOOP
      IF jsonb_typeof(b) <> 'object' THEN
        RAISE EXCEPTION 'بيانات حساب بنكي غير صحيحة' USING ERRCODE = '22023';
      END IF;
      b := jsonb_build_object(
        'bank', left(btrim(coalesce(b->>'bank', '')), 80),
        'holder', left(btrim(coalesce(b->>'holder', '')), 120),
        'number', left(btrim(coalesce(b->>'number', '')), 60),
        'iban', left(btrim(coalesce(b->>'iban', '')), 60),
        'currency', left(upper(btrim(coalesce(b->>'currency', ''))), 3));
      IF b->>'bank' <> '' OR b->>'number' <> '' OR b->>'iban' <> '' THEN
        banks := banks || jsonb_build_array(b);
      END IF;
    END LOOP;
  END IF;
  IF _p ? 'logo_path' AND _p->>'logo_path' IS NOT NULL AND _p->>'logo_path' !~ '^company/[A-Za-z0-9._-]{1,120}$' THEN
    RAISE EXCEPTION 'مسار اللوجو غير صحيح' USING ERRCODE = '22023';
  END IF;

  UPDATE public.company_profile c SET
    name = btrim(_p->>'name'),
    name_en = btrim(coalesce(_p->>'name_en', c.name_en)),
    legal_name = btrim(coalesce(_p->>'legal_name', c.legal_name)),
    tagline = btrim(coalesce(_p->>'tagline', c.tagline)),
    logo_path = CASE WHEN _p ? 'logo_path' THEN _p->>'logo_path' ELSE c.logo_path END,
    brand_color = upper(coalesce(_p->>'brand_color', c.brand_color)),
    phone = btrim(coalesce(_p->>'phone', c.phone)),
    whatsapp = btrim(coalesce(_p->>'whatsapp', c.whatsapp)),
    email = btrim(coalesce(_p->>'email', c.email)),
    website = btrim(coalesce(_p->>'website', c.website)),
    address = btrim(coalesce(_p->>'address', c.address)),
    tax_id = btrim(coalesce(_p->>'tax_id', c.tax_id)),
    commercial_registration = btrim(coalesce(_p->>'commercial_registration', c.commercial_registration)),
    tourism_license = btrim(coalesce(_p->>'tourism_license', c.tourism_license)),
    bank_details = CASE WHEN _p ? 'bank_details' THEN banks ELSE c.bank_details END,
    voucher_notes = btrim(coalesce(_p->>'voucher_notes', c.voucher_notes)),
    invoice_notes = btrim(coalesce(_p->>'invoice_notes', c.invoice_notes)),
    receipt_notes = btrim(coalesce(_p->>'receipt_notes', c.receipt_notes))
  WHERE c.id
  RETURNING * INTO out;
  IF out.id IS NULL THEN
    INSERT INTO public.company_profile (id, name) VALUES (true, btrim(_p->>'name'));
    RETURN md_private.company_profile_save(_p);
  END IF;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION md_private.company_profile_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION md_private.company_profile_save(jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.company_profile_save(_p jsonb)
RETURNS public.company_profile
LANGUAGE sql
SECURITY INVOKER
SET search_path TO 'public'
AS $$ SELECT md_private.company_profile_save(_p) $$;

REVOKE ALL ON FUNCTION public.company_profile_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_profile_save(jsonb) TO authenticated, service_role;

-- Logo files: public bucket «branding» at company/… (upload policy already requires settings.edit).
CREATE POLICY branding_update ON storage.objects FOR UPDATE TO authenticated
  USING (bucket_id = 'branding' AND public.access_can('settings.edit'))
  WITH CHECK (bucket_id = 'branding' AND public.access_can('settings.edit'));
