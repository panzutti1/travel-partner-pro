-- rollback-only: the sheet's extra columns come back for visible bookings and nothing for a made-up id.
DO $$
DECLARE ids uuid[]; n int; m int; sample text;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SELECT array_agg(id) INTO ids FROM (SELECT id FROM reservations ORDER BY created_at DESC LIMIT 5) x;
  SELECT count(*) INTO n FROM public.booking_sheet_extra(ids);
  SELECT count(*) INTO m FROM public.booking_sheet_extra(ARRAY[gen_random_uuid()]);
  SELECT string_agg(lead_guest || '/' || adults || '/' || coalesce(owner_name,'-'), ' ; ') INTO sample FROM public.booking_sheet_extra(ids);
  RAISE EXCEPTION 'R: asked % got % ; made-up id got % ; %', coalesce(array_length(ids,1),0), n, m, sample;
END $$;
