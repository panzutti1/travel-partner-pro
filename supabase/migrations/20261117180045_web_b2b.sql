-- B2B website (owner's decisions 2026-11-17, doc «موقع الشركات B2B»): hand-entered B2B prices, publishing,
-- and booking requests that become normal bookings through «إنشاء حجز». Additions only: no existing table,
-- price or booking is changed. The site reads through the public web_* functions below (anon), never tables.

-- ── permissions ────────────────────────────────────────────────────────────────────────────────────────
INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'website.manage' FROM unnest(ARRAY['purchasing', 'general_manager', 'system_administrator']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;
INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'web_requests.manage' FROM unnest(ARRAY['sales', 'operations', 'reservations_manager', 'general_manager', 'system_administrator']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

-- ── tables ─────────────────────────────────────────────────────────────────────────────────────────────
-- B2B night prices per room type inside an existing general sell season (null = no B2B price).
CREATE TABLE IF NOT EXISTS public.web_rate_rooms (
  rate_id uuid NOT NULL REFERENCES public.stay_rates(id),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  weekday_price numeric(12,2) CHECK (weekday_price IS NULL OR weekday_price > 0),
  weekend_price numeric(12,2) CHECK (weekend_price IS NULL OR weekend_price > 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (rate_id, room_type_id));

-- B2B prices of an offer, same shape as its own prices:
--   plain {price}; umrah/hajj {options:[{double,triple,quad}], child, infant}; daytrip {options:[{adult,child,infant}|{group}]}
CREATE TABLE IF NOT EXISTS public.web_offer_prices (
  offer_id uuid PRIMARY KEY REFERENCES public.service_offers(id),
  prices jsonb NOT NULL DEFAULT '{}',
  from_price numeric(12,2),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());

CREATE TABLE IF NOT EXISTS public.web_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('hotel', 'offer')),
  accommodation_id uuid REFERENCES public.accommodations(id),
  offer_id uuid REFERENCES public.service_offers(id),
  published boolean NOT NULL DEFAULT false,
  featured boolean NOT NULL DEFAULT false,
  sort_no integer NOT NULL DEFAULT 0,
  slug text NOT NULL CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(slug) <= 80),
  published_at timestamptz, published_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid(),
  CHECK ((kind = 'hotel') = (accommodation_id IS NOT NULL) AND (kind = 'offer') = (offer_id IS NOT NULL)));
CREATE UNIQUE INDEX IF NOT EXISTS web_listings_slug_uq ON public.web_listings (kind, slug);
CREATE UNIQUE INDEX IF NOT EXISTS web_listings_hotel_uq ON public.web_listings (accommodation_id) WHERE accommodation_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS web_listings_offer_uq ON public.web_listings (offer_id) WHERE offer_id IS NOT NULL;

CREATE SEQUENCE IF NOT EXISTS public.web_request_no_seq;
CREATE TABLE IF NOT EXISTS public.web_booking_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'assigned', 'converted', 'rejected')),
  kind text NOT NULL CHECK (kind IN ('hotel', 'offer')),
  accommodation_id uuid REFERENCES public.accommodations(id),
  offer_id uuid REFERENCES public.service_offers(id),
  item_title text NOT NULL DEFAULT '',
  company_name text NOT NULL CHECK (length(btrim(company_name)) BETWEEN 2 AND 160),
  contact_name text NOT NULL CHECK (length(btrim(contact_name)) BETWEEN 2 AND 120),
  phone text NOT NULL,
  phone_key text NOT NULL,
  email text NOT NULL DEFAULT '',
  lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  details jsonb NOT NULL DEFAULT '{}',
  quoted jsonb NOT NULL DEFAULT '{}',
  party_id uuid REFERENCES public.parties(id),
  assigned_to uuid, assigned_at timestamptz,
  reservation_id uuid REFERENCES public.reservations(id),
  converted_at timestamptz, converted_by uuid,
  reject_reason text,
  client_key text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS web_requests_status_idx ON public.web_booking_requests (status, created_at DESC);
CREATE INDEX IF NOT EXISTS web_requests_phone_idx ON public.web_booking_requests (phone_key, created_at DESC);
CREATE INDEX IF NOT EXISTS web_requests_client_idx ON public.web_booking_requests (client_key, created_at DESC);

CREATE TABLE IF NOT EXISTS public.web_request_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  request_id uuid NOT NULL REFERENCES public.web_booking_requests(id),
  event text NOT NULL CHECK (event IN ('submitted', 'assigned', 'note', 'converted', 'rejected', 'reopened')),
  note text NOT NULL DEFAULT '',
  actor uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS web_request_events_req_idx ON public.web_request_events (request_id, id);

ALTER TABLE public.web_rate_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_offer_prices ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_listings ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_booking_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_request_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_rate_rooms, public.web_offer_prices, public.web_listings, public.web_booking_requests, public.web_request_events FROM anon, authenticated;
GRANT SELECT ON public.web_rate_rooms, public.web_offer_prices, public.web_listings TO authenticated;
GRANT SELECT ON public.web_booking_requests, public.web_request_events TO authenticated;
CREATE POLICY web_rate_rooms_read ON public.web_rate_rooms FOR SELECT TO authenticated USING (true);
CREATE POLICY web_offer_prices_read ON public.web_offer_prices FOR SELECT TO authenticated USING (true);
CREATE POLICY web_listings_read ON public.web_listings FOR SELECT TO authenticated USING (true);
CREATE POLICY web_requests_read ON public.web_booking_requests FOR SELECT TO authenticated
  USING (public.access_can('web_requests.manage') OR public.access_can('website.manage'));
CREATE POLICY web_request_events_read ON public.web_request_events FOR SELECT TO authenticated
  USING (public.access_can('web_requests.manage') OR public.access_can('website.manage'));

-- nothing is ever deleted (hide / null prices instead)
CREATE OR REPLACE FUNCTION ops_private.web_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'لا يمكن حذف بيانات الموقع'; END $$;
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_rate_rooms FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_offer_prices FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_listings FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_booking_requests FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_request_events FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();

