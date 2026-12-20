-- «Corporate (B2B)» contacts (owner 2026-12-20, the contacts table of «اسعار شركات 2026 - لوكيشن ترافيل»):
--   · reservation staff by area — a booking request's WhatsApp goes to the person in charge of the hotel's area
--     (e.g. Sharm → Sharm's number, Hurghada → Hurghada's), or of the hotel itself (Hawaii group = the Rewaya hotels);
--   · management and financial department numbers shown in the site's side menu.
-- Additions only: one table + functions; corp_site_hotel_json / corp_site_catalog get extra keys (booking, people).
-- Routing: a contact naming the hotel → else one naming the hotel's destination → else the WhatsApp number in
-- «إعدادات العرض» (corporate_settings.whatsapp).

CREATE TABLE IF NOT EXISTS public.corporate_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('management', 'reservation', 'financial')),
  name text NOT NULL CHECK (btrim(name) <> '' AND length(name) <= 80),
  phone text NOT NULL CHECK (length(phone) <= 40),
  whatsapp text NOT NULL DEFAULT '' CHECK (whatsapp = '' OR whatsapp ~ '^[0-9]{8,15}$'),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  destination_ids uuid[] NOT NULL DEFAULT '{}',
  hotel_ids uuid[] NOT NULL DEFAULT '{}',
  sort_no int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());
ALTER TABLE public.corporate_contacts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.corporate_contacts FROM anon, authenticated;
CREATE TRIGGER corp_no_delete BEFORE DELETE ON public.corporate_contacts FOR EACH ROW EXECUTE FUNCTION ops_private.corp_no_delete();

-- Egyptian mobile as typed («010 08305211», «1069909292», «10 80449321») → WhatsApp digits (201008305211).
CREATE OR REPLACE FUNCTION ops_private.corp_wa(_phone text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN d ~ '^20(1[0-9]{9})$' THEN d
    WHEN d ~ '^01[0-9]{9}$' THEN '2' || d
    WHEN d ~ '^1[0-9]{9}$' THEN '20' || d
    WHEN length(d) BETWEEN 8 AND 15 THEN d
    ELSE '' END
  FROM (SELECT regexp_replace(coalesce(_phone, ''), '[^0-9]', '', 'g') AS d) x $$;

-- The owner's table (2026-12-20). Areas by destination name; «Hawaii hotel group» = the Rewaya hotels (H-0035/36/37).
INSERT INTO public.corporate_contacts(kind, name, phone, whatsapp, note, destination_ids, hotel_ids, sort_no)
SELECT v.kind, v.name, v.phone, ops_private.corp_wa(v.phone), v.note,
       coalesce((SELECT array_agg(d.id) FROM public.destinations d WHERE d.name = ANY (v.dests)), '{}'),
       coalesce((SELECT array_agg(a.id) FROM public.accommodations a WHERE a.code = ANY (v.hotels)), '{}'), v.sort_no
  FROM (VALUES
    ('management', 'Mr. Atef El Beh', '010 08305211', '', '{}'::text[], '{}'::text[], 1),
    ('management', 'Eslam El Beh', '011 57876555', '', '{}', '{}', 2),
    ('reservation', 'Ahmed Mohamed Elbea', '010 69909292', 'Hawaii hotel group', '{}', '{H-0035,H-0036,H-0037}', 3),
    ('reservation', 'Hager Ahmed Shawky', '010 69913055', 'Sharm El Sheikh · Matrouh', '{شرم الشيخ,مرسى مطروح}', '{}', 4),
    ('reservation', 'Basma Sherif', '010 69909339', 'El Sokhna hotels', '{العين السخنة,الجلالة}', '{}', 5),
    ('reservation', 'Hanan Waleed', '010 80449346', 'Hurghada hotels', '{الغردقة,سفاجا,مكادي,الجونة,سهل حشيش}', '{}', 6),
    ('financial', 'Salah Hekel', '010 80449321', '', '{}', '{}', 7),
    ('financial', 'Mohamed Abdelhamed', '012 02210078', '', '{}', '{}', 8)
  ) AS v(kind, name, phone, note, dests, hotels, sort_no)
 WHERE NOT EXISTS (SELECT 1 FROM public.corporate_contacts);

CREATE OR REPLACE FUNCTION ops_private.corp_contact_json(c public.corporate_contacts) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', c.id, 'kind', c.kind, 'name', c.name, 'phone', c.phone, 'whatsapp', c.whatsapp, 'note', c.note,
    'destinations', to_jsonb(c.destination_ids), 'hotels', to_jsonb(c.hotel_ids), 'sort_no', c.sort_no) $$;

-- Who answers a booking request for this hotel: {name, whatsapp} (whatsapp '' = none set).
CREATE OR REPLACE FUNCTION ops_private.corp_route(_hotel uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT jsonb_build_object('name', c.name, 'whatsapp', c.whatsapp, 'phone', c.phone) FROM public.corporate_contacts c
      WHERE c.active AND c.kind = 'reservation' AND c.whatsapp <> '' AND _hotel = ANY (c.hotel_ids) ORDER BY c.sort_no LIMIT 1),
    (SELECT jsonb_build_object('name', c.name, 'whatsapp', c.whatsapp, 'phone', c.phone) FROM public.corporate_contacts c
       JOIN public.accommodations a ON a.id = _hotel
      WHERE c.active AND c.kind = 'reservation' AND c.whatsapp <> '' AND a.destination_id = ANY (c.destination_ids) ORDER BY c.sort_no LIMIT 1),
    (SELECT jsonb_build_object('name', '', 'whatsapp', s.whatsapp, 'phone', s.phone) FROM public.corporate_settings s WHERE s.id = 1)) $$;

