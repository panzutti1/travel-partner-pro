CREATE POLICY phase1_document_read_boundary ON storage.objects AS RESTRICTIVE FOR SELECT TO authenticated USING (bucket_id <> 'documents' OR public.access_can('documents.view'));
CREATE POLICY phase1_document_upload_boundary ON storage.objects AS RESTRICTIVE FOR INSERT TO authenticated WITH CHECK (bucket_id <> 'documents' OR public.access_can('documents.create'));