-- ── helpers ────────────────────────────────────────────────────────────────────────────────────────────
-- Drops price / cost / supplier keys anywhere in a json value (what the site may show of a program).
CREATE OR REPLACE FUNCTION ops_private.web_strip(_j jsonb) RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE k text; v jsonb; o jsonb := '{}'; a jsonb := '[]';
BEGIN
  IF _j IS NULL THEN RETURN NULL; END IF;
  IF jsonb_typeof(_j) = 'object' THEN
    FOR k, v IN SELECT * FROM jsonb_each(_j) LOOP
      IF k ~* '(price|cost|sell|agreed|addons|channel|supplier|margin|commission)' THEN CONTINUE; END IF;
      o := o || jsonb_build_object(k, ops_private.web_strip(v));
    END LOOP;
    RETURN o;
  ELSIF jsonb_typeof(_j) = 'array' THEN
    FOR v IN SELECT * FROM jsonb_array_elements(_j) LOOP a := a || jsonb_build_array(ops_private.web_strip(v)); END LOOP;
    RETURN a;
  END IF;
  RETURN _j;
END $$;

CREATE OR REPLACE FUNCTION ops_private.web_num(_v jsonb) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN jsonb_typeof(_v) = 'number' THEN (_v #>> '{}')::numeric
              WHEN jsonb_typeof(_v) = 'string' AND (_v #>> '{}') ~ '^\s*[0-9]+(\.[0-9]+)?\s*$' THEN btrim(_v #>> '{}')::numeric END
$$;

CREATE OR REPLACE FUNCTION ops_private.web_slug(_s text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT nullif(btrim(regexp_replace(lower(coalesce(_s, '')), '[^a-z0-9]+', '-', 'g'), '-'), '')
$$;

-- A general (not customer / category) active sell season.
CREATE OR REPLACE FUNCTION ops_private.web_general_sell(_rate uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = _rate AND r.kind = 'sell' AND r.customer_party_id IS NULL AND r.category_id IS NULL)
$$;

-- ── B2B hotel prices ───────────────────────────────────────────────────────────────────────────────────
-- Rooms of a sell season with sell, cost (cost viewers only) and B2B prices.
CREATE OR REPLACE FUNCTION ops_private.web_rate_rooms_get(_rate uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.stay_rates; costs boolean := public.access_can('supplier_costs.view');
BEGIN
  IF NOT (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('rates.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.stay_rates WHERE id = _rate;
  IF r.id IS NULL OR r.kind <> 'sell' THEN RAISE EXCEPTION 'موسم البيع غير موجود'; END IF;
  RETURN jsonb_build_object(
    'rate_id', r.id, 'general', r.customer_party_id IS NULL AND r.category_id IS NULL,
    'currency', r.currency, 'meal_plan', r.meal_plan, 'valid_from', r.valid_from, 'valid_to', r.valid_to,
    'can_edit', public.access_can('sell_prices.manage'),
    'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'room_type_id', rt.id, 'name', rt.name_ar, 'code', rt.code,
        'sell_weekday', rr.weekday_price, 'sell_weekend', rr.weekend_price,
        'cost_weekday', CASE WHEN costs THEN cr.weekday_price END, 'cost_weekend', CASE WHEN costs THEN cr.weekend_price END,
        'b2b_weekday', w.weekday_price, 'b2b_weekend', w.weekend_price) ORDER BY rt.sort_order, rt.name_ar)
      FROM public.stay_rate_rooms rr JOIN public.room_types rt ON rt.id = rr.room_type_id
      LEFT JOIN public.stay_rate_rooms cr ON cr.rate_id = r.cost_rate_id AND cr.room_type_id = rr.room_type_id
      LEFT JOIN public.web_rate_rooms w ON w.rate_id = r.id AND w.room_type_id = rr.room_type_id
      WHERE rr.rate_id = r.id), '[]'));
END $$;

-- Save B2B prices of a general sell season: items [{room_type_id, weekday, weekend}] (null/'' = no B2B price).
-- Never below the linked cost season's night price on any night of the season.
CREATE OR REPLACE FUNCTION ops_private.web_rate_rooms_save(_rate uuid, _items jsonb) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.stay_rates; it jsonb; room uuid; wd numeric; we numeric; d date; c numeric; b numeric; wkend smallint[]; rname text;
BEGIN
  IF NOT public.access_can('sell_prices.manage') THEN RAISE EXCEPTION 'تسعير B2B للحسابات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.stay_rates WHERE id = _rate FOR UPDATE;
  IF r.id IS NULL OR r.kind <> 'sell' THEN RAISE EXCEPTION 'موسم البيع غير موجود'; END IF;
  IF r.customer_party_id IS NOT NULL OR r.category_id IS NOT NULL THEN RAISE EXCEPTION 'سعر B2B بيتكتب في موسم البيع العام بس (مش موسم عميل أو فئة)'; END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'بيانات غير صحيحة'; END IF;
  SELECT coalesce(weekend_days, '{}') INTO wkend FROM public.accommodations WHERE id = r.accommodation_id;
  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    room := (it->>'room_type_id')::uuid;
    IF NOT EXISTS (SELECT 1 FROM public.stay_rate_rooms WHERE rate_id = r.id AND room_type_id = room) THEN
      RAISE EXCEPTION 'نوع الغرفة مش موجود في الموسم ده'; END IF;
    wd := ops_private.web_num(it->'weekday'); we := ops_private.web_num(it->'weekend');
    IF wd IS NOT NULL AND wd <= 0 OR we IS NOT NULL AND we <= 0 THEN RAISE EXCEPTION 'السعر لازم يكون أكبر من صفر'; END IF;
    IF we IS NOT NULL AND wd IS NULL THEN RAISE EXCEPTION 'اكتب سعر الليلة العادية الأول'; END IF;
    IF wd IS NOT NULL AND r.cost_rate_id IS NOT NULL THEN
      SELECT name_ar INTO rname FROM public.room_types WHERE id = room;
      FOR d IN SELECT g::date FROM generate_series(r.valid_from, r.valid_to, interval '1 day') g LOOP
        c := ops_private.rate_night(r.cost_rate_id, room, d);
        b := CASE WHEN extract(isodow FROM d)::smallint = ANY (wkend) AND we IS NOT NULL THEN we ELSE wd END;
        IF c IS NOT NULL AND b < c THEN
          RAISE EXCEPTION 'سعر B2B للغرفة % ليلة % (%) أقل من التكلفة (%)', rname, to_char(d, 'DD/MM/YYYY'), b, c;
        END IF;
      END LOOP;
    END IF;
    INSERT INTO public.web_rate_rooms(rate_id, room_type_id, weekday_price, weekend_price)
    VALUES (r.id, room, wd, we)
    ON CONFLICT (rate_id, room_type_id) DO UPDATE
      SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price, updated_at = now(), updated_by = auth.uid();
  END LOOP;
END $$;

-- ── B2B offer prices ───────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.web_offer_price_save(_offer uuid, _p jsonb) RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.service_offers; c public.service_offer_costs; clean jsonb := '{}'; opts jsonb := '[]'; e jsonb; ce jsonb; i int := 0;
        k text; n numeric; cn numeric; mn numeric; one jsonb; keys text[];
BEGIN
  IF NOT public.access_can('sell_prices.manage') THEN RAISE EXCEPTION 'تسعير B2B للحسابات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  SELECT * INTO o FROM public.service_offers WHERE id = _offer FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'العرض غير موجود'; END IF;
  SELECT * INTO c FROM public.service_offer_costs WHERE offer_id = o.id;
  _p := coalesce(_p, '{}');
  IF o.kind IN ('umrah', 'hajj', 'daytrip') THEN
    keys := CASE WHEN o.kind = 'daytrip' THEN ARRAY['adult', 'child', 'infant', 'group'] ELSE ARRAY['double', 'triple', 'quad'] END;
    FOR e IN SELECT * FROM jsonb_array_elements(coalesce(_p->'options', '[]')) LOOP
      ce := c.program_cost->'options'->i; one := '{}';
      FOREACH k IN ARRAY keys LOOP
        n := ops_private.web_num(e->k);
        IF n IS NULL THEN CONTINUE; END IF;
        IF n < 0 OR (n = 0 AND k <> 'infant') THEN RAISE EXCEPTION 'سعر B2B غير صحيح'; END IF;
        cn := ops_private.web_num(ce->k);
        IF cn IS NOT NULL AND n < cn THEN RAISE EXCEPTION 'سعر B2B (%) أقل من التكلفة (%) في الاختيار %', n, cn, i + 1; END IF;
        one := one || jsonb_build_object(k, n);
        IF k <> 'infant' AND k <> 'child' THEN mn := least(coalesce(mn, n), n); END IF;
      END LOOP;
      opts := opts || jsonb_build_array(one); i := i + 1;
    END LOOP;
    clean := jsonb_build_object('options', opts);
    IF o.kind <> 'daytrip' THEN
      FOREACH k IN ARRAY ARRAY['child', 'infant'] LOOP
        n := ops_private.web_num(_p->k);
        IF n IS NULL THEN CONTINUE; END IF;
        cn := ops_private.web_num(c.program_cost->k);
        IF n < 0 OR (cn IS NOT NULL AND n < cn) THEN RAISE EXCEPTION 'سعر B2B للطفل / الرضيع أقل من التكلفة'; END IF;
        clean := clean || jsonb_build_object(k, n);
      END LOOP;
    END IF;
  ELSE
    n := ops_private.web_num(_p->'price');
    IF n IS NOT NULL THEN
      IF n <= 0 THEN RAISE EXCEPTION 'سعر B2B غير صحيح'; END IF;
      IF c.cost IS NOT NULL AND n < c.cost THEN RAISE EXCEPTION 'سعر B2B (%) أقل من التكلفة (%)', n, c.cost; END IF;
      clean := jsonb_build_object('price', n); mn := n;
    END IF;
  END IF;
  INSERT INTO public.web_offer_prices(offer_id, prices, from_price) VALUES (o.id, clean, mn)
  ON CONFLICT (offer_id) DO UPDATE SET prices = excluded.prices, from_price = excluded.from_price, updated_at = now(), updated_by = auth.uid();
  RETURN mn;
END $$;

-- ── what the site may show ─────────────────────────────────────────────────────────────────────────────
-- Lowest upcoming B2B night of a hotel {price, currency, meal_plan} or null.
CREATE OR REPLACE FUNCTION ops_private.web_hotel_from(_hotel uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('price', p, 'currency', cur, 'meal_plan', meal) FROM (
    SELECT least(w.weekday_price, coalesce(w.weekend_price, w.weekday_price)) p, r.currency cur, r.meal_plan meal
      FROM public.web_rate_rooms w JOIN public.stay_rates r ON r.id = w.rate_id
     WHERE r.accommodation_id = _hotel AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL
       AND r.category_id IS NULL AND r.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL
     ORDER BY r.currency <> 'EGP', 1 LIMIT 1) x
$$;

-- Why a listing can't be on the site yet (empty = ready).
CREATE OR REPLACE FUNCTION ops_private.web_missing(_kind text, _id uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m text[] := '{}'; a public.accommodations; o public.service_offers; p public.web_offer_prices; w jsonb;
BEGIN
  IF _kind = 'hotel' THEN
    SELECT * INTO a FROM public.accommodations WHERE id = _id;
    IF a.status <> 'active' THEN m := m || 'الفندق مش شغال'; END IF;
    IF a.contract_mode <> 'contracted' THEN m := m || 'الفندق مش متعاقد'; END IF;
    IF coalesce(a.cover_path, '') = '' AND NOT EXISTS (SELECT 1 FROM public.accommodation_photos WHERE accommodation_id = a.id AND is_active) THEN m := m || 'مفيش صور'; END IF;
    IF coalesce(btrim(a.description), '') = '' THEN m := m || 'مفيش وصف'; END IF;
    IF ops_private.web_hotel_from(a.id) IS NULL THEN m := m || 'مفيش سعر B2B في موسم جاي'; END IF;
  ELSE
    SELECT * INTO o FROM public.service_offers WHERE id = _id;
    SELECT * INTO p FROM public.web_offer_prices WHERE offer_id = _id;
    w := CASE WHEN o.kind IN ('umrah', 'hajj') THEN coalesce(o.program->'web', '{}') ELSE coalesce(o.web, '{}') END;
    IF NOT o.is_active THEN m := m || 'العرض مقفول'; END IF;
    IF o.valid_to IS NOT NULL AND o.valid_to < (now() AT TIME ZONE 'Africa/Cairo')::date THEN m := m || 'العرض خلص'; END IF;
    IF jsonb_array_length(coalesce(w->'photos', '[]')) = 0 THEN m := m || 'مفيش صور'; END IF;
    IF coalesce(btrim(w->>'description'), '') = '' THEN m := m || 'مفيش وصف'; END IF;
    IF p.from_price IS NULL THEN m := m || 'مفيش سعر B2B'; END IF;
  END IF;
  RETURN m;
END $$;

-- ── management (system) ────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.web_admin_list() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('website.manage') OR public.access_can('sell_prices.manage')) THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'can_publish', public.access_can('website.manage'),
    'can_price', public.access_can('sell_prices.manage'),
    'hotels', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', a.id, 'name', a.name, 'city', d.name, 'stars', a.stars, 'cover_path', a.cover_path, 'is_demo', a.is_demo,
        'listing', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object('id', l.id, 'published', l.published, 'featured', l.featured, 'sort_no', l.sort_no, 'slug', l.slug, 'published_at', l.published_at) END,
        'from', ops_private.web_hotel_from(a.id),
        'missing', to_jsonb(ops_private.web_missing('hotel', a.id))) ORDER BY coalesce(l.published, false) DESC, l.sort_no, a.name)
      FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
      LEFT JOIN public.web_listings l ON l.accommodation_id = a.id
      WHERE a.status = 'active' AND a.contract_mode = 'contracted'), '[]'),
    'offers', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', o.id, 'kind', o.kind, 'title', o.title, 'currency', o.currency, 'valid_from', o.valid_from, 'valid_to', o.valid_to,
        'cover', CASE WHEN o.kind IN ('umrah', 'hajj') THEN o.program->'web'->'photos'->>0 ELSE o.web->'photos'->>0 END,
        'listing', CASE WHEN l.id IS NULL THEN NULL ELSE jsonb_build_object('id', l.id, 'published', l.published, 'featured', l.featured, 'sort_no', l.sort_no, 'slug', l.slug, 'published_at', l.published_at) END,
        'from_price', p.from_price,
        'missing', to_jsonb(ops_private.web_missing('offer', o.id))) ORDER BY coalesce(l.published, false) DESC, l.sort_no, o.kind, o.title)
      FROM public.service_offers o
      LEFT JOIN public.web_listings l ON l.offer_id = o.id
      LEFT JOIN public.web_offer_prices p ON p.offer_id = o.id
      WHERE o.is_active AND (o.valid_to IS NULL OR o.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date)), '[]'),
    'requests_new', (SELECT count(*) FROM public.web_booking_requests WHERE status = 'new'));
