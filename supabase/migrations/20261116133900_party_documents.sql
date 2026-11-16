-- «ورق المورد» for every supplier (owner 2026-11-16): commercial register, tax card, contract, other —
-- all optional. Same pattern as accommodation_documents: private bucket, never replaced or deleted,
-- the newest per kind is the current one.
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('party-documents', 'party-documents', false, 10485760, ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'])
ON CONFLICT (id) DO NOTHING;

CREATE TABLE public.party_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  kind text NOT NULL CHECK (kind IN ('commercial_register', 'tax_card', 'contract', 'other')),
  storage_path text NOT NULL UNIQUE CHECK (length(storage_path) <= 500),
  file_name text NOT NULL CHECK (length(btrim(file_name)) BETWEEN 1 AND 200),
  mime_type text NOT NULL DEFAULT '' CHECK (length(mime_type) <= 100),
  size_bytes bigint NOT NULL DEFAULT 0 CHECK (size_bytes >= 0),
  valid_until date,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT party_documents_path_in_party CHECK (storage_path LIKE party_id::text || '/%')
);
CREATE INDEX party_documents_party_idx ON public.party_documents(party_id, kind, created_at DESC);
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.party_documents FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.party_documents FOR EACH ROW EXECUTE FUNCTION md_private.audit();
ALTER TABLE public.party_documents ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT ON public.party_documents TO authenticated;
CREATE POLICY md_read ON public.party_documents FOR SELECT TO authenticated
  USING (public.access_can('suppliers.view') OR public.access_can('supplier_costs.view') OR public.access_can('hotels.manage')
         OR public.access_can('finance.view'));
CREATE POLICY md_insert ON public.party_documents FOR INSERT TO authenticated
  WITH CHECK ((public.access_can('suppliers.edit') OR public.access_can('suppliers.create') OR public.access_can('hotels.manage'))
              AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'party-documents' AND o.name = party_documents.storage_path));

CREATE POLICY party_docs_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'party-documents' AND (public.access_can('suppliers.view') OR public.access_can('supplier_costs.view')
         OR public.access_can('hotels.manage') OR public.access_can('finance.view')));
CREATE POLICY party_docs_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'party-documents' AND (public.access_can('suppliers.edit') OR public.access_can('suppliers.create')
              OR public.access_can('hotels.manage')));

-- the profile says who may upload
DO $do$
DECLARE src text := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure); out text;
BEGIN
  out := replace(src, $a$'pay', public.access_can('supplier_payments.create')),$a$,
    $a$'pay', public.access_can('supplier_payments.create'),
                              'docs', public.access_can('suppliers.edit') OR public.access_can('suppliers.create') OR public.access_can('hotels.manage')),$a$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile patch failed'; END IF;
  EXECUTE out;
END $do$;
