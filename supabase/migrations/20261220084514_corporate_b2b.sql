-- «Corporate (B2B)» — contract rate sheets for travel companies (owner 2026-12-20, prompt «Location Travel — Corporate B2B
-- Rates Module» + reference screens). Owner's answers: a NEW section in the system and a NEW public site at
-- <domain>/corporate (not the existing corporate.alocation.com.eg site, which stays as it is); its own corporate_* tables;
-- booking = WhatsApp only (nothing is written by the public site); NO comparison with cost or the system's prices at all.
--
-- Additions only: new tables, functions, one permission and its menu pages. No existing table, function, price, booking
-- or money row is touched. The hotel itself (name, destination, description, stars, amenities, photos, rooms) is READ
-- from public.accommodations / accommodation_photos / accommodation_room_types by hotel_id and never copied.
-- Nothing is deleted: a period is archived (active = false), every price change is kept in corporate_rate_log.

INSERT INTO public.access_permissions (role_code, permission)
SELECT r.code, 'corporate.manage' FROM public.access_roles r
 WHERE r.code IN ('general_manager', 'system_administrator', 'finance', 'purchasing')
ON CONFLICT DO NOTHING;

-- ── tables ────────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.corporate_hotels (
  accommodation_id uuid PRIMARY KEY REFERENCES public.accommodations(id),
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[a-z0-9][a-z0-9-]{0,60}$'),
  published boolean NOT NULL DEFAULT false,
  published_at timestamptz,
  hero_path text NOT NULL DEFAULT '' CHECK (length(hero_path) <= 500),
  beach_path text NOT NULL DEFAULT '' CHECK (length(beach_path) <= 500),
  card_path text NOT NULL DEFAULT '' CHECK (length(card_path) <= 500),
  gallery jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(gallery) = 'array'),
  meal_plan text NOT NULL DEFAULT '' CHECK (length(meal_plan) <= 40),
  child_policy text NOT NULL DEFAULT '' CHECK (length(child_policy) <= 3000),
  extra_charges text NOT NULL DEFAULT '' CHECK (length(extra_charges) <= 3000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 3000),
  sort_no int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());

-- One row = one room type / meal plan over one date range. SGL / DBL / TPL (+ optional QUAD) as typed by the employee.
CREATE TABLE IF NOT EXISTS public.corporate_rate_periods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.corporate_hotels(accommodation_id),
  date_from date NOT NULL,
  date_to date NOT NULL,
  room_label text NOT NULL DEFAULT '' CHECK (length(room_label) <= 80),
  meal_plan text NOT NULL DEFAULT '' CHECK (length(meal_plan) <= 40),
  currency char(3) NOT NULL DEFAULT 'EGP' CHECK (currency ~ '^[A-Z]{3}$'),
  sgl numeric(12,2) CHECK (sgl IS NULL OR sgl > 0),
  dbl numeric(12,2) CHECK (dbl IS NULL OR dbl > 0),
  tpl numeric(12,2) CHECK (tpl IS NULL OR tpl > 0),
  quad numeric(12,2) CHECK (quad IS NULL OR quad > 0),
  weekend_supplement numeric(12,2) CHECK (weekend_supplement IS NULL OR weekend_supplement >= 0),
  holiday_supplement numeric(12,2) CHECK (holiday_supplement IS NULL OR holiday_supplement >= 0),
  child_policy text NOT NULL DEFAULT '' CHECK (length(child_policy) <= 1000),
  extra_charges text NOT NULL DEFAULT '' CHECK (length(extra_charges) <= 1000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  sort_no int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid(),
  CHECK (date_to >= date_from),
  CHECK (sgl IS NOT NULL OR dbl IS NOT NULL OR tpl IS NOT NULL OR quad IS NOT NULL));
CREATE INDEX IF NOT EXISTS corporate_rate_periods_hotel_idx ON public.corporate_rate_periods(accommodation_id, date_from);

CREATE TABLE IF NOT EXISTS public.corporate_rate_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  accommodation_id uuid NOT NULL,
  period_id uuid,
  action text NOT NULL CHECK (action IN ('create', 'update', 'archive', 'publish', 'unpublish', 'hotel')),
  before jsonb, after jsonb,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid());
CREATE INDEX IF NOT EXISTS corporate_rate_log_hotel_idx ON public.corporate_rate_log(accommodation_id, created_at DESC);

CREATE TABLE IF NOT EXISTS public.corporate_settings (
  id int PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  whatsapp text NOT NULL DEFAULT '' CHECK (whatsapp = '' OR whatsapp ~ '^[0-9]{8,15}$'),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 120),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());
INSERT INTO public.corporate_settings(id) VALUES (1) ON CONFLICT DO NOTHING;