END $$;

-- Publish / hide / feature / order / slug. _p = {published?, featured?, sort_no?, slug?}; keys left out are kept.
CREATE OR REPLACE FUNCTION ops_private.web_listing_set(_kind text, _id uuid, _p jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.web_listings; s text; base text; m text[]; pub boolean;
BEGIN
  IF NOT public.access_can('website.manage') THEN RAISE EXCEPTION 'النشر على الموقع للتعاقدات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('hotel', 'offer') THEN RAISE EXCEPTION 'نوع غير معروف'; END IF;
  IF _kind = 'hotel' AND NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _id) OR
     _kind = 'offer' AND NOT EXISTS (SELECT 1 FROM public.service_offers WHERE id = _id) THEN RAISE EXCEPTION 'غير موجود'; END IF;
  SELECT * INTO l FROM public.web_listings WHERE (_kind = 'hotel' AND accommodation_id = _id) OR (_kind = 'offer' AND offer_id = _id) FOR UPDATE;
  IF _p ? 'slug' THEN
    s := ops_private.web_slug(_p->>'slug');
    IF s IS NULL THEN RAISE EXCEPTION 'لينك الصفحة لازم يكون حروف إنجليزي وأرقام'; END IF;
  ELSIF l.id IS NULL THEN
    base := coalesce(ops_private.web_slug(CASE WHEN _kind = 'hotel' THEN (SELECT name FROM public.accommodations WHERE id = _id)
                                               ELSE (SELECT title FROM public.service_offers WHERE id = _id) END),
                     CASE WHEN _kind = 'hotel' THEN ops_private.web_slug((SELECT code FROM public.accommodations WHERE id = _id))
                          ELSE 'offer-' || left(replace(_id::text, '-', ''), 8) END, 'item');
    s := left(base, 70);
    IF EXISTS (SELECT 1 FROM public.web_listings WHERE kind = _kind AND slug = s) THEN s := left(base, 60) || '-' || left(replace(_id::text, '-', ''), 6); END IF;
  END IF;
  IF s IS NOT NULL AND EXISTS (SELECT 1 FROM public.web_listings WHERE kind = _kind AND slug = s AND id IS DISTINCT FROM l.id) THEN
    RAISE EXCEPTION 'اللينك ده مستخدم لحاجة تانية'; END IF;
  pub := coalesce((_p->>'published')::boolean, l.published, false);
  IF pub AND NOT coalesce(l.published, false) THEN
    m := ops_private.web_missing(_kind, _id);
    IF cardinality(m) > 0 THEN RAISE EXCEPTION 'مينفعش ينزل على الموقع: %', array_to_string(m, '، '); END IF;
  END IF;
  IF l.id IS NULL THEN
    INSERT INTO public.web_listings(kind, accommodation_id, offer_id, published, featured, sort_no, slug, published_at, published_by)
    VALUES (_kind, CASE WHEN _kind = 'hotel' THEN _id END, CASE WHEN _kind = 'offer' THEN _id END, pub,
            coalesce((_p->>'featured')::boolean, false), coalesce((_p->>'sort_no')::int, 0), s,
            CASE WHEN pub THEN now() END, CASE WHEN pub THEN auth.uid() END)
    RETURNING * INTO l;
  ELSE
    UPDATE public.web_listings SET
      published = pub,
      featured = coalesce((_p->>'featured')::boolean, featured),
      sort_no = coalesce((_p->>'sort_no')::int, sort_no),
      slug = coalesce(s, slug),
      published_at = CASE WHEN pub AND NOT published THEN now() ELSE published_at END,
      published_by = CASE WHEN pub AND NOT published THEN auth.uid() ELSE published_by END,
      updated_at = now(), updated_by = auth.uid()
    WHERE id = l.id RETURNING * INTO l;
  END IF;
  RETURN l.id;
