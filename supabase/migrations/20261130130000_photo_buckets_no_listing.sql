-- Security finding (Lovable, 2026-11-30): anyone could LIST the files of the public buckets hotel-photos,
-- branding and offer-photos (SELECT on storage.objects for everyone). The buckets stay public, so every
-- picture keeps opening by its direct URL (/object/public/…) — the site, papers and screens use only that.
-- Listing / reading the rows is now only for the staff who manage each bucket (they upload, the app never lists).
ALTER POLICY hotel_photos_read ON storage.objects TO authenticated
  USING (bucket_id = 'hotel-photos' AND public.access_can('hotels.manage'));
ALTER POLICY "anyone reads branding" ON storage.objects TO authenticated
  USING (bucket_id = 'branding' AND public.access_can('settings.edit'));
ALTER POLICY offer_photos_read ON storage.objects TO authenticated
  USING (bucket_id = 'offer-photos' AND (public.access_can('rates.manage') OR public.access_can('sell_prices.manage')));
