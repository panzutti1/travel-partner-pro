-- «صفحة الفندق للعرض»: what sales show a customer, like a booking site — a description, amenities,
-- the location on a map, check-in / check-out times and a photo gallery (hotel and room photos).
-- Contracting (hotels.manage) fills it from the hotel page; everyone who books (hotel_bookings.manage,
-- rates.view, hotels.manage) reads it with public.hotel_profile(hotel).
-- Photos live in the public `hotel-photos` bucket at {hotel_id}/photo-<uuid>.<ext> (upload policy already
-- hotels.manage). Nothing is deleted: a photo is hidden (is_active = false).

ALTER TABLE public.accommodations
  ADD COLUMN IF NOT EXISTS description text NOT NULL DEFAULT '' CHECK (length(description) <= 5000),
  ADD COLUMN IF NOT EXISTS amenities text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS latitude numeric(9,6) CHECK (latitude BETWEEN -90 AND 90),
  ADD COLUMN IF NOT EXISTS longitude numeric(9,6) CHECK (longitude BETWEEN -180 AND 180),
  ADD COLUMN IF NOT EXISTS map_url text NOT NULL DEFAULT '' CHECK (length(map_url) <= 1000),
  ADD COLUMN IF NOT EXISTS check_in_time text NOT NULL DEFAULT '' CHECK (check_in_time = '' OR check_in_time ~ '^\d{2}:\d{2}$'),
  ADD COLUMN IF NOT EXISTS check_out_time text NOT NULL DEFAULT '' CHECK (check_out_time = '' OR check_out_time ~ '^\d{2}:\d{2}$'),
  ADD COLUMN IF NOT EXISTS highlights text NOT NULL DEFAULT '' CHECK (length(highlights) <= 500);
COMMENT ON COLUMN public.accommodations.amenities IS 'Amenity keys (wifi, pool, beach…); labels and icons live in the app (features/hotels/profile.ts).';
COMMENT ON COLUMN public.accommodations.highlights IS 'One line under the name: «على البحر مباشرة · 10 دقايق من المطار».';

CREATE TABLE public.accommodation_photos (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  path text NOT NULL UNIQUE CHECK (length(path) <= 500),
  caption text NOT NULL DEFAULT '' CHECK (length(caption) <= 200),
  room_type_id uuid REFERENCES public.room_types(id),
  sort_no int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT accommodation_photos_path_in_hotel CHECK (path LIKE accommodation_id::text || '/%')
);
CREATE INDEX accommodation_photos_hotel_idx ON public.accommodation_photos(accommodation_id, is_active, sort_no);
ALTER TABLE public.accommodation_photos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.accommodation_photos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.accommodation_photos TO authenticated;
GRANT ALL ON public.accommodation_photos TO service_role;
CREATE POLICY md_read ON public.accommodation_photos FOR SELECT TO authenticated
  USING (public.access_can('hotels.manage') OR public.access_can('hotel_bookings.manage') OR public.access_can('rates.view'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.accommodation_photos FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.accommodation_photos FOR EACH ROW EXECUTE FUNCTION md_private.audit();

CREATE OR REPLACE FUNCTION ops_private.hotel_profile_can_read() RETURNS boolean
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT public.access_can('hotels.manage') OR public.access_can('hotel_bookings.manage') OR public.access_can('rates.view') $$;

/** Everything shown on the hotel's display page. */
CREATE OR REPLACE FUNCTION ops_private.hotel_profile(_hotel uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; o jsonb;
BEGIN
  IF NOT ops_private.hotel_profile_can_read() THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الفنادق' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT jsonb_build_object(
    'id', h.id, 'code', h.code, 'name', h.name, 'stars', h.stars, 'address', h.address, 'phone', h.phone,
    'destination', d.name, 'governorate', g.name, 'cover_path', h.cover_path, 'rules', h.rules,
    'description', h.description, 'highlights', h.highlights, 'amenities', to_jsonb(h.amenities),
    'latitude', h.latitude, 'longitude', h.longitude, 'map_url', h.map_url,
    'check_in_time', h.check_in_time, 'check_out_time', h.check_out_time,
    'can_edit', public.access_can('hotels.manage'),
    'photos', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'path', p.path, 'caption', p.caption,
                                  'room_type_id', p.room_type_id, 'room', rt.name_ar, 'sort_no', p.sort_no)
                                ORDER BY p.sort_no, p.created_at)
                         FROM public.accommodation_photos p LEFT JOIN public.room_types rt ON rt.id = p.room_type_id
                        WHERE p.accommodation_id = h.id AND p.is_active), '[]'),
    'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object('room_type_id', rt.id, 'code', rt.code, 'name', rt.name_ar,
                                  'max_adults', coalesce(ar.max_adults, rt.base_occupancy),
                                  'max_children', coalesce(ar.max_children, rt.max_children), 'notes', ar.notes)
                                ORDER BY rt.sort_order, rt.name_ar)
                        FROM public.accommodation_room_types ar JOIN public.room_types rt ON rt.id = ar.room_type_id
                       WHERE ar.accommodation_id = h.id AND ar.is_active), '[]'))
    INTO o
    FROM (SELECT 1) x
    LEFT JOIN public.destinations d ON d.id = h.destination_id
    LEFT JOIN public.governorates g ON g.id = d.governorate_id;
  RETURN o;