END $$;

-- ── public site (anon) ─────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.web_live(_l public.web_listings) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _l.published AND cardinality(ops_private.web_missing(_l.kind, coalesce(_l.accommodation_id, _l.offer_id))) = 0
$$;

CREATE OR REPLACE FUNCTION public.web_catalog() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'hotels', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'slug', l.slug, 'featured', l.featured, 'name', a.name, 'city', d.name, 'stars', a.stars, 'highlights', a.highlights,
        'cover', coalesce(nullif(a.cover_path, ''), (SELECT p.path FROM public.accommodation_photos p WHERE p.accommodation_id = a.id AND p.is_active ORDER BY p.sort_no LIMIT 1)),
        'from', ops_private.web_hotel_from(a.id)) ORDER BY l.featured DESC, l.sort_no, a.name)
      FROM public.web_listings l JOIN public.accommodations a ON a.id = l.accommodation_id
      LEFT JOIN public.destinations d ON d.id = a.destination_id
      WHERE l.kind = 'hotel' AND ops_private.web_live(l)), '[]'),
    'offers', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'slug', l.slug, 'featured', l.featured, 'kind', o.kind, 'title', o.title, 'currency', o.currency,
        'valid_from', o.valid_from, 'valid_to', o.valid_to, 'pricing', o.pricing,
        'description', CASE WHEN o.kind IN ('umrah', 'hajj') THEN o.program->'web'->>'description' ELSE o.web->>'description' END,
        'cover', CASE WHEN o.kind IN ('umrah', 'hajj') THEN o.program->'web'->'photos'->>0 ELSE o.web->'photos'->>0 END,
        'days', o.program->'days', 'nights', o.program->'nights', 'destination', o.program->>'destination',
        'from_price', p.from_price) ORDER BY l.featured DESC, l.sort_no, o.title)
      FROM public.web_listings l JOIN public.service_offers o ON o.id = l.offer_id
      JOIN public.web_offer_prices p ON p.offer_id = o.id
      WHERE l.kind = 'offer' AND ops_private.web_live(l)), '[]'))
