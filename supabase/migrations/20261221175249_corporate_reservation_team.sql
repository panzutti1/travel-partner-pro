-- Publish only the reservation contacts selected in Corporate settings.
ALTER TABLE public.corporate_contacts
  ADD COLUMN IF NOT EXISTS show_on_site boolean NOT NULL DEFAULT false;

UPDATE public.corporate_contacts
SET show_on_site = true,
    phone = CASE WHEN regexp_replace(phone, '[^0-9]', '', 'g') = '1069909292'
                 THEN '010 69909292' ELSE phone END
WHERE kind = 'reservation' AND active
  AND regexp_replace(phone, '[^0-9]', '', 'g') IN
    ('1069909292', '01069909292', '01069913055', '01069909339');

CREATE OR REPLACE FUNCTION ops_private.corp_contact_json(c corporate_contacts)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
AS $function$
  SELECT jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'phone', c.phone, 'whatsapp', c.whatsapp, 'note', c.note,
    'destinations', to_jsonb(c.destination_ids), 'hotels', to_jsonb(c.hotel_ids), 'sort_no', c.sort_no, 'show_on_site', c.show_on_site) $function$;

CREATE OR REPLACE FUNCTION ops_private.corp_contacts_save(_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE it jsonb; keep uuid[] := '{}'; cid uuid; i int := 0; wa text; k text; nm text; ph text;
BEGIN
  PERFORM ops_private.corp_guard();
  IF jsonb_typeof(coalesce(_rows, '[]')) <> 'array' OR jsonb_array_length(_rows) > 100 THEN RAISE EXCEPTION 'القائمة غير صحيحة'; END IF;
  FOR it IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    i := i + 1;
    k := it->>'kind'; nm := btrim(coalesce(it->>'name', '')); ph := btrim(coalesce(it->>'phone', ''));
    IF k NOT IN ('management', 'reservation', 'financial') THEN RAISE EXCEPTION 'السطر %: النوع غير صحيح', i; END IF;
    IF nm = '' THEN RAISE EXCEPTION 'السطر %: اكتب الاسم', i; END IF;
    wa := ops_private.corp_wa(coalesce(nullif(it->>'whatsapp', ''), ph));
    IF ph = '' OR wa = '' THEN RAISE EXCEPTION 'السطر % (%): رقم الموبايل غير صحيح', i, nm; END IF;
    cid := nullif(it->>'id', '')::uuid;
    IF cid IS NOT NULL AND EXISTS (SELECT 1 FROM public.corporate_contacts WHERE id = cid) THEN
      UPDATE public.corporate_contacts SET kind = k, name = nm, phone = ph, whatsapp = wa, note = btrim(coalesce(it->>'note', '')),
        destination_ids = coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'destinations', '[]')) x), '{}'),
        hotel_ids = coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'hotels', '[]')) x), '{}'),
        show_on_site = coalesce((it->>'show_on_site')::boolean, show_on_site),
        sort_no = i, active = true, updated_at = now(), updated_by = auth.uid()
      WHERE id = cid;
    ELSE
      INSERT INTO public.corporate_contacts(kind, name, phone, whatsapp, note, destination_ids, hotel_ids, sort_no, show_on_site)
      VALUES (k, nm, ph, wa, btrim(coalesce(it->>'note', '')),
        coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'destinations', '[]')) x), '{}'),
        coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'hotels', '[]')) x), '{}'), i, coalesce((it->>'show_on_site')::boolean, false))
      RETURNING id INTO cid;
    END IF;
    keep := keep || cid;
  END LOOP;
  UPDATE public.corporate_contacts SET active = false, updated_at = now(), updated_by = auth.uid()
   WHERE active AND NOT (id = ANY (keep));
  RETURN ops_private.corp_contacts_get();
END $function$;

CREATE OR REPLACE FUNCTION ops_private.corp_site_catalog()
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT jsonb_build_object('today', ops_private.corp_today(),
    'contact', (SELECT jsonb_build_object('whatsapp', whatsapp, 'phone', phone, 'email', email) FROM public.corporate_settings WHERE id = 1),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name, 'phone', p.phone, 'whatsapp', p.whatsapp, 'note', p.note)
                          ORDER BY p.sort_no, p.name)
                          FROM public.corporate_contacts p WHERE p.active AND (p.kind IN ('management', 'financial')
                            OR (p.kind = 'reservation' AND p.show_on_site))), '[]'),
    'hotels', coalesce((SELECT jsonb_agg(ops_private.corp_site_hotel_json(c.accommodation_id, false) ORDER BY c.sort_no, a.name)
                          FROM public.corporate_hotels c JOIN public.accommodations a ON a.id = c.accommodation_id
                         WHERE ops_private.corp_live(c.accommodation_id)), '[]')) $function$;