END $$;

/** Contracting saves the display details (keys left out are kept). */
CREATE OR REPLACE FUNCTION ops_private.hotel_profile_save(_hotel uuid, _p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; am text[]; lat numeric; lng numeric;
BEGIN
  IF NOT public.access_can('hotels.manage') THEN
    RAISE EXCEPTION 'تفاصيل الفندق للتعاقدات بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF jsonb_typeof(_p) <> 'object' THEN RAISE EXCEPTION 'بيانات غير صالحة' USING ERRCODE = '22023'; END IF;

  IF _p ? 'amenities' THEN
    IF jsonb_typeof(_p->'amenities') <> 'array' THEN RAISE EXCEPTION 'المميزات لازم تكون قايمة' USING ERRCODE = '22023'; END IF;
    SELECT coalesce(array_agg(DISTINCT x ORDER BY x), '{}') INTO am FROM jsonb_array_elements_text(_p->'amenities') x;
    IF cardinality(am) > 80 OR EXISTS (SELECT 1 FROM unnest(am) x WHERE x !~ '^[a-z0-9_]{2,30}$') THEN
      RAISE EXCEPTION 'قايمة المميزات مش مظبوطة' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF _p ? 'latitude' OR _p ? 'longitude' THEN
    lat := nullif(_p->>'latitude', '')::numeric; lng := nullif(_p->>'longitude', '')::numeric;
    IF (lat IS NULL) <> (lng IS NULL) THEN RAISE EXCEPTION 'الموقع محتاج خط الطول والعرض مع بعض' USING ERRCODE = '22023'; END IF;
    IF lat IS NOT NULL AND (lat NOT BETWEEN -90 AND 90 OR lng NOT BETWEEN -180 AND 180) THEN
      RAISE EXCEPTION 'إحداثيات الموقع مش مظبوطة' USING ERRCODE = '22023';
    END IF;
  END IF;
  IF _p ? 'map_url' AND coalesce(_p->>'map_url', '') <> '' AND _p->>'map_url' !~* '^https?://' THEN
    RAISE EXCEPTION 'لينك الخريطة لازم يبدأ بـ https://' USING ERRCODE = '22023';
  END IF;

  UPDATE public.accommodations SET
    description = CASE WHEN _p ? 'description' THEN btrim(coalesce(_p->>'description', '')) ELSE description END,
    highlights = CASE WHEN _p ? 'highlights' THEN btrim(coalesce(_p->>'highlights', '')) ELSE highlights END,
    amenities = CASE WHEN _p ? 'amenities' THEN am ELSE amenities END,
    latitude = CASE WHEN _p ? 'latitude' OR _p ? 'longitude' THEN round(lat, 6) ELSE latitude END,
    longitude = CASE WHEN _p ? 'latitude' OR _p ? 'longitude' THEN round(lng, 6) ELSE longitude END,
    map_url = CASE WHEN _p ? 'map_url' THEN btrim(coalesce(_p->>'map_url', '')) ELSE map_url END,
    check_in_time = CASE WHEN _p ? 'check_in_time' THEN coalesce(_p->>'check_in_time', '') ELSE check_in_time END,
    check_out_time = CASE WHEN _p ? 'check_out_time' THEN coalesce(_p->>'check_out_time', '') ELSE check_out_time END
  WHERE id = _hotel;
  RETURN ops_private.hotel_profile(_hotel);
END $$;

/** A photo already uploaded to hotel-photos becomes part of the gallery (first one = cover if none). */
CREATE OR REPLACE FUNCTION ops_private.hotel_photo_add(_hotel uuid, _path text, _caption text DEFAULT '', _room uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; pid uuid; n int;
BEGIN
  IF NOT public.access_can('hotels.manage') THEN RAISE EXCEPTION 'صور الفندق للتعاقدات بس' USING ERRCODE = '42501'; END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF _path IS NULL OR _path NOT LIKE _hotel::text || '/%' THEN RAISE EXCEPTION 'مسار الصورة مش مظبوط' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'hotel-photos' AND name = _path) THEN
    RAISE EXCEPTION 'الصورة مترفعتش' USING ERRCODE = '23503';
  END IF;
  SELECT count(*) INTO n FROM public.accommodation_photos WHERE accommodation_id = _hotel AND is_active;
  IF n >= 60 THEN RAISE EXCEPTION 'أقصى حاجة 60 صورة للفندق' USING ERRCODE = '23514'; END IF;
  IF _room IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.room_types WHERE id = _room) THEN
    RAISE EXCEPTION 'نوع الغرفة غير موجود' USING ERRCODE = '23503';
  END IF;
  INSERT INTO public.accommodation_photos(accommodation_id, path, caption, room_type_id, sort_no)
  VALUES (_hotel, _path, left(btrim(coalesce(_caption, '')), 200), _room,
          coalesce((SELECT max(sort_no) + 1 FROM public.accommodation_photos WHERE accommodation_id = _hotel), 0))
  ON CONFLICT (path) DO UPDATE SET is_active = true
  RETURNING id INTO pid;
  IF coalesce(h.cover_path, '') = '' OR h.cover_path LIKE 'static:%' THEN
    UPDATE public.accommodations SET cover_path = _path WHERE id = _hotel;
  END IF;
  RETURN pid;