$$;

CREATE OR REPLACE FUNCTION public.web_item(_kind text, _slug text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.web_listings; a public.accommodations; o public.service_offers;
BEGIN
  SELECT * INTO l FROM public.web_listings WHERE kind = _kind AND slug = lower(_slug);
  IF l.id IS NULL OR NOT ops_private.web_live(l) THEN RETURN NULL; END IF;
  IF _kind = 'hotel' THEN
    SELECT * INTO a FROM public.accommodations WHERE id = l.accommodation_id;
    RETURN jsonb_build_object(
      'kind', 'hotel', 'id', a.id, 'slug', l.slug, 'name', a.name, 'stars', a.stars, 'address', a.address,
      'city', (SELECT name FROM public.destinations WHERE id = a.destination_id),
      'description', a.description, 'highlights', a.highlights, 'amenities', to_jsonb(coalesce(a.amenities, '{}')),
      'latitude', a.latitude, 'longitude', a.longitude, 'map_url', a.map_url,
      'check_in_time', a.check_in_time, 'check_out_time', a.check_out_time, 'cover', a.cover_path,
      'photos', coalesce((SELECT jsonb_agg(jsonb_build_object('path', p.path, 'caption', p.caption, 'room_type_id', p.room_type_id) ORDER BY p.sort_no)
                          FROM public.accommodation_photos p WHERE p.accommodation_id = a.id AND p.is_active), '[]'),
      'rooms', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('id', rt.id, 'name', rt.name_ar, 'code', rt.code,
                            'occupancy', rt.base_occupancy, 'max_children', rt.max_children))
                          FROM public.web_rate_rooms w JOIN public.stay_rates r ON r.id = w.rate_id JOIN public.room_types rt ON rt.id = w.room_type_id
                          WHERE r.accommodation_id = a.id AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL AND r.category_id IS NULL
                            AND r.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL), '[]'),
      'seasons', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('meal_plan', r.meal_plan, 'currency', r.currency, 'from', r.valid_from, 'to', r.valid_to))
                          FROM public.web_rate_rooms w JOIN public.stay_rates r ON r.id = w.rate_id
                          WHERE r.accommodation_id = a.id AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL AND r.category_id IS NULL
                            AND r.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL), '[]'),
      'from', ops_private.web_hotel_from(a.id));
  END IF;
  SELECT * INTO o FROM public.service_offers WHERE id = l.offer_id;
  RETURN jsonb_build_object(
    'kind', o.kind, 'id', o.id, 'slug', l.slug, 'title', o.title, 'currency', o.currency, 'pricing', o.pricing,
    'valid_from', o.valid_from, 'valid_to', o.valid_to,
    'details', ops_private.web_strip(o.details),
    'program', ops_private.web_strip(o.program),
    'web', CASE WHEN o.kind IN ('umrah', 'hajj') THEN coalesce(o.program->'web', '{}') ELSE coalesce(o.web, '{}') END,
    'prices', (SELECT prices FROM public.web_offer_prices WHERE offer_id = o.id),
    'from_price', (SELECT from_price FROM public.web_offer_prices WHERE offer_id = o.id));
END $$;

-- B2B total for a published hotel: per meal plan × currency, each room type with its nights total, or
-- on_request when a night has no B2B price, is a special-date night, or the price fell below cost.
CREATE OR REPLACE FUNCTION public.web_hotel_quote(_slug text, _check_in date, _check_out date) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.web_listings; h uuid; n int;
BEGIN
  SELECT * INTO l FROM public.web_listings WHERE kind = 'hotel' AND slug = lower(_slug);
  IF l.id IS NULL OR NOT ops_private.web_live(l) THEN RETURN NULL; END IF;
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in THEN RAISE EXCEPTION 'اختار تاريخ دخول وخروج صحيح'; END IF;
  IF _check_in < (now() AT TIME ZONE 'Africa/Cairo')::date THEN RAISE EXCEPTION 'تاريخ الدخول فات'; END IF;
  n := _check_out - _check_in;
  IF n > 60 THEN RAISE EXCEPTION 'أقصى مدة 60 ليلة'; END IF;
  h := l.accommodation_id;
  RETURN jsonb_build_object('nights', n, 'options', coalesce((
    WITH nn AS (SELECT g::date night, extract(isodow FROM g)::smallint = ANY (coalesce((SELECT weekend_days FROM public.accommodations WHERE id = h), '{}')) wk
                FROM generate_series(_check_in, _check_out - 1, interval '1 day') g),
         combos AS (SELECT DISTINCT r.meal_plan, r.currency FROM public.stay_rates r JOIN public.web_rate_rooms w ON w.rate_id = r.id
                    WHERE r.accommodation_id = h AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL
                      AND r.category_id IS NULL AND r.valid_to >= _check_in AND r.valid_from < _check_out AND w.weekday_price IS NOT NULL),
         s AS (SELECT c.meal_plan, c.currency, nn.night, nn.wk, x.id rate_id, x.cost_rate_id
               FROM combos c CROSS JOIN nn LEFT JOIN LATERAL (
                 SELECT r.id, r.cost_rate_id FROM public.stay_rates r
                 WHERE r.accommodation_id = h AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL AND r.category_id IS NULL
                   AND r.meal_plan = c.meal_plan AND r.currency = c.currency AND nn.night BETWEEN r.valid_from AND r.valid_to
                 ORDER BY r.created_at DESC LIMIT 1) x ON true),
         p AS (SELECT s.meal_plan, s.currency, w.room_type_id, s.night,
                      CASE WHEN s.wk AND w.weekend_price IS NOT NULL THEN w.weekend_price ELSE w.weekday_price END price,
                      EXISTS (SELECT 1 FROM public.stay_rate_dates d WHERE d.rate_id = s.rate_id AND d.room_type_id = w.room_type_id AND d.rate_date = s.night) special,
                      ops_private.rate_night(s.cost_rate_id, w.room_type_id, s.night) cost
               FROM s JOIN public.web_rate_rooms w ON w.rate_id = s.rate_id AND w.weekday_price IS NOT NULL),
         rooms AS (SELECT p.meal_plan, p.currency, p.room_type_id, count(*) priced,
                          bool_or(p.special OR (p.cost IS NOT NULL AND p.price < p.cost)) bad, sum(p.price) total
                   FROM p GROUP BY 1, 2, 3)
    SELECT jsonb_agg(jsonb_build_object('meal_plan', meal_plan, 'currency', currency, 'rooms', rs) ORDER BY currency <> 'EGP', meal_plan)
    FROM (SELECT rooms.meal_plan, rooms.currency,
                 jsonb_agg(jsonb_build_object('room_type_id', rt.id, 'name', rt.name_ar, 'occupancy', rt.base_occupancy, 'max_children', rt.max_children,
                   'on_request', rooms.priced < n OR rooms.bad,
                   'total', CASE WHEN rooms.priced < n OR rooms.bad THEN NULL ELSE rooms.total END,
                   'per_night', CASE WHEN rooms.priced < n OR rooms.bad THEN NULL ELSE round(rooms.total / n, 2) END) ORDER BY rt.sort_order, rt.name_ar) rs
          FROM rooms JOIN public.room_types rt ON rt.id = rooms.room_type_id GROUP BY 1, 2) z), '[]'));
