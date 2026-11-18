-- Customer papers (owner 2026-11-18): the customer page shows / takes a customer's documents. Additive
-- policies only for parties that are customers; supplier papers keep their old rules.
CREATE OR REPLACE FUNCTION md_private.party_is_customer(_party uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT is_customer FROM public.parties WHERE id = _party), false)
$$;
CREATE OR REPLACE FUNCTION md_private.party_path_customer(_name text) RETURNS boolean
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  RETURN md_private.party_is_customer(split_part(_name, '/', 1)::uuid);
EXCEPTION WHEN others THEN RETURN false;
END $$;
GRANT EXECUTE ON FUNCTION md_private.party_is_customer(uuid), md_private.party_path_customer(text) TO authenticated;

CREATE POLICY customer_docs_read ON public.party_documents FOR SELECT TO authenticated
  USING ((public.access_can('customers.view') OR public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create'))
         AND md_private.party_is_customer(party_id));
CREATE POLICY customer_docs_insert ON public.party_documents FOR INSERT TO authenticated
  WITH CHECK ((public.access_can('customers.edit') OR public.access_can('customers.create') OR public.access_can('hotel_bookings.manage'))
              AND md_private.party_is_customer(party_id)
              AND EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'party-documents' AND o.name = party_documents.storage_path));
CREATE POLICY customer_docs_obj_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'party-documents'
         AND (public.access_can('customers.view') OR public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create'))
         AND md_private.party_path_customer(name));
CREATE POLICY customer_docs_obj_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'party-documents'
              AND (public.access_can('customers.edit') OR public.access_can('customers.create') OR public.access_can('hotel_bookings.manage'))
              AND md_private.party_path_customer(name));