ALTER TABLE public.corporate_hotels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_rate_periods ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_rate_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.corporate_settings ENABLE ROW LEVEL SECURITY;
-- Closed tables: staff and the public site go only through the functions below.
REVOKE ALL ON public.corporate_hotels, public.corporate_rate_periods, public.corporate_rate_log, public.corporate_settings FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.corp_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'بيانات Corporate مابتتمسحش — بتتأرشف'; END $$;
CREATE TRIGGER corp_no_delete BEFORE DELETE ON public.corporate_hotels FOR EACH ROW EXECUTE FUNCTION ops_private.corp_no_delete();
CREATE TRIGGER corp_no_delete BEFORE DELETE ON public.corporate_rate_periods FOR EACH ROW EXECUTE FUNCTION ops_private.corp_no_delete();
CREATE TRIGGER corp_no_delete BEFORE DELETE ON public.corporate_rate_log FOR EACH ROW EXECUTE FUNCTION ops_private.corp_no_delete();
CREATE TRIGGER corp_no_delete BEFORE DELETE ON public.corporate_settings FOR EACH ROW EXECUTE FUNCTION ops_private.corp_no_delete();

-- ── helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.corp_today() RETURNS date LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE 'Africa/Cairo')::date $$;

CREATE OR REPLACE FUNCTION ops_private.corp_guard() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('corporate.manage') THEN RAISE EXCEPTION 'ليس لديك صلاحية على أسعار Corporate' USING ERRCODE = '42501'; END IF;
END $$;

-- Every photo of the hotel the employee may pick from (cover + active gallery), as storage paths of «hotel-photos».
CREATE OR REPLACE FUNCTION ops_private.corp_hotel_photos(_hotel uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(p ORDER BY o), '{}') FROM (
    SELECT a.cover_path AS p, -1 AS o FROM public.accommodations a WHERE a.id = _hotel AND coalesce(a.cover_path, '') <> ''
    UNION
    SELECT ph.path, ph.sort_no FROM public.accommodation_photos ph WHERE ph.accommodation_id = _hotel AND ph.is_active) x $$;

CREATE OR REPLACE FUNCTION ops_private.corp_period_json(p public.corporate_rate_periods) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('id', p.id, 'from', p.date_from, 'to', p.date_to, 'room', p.room_label, 'meal', p.meal_plan,
    'currency', p.currency, 'sgl', p.sgl, 'dbl', p.dbl, 'tpl', p.tpl, 'quad', p.quad,
    'weekend', p.weekend_supplement, 'holiday', p.holiday_supplement, 'child_policy', p.child_policy,
    'extra_charges', p.extra_charges, 'notes', p.notes, 'sort_no', p.sort_no, 'active', p.active,
    'updated_at', p.updated_at) $$;

-- The hotel as the system knows it (never copied): name, destination, description, stars, amenities, rooms, photos.
CREATE OR REPLACE FUNCTION ops_private.corp_hotel_info(_hotel uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'destination', coalesce(d.name, ''),
    'destination_id', a.destination_id, 'description', a.description, 'highlights', a.highlights, 'stars', a.stars,
    'amenities', to_jsonb(coalesce(a.amenities, '{}')), 'address', a.address, 'check_in', a.check_in_time,
    'check_out', a.check_out_time, 'map_url', a.map_url, 'status', a.status,
    'photos', to_jsonb(ops_private.corp_hotel_photos(a.id)),
    'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object('id', art.id, 'code', rt.code, 'name', rt.name_ar,
                 'max_adults', art.max_adults, 'max_children', art.max_children) ORDER BY rt.sort_order, rt.name_ar)
               FROM public.accommodation_room_types art JOIN public.room_types rt ON rt.id = art.room_type_id
              WHERE art.accommodation_id = a.id AND art.is_active), '[]'))
    FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
   WHERE a.id = _hotel $$;

CREATE OR REPLACE FUNCTION ops_private.corp_config_json(c public.corporate_hotels) RETURNS jsonb LANGUAGE sql STABLE AS $$
  SELECT jsonb_build_object('slug', c.slug, 'published', c.published, 'published_at', c.published_at,
    'hero', c.hero_path, 'beach', c.beach_path, 'card', c.card_path, 'gallery', c.gallery, 'meal_plan', c.meal_plan,
    'child_policy', c.child_policy, 'extra_charges', c.extra_charges, 'notes', c.notes, 'sort_no', c.sort_no,
    'active', c.active, 'updated_at', c.updated_at) $$;