END $$;

-- Price of an offer pick (B2B): {total, currency} or {on_request:true}.
CREATE OR REPLACE FUNCTION ops_private.web_offer_quote(_o public.service_offers, _pick jsonb) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pr jsonb; opt jsonb; t numeric := 0; k text; q numeric; v numeric; persons numeric;
BEGIN
  SELECT prices INTO pr FROM public.web_offer_prices WHERE offer_id = _o.id;
  IF pr IS NULL THEN RETURN jsonb_build_object('on_request', true); END IF;
  IF _o.kind IN ('umrah', 'hajj', 'daytrip') THEN
    opt := pr->'options'->coalesce((_pick->>'option')::int, 0);
    IF opt IS NULL THEN RETURN jsonb_build_object('on_request', true); END IF;
    IF _o.kind = 'daytrip' AND opt ? 'group' THEN RETURN jsonb_build_object('total', opt->'group', 'currency', _o.currency); END IF;
    FOREACH k IN ARRAY CASE WHEN _o.kind = 'daytrip' THEN ARRAY['adult', 'child', 'infant'] ELSE ARRAY['double', 'triple', 'quad'] END LOOP
      q := coalesce(ops_private.web_num(_pick->k), 0);
      IF q = 0 THEN CONTINUE; END IF;
      v := ops_private.web_num(opt->k);
      IF v IS NULL THEN RETURN jsonb_build_object('on_request', true); END IF;
      t := t + q * v;
    END LOOP;
    IF _o.kind <> 'daytrip' THEN
      FOREACH k IN ARRAY ARRAY['child', 'infant'] LOOP
        q := coalesce(ops_private.web_num(_pick->k), 0);
        IF q = 0 THEN CONTINUE; END IF;
        v := ops_private.web_num(pr->k);
        IF v IS NULL THEN RETURN jsonb_build_object('on_request', true); END IF;
        t := t + q * v;
      END LOOP;
    END IF;
    RETURN jsonb_build_object('total', t, 'currency', _o.currency);
  END IF;
  v := ops_private.web_num(pr->'price');
  IF v IS NULL THEN RETURN jsonb_build_object('on_request', true); END IF;
  persons := greatest(coalesce(ops_private.web_num(_pick->'persons'), 1), 1);
  RETURN jsonb_build_object('total', CASE WHEN _o.pricing = 'booking' THEN v ELSE v * persons END, 'currency', _o.currency);
END $$;

