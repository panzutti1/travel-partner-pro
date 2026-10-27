-- Hotels E (owner request 2026-10-27):
-- 1) every hotel carries its tax number and commercial registration; both are unique (normalised),
--    so the same hotel cannot be registered twice; required for new hotels and cannot be cleared.
-- 2) hotel documents (commercial register, tax card, contract) in a private bucket; cost prices
--    cannot be entered for a hotel until all three are uploaded.
-- 3) contracting (hotels.manage) may add new room types, not only settings admins.

-- ---------------------------------------------------------------- identity numbers
CREATE FUNCTION public.md_ident_key(_value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = public AS $$
  SELECT upper(regexp_replace(translate(coalesce(_value, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789'), '[^0-9A-Za-z]', '', 'g')) $$;
GRANT EXECUTE ON FUNCTION public.md_ident_key(text) TO authenticated, service_role;

ALTER TABLE public.accommodations
  ADD COLUMN tax_id text NOT NULL DEFAULT '' CHECK (length(tax_id) <= 40),
  ADD COLUMN commercial_registration text NOT NULL DEFAULT '' CHECK (length(commercial_registration) <= 40),
  ADD COLUMN tax_key text GENERATED ALWAYS AS (public.md_ident_key(tax_id)) STORED,
  ADD COLUMN cr_key text GENERATED ALWAYS AS (public.md_ident_key(commercial_registration)) STORED;
CREATE UNIQUE INDEX accommodations_tax_key_uq ON public.accommodations(tax_key) WHERE tax_key <> '';
CREATE UNIQUE INDEX accommodations_cr_key_uq ON public.accommodations(cr_key) WHERE cr_key <> '';

CREATE FUNCTION md_private.accommodation_identity() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE other text;
BEGIN
  IF TG_OP = 'INSERT' OR public.md_ident_key(NEW.tax_id) IS DISTINCT FROM public.md_ident_key(OLD.tax_id)
     OR public.md_ident_key(NEW.commercial_registration) IS DISTINCT FROM public.md_ident_key(OLD.commercial_registration) THEN
    IF public.md_ident_key(NEW.tax_id) = '' THEN
      RAISE EXCEPTION 'الرقم الضريبي للفندق مطلوب' USING ERRCODE = '23514';
    END IF;
    IF public.md_ident_key(NEW.commercial_registration) = '' THEN
      RAISE EXCEPTION 'رقم السجل التجاري للفندق مطلوب' USING ERRCODE = '23514';
    END IF;
    SELECT name || ' (' || code || ')' INTO other FROM public.accommodations
     WHERE id <> NEW.id AND tax_key = public.md_ident_key(NEW.tax_id) LIMIT 1;
    IF other IS NOT NULL THEN
      RAISE EXCEPTION 'الرقم الضريبي مسجل بالفعل للفندق: %', other USING ERRCODE = '23505';
    END IF;
    SELECT name || ' (' || code || ')' INTO other FROM public.accommodations
     WHERE id <> NEW.id AND cr_key = public.md_ident_key(NEW.commercial_registration) LIMIT 1;
    IF other IS NOT NULL THEN
      RAISE EXCEPTION 'رقم السجل التجاري مسجل بالفعل للفندق: %', other USING ERRCODE = '23505';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER accommodation_identity BEFORE INSERT OR UPDATE OF tax_id, commercial_registration ON public.accommodations
  FOR EACH ROW EXECUTE FUNCTION md_private.accommodation_identity();

-- Live duplicate check for the hotel form (name, tax number, commercial registration).
CREATE FUNCTION public.hotel_find_duplicates(_name text, _tax text, _cr text, _exclude uuid DEFAULT NULL)
RETURNS TABLE (id uuid, code text, name text, match text)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT a.id, a.code, a.name,
         CASE WHEN public.md_ident_key(_tax) <> '' AND a.tax_key = public.md_ident_key(_tax) THEN 'tax'
              WHEN public.md_ident_key(_cr) <> '' AND a.cr_key = public.md_ident_key(_cr) THEN 'cr'
              ELSE 'name' END
  FROM public.accommodations a
  WHERE (_exclude IS NULL OR a.id <> _exclude)
    AND ((public.md_ident_key(_tax) <> '' AND a.tax_key = public.md_ident_key(_tax))
      OR (public.md_ident_key(_cr) <> '' AND a.cr_key = public.md_ident_key(_cr))
      OR (btrim(coalesce(_name,'')) <> '' AND a.name_key = public.md_name_key(_name)))
  LIMIT 5 $$;
REVOKE ALL ON FUNCTION public.hotel_find_duplicates(text,text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_find_duplicates(text,text,text,uuid) TO authenticated, service_role;

-- The hotel's own supplier account gets the same identity numbers when it is created.
CREATE OR REPLACE FUNCTION ops_private.hotel_ensure_supplier(_hotel uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; pid uuid; cat uuid;
BEGIN
  IF NOT ((public.access_can('rates.manage') AND public.access_can('supplier_costs.view')) OR public.access_can('hotels.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إدارة أسعار التكلفة' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF h.supplier_party_id IS NOT NULL THEN RETURN h.supplier_party_id; END IF;

  SELECT id INTO pid FROM public.parties WHERE name_key = public.md_name_key(h.name) FOR UPDATE;
  IF pid IS NOT NULL THEN
    UPDATE public.parties
       SET is_supplier = true,
           supplier_types = CASE WHEN 'hotel' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY['hotel'] END,
           status = CASE WHEN status = 'archived' THEN 'active' ELSE status END,
           tax_id = CASE WHEN tax_id = '' THEN h.tax_id ELSE tax_id END,
           commercial_registration = CASE WHEN commercial_registration = '' THEN h.commercial_registration ELSE commercial_registration END
     WHERE id = pid;
  ELSE
    SELECT id INTO cat FROM public.party_categories WHERE code_prefix = 'HTL' AND is_active ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, default_currency, address, notes, tax_id, commercial_registration)
    VALUES ('', h.name, cat, true, ARRAY['hotel'], h.default_currency, h.address, 'أُنشئ تلقائيًا كحساب مورد للفندق', h.tax_id, h.commercial_registration)
    RETURNING id INTO pid;
  END IF;
  UPDATE public.accommodations SET supplier_party_id = pid WHERE id = _hotel;
  RETURN pid;
END $$;

-- ---------------------------------------------------------------- documents
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hotel-documents', 'hotel-documents', false, 10485760,
        ARRAY['application/pdf','image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY hotel_docs_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'hotel-documents' AND (public.access_can('hotels.manage') OR public.access_can('supplier_costs.view')));
CREATE POLICY hotel_docs_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'hotel-documents' AND public.access_can('hotels.manage'));

CREATE TABLE public.accommodation_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  kind text NOT NULL CHECK (kind IN ('commercial_register','tax_card','contract','other')),
  storage_path text NOT NULL UNIQUE CHECK (length(storage_path) <= 500),
  file_name text NOT NULL CHECK (length(btrim(file_name)) BETWEEN 1 AND 200),
  mime_type text NOT NULL DEFAULT '' CHECK (length(mime_type) <= 100),
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  valid_until date,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT accommodation_documents_path_in_hotel CHECK (storage_path LIKE accommodation_id::text || '/%')
);
CREATE INDEX accommodation_documents_hotel_idx ON public.accommodation_documents(accommodation_id, kind, created_at DESC);
ALTER TABLE public.accommodation_documents ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.accommodation_documents FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.accommodation_documents TO authenticated;
GRANT ALL ON public.accommodation_documents TO service_role;
CREATE POLICY md_read ON public.accommodation_documents FOR SELECT TO authenticated
  USING (public.access_can('hotels.manage') OR public.access_can('supplier_costs.view'));
CREATE POLICY md_insert ON public.accommodation_documents FOR INSERT TO authenticated
  WITH CHECK (public.access_can('hotels.manage')
              AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'hotel-documents' AND o.name = storage_path));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.accommodation_documents FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.accommodation_documents FOR EACH ROW EXECUTE FUNCTION md_private.audit();

-- Which required documents a hotel is missing (empty array = complete). Readable by everyone who
-- sees the hotel directory; it reveals only kinds, not the files.
CREATE FUNCTION md_private.hotel_missing_documents(_hotel uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(k ORDER BY k), '{}')
  FROM unnest(ARRAY['commercial_register','tax_card','contract']) k
  WHERE NOT EXISTS (SELECT 1 FROM public.accommodation_documents d WHERE d.accommodation_id = _hotel AND d.kind = k) $$;
REVOKE ALL ON FUNCTION md_private.hotel_missing_documents(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION md_private.hotel_missing_documents(uuid) TO authenticated, service_role;
CREATE FUNCTION public.hotel_missing_documents(_hotel uuid) RETURNS text[]
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT md_private.hotel_missing_documents(_hotel) $$;
REVOKE ALL ON FUNCTION public.hotel_missing_documents(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_missing_documents(uuid) TO authenticated, service_role;

-- Cost prices only for hotels with complete documents and identity numbers.
CREATE FUNCTION ops_private.stay_rate_hotel_ready() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE miss text[]; h public.accommodations;
BEGIN
  IF NEW.kind <> 'cost' THEN RETURN NEW; END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = NEW.accommodation_id;
  IF h.tax_key = '' OR h.cr_key = '' THEN
    RAISE EXCEPTION 'أكمل الرقم الضريبي والسجل التجاري للفندق قبل إدخال أسعار التكلفة' USING ERRCODE = '23514';
  END IF;
  miss := md_private.hotel_missing_documents(NEW.accommodation_id);
  IF cardinality(miss) > 0 THEN
    RAISE EXCEPTION 'ارفع مستندات الفندق أولًا (السجل التجاري، البطاقة الضريبية، العقد) قبل إدخال أسعار التكلفة' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stay_rate_hotel_ready BEFORE INSERT ON public.stay_rates
  FOR EACH ROW EXECUTE FUNCTION ops_private.stay_rate_hotel_ready();

-- ---------------------------------------------------------------- room types by contracting
ALTER POLICY md_insert ON public.room_types WITH CHECK (public.access_can('settings.edit') OR public.access_can('hotels.manage'));