-- Staff: the list + the destinations to pick from.
CREATE OR REPLACE FUNCTION ops_private.corp_contacts_get() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.corp_guard();
  RETURN jsonb_build_object(
    'contacts', coalesce((SELECT jsonb_agg(ops_private.corp_contact_json(c) ORDER BY c.sort_no, c.name) FROM public.corporate_contacts c WHERE c.active), '[]'),
    'destinations', coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'name', d.name) ORDER BY d.name) FROM public.destinations d WHERE d.is_active), '[]'),
    'hotels', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'code', a.code) ORDER BY a.name)
                         FROM public.corporate_hotels h JOIN public.accommodations a ON a.id = h.accommodation_id WHERE h.active), '[]'));
END $$;

-- Staff: save the whole list (rows without id are new; active rows not sent are archived). All or nothing.
CREATE OR REPLACE FUNCTION ops_private.corp_contacts_save(_rows jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
        sort_no = i, active = true, updated_at = now(), updated_by = auth.uid()
      WHERE id = cid;
    ELSE
      INSERT INTO public.corporate_contacts(kind, name, phone, whatsapp, note, destination_ids, hotel_ids, sort_no)
      VALUES (k, nm, ph, wa, btrim(coalesce(it->>'note', '')),
        coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'destinations', '[]')) x), '{}'),
        coalesce((SELECT array_agg(x::uuid) FROM jsonb_array_elements_text(coalesce(it->'hotels', '[]')) x), '{}'), i)
      RETURNING id INTO cid;
    END IF;
    keep := keep || cid;
  END LOOP;
  UPDATE public.corporate_contacts SET active = false, updated_at = now(), updated_by = auth.uid()
   WHERE active AND NOT (id = ANY (keep));
  RETURN ops_private.corp_contacts_get();
END $$;

-- Public: each hotel carries who answers its requests; the catalog carries management + financial numbers.
CREATE OR REPLACE FUNCTION ops_private.corp_site_hotel_json(_hotel uuid, _full boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('slug', c.slug, 'name', a.name, 'destination', coalesce(d.name, ''), 'stars', a.stars,
      'amenities', to_jsonb(coalesce(a.amenities, '{}')), 'meal_plan', c.meal_plan,
      'card', coalesce(nullif(c.card_path, ''), c.hero_path), 'hero', coalesce(nullif(c.hero_path, ''), c.card_path),
      'booking', ops_private.corp_route(c.accommodation_id),
      'periods', coalesce((SELECT jsonb_agg(jsonb_build_object('from', p.date_from, 'to', p.date_to, 'room', p.room_label, 'meal', p.meal_plan,
                  'currency', p.currency, 'sgl', p.sgl, 'dbl', p.dbl, 'tpl', p.tpl, 'quad', p.quad, 'weekend', p.weekend_supplement,
                  'holiday', p.holiday_supplement, 'child_policy', p.child_policy, 'extra_charges', p.extra_charges, 'notes', p.notes)
                  ORDER BY p.date_from, p.sort_no, p.room_label)
                FROM public.corporate_rate_periods p
               WHERE p.accommodation_id = c.accommodation_id AND p.active AND p.date_to >= ops_private.corp_today()), '[]'))
    || CASE WHEN _full THEN jsonb_build_object('description', a.description, 'highlights', a.highlights, 'beach', c.beach_path,
         'gallery', c.gallery, 'child_policy', c.child_policy, 'extra_charges', c.extra_charges, 'notes', c.notes,
         'check_in', a.check_in_time, 'check_out', a.check_out_time, 'address', a.address, 'map_url', a.map_url)
       ELSE '{}'::jsonb END
    FROM public.corporate_hotels c JOIN public.accommodations a ON a.id = c.accommodation_id
    LEFT JOIN public.destinations d ON d.id = a.destination_id
   WHERE c.accommodation_id = _hotel $$;

CREATE OR REPLACE FUNCTION ops_private.corp_site_catalog() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('today', ops_private.corp_today(),
    'contact', (SELECT jsonb_build_object('whatsapp', whatsapp, 'phone', phone, 'email', email) FROM public.corporate_settings WHERE id = 1),
    'people', coalesce((SELECT jsonb_agg(jsonb_build_object('kind', p.kind, 'name', p.name, 'phone', p.phone, 'whatsapp', p.whatsapp, 'note', p.note)
                          ORDER BY p.sort_no, p.name)
                          FROM public.corporate_contacts p WHERE p.active AND p.kind IN ('management', 'financial')), '[]'),
    'hotels', coalesce((SELECT jsonb_agg(ops_private.corp_site_hotel_json(c.accommodation_id, false) ORDER BY c.sort_no, a.name)
                          FROM public.corporate_hotels c JOIN public.accommodations a ON a.id = c.accommodation_id
                         WHERE ops_private.corp_live(c.accommodation_id)), '[]')) $$;

CREATE OR REPLACE FUNCTION public.corp_contacts_get() RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_contacts_get() $$;
CREATE OR REPLACE FUNCTION public.corp_contacts_save(_rows jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_contacts_save(_rows) $$;

REVOKE ALL ON FUNCTION ops_private.corp_wa(text), ops_private.corp_contact_json(public.corporate_contacts), ops_private.corp_route(uuid),
  ops_private.corp_contacts_get(), ops_private.corp_contacts_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.corp_contacts_get(), ops_private.corp_contacts_save(jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.corp_contacts_get(), public.corp_contacts_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corp_contacts_get(), public.corp_contacts_save(jsonb) TO authenticated;