-- A booking request from the site. _r = {kind, slug, company, contact, phone, email, lang, notes, website (honeypot),
--   elapsed_ms, hotel: {check_in, check_out, meal_plan, currency, rooms:[{room_type_id, qty}], adults, children:[ages]},
--   offer: {date, option, persons, double, triple, quad, adult, child, infant}}
CREATE OR REPLACE FUNCTION public.web_request_submit(_r jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.web_listings; a public.accommodations; o public.service_offers; ph text; pk text; ck text; ref text; new_id uuid;
        det jsonb; quoted jsonb := '{}'; q jsonb; opt jsonb; rm jsonb; rooms jsonb := '[]'; total numeric := 0; onreq boolean := false;
        party uuid; title text; hdr jsonb;
BEGIN
  IF coalesce(_r->>'website', '') <> '' OR coalesce((_r->>'elapsed_ms')::numeric, 0) < 3000 THEN
    RAISE EXCEPTION 'حاول تاني بعد شوية'; END IF;
  SELECT * INTO l FROM public.web_listings WHERE kind = _r->>'kind' AND slug = lower(_r->>'slug');
  IF l.id IS NULL OR NOT ops_private.web_live(l) THEN RAISE EXCEPTION 'الخدمة دي مش متاحة على الموقع دلوقتي'; END IF;
  ph := btrim(coalesce(_r->>'phone', ''));
  pk := regexp_replace(ph, '\D', '', 'g');
  IF length(pk) < 8 OR length(pk) > 15 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح'; END IF;
  IF length(btrim(coalesce(_r->>'company', ''))) < 2 THEN RAISE EXCEPTION 'اكتب اسم الشركة'; END IF;
  IF length(btrim(coalesce(_r->>'contact', ''))) < 2 THEN RAISE EXCEPTION 'اكتب اسم المسؤول'; END IF;
  IF coalesce(_r->>'email', '') <> '' AND (_r->>'email') !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN RAISE EXCEPTION 'الإيميل مش صحيح'; END IF;
  BEGIN hdr := current_setting('request.headers', true)::jsonb; EXCEPTION WHEN others THEN hdr := '{}'; END;
  ck := md5(coalesce(split_part(hdr->>'x-forwarded-for', ',', 1), hdr->>'cf-connecting-ip', ''));
  IF (SELECT count(*) FROM public.web_booking_requests WHERE phone_key = pk AND created_at > now() - interval '1 hour') >= 5 THEN
    RAISE EXCEPTION 'بعتّ طلبات كتير من الرقم ده، حاول بعد ساعة'; END IF;
  IF ck <> md5('') AND (SELECT count(*) FROM public.web_booking_requests WHERE client_key = ck AND created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'طلبات كتير، حاول بعد شوية'; END IF;

  IF l.kind = 'hotel' THEN
    SELECT * INTO a FROM public.accommodations WHERE id = l.accommodation_id;
    title := a.name;
    det := _r->'hotel';
    IF det IS NULL OR jsonb_typeof(det->'rooms') <> 'array' OR jsonb_array_length(det->'rooms') = 0 THEN RAISE EXCEPTION 'اختار الغرف'; END IF;
    IF jsonb_array_length(det->'rooms') > 20 THEN RAISE EXCEPTION 'غرف كتير، كلمنا'; END IF;
    q := public.web_hotel_quote(l.slug, (det->>'check_in')::date, (det->>'check_out')::date);
    SELECT x INTO opt FROM jsonb_array_elements(q->'options') x WHERE x->>'meal_plan' = det->>'meal_plan' AND x->>'currency' = det->>'currency';
    IF opt IS NULL THEN RAISE EXCEPTION 'اختار نظام الوجبات'; END IF;
    FOR rm IN SELECT * FROM jsonb_array_elements(det->'rooms') LOOP
      IF coalesce((rm->>'qty')::int, 0) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'عدد الغرف غير صحيح'; END IF;
      SELECT x INTO q FROM jsonb_array_elements(opt->'rooms') x WHERE x->>'room_type_id' = rm->>'room_type_id';
      IF q IS NULL THEN RAISE EXCEPTION 'نوع غرفة مش متاح في الفندق ده'; END IF;
      rooms := rooms || jsonb_build_array(jsonb_build_object('room_type_id', q->>'room_type_id', 'name', q->>'name', 'qty', (rm->>'qty')::int,
                 'total', CASE WHEN (q->>'on_request')::boolean THEN NULL ELSE (q->>'total')::numeric * (rm->>'qty')::int END));
      IF (q->>'on_request')::boolean THEN onreq := true; ELSE total := total + (q->>'total')::numeric * (rm->>'qty')::int; END IF;
    END LOOP;
    det := jsonb_build_object('check_in', det->>'check_in', 'check_out', det->>'check_out', 'nights', (det->>'check_out')::date - (det->>'check_in')::date,
             'meal_plan', det->>'meal_plan', 'currency', det->>'currency', 'rooms', rooms,
             'adults', greatest(coalesce((det->>'adults')::int, 0), 0),
             'children', coalesce((SELECT jsonb_agg(least(greatest(ops_private.web_num(c), 0), 17)) FROM jsonb_array_elements(coalesce(det->'children', '[]')) c
                                   WHERE ops_private.web_num(c) IS NOT NULL), '[]'));
    quoted := jsonb_build_object('currency', det->>'currency', 'total', CASE WHEN onreq THEN NULL ELSE total END, 'on_request', onreq,
                                 'children_on_request', jsonb_array_length(det->'children') > 0);
  ELSE
    SELECT * INTO o FROM public.service_offers WHERE id = l.offer_id;
    title := o.title;
    det := coalesce(_r->'offer', '{}');
    det := jsonb_strip_nulls(jsonb_build_object(
      'date', nullif(det->>'date', ''), 'option', (det->>'option')::int,
      'option_name', o.program->'options'->coalesce((det->>'option')::int, 0)->>'name',
      'persons', ops_private.web_num(det->'persons'), 'double', ops_private.web_num(det->'double'), 'triple', ops_private.web_num(det->'triple'),
      'quad', ops_private.web_num(det->'quad'), 'adult', ops_private.web_num(det->'adult'), 'child', ops_private.web_num(det->'child'),
      'infant', ops_private.web_num(det->'infant')));
    quoted := ops_private.web_offer_quote(o, det);
    quoted := quoted || jsonb_build_object('on_request', coalesce((quoted->>'on_request')::boolean, false));
  END IF;
  det := det || jsonb_build_object('notes', left(btrim(coalesce(_r->>'notes', '')), 1000));

  SELECT p.id INTO party FROM public.parties p
   WHERE p.status = 'active'
     AND EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id AND right(regexp_replace(coalesce(c.phone, ''), '\D', '', 'g'), 10) = right(pk, 10))
   ORDER BY p.is_individual, p.created_at LIMIT 1;

  ref := 'WR-' || to_char(now() AT TIME ZONE 'Africa/Cairo', 'YY') || '-' || lpad(nextval('public.web_request_no_seq')::text, 5, '0');
  INSERT INTO public.web_booking_requests(ref, kind, accommodation_id, offer_id, item_title, company_name, contact_name, phone, phone_key,
                                          email, lang, details, quoted, party_id, client_key)
  VALUES (ref, l.kind, l.accommodation_id, l.offer_id, title, btrim(_r->>'company'), btrim(_r->>'contact'), ph, pk,
          btrim(coalesce(_r->>'email', '')), CASE WHEN _r->>'lang' = 'en' THEN 'en' ELSE 'ar' END, det, quoted, party, ck)
  RETURNING web_booking_requests.id INTO new_id;
  INSERT INTO public.web_request_events(request_id, event, actor) VALUES (new_id, 'submitted', NULL);
  RETURN jsonb_build_object('ref', ref, 'quoted', quoted);
END $$;

-- ── requests (system) ──────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.web_requests_list(_status text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('web_requests.manage') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'counts', (SELECT jsonb_object_agg(status, n) FROM (SELECT status, count(*) n FROM public.web_booking_requests GROUP BY 1) c),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', r.id, 'ref', r.ref, 'status', r.status, 'kind', r.kind, 'item_title', r.item_title,
        'offer_kind', (SELECT kind FROM public.service_offers WHERE id = r.offer_id),
        'accommodation_id', r.accommodation_id, 'offer_id', r.offer_id,
        'company_name', r.company_name, 'contact_name', r.contact_name, 'phone', r.phone, 'email', r.email, 'lang', r.lang,
        'details', r.details, 'quoted', r.quoted,
        'party_id', r.party_id, 'party_name', (SELECT name FROM public.parties WHERE id = r.party_id),
        'assigned_to', r.assigned_to, 'assigned_name', (SELECT full_name FROM public.profiles WHERE id = r.assigned_to), 'assigned_at', r.assigned_at,
        'reservation_id', r.reservation_id, 'reservation_ref', (SELECT ref FROM public.reservations WHERE id = r.reservation_id),
        'reject_reason', r.reject_reason, 'created_at', r.created_at,
        'events', (SELECT jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'at', e.created_at,
                     'by', (SELECT full_name FROM public.profiles WHERE id = e.actor)) ORDER BY e.id) FROM public.web_request_events e WHERE e.request_id = r.id))
      ORDER BY r.created_at DESC)
      FROM (SELECT * FROM public.web_booking_requests
            WHERE coalesce(_status, '') = '' AND status IN ('new', 'assigned') OR status = _status
            ORDER BY created_at DESC LIMIT 300) r), '[]'));