-- A hotel can be on the site only with a live period (not expired, has a price) and a picture for its card.
CREATE OR REPLACE FUNCTION ops_private.corp_missing(_hotel uuid) RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = _hotel AND a.status = 'active') THEN 'الفندق مش نشط في السيستم' END,
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.corporate_rate_periods p WHERE p.accommodation_id = _hotel AND p.active
                           AND p.date_to >= ops_private.corp_today()) THEN 'مفيش فترة أسعار سارية' END,
    CASE WHEN NOT EXISTS (SELECT 1 FROM public.corporate_hotels c WHERE c.accommodation_id = _hotel
                           AND (c.card_path <> '' OR c.hero_path <> '')) THEN 'اختار صورة الكارت أو صورة العرض' END
  ], NULL) $$;

CREATE OR REPLACE FUNCTION ops_private.corp_live(_hotel uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.corporate_hotels c WHERE c.accommodation_id = _hotel AND c.published AND c.active)
     AND cardinality(ops_private.corp_missing(_hotel)) = 0 $$;

-- ── staff: reads ──────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.corp_dashboard() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE t date := ops_private.corp_today(); rows jsonb;
BEGIN
  PERFORM ops_private.corp_guard();
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'updated_at' DESC), '[]') INTO rows FROM (
    SELECT jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'destination', coalesce(d.name, ''), 'stars', a.stars,
      'photo', coalesce(nullif(c.card_path, ''), nullif(c.hero_path, ''), a.cover_path, ''),
      'published', c.published, 'live', ops_private.corp_live(a.id), 'missing', to_jsonb(ops_private.corp_missing(a.id)),
      'periods', (SELECT count(*) FROM public.corporate_rate_periods p WHERE p.accommodation_id = a.id AND p.active),
      'valid_periods', (SELECT count(*) FROM public.corporate_rate_periods p WHERE p.accommodation_id = a.id AND p.active AND p.date_to >= t),
      'expired', NOT EXISTS (SELECT 1 FROM public.corporate_rate_periods p WHERE p.accommodation_id = a.id AND p.active AND p.date_to >= t)
                 AND EXISTS (SELECT 1 FROM public.corporate_rate_periods p WHERE p.accommodation_id = a.id AND p.active),
      'updated_at', greatest(c.updated_at, (SELECT max(p.updated_at) FROM public.corporate_rate_periods p WHERE p.accommodation_id = a.id))) AS x
      FROM public.corporate_hotels c JOIN public.accommodations a ON a.id = c.accommodation_id
      LEFT JOIN public.destinations d ON d.id = a.destination_id
     WHERE c.active) z;
  RETURN jsonb_build_object('today', t, 'hotels', rows,
    'stats', jsonb_build_object(
      'published', (SELECT count(*) FROM jsonb_array_elements(rows) e WHERE (e->>'live')::boolean),
      'active_periods', (SELECT count(*) FROM public.corporate_rate_periods p JOIN public.corporate_hotels c ON c.accommodation_id = p.accommodation_id
                          WHERE c.active AND p.active AND p.date_to >= t),
      'expired', (SELECT count(*) FROM jsonb_array_elements(rows) e WHERE (e->>'expired')::boolean),
      'pending', (SELECT count(*) FROM jsonb_array_elements(rows) e WHERE NOT (e->>'published')::boolean),
      'total', jsonb_array_length(rows)));
END $$;