END $$;

/** Caption / room / hide; `cover` makes it the hotel's cover. Hiding the cover moves it to the next photo. */
CREATE OR REPLACE FUNCTION ops_private.hotel_photo_set(_id uuid, _p jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ph public.accommodation_photos; nxt text;
BEGIN
  IF NOT public.access_can('hotels.manage') THEN RAISE EXCEPTION 'صور الفندق للتعاقدات بس' USING ERRCODE = '42501'; END IF;
  SELECT * INTO ph FROM public.accommodation_photos WHERE id = _id FOR UPDATE;
  IF ph.id IS NULL THEN RAISE EXCEPTION 'الصورة غير موجودة' USING ERRCODE = '23503'; END IF;
  IF _p ? 'room_type_id' AND nullif(_p->>'room_type_id', '') IS NOT NULL
     AND NOT EXISTS (SELECT 1 FROM public.room_types WHERE id = (_p->>'room_type_id')::uuid) THEN
    RAISE EXCEPTION 'نوع الغرفة غير موجود' USING ERRCODE = '23503';
  END IF;
  UPDATE public.accommodation_photos SET
    caption = CASE WHEN _p ? 'caption' THEN left(btrim(coalesce(_p->>'caption', '')), 200) ELSE caption END,
    room_type_id = CASE WHEN _p ? 'room_type_id' THEN nullif(_p->>'room_type_id', '')::uuid ELSE room_type_id END,
    is_active = CASE WHEN _p ? 'active' THEN (_p->>'active')::boolean ELSE is_active END
  WHERE id = _id RETURNING * INTO ph;
  IF coalesce((_p->>'cover')::boolean, false) AND ph.is_active THEN
    UPDATE public.accommodations SET cover_path = ph.path WHERE id = ph.accommodation_id;
  END IF;
  IF NOT ph.is_active AND EXISTS (SELECT 1 FROM public.accommodations WHERE id = ph.accommodation_id AND cover_path = ph.path) THEN
    SELECT path INTO nxt FROM public.accommodation_photos
     WHERE accommodation_id = ph.accommodation_id AND is_active ORDER BY sort_no, created_at LIMIT 1;
    UPDATE public.accommodations SET cover_path = nxt WHERE id = ph.accommodation_id;
  END IF;
END $$;

/** New order of the gallery (ids in order; others keep theirs after). */
CREATE OR REPLACE FUNCTION ops_private.hotel_photos_order(_hotel uuid, _ids uuid[])
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('hotels.manage') THEN RAISE EXCEPTION 'صور الفندق للتعاقدات بس' USING ERRCODE = '42501'; END IF;
  UPDATE public.accommodation_photos p SET sort_no = x.n - 1
    FROM unnest(_ids) WITH ORDINALITY x(id, n)
   WHERE p.id = x.id AND p.accommodation_id = _hotel;
END $$;

REVOKE ALL ON FUNCTION ops_private.hotel_profile_can_read(), ops_private.hotel_profile(uuid), ops_private.hotel_profile_save(uuid, jsonb),
  ops_private.hotel_photo_add(uuid, text, text, uuid), ops_private.hotel_photo_set(uuid, jsonb), ops_private.hotel_photos_order(uuid, uuid[])
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hotel_profile_can_read(), ops_private.hotel_profile(uuid), ops_private.hotel_profile_save(uuid, jsonb),
  ops_private.hotel_photo_add(uuid, text, text, uuid), ops_private.hotel_photo_set(uuid, jsonb), ops_private.hotel_photos_order(uuid, uuid[])
  TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hotel_profile(_hotel uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.hotel_profile(_hotel) $$;
CREATE OR REPLACE FUNCTION public.hotel_profile_save(_hotel uuid, _p jsonb) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hotel_profile_save(_hotel, _p) $$;
CREATE OR REPLACE FUNCTION public.hotel_photo_add(_hotel uuid, _path text, _caption text DEFAULT '', _room uuid DEFAULT NULL) RETURNS uuid
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hotel_photo_add(_hotel, _path, _caption, _room) $$;
CREATE OR REPLACE FUNCTION public.hotel_photo_set(_id uuid, _p jsonb) RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hotel_photo_set(_id, _p) $$;
CREATE OR REPLACE FUNCTION public.hotel_photos_order(_hotel uuid, _ids uuid[]) RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hotel_photos_order(_hotel, _ids) $$;
REVOKE ALL ON FUNCTION public.hotel_profile(uuid), public.hotel_profile_save(uuid, jsonb), public.hotel_photo_add(uuid, text, text, uuid),
  public.hotel_photo_set(uuid, jsonb), public.hotel_photos_order(uuid, uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_profile(uuid), public.hotel_profile_save(uuid, jsonb), public.hotel_photo_add(uuid, text, text, uuid),
  public.hotel_photo_set(uuid, jsonb), public.hotel_photos_order(uuid, uuid[]) TO authenticated;