END $$;

-- assign (to me) | note | reject | reopen | convert (_reservation)
CREATE OR REPLACE FUNCTION ops_private.web_request_act(_id uuid, _action text, _note text, _reservation uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.web_booking_requests; me uuid := auth.uid();
BEGIN
  IF NOT public.access_can('web_requests.manage') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.web_booking_requests WHERE id = _id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود'; END IF;
  _note := btrim(coalesce(_note, ''));
  IF _action = 'assign' THEN
    IF r.status NOT IN ('new', 'assigned') THEN RAISE EXCEPTION 'الطلب ده اتقفل'; END IF;
    UPDATE public.web_booking_requests SET status = 'assigned', assigned_to = me, assigned_at = now(), updated_at = now() WHERE id = r.id;
  ELSIF _action = 'note' THEN
    IF _note = '' THEN RAISE EXCEPTION 'اكتب الملاحظة'; END IF;
  ELSIF _action = 'reject' THEN
    IF r.status NOT IN ('new', 'assigned') THEN RAISE EXCEPTION 'الطلب ده اتقفل'; END IF;
    IF _note = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض'; END IF;
    UPDATE public.web_booking_requests SET status = 'rejected', reject_reason = _note,
           assigned_to = coalesce(assigned_to, me), updated_at = now() WHERE id = r.id;
  ELSIF _action = 'reopen' THEN
    IF r.status <> 'rejected' THEN RAISE EXCEPTION 'الطلب مش مرفوض'; END IF;
    UPDATE public.web_booking_requests SET status = 'assigned', reject_reason = NULL, assigned_to = me, assigned_at = now(), updated_at = now() WHERE id = r.id;
  ELSIF _action = 'convert' THEN
    IF r.status NOT IN ('new', 'assigned') THEN RAISE EXCEPTION 'الطلب ده اتقفل'; END IF;
    IF _reservation IS NULL OR NOT EXISTS (SELECT 1 FROM public.reservations WHERE id = _reservation) THEN RAISE EXCEPTION 'الحجز غير موجود'; END IF;
    UPDATE public.web_booking_requests SET status = 'converted', reservation_id = _reservation, converted_at = now(), converted_by = me,
           assigned_to = coalesce(assigned_to, me), party_id = coalesce(party_id, (SELECT customer_party_id FROM public.reservations WHERE id = _reservation)),
           updated_at = now() WHERE id = r.id;
    _note := coalesce(nullif(_note, ''), (SELECT ref FROM public.reservations WHERE id = _reservation));
  ELSE RAISE EXCEPTION 'إجراء غير معروف'; END IF;
  INSERT INTO public.web_request_events(request_id, event, note)
  VALUES (r.id, CASE _action WHEN 'assign' THEN 'assigned' WHEN 'reject' THEN 'rejected' WHEN 'reopen' THEN 'reopened' WHEN 'convert' THEN 'converted' ELSE 'note' END, _note);
END $$;

-- ── public wrappers ────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.web_rate_rooms_get(_rate uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.web_rate_rooms_get(_rate) $$;
CREATE OR REPLACE FUNCTION public.web_rate_rooms_save(_rate uuid, _items jsonb) RETURNS void LANGUAGE sql AS $$ SELECT ops_private.web_rate_rooms_save(_rate, _items) $$;
CREATE OR REPLACE FUNCTION public.web_offer_price_save(_offer uuid, _prices jsonb) RETURNS numeric LANGUAGE sql AS $$ SELECT ops_private.web_offer_price_save(_offer, _prices) $$;
CREATE OR REPLACE FUNCTION public.web_admin_list() RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.web_admin_list() $$;
CREATE OR REPLACE FUNCTION public.web_listing_set(_kind text, _id uuid, _p jsonb) RETURNS uuid LANGUAGE sql AS $$ SELECT ops_private.web_listing_set(_kind, _id, _p) $$;
CREATE OR REPLACE FUNCTION public.web_requests_list(_status text DEFAULT '') RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.web_requests_list(_status) $$;
CREATE OR REPLACE FUNCTION public.web_request_act(_id uuid, _action text, _note text DEFAULT '', _reservation uuid DEFAULT NULL) RETURNS void LANGUAGE sql AS $$ SELECT ops_private.web_request_act(_id, _action, _note, _reservation) $$;

REVOKE ALL ON FUNCTION ops_private.web_strip(jsonb), ops_private.web_num(jsonb), ops_private.web_slug(text), ops_private.web_general_sell(uuid),
  ops_private.web_rate_rooms_get(uuid), ops_private.web_rate_rooms_save(uuid, jsonb), ops_private.web_offer_price_save(uuid, jsonb),
  ops_private.web_hotel_from(uuid), ops_private.web_missing(text, uuid), ops_private.web_admin_list(), ops_private.web_listing_set(text, uuid, jsonb),
  ops_private.web_live(public.web_listings), ops_private.web_offer_quote(public.service_offers, jsonb),
  ops_private.web_requests_list(text), ops_private.web_request_act(uuid, text, text, uuid), ops_private.web_no_delete() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.web_rate_rooms_get(uuid), ops_private.web_rate_rooms_save(uuid, jsonb), ops_private.web_offer_price_save(uuid, jsonb),
  ops_private.web_admin_list(), ops_private.web_listing_set(text, uuid, jsonb), ops_private.web_requests_list(text),
  ops_private.web_request_act(uuid, text, text, uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.web_rate_rooms_get(uuid), public.web_rate_rooms_save(uuid, jsonb), public.web_offer_price_save(uuid, jsonb),
  public.web_admin_list(), public.web_listing_set(text, uuid, jsonb), public.web_requests_list(text), public.web_request_act(uuid, text, text, uuid),
  public.web_catalog(), public.web_item(text, text), public.web_hotel_quote(text, date, date), public.web_request_submit(jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.web_rate_rooms_get(uuid), public.web_rate_rooms_save(uuid, jsonb), public.web_offer_price_save(uuid, jsonb),
  public.web_admin_list(), public.web_listing_set(text, uuid, jsonb), public.web_requests_list(text), public.web_request_act(uuid, text, text, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.web_catalog(), public.web_item(text, text), public.web_hotel_quote(text, date, date), public.web_request_submit(jsonb) TO anon, authenticated;