-- The searchable picker of existing hotels (never creates a hotel).
CREATE OR REPLACE FUNCTION ops_private.corp_hotel_search(_q text) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q text := btrim(coalesce(_q, ''));
BEGIN
  PERFORM ops_private.corp_guard();
  RETURN coalesce((SELECT jsonb_agg(x) FROM (
    SELECT jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name, 'destination', coalesce(d.name, ''), 'stars', a.stars,
      'photo', coalesce(a.cover_path, ''), 'added', EXISTS (SELECT 1 FROM public.corporate_hotels c WHERE c.accommodation_id = a.id AND c.active)) AS x
      FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
     WHERE a.status = 'active'
       AND (q = '' OR a.name ILIKE '%' || q || '%' OR a.code ILIKE '%' || q || '%' OR d.name ILIKE '%' || q || '%')
     ORDER BY a.is_demo, a.name LIMIT 40) z), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.corp_hotel_get(_hotel uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.corporate_hotels;
BEGIN
  PERFORM ops_private.corp_guard();
  SELECT * INTO c FROM public.corporate_hotels WHERE accommodation_id = _hotel;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود'; END IF;
  RETURN jsonb_build_object('today', ops_private.corp_today(), 'hotel', ops_private.corp_hotel_info(_hotel),
    'config', CASE WHEN c.accommodation_id IS NULL THEN NULL ELSE ops_private.corp_config_json(c) END,
    'live', ops_private.corp_live(_hotel), 'missing', to_jsonb(ops_private.corp_missing(_hotel)),
    'periods', coalesce((SELECT jsonb_agg(ops_private.corp_period_json(p) ORDER BY p.date_from, p.sort_no, p.room_label)
                          FROM public.corporate_rate_periods p WHERE p.accommodation_id = _hotel AND p.active), '[]'),
    'log', coalesce((SELECT jsonb_agg(jsonb_build_object('at', l.created_at, 'by', coalesce(pr.full_name, ''), 'action', l.action,
                          'period', l.period_id, 'before', l.before, 'after', l.after) ORDER BY l.created_at DESC)
                      FROM (SELECT * FROM public.corporate_rate_log WHERE accommodation_id = _hotel ORDER BY created_at DESC LIMIT 100) l
                      LEFT JOIN public.profiles pr ON pr.id = l.created_by), '[]'));
END $$;

-- ── staff: writes ─────────────────────────────────────────────────────────────────────────────────────────────────
-- Add a hotel (or update its corporate settings). Pictures must be the hotel's own pictures.
CREATE OR REPLACE FUNCTION ops_private.corp_hotel_save(_hotel uuid, _p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.corporate_hotels; old jsonb; allowed text[]; g jsonb; v_slug text; pth text; k text;
BEGIN
  PERFORM ops_private.corp_guard();
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود'; END IF;
  _p := coalesce(_p, '{}');
  allowed := ops_private.corp_hotel_photos(_hotel);
  FOREACH k IN ARRAY ARRAY['hero', 'beach', 'card'] LOOP
    pth := _p->>k;
    IF pth IS NOT NULL AND pth <> '' AND NOT pth = ANY (allowed) THEN RAISE EXCEPTION 'الصورة لازم تكون من صور الفندق'; END IF;
  END LOOP;
  g := _p->'gallery';
  IF g IS NOT NULL THEN
    IF jsonb_typeof(g) <> 'array' OR jsonb_array_length(g) > 40 THEN RAISE EXCEPTION 'المعرض غير صحيح'; END IF;
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(g) e WHERE jsonb_typeof(e) <> 'string' OR NOT (e #>> '{}') = ANY (allowed)) THEN
      RAISE EXCEPTION 'صور المعرض لازم تكون من صور الفندق'; END IF;
  END IF;

  SELECT * INTO c FROM public.corporate_hotels WHERE accommodation_id = _hotel FOR UPDATE;
  IF c.accommodation_id IS NULL THEN
    SELECT lower(regexp_replace(a.code, '[^A-Za-z0-9]+', '-', 'g')) INTO v_slug FROM public.accommodations a WHERE a.id = _hotel;
    v_slug := btrim(coalesce(nullif(v_slug, ''), substr(_hotel::text, 1, 8)), '-');
    IF v_slug = '' THEN v_slug := substr(_hotel::text, 1, 8); END IF;
    IF EXISTS (SELECT 1 FROM public.corporate_hotels h WHERE h.slug = v_slug) THEN v_slug := v_slug || '-' || substr(_hotel::text, 1, 4); END IF;
    INSERT INTO public.corporate_hotels(accommodation_id, slug) VALUES (_hotel, v_slug) RETURNING * INTO c;
  END IF;
  old := ops_private.corp_config_json(c);
  UPDATE public.corporate_hotels SET
    hero_path = coalesce(_p->>'hero', hero_path), beach_path = coalesce(_p->>'beach', beach_path),
    card_path = coalesce(_p->>'card', card_path), gallery = coalesce(g, gallery),
    meal_plan = btrim(coalesce(_p->>'meal_plan', meal_plan)), child_policy = btrim(coalesce(_p->>'child_policy', child_policy)),
    extra_charges = btrim(coalesce(_p->>'extra_charges', extra_charges)), notes = btrim(coalesce(_p->>'notes', notes)),
    sort_no = coalesce((_p->>'sort_no')::int, sort_no), active = true,
    published = CASE WHEN _p ? 'published' AND NOT (_p->>'published')::boolean THEN false ELSE published END,
    updated_at = now(), updated_by = auth.uid()
  WHERE accommodation_id = _hotel RETURNING * INTO c;
  INSERT INTO public.corporate_rate_log(accommodation_id, action, before, after) VALUES (_hotel, 'hotel', old, ops_private.corp_config_json(c));
  IF _p ? 'published' AND (_p->>'published')::boolean THEN PERFORM ops_private.corp_publish(_hotel, true); END IF;
  RETURN ops_private.corp_config_json(c);
END $$;

CREATE OR REPLACE FUNCTION ops_private.corp_publish(_hotel uuid, _on boolean) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.corporate_hotels; miss text[];
BEGIN
  PERFORM ops_private.corp_guard();
  SELECT * INTO c FROM public.corporate_hotels WHERE accommodation_id = _hotel FOR UPDATE;
  IF c.accommodation_id IS NULL THEN RAISE EXCEPTION 'الفندق مش مضاف لـ Corporate'; END IF;
  IF _on THEN
    miss := ops_private.corp_missing(_hotel);
    IF cardinality(miss) > 0 THEN RAISE EXCEPTION 'مينفعش ينزل على الموقع: %', array_to_string(miss, '، '); END IF;
  END IF;
  IF c.published IS DISTINCT FROM _on THEN
    UPDATE public.corporate_hotels SET published = _on, published_at = CASE WHEN _on THEN now() ELSE published_at END,
      updated_at = now(), updated_by = auth.uid() WHERE accommodation_id = _hotel;
    INSERT INTO public.corporate_rate_log(accommodation_id, action) VALUES (_hotel, CASE WHEN _on THEN 'publish' ELSE 'unpublish' END);
  END IF;
  RETURN jsonb_build_object('published', _on, 'live', ops_private.corp_live(_hotel));
END $$;

-- Overlap rule: the same room + meal plan can't have two active periods on the same night.
CREATE OR REPLACE FUNCTION ops_private.corp_overlap(_hotel uuid, _id uuid, _from date, _to date, _room text, _meal text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT to_char(p.date_from, 'DD-MM-YYYY') || ' → ' || to_char(p.date_to, 'DD-MM-YYYY')
    FROM public.corporate_rate_periods p
   WHERE p.accommodation_id = _hotel AND p.active AND p.id IS DISTINCT FROM _id
     AND lower(btrim(p.room_label)) = lower(btrim(_room)) AND lower(btrim(p.meal_plan)) = lower(btrim(_meal))
     AND p.date_from <= _to AND p.date_to >= _from
   ORDER BY p.date_from LIMIT 1 $$;

CREATE OR REPLACE FUNCTION ops_private.corp_num(_v jsonb) RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF _v IS NULL OR jsonb_typeof(_v) = 'null' OR btrim(_v #>> '{}') = '' THEN RETURN NULL; END IF;
  RETURN round((_v #>> '{}')::numeric, 2);
EXCEPTION WHEN others THEN RAISE EXCEPTION 'رقم غير صحيح: %', _v #>> '{}';
END $$;

-- Save one period (new when _id is null). Returns the saved period.
CREATE OR REPLACE FUNCTION ops_private.corp_period_save(_hotel uuid, _id uuid, _p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.corporate_rate_periods; old jsonb; f date; t date; room text; meal text; clash text; cur text;
  v_sgl numeric; v_dbl numeric; v_tpl numeric; v_quad numeric; wk numeric; hol numeric;
BEGIN
  PERFORM ops_private.corp_guard();
  IF NOT EXISTS (SELECT 1 FROM public.corporate_hotels WHERE accommodation_id = _hotel AND active) THEN RAISE EXCEPTION 'الفندق مش مضاف لـ Corporate'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO r FROM public.corporate_rate_periods WHERE id = _id AND accommodation_id = _hotel AND active FOR UPDATE;
    IF r.id IS NULL THEN RAISE EXCEPTION 'الفترة غير موجودة'; END IF;
    old := ops_private.corp_period_json(r);
  END IF;
  BEGIN
    f := coalesce((_p->>'from')::date, r.date_from); t := coalesce((_p->>'to')::date, r.date_to);
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'تاريخ غير صحيح'; END;
  IF f IS NULL OR t IS NULL THEN RAISE EXCEPTION 'اكتب من تاريخ وإلى تاريخ'; END IF;
  IF t < f THEN RAISE EXCEPTION '«إلى» قبل «من» (% → %)', f, t; END IF;
  IF t - f > 400 THEN RAISE EXCEPTION 'الفترة أطول من سنة'; END IF;
  room := btrim(coalesce(_p->>'room', r.room_label, '')); meal := btrim(coalesce(_p->>'meal', r.meal_plan, ''));
  cur := upper(btrim(coalesce(_p->>'currency', r.currency, 'EGP')));
  v_sgl := CASE WHEN _p ? 'sgl' THEN ops_private.corp_num(_p->'sgl') ELSE r.sgl END;
  v_dbl := CASE WHEN _p ? 'dbl' THEN ops_private.corp_num(_p->'dbl') ELSE r.dbl END;
  v_tpl := CASE WHEN _p ? 'tpl' THEN ops_private.corp_num(_p->'tpl') ELSE r.tpl END;
  v_quad := CASE WHEN _p ? 'quad' THEN ops_private.corp_num(_p->'quad') ELSE r.quad END;
  wk := CASE WHEN _p ? 'weekend' THEN ops_private.corp_num(_p->'weekend') ELSE r.weekend_supplement END;
  hol := CASE WHEN _p ? 'holiday' THEN ops_private.corp_num(_p->'holiday') ELSE r.holiday_supplement END;
  IF coalesce(v_sgl, v_dbl, v_tpl, v_quad) IS NULL THEN RAISE EXCEPTION 'اكتب سعر واحد على الأقل (SGL / DBL / TPL)'; END IF;
  IF least(coalesce(v_sgl, 1), coalesce(v_dbl, 1), coalesce(v_tpl, 1), coalesce(v_quad, 1)) <= 0 THEN RAISE EXCEPTION 'الأسعار لازم تكون أكبر من صفر'; END IF;
  IF least(coalesce(wk, 0), coalesce(hol, 0)) < 0 THEN RAISE EXCEPTION 'الـ supplement مينفعش يبقى بالسالب'; END IF;
  clash := CASE WHEN current_setting('vx.corp_sheet', true) = 'on' THEN NULL ELSE ops_private.corp_overlap(_hotel, _id, f, t, room, meal) END;
  IF clash IS NOT NULL THEN
    RAISE EXCEPTION 'الفترة % → % متداخلة مع فترة % لنفس الغرفة ونظام الإقامة', to_char(f, 'DD-MM-YYYY'), to_char(t, 'DD-MM-YYYY'), clash;
  END IF;
  IF r.id IS NULL THEN
    INSERT INTO public.corporate_rate_periods(accommodation_id, date_from, date_to, room_label, meal_plan, currency, sgl, dbl, tpl, quad,
      weekend_supplement, holiday_supplement, child_policy, extra_charges, notes, sort_no)
    VALUES (_hotel, f, t, room, meal, cur, v_sgl, v_dbl, v_tpl, v_quad, wk, hol, btrim(coalesce(_p->>'child_policy', '')),
      btrim(coalesce(_p->>'extra_charges', '')), btrim(coalesce(_p->>'notes', '')), coalesce((_p->>'sort_no')::int, 0))
    RETURNING * INTO r;
  ELSE
    UPDATE public.corporate_rate_periods SET date_from = f, date_to = t, room_label = room, meal_plan = meal, currency = cur,
      sgl = v_sgl, dbl = v_dbl, tpl = v_tpl, quad = v_quad,
      weekend_supplement = wk, holiday_supplement = hol,
      child_policy = btrim(coalesce(_p->>'child_policy', child_policy)), extra_charges = btrim(coalesce(_p->>'extra_charges', extra_charges)),
      notes = btrim(coalesce(_p->>'notes', notes)), sort_no = coalesce((_p->>'sort_no')::int, sort_no),
      updated_at = now(), updated_by = auth.uid()
    WHERE id = r.id RETURNING * INTO r;
  END IF;
  INSERT INTO public.corporate_rate_log(accommodation_id, period_id, action, before, after)
  VALUES (_hotel, r.id, CASE WHEN old IS NULL THEN 'create' ELSE 'update' END, old, ops_private.corp_period_json(r));
  UPDATE public.corporate_hotels SET updated_at = now(), updated_by = auth.uid() WHERE accommodation_id = _hotel;
  RETURN ops_private.corp_period_json(r);
END $$;

-- «حذف» = archive (kept in the log; disappears from the sheet and the site).
CREATE OR REPLACE FUNCTION ops_private.corp_period_archive(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.corporate_rate_periods;
BEGIN
  PERFORM ops_private.corp_guard();
  SELECT * INTO r FROM public.corporate_rate_periods WHERE id = _id AND active FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الفترة غير موجودة'; END IF;
  UPDATE public.corporate_rate_periods SET active = false, updated_at = now(), updated_by = auth.uid() WHERE id = _id;
  INSERT INTO public.corporate_rate_log(accommodation_id, period_id, action, before) VALUES (r.accommodation_id, r.id, 'archive', ops_private.corp_period_json(r));
  UPDATE public.corporate_hotels SET updated_at = now(), updated_by = auth.uid() WHERE accommodation_id = r.accommodation_id;
END $$;

-- The whole sheet in one step (the editor's «حفظ التعديلات» and «Import from Excel»): all or nothing.
-- _rows: [{id?, from, to, room, meal, currency, sgl, dbl, tpl, quad, weekend, holiday, child_policy, extra_charges, notes, sort_no}]
-- _archive: ids to archive. Archives first, then saves rows in order, so a moved period never clashes with its old dates.
CREATE OR REPLACE FUNCTION ops_private.corp_sheet_save(_hotel uuid, _rows jsonb, _archive uuid[]) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE it jsonb; i int := 0; n int := 0; a uuid; clash text;
BEGIN
  PERFORM ops_private.corp_guard();
  IF jsonb_typeof(coalesce(_rows, '[]')) <> 'array' OR jsonb_array_length(coalesce(_rows, '[]')) > 500 THEN RAISE EXCEPTION 'الشيت غير صحيح'; END IF;
  FOREACH a IN ARRAY coalesce(_archive, '{}') LOOP
    IF NOT EXISTS (SELECT 1 FROM public.corporate_rate_periods WHERE id = a AND accommodation_id = _hotel) THEN RAISE EXCEPTION 'الفترة غير موجودة'; END IF;
    PERFORM ops_private.corp_period_archive(a);
  END LOOP;
  -- rows are saved first and the overlap rule is checked once at the end, so the order of rows never causes a false clash
  PERFORM set_config('vx.corp_sheet', 'on', true);
  FOR it IN SELECT * FROM jsonb_array_elements(coalesce(_rows, '[]')) LOOP
    i := i + 1;
    BEGIN
      PERFORM ops_private.corp_period_save(_hotel, nullif(it->>'id', '')::uuid, it);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'السطر %: %', i, SQLERRM;
    END;
    n := n + 1;
  END LOOP;
  PERFORM set_config('vx.corp_sheet', 'off', true);
  SELECT x.msg INTO clash FROM (
    SELECT to_char(p.date_from, 'DD-MM-YYYY') || ' → ' || to_char(p.date_to, 'DD-MM-YYYY') || ' و ' ||
           to_char(q.date_from, 'DD-MM-YYYY') || ' → ' || to_char(q.date_to, 'DD-MM-YYYY') ||
           CASE WHEN p.room_label <> '' THEN ' (' || p.room_label || ')' ELSE '' END AS msg
      FROM public.corporate_rate_periods p JOIN public.corporate_rate_periods q
        ON q.accommodation_id = p.accommodation_id AND q.active AND q.id > p.id
       AND lower(btrim(q.room_label)) = lower(btrim(p.room_label)) AND lower(btrim(q.meal_plan)) = lower(btrim(p.meal_plan))
       AND q.date_from <= p.date_to AND q.date_to >= p.date_from
     WHERE p.accommodation_id = _hotel AND p.active ORDER BY p.date_from LIMIT 1) x;
  IF clash IS NOT NULL THEN RAISE EXCEPTION 'فيه فترتين متداخلتين لنفس الغرفة ونظام الإقامة: %', clash; END IF;
  RETURN jsonb_build_object('saved', n, 'archived', cardinality(coalesce(_archive, '{}')), 'live', ops_private.corp_live(_hotel));
END $$;

CREATE OR REPLACE FUNCTION ops_private.corp_settings_get() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.corp_guard();
  RETURN (SELECT jsonb_build_object('whatsapp', whatsapp, 'phone', phone, 'email', email, 'updated_at', updated_at) FROM public.corporate_settings WHERE id = 1);
END $$;

CREATE OR REPLACE FUNCTION ops_private.corp_settings_save(_p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE w text := regexp_replace(coalesce(_p->>'whatsapp', ''), '[^0-9]', '', 'g');
BEGIN
  PERFORM ops_private.corp_guard();
  IF w <> '' AND length(w) NOT BETWEEN 8 AND 15 THEN RAISE EXCEPTION 'رقم الواتساب لازم يكون بكود الدولة (زي 2010…)'; END IF;
  UPDATE public.corporate_settings SET whatsapp = w, phone = btrim(coalesce(_p->>'phone', phone)), email = btrim(coalesce(_p->>'email', email)),
    updated_at = now(), updated_by = auth.uid() WHERE id = 1;
  RETURN ops_private.corp_settings_get();
END $$;

-- ── public site (anon): published hotels, live periods only, no cost / supplier / internal field ─────────────────────
CREATE OR REPLACE FUNCTION ops_private.corp_site_hotel_json(_hotel uuid, _full boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('slug', c.slug, 'name', a.name, 'destination', coalesce(d.name, ''), 'stars', a.stars,
      'amenities', to_jsonb(coalesce(a.amenities, '{}')), 'meal_plan', c.meal_plan,
      'card', coalesce(nullif(c.card_path, ''), c.hero_path), 'hero', coalesce(nullif(c.hero_path, ''), c.card_path),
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
    'hotels', coalesce((SELECT jsonb_agg(ops_private.corp_site_hotel_json(c.accommodation_id, false) ORDER BY c.sort_no, a.name)
                          FROM public.corporate_hotels c JOIN public.accommodations a ON a.id = c.accommodation_id
                         WHERE ops_private.corp_live(c.accommodation_id)), '[]')) $$;

CREATE OR REPLACE FUNCTION ops_private.corp_site_hotel(_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ops_private.corp_site_hotel_json(c.accommodation_id, true)
    FROM public.corporate_hotels c WHERE c.slug = lower(btrim(_slug)) AND ops_private.corp_live(c.accommodation_id) $$;

-- Staff preview of the site page (published or not; saved data only).
CREATE OR REPLACE FUNCTION ops_private.corp_preview(_hotel uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.corp_guard();
  RETURN ops_private.corp_site_hotel_json(_hotel, true);
END $$;

-- ── public wrappers + grants ──────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.corp_dashboard() RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_dashboard() $$;
CREATE OR REPLACE FUNCTION public.corp_hotel_search(_q text) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_hotel_search(_q) $$;
CREATE OR REPLACE FUNCTION public.corp_hotel_get(_hotel uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_hotel_get(_hotel) $$;
CREATE OR REPLACE FUNCTION public.corp_hotel_save(_hotel uuid, _p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_hotel_save(_hotel, _p) $$;
CREATE OR REPLACE FUNCTION public.corp_publish(_hotel uuid, _on boolean) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_publish(_hotel, _on) $$;
CREATE OR REPLACE FUNCTION public.corp_period_save(_hotel uuid, _id uuid, _p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_period_save(_hotel, _id, _p) $$;
CREATE OR REPLACE FUNCTION public.corp_period_archive(_id uuid) RETURNS void LANGUAGE sql AS $$ SELECT ops_private.corp_period_archive(_id) $$;
CREATE OR REPLACE FUNCTION public.corp_sheet_save(_hotel uuid, _rows jsonb, _archive uuid[]) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_sheet_save(_hotel, _rows, _archive) $$;
CREATE OR REPLACE FUNCTION public.corp_settings_get() RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_settings_get() $$;
CREATE OR REPLACE FUNCTION public.corp_settings_save(_p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_settings_save(_p) $$;
CREATE OR REPLACE FUNCTION public.corp_preview(_hotel uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.corp_preview(_hotel) $$;
-- the public site: SECURITY DEFINER over the closed tables, returning only what a visitor may read
CREATE OR REPLACE FUNCTION public.corp_site_catalog() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT ops_private.corp_site_catalog() $$;
CREATE OR REPLACE FUNCTION public.corp_site_hotel(_slug text) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT ops_private.corp_site_hotel(_slug) $$;

REVOKE ALL ON FUNCTION ops_private.corp_no_delete(), ops_private.corp_today(), ops_private.corp_guard(), ops_private.corp_hotel_photos(uuid),
  ops_private.corp_period_json(public.corporate_rate_periods), ops_private.corp_hotel_info(uuid), ops_private.corp_config_json(public.corporate_hotels),
  ops_private.corp_missing(uuid), ops_private.corp_live(uuid), ops_private.corp_dashboard(), ops_private.corp_hotel_search(text), ops_private.corp_hotel_get(uuid),
  ops_private.corp_hotel_save(uuid, jsonb), ops_private.corp_publish(uuid, boolean), ops_private.corp_overlap(uuid, uuid, date, date, text, text),
  ops_private.corp_num(jsonb), ops_private.corp_period_save(uuid, uuid, jsonb), ops_private.corp_period_archive(uuid), ops_private.corp_sheet_save(uuid, jsonb, uuid[]),
  ops_private.corp_settings_get(), ops_private.corp_settings_save(jsonb), ops_private.corp_site_hotel_json(uuid, boolean), ops_private.corp_site_catalog(),
  ops_private.corp_site_hotel(text), ops_private.corp_preview(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.corp_dashboard(), ops_private.corp_hotel_search(text), ops_private.corp_hotel_get(uuid), ops_private.corp_hotel_save(uuid, jsonb),
  ops_private.corp_publish(uuid, boolean), ops_private.corp_period_save(uuid, uuid, jsonb), ops_private.corp_period_archive(uuid),
  ops_private.corp_sheet_save(uuid, jsonb, uuid[]), ops_private.corp_settings_get(), ops_private.corp_settings_save(jsonb), ops_private.corp_preview(uuid) TO authenticated;

REVOKE ALL ON FUNCTION public.corp_dashboard(), public.corp_hotel_search(text), public.corp_hotel_get(uuid), public.corp_hotel_save(uuid, jsonb),
  public.corp_publish(uuid, boolean), public.corp_period_save(uuid, uuid, jsonb), public.corp_period_archive(uuid), public.corp_sheet_save(uuid, jsonb, uuid[]),
  public.corp_settings_get(), public.corp_settings_save(jsonb), public.corp_preview(uuid), public.corp_site_catalog(), public.corp_site_hotel(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.corp_dashboard(), public.corp_hotel_search(text), public.corp_hotel_get(uuid), public.corp_hotel_save(uuid, jsonb),
  public.corp_publish(uuid, boolean), public.corp_period_save(uuid, uuid, jsonb), public.corp_period_archive(uuid), public.corp_sheet_save(uuid, jsonb, uuid[]),
  public.corp_settings_get(), public.corp_settings_save(jsonb), public.corp_preview(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.corp_site_catalog(), public.corp_site_hotel(text) TO anon, authenticated;

