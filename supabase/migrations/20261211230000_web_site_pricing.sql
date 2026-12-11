-- B2B website: hotel pricing + rooms that live ONLY on the website (independent of the system's contract / sell seasons).
-- Per-hotel switch web_hotel_pricing.mode: 'system' (default, today's behaviour, untouched) or 'site' (this feature).
-- Additive: new tables + functions; the website readers get a small branch for 'site' hotels, system hotels are unchanged.
-- Cost is optional and only ever WARNS (never blocks), as the owner decided.

CREATE TABLE IF NOT EXISTS public.web_hotel_pricing (
  accommodation_id uuid PRIMARY KEY REFERENCES public.accommodations(id),
  mode text NOT NULL DEFAULT 'system' CHECK (mode IN ('system', 'site')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());

CREATE TABLE IF NOT EXISTS public.web_site_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  name_ar text NOT NULL CHECK (btrim(name_ar) <> ''),
  occupancy smallint NOT NULL DEFAULT 2 CHECK (occupancy BETWEEN 1 AND 20),
  max_children smallint NOT NULL DEFAULT 0 CHECK (max_children BETWEEN 0 AND 20),
  description text NOT NULL DEFAULT '',
  photos jsonb NOT NULL DEFAULT '[]' CHECK (jsonb_typeof(photos) = 'array'),
  sort_no int NOT NULL DEFAULT 0,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid());
CREATE INDEX IF NOT EXISTS web_site_rooms_hotel_idx ON public.web_site_rooms(accommodation_id);

CREATE TABLE IF NOT EXISTS public.web_site_seasons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  label text NOT NULL DEFAULT '',
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  meal_plan text NOT NULL DEFAULT '' CHECK (meal_plan IN ('', 'RO', 'BB', 'HB', 'FB', 'AI')),
  currency char(3) NOT NULL DEFAULT 'EGP',
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid(),
  CHECK (valid_to >= valid_from));
CREATE INDEX IF NOT EXISTS web_site_seasons_hotel_idx ON public.web_site_seasons(accommodation_id);

CREATE TABLE IF NOT EXISTS public.web_site_season_rooms (
  season_id uuid NOT NULL REFERENCES public.web_site_seasons(id),
  room_id uuid NOT NULL REFERENCES public.web_site_rooms(id),
  weekday_price numeric(12,2) CHECK (weekday_price IS NULL OR weekday_price > 0),
  weekend_price numeric(12,2) CHECK (weekend_price IS NULL OR weekend_price > 0),
  cost numeric(12,2) CHECK (cost IS NULL OR cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (season_id, room_id),
  CHECK (weekend_price IS NULL OR weekday_price IS NOT NULL));

ALTER TABLE public.web_hotel_pricing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_site_rooms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_site_seasons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.web_site_season_rooms ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.web_hotel_pricing, public.web_site_rooms, public.web_site_seasons, public.web_site_season_rooms FROM anon, authenticated;
GRANT SELECT ON public.web_hotel_pricing, public.web_site_rooms, public.web_site_seasons, public.web_site_season_rooms TO authenticated;
CREATE POLICY web_hotel_pricing_read ON public.web_hotel_pricing FOR SELECT TO authenticated
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
CREATE POLICY web_site_rooms_read ON public.web_site_rooms FOR SELECT TO authenticated
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
CREATE POLICY web_site_seasons_read ON public.web_site_seasons FOR SELECT TO authenticated
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));
CREATE POLICY web_site_season_rooms_read ON public.web_site_season_rooms FOR SELECT TO authenticated
  USING (public.access_can('sell_prices.manage') OR public.access_can('website.manage') OR public.access_can('web_requests.manage'));

CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_hotel_pricing FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_site_rooms FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_site_seasons FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();
CREATE TRIGGER web_no_delete BEFORE DELETE ON public.web_site_season_rooms FOR EACH ROW EXECUTE FUNCTION ops_private.web_no_delete();

-- Is this hotel priced on the site itself?
CREATE OR REPLACE FUNCTION ops_private.web_site_on(_hotel uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.web_hotel_pricing WHERE accommodation_id = _hotel AND mode = 'site')
$$;

-- Editor read: mode + rooms + seasons (with per-room prices).
CREATE OR REPLACE FUNCTION ops_private.web_site_get(_hotel uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('sell_prices.manage') OR public.access_can('website.manage')) THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'mode', CASE WHEN ops_private.web_site_on(_hotel) THEN 'site' ELSE 'system' END,
    'can_price', public.access_can('sell_prices.manage'),
    'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name_ar, 'occupancy', r.occupancy, 'max_children', r.max_children,
        'description', r.description, 'photos', r.photos, 'sort_no', r.sort_no, 'active', r.active) ORDER BY r.sort_no, r.name_ar)
      FROM public.web_site_rooms r WHERE r.accommodation_id = _hotel), '[]'),
    'seasons', coalesce((SELECT jsonb_agg(jsonb_build_object('id', s.id, 'label', s.label, 'valid_from', s.valid_from, 'valid_to', s.valid_to,
        'meal_plan', s.meal_plan, 'currency', s.currency, 'active', s.active,
        'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object('room_id', x.room_id, 'weekday', x.weekday_price, 'weekend', x.weekend_price, 'cost', x.cost))
                           FROM public.web_site_season_rooms x WHERE x.season_id = s.id), '[]')) ORDER BY s.valid_from, s.created_at)
      FROM public.web_site_seasons s WHERE s.accommodation_id = _hotel), '[]'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.web_site_mode_set(_hotel uuid, _mode text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('sell_prices.manage') THEN RAISE EXCEPTION 'تسعير الموقع للحسابات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF _mode NOT IN ('system', 'site') THEN RAISE EXCEPTION 'اختيار غير صحيح'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود'; END IF;
  INSERT INTO public.web_hotel_pricing(accommodation_id, mode) VALUES (_hotel, _mode)
  ON CONFLICT (accommodation_id) DO UPDATE SET mode = excluded.mode, updated_at = now(), updated_by = auth.uid();
END $$;

-- One site room (create when _room is null). Photos = storage paths in the hotel-photos bucket.
CREATE OR REPLACE FUNCTION ops_private.web_site_room_save(_hotel uuid, _room uuid, _p jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.web_site_rooms; nm text; ph jsonb;
BEGIN
  IF NOT public.access_can('sell_prices.manage') THEN RAISE EXCEPTION 'تسعير الموقع للحسابات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود'; END IF;
  IF _room IS NOT NULL THEN
    SELECT * INTO r FROM public.web_site_rooms WHERE id = _room AND accommodation_id = _hotel FOR UPDATE;
    IF r.id IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة'; END IF;
  END IF;
  nm := btrim(coalesce(_p->>'name', r.name_ar, ''));
  IF nm = '' THEN RAISE EXCEPTION 'اكتب اسم الغرفة'; END IF;
  ph := coalesce(_p->'photos', to_jsonb(r.photos), '[]');
  IF jsonb_typeof(ph) <> 'array' OR EXISTS (SELECT 1 FROM jsonb_array_elements(ph) e WHERE jsonb_typeof(e) <> 'string') THEN RAISE EXCEPTION 'الصور غير صحيحة'; END IF;
  IF r.id IS NULL THEN
    INSERT INTO public.web_site_rooms(accommodation_id, name_ar, occupancy, max_children, description, photos, sort_no, active)
    VALUES (_hotel, nm, coalesce((_p->>'occupancy')::smallint, 2), coalesce((_p->>'max_children')::smallint, 0),
            btrim(coalesce(_p->>'description', '')), ph, coalesce((_p->>'sort_no')::int, 0), coalesce((_p->>'active')::boolean, true))
    RETURNING * INTO r;
  ELSE
    UPDATE public.web_site_rooms SET name_ar = nm,
      occupancy = coalesce((_p->>'occupancy')::smallint, occupancy), max_children = coalesce((_p->>'max_children')::smallint, max_children),
      description = CASE WHEN _p ? 'description' THEN btrim(coalesce(_p->>'description', '')) ELSE description END,
      photos = ph, sort_no = coalesce((_p->>'sort_no')::int, sort_no), active = coalesce((_p->>'active')::boolean, active),
      updated_at = now(), updated_by = auth.uid()
    WHERE id = r.id RETURNING * INTO r;
  END IF;
  RETURN r.id;
END $$;

-- One season with its per-room prices. Returns {id, warnings:[…]}; a price under the (optional) cost only warns.
CREATE OR REPLACE FUNCTION ops_private.web_site_season_save(_hotel uuid, _season uuid, _p jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.web_site_seasons; it jsonb; rid uuid; wd numeric; we numeric; c numeric; w text[] := '{}'; rname text; vf date; vt date; mp text; cur text;
BEGIN
  IF NOT public.access_can('sell_prices.manage') THEN RAISE EXCEPTION 'تسعير الموقع للحسابات والمدير العام بس' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود'; END IF;
  IF _season IS NOT NULL THEN
    SELECT * INTO s FROM public.web_site_seasons WHERE id = _season AND accommodation_id = _hotel FOR UPDATE;
    IF s.id IS NULL THEN RAISE EXCEPTION 'الموسم غير موجود'; END IF;
  END IF;
  vf := coalesce((_p->>'valid_from')::date, s.valid_from); vt := coalesce((_p->>'valid_to')::date, s.valid_to);
  IF vf IS NULL OR vt IS NULL THEN RAISE EXCEPTION 'اكتب تاريخ بداية ونهاية الموسم'; END IF;
  IF vt < vf THEN RAISE EXCEPTION 'نهاية الموسم قبل بدايته'; END IF;
  mp := coalesce(_p->>'meal_plan', s.meal_plan, '');
  IF mp NOT IN ('', 'RO', 'BB', 'HB', 'FB', 'AI') THEN RAISE EXCEPTION 'نظام الوجبات غير صحيح'; END IF;
  cur := upper(coalesce(nullif(btrim(_p->>'currency'), ''), s.currency, 'EGP'));
  IF cur !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'العملة غير صحيحة'; END IF;
  IF s.id IS NULL THEN
    INSERT INTO public.web_site_seasons(accommodation_id, label, valid_from, valid_to, meal_plan, currency, active)
    VALUES (_hotel, btrim(coalesce(_p->>'label', '')), vf, vt, mp, cur, coalesce((_p->>'active')::boolean, true)) RETURNING * INTO s;
  ELSE
    UPDATE public.web_site_seasons SET label = CASE WHEN _p ? 'label' THEN btrim(coalesce(_p->>'label', '')) ELSE label END,
      valid_from = vf, valid_to = vt, meal_plan = mp, currency = cur, active = coalesce((_p->>'active')::boolean, active),
      updated_at = now(), updated_by = auth.uid() WHERE id = s.id RETURNING * INTO s;
  END IF;
  IF _p ? 'rooms' THEN
    IF jsonb_typeof(_p->'rooms') <> 'array' THEN RAISE EXCEPTION 'بيانات غير صحيحة'; END IF;
    FOR it IN SELECT * FROM jsonb_array_elements(_p->'rooms') LOOP
      rid := (it->>'room_id')::uuid;
      SELECT name_ar INTO rname FROM public.web_site_rooms WHERE id = rid AND accommodation_id = _hotel;
      IF rname IS NULL THEN RAISE EXCEPTION 'الغرفة مش تابعة للفندق ده'; END IF;
      wd := ops_private.web_num(it->'weekday'); we := ops_private.web_num(it->'weekend'); c := ops_private.web_num(it->'cost');
      IF wd IS NOT NULL AND wd <= 0 OR we IS NOT NULL AND we <= 0 THEN RAISE EXCEPTION 'السعر لازم يكون أكبر من صفر'; END IF;
      IF c IS NOT NULL AND c < 0 THEN RAISE EXCEPTION 'التكلفة لا يمكن أن تكون سالبة'; END IF;
      IF we IS NOT NULL AND wd IS NULL THEN RAISE EXCEPTION 'اكتب سعر الليلة العادية الأول'; END IF;
      IF c IS NOT NULL AND wd IS NOT NULL AND wd < c THEN w := array_append(w, format('سعر «%s» العادي (%s) أقل من التكلفة (%s)', rname, wd, c)); END IF;
      IF c IS NOT NULL AND we IS NOT NULL AND we < c THEN w := array_append(w, format('سعر «%s» في الويكند (%s) أقل من التكلفة (%s)', rname, we, c)); END IF;
      INSERT INTO public.web_site_season_rooms(season_id, room_id, weekday_price, weekend_price, cost) VALUES (s.id, rid, wd, we, c)
      ON CONFLICT (season_id, room_id) DO UPDATE SET weekday_price = excluded.weekday_price, weekend_price = excluded.weekend_price,
        cost = excluded.cost, updated_at = now(), updated_by = auth.uid();
    END LOOP;
  END IF;
  RETURN jsonb_build_object('id', s.id, 'warnings', to_jsonb(w));
END $$;

-- Site-priced quote, same JSON shape as web_hotel_quote. Season of a night = the latest created active one covering it
-- (same rule as system seasons). A night with no price → the room is «on request». Cost never blocks.
CREATE OR REPLACE FUNCTION ops_private.web_hotel_quote_site(h uuid, _check_in date, _check_out date, n int) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('nights', n, 'options', coalesce((
    WITH nn AS (SELECT g::date night, extract(isodow FROM g)::smallint = ANY (coalesce((SELECT weekend_days FROM public.accommodations WHERE id = h), '{}')) wk
                FROM generate_series(_check_in, _check_out - 1, interval '1 day') g),
         combos AS (SELECT DISTINCT s.meal_plan, s.currency FROM public.web_site_seasons s
                    WHERE s.accommodation_id = h AND s.active AND s.valid_to >= _check_in AND s.valid_from < _check_out),
         sx AS (SELECT c.meal_plan, c.currency, nn.night, nn.wk, x.id season_id
                FROM combos c CROSS JOIN nn LEFT JOIN LATERAL (
                  SELECT s.id FROM public.web_site_seasons s
                  WHERE s.accommodation_id = h AND s.active AND s.meal_plan = c.meal_plan AND s.currency = c.currency
                    AND nn.night BETWEEN s.valid_from AND s.valid_to ORDER BY s.created_at DESC LIMIT 1) x ON true),
         p AS (SELECT sx.meal_plan, sx.currency, w.room_id, sx.night,
                      CASE WHEN sx.wk AND w.weekend_price IS NOT NULL THEN w.weekend_price ELSE w.weekday_price END price
               FROM sx JOIN public.web_site_season_rooms w ON w.season_id = sx.season_id AND w.weekday_price IS NOT NULL
                    JOIN public.web_site_rooms r ON r.id = w.room_id AND r.active),
         rooms AS (SELECT p.meal_plan, p.currency, p.room_id, count(*) priced, sum(p.price) total FROM p GROUP BY 1, 2, 3)
    SELECT jsonb_agg(jsonb_build_object('meal_plan', meal_plan, 'currency', currency, 'rooms', rs) ORDER BY currency <> 'EGP', meal_plan)
    FROM (SELECT rooms.meal_plan, rooms.currency,
                 jsonb_agg(jsonb_build_object('room_type_id', rt.id, 'name', rt.name_ar, 'occupancy', rt.occupancy, 'max_children', rt.max_children,
                   'on_request', rooms.priced < n,
                   'total', CASE WHEN rooms.priced < n THEN NULL ELSE rooms.total END,
                   'per_night', CASE WHEN rooms.priced < n THEN NULL ELSE round(rooms.total / n, 2) END) ORDER BY rt.sort_no, rt.name_ar) rs
          FROM rooms JOIN public.web_site_rooms rt ON rt.id = rooms.room_id GROUP BY 1, 2) z), '[]'))
$$;

-- Hotel page: swap the rooms / seasons for the site's own when the hotel is site-priced. The site page already reads a room's
-- description from web_extra.rooms[<room id>] and its pictures from photos[].room_type_id, so the site rooms ride those.
CREATE OR REPLACE FUNCTION ops_private.web_item_site(h uuid, _base jsonb) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN NOT ops_private.web_site_on(h) THEN _base ELSE _base || jsonb_build_object(
    'rooms', coalesce((SELECT jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name_ar, 'code', NULL, 'occupancy', r.occupancy, 'max_children', r.max_children,
        'description', nullif(r.description, ''), 'photos', r.photos) ORDER BY r.sort_no, r.name_ar)
      FROM public.web_site_rooms r WHERE r.accommodation_id = h AND r.active
        AND EXISTS (SELECT 1 FROM public.web_site_season_rooms w JOIN public.web_site_seasons s ON s.id = w.season_id
                    WHERE w.room_id = r.id AND s.active AND s.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL)), '[]'),
    'seasons', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('meal_plan', s.meal_plan, 'currency', s.currency, 'from', s.valid_from, 'to', s.valid_to))
      FROM public.web_site_seasons s WHERE s.accommodation_id = h AND s.active AND s.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date
        AND EXISTS (SELECT 1 FROM public.web_site_season_rooms w WHERE w.season_id = s.id AND w.weekday_price IS NOT NULL)), '[]'),
    'web_extra', (CASE WHEN jsonb_typeof(_base->'web_extra') = 'object' THEN _base->'web_extra' ELSE '{}'::jsonb END)
      || jsonb_build_object('rooms', (CASE WHEN jsonb_typeof(_base->'web_extra'->'rooms') = 'object' THEN _base->'web_extra'->'rooms' ELSE '{}'::jsonb END)
        || coalesce((SELECT jsonb_object_agg(r.id::text, jsonb_build_object('description', r.description))
                     FROM public.web_site_rooms r WHERE r.accommodation_id = h AND r.active AND r.description <> ''), '{}'::jsonb)),
    'photos', (CASE WHEN jsonb_typeof(_base->'photos') = 'array' THEN _base->'photos' ELSE '[]'::jsonb END)
      || coalesce((SELECT jsonb_agg(jsonb_build_object('path', ph.p, 'caption', r.name_ar, 'room_type_id', r.id) ORDER BY r.sort_no, r.name_ar)
                   FROM public.web_site_rooms r CROSS JOIN LATERAL jsonb_array_elements_text(r.photos) ph(p)
                   WHERE r.accommodation_id = h AND r.active), '[]'::jsonb))
  END
$$;

-- Lowest upcoming night price: the site's own when site-priced, otherwise the system's (unchanged query).
CREATE OR REPLACE FUNCTION ops_private.web_hotel_from(_hotel uuid) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN ops_private.web_site_on(_hotel) THEN (
    SELECT jsonb_build_object('price', p, 'currency', cur, 'meal_plan', meal) FROM (
      SELECT least(w.weekday_price, coalesce(w.weekend_price, w.weekday_price)) p, s.currency cur, s.meal_plan meal
        FROM public.web_site_season_rooms w JOIN public.web_site_seasons s ON s.id = w.season_id JOIN public.web_site_rooms r ON r.id = w.room_id AND r.active
       WHERE s.accommodation_id = _hotel AND s.active AND s.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL
       ORDER BY s.currency <> 'EGP', 1 LIMIT 1) x)
  ELSE (
  SELECT jsonb_build_object('price', p, 'currency', cur, 'meal_plan', meal) FROM (
    SELECT least(w.weekday_price, coalesce(w.weekend_price, w.weekday_price)) p, r.currency cur, r.meal_plan meal
      FROM public.web_rate_rooms w JOIN public.stay_rates r ON r.id = w.rate_id
     WHERE r.accommodation_id = _hotel AND r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL
       AND r.category_id IS NULL AND r.valid_to >= (now() AT TIME ZONE 'Africa/Cairo')::date AND w.weekday_price IS NOT NULL
     ORDER BY r.currency <> 'EGP', 1 LIMIT 1) x) END
$$;

-- Patch the existing readers by text-replace of their live definition (a missing pattern raises → whole migration rolls back).
CREATE FUNCTION pg_temp.rep(_fn regprocedure, _old text, _new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(_fn);
BEGIN
  IF position(_old IN d) = 0 THEN RAISE EXCEPTION 'pattern not found in %', _fn; END IF;
  EXECUTE replace(d, _old, _new);
END $$;

CREATE FUNCTION pg_temp.rep2(_fn regprocedure, _o1 text, _n1 text, _o2 text, _n2 text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(_fn);
BEGIN
  IF position(_o1 IN d) = 0 OR position(_o2 IN d) = 0 THEN RAISE EXCEPTION 'pattern not found in %', _fn; END IF;
  EXECUTE replace(replace(d, _o1, _n1), _o2, _n2);
END $$;

-- a site-priced hotel needs no system contract
SELECT pg_temp.rep('ops_private.web_missing(text, uuid)'::regprocedure,
  $o$IF a.contract_mode <> 'contracted' THEN$o$,
  $n$IF a.contract_mode <> 'contracted' AND NOT ops_private.web_site_on(a.id) THEN$n$);

-- the admin list shows every active hotel (so a not-contracted one can be switched to site pricing) + where its price comes from
SELECT pg_temp.rep('ops_private.web_admin_list()'::regprocedure,
  $o$WHERE a.status = 'active' AND a.contract_mode = 'contracted'), '[]'),$o$,
  $n$WHERE a.status = 'active'), '[]'),$n$);
SELECT pg_temp.rep('ops_private.web_admin_list()'::regprocedure,
  $o$'from', ops_private.web_hotel_from(a.id),$o$,
  $n$'from', ops_private.web_hotel_from(a.id), 'contracted', a.contract_mode = 'contracted',
        'price_source', CASE WHEN ops_private.web_site_on(a.id) THEN 'site' ELSE 'system' END,$n$);

-- public hotel page
SELECT pg_temp.rep2('public.web_item(text, text)'::regprocedure,
  E'RETURN jsonb_build_object(\n      ''kind'', ''hotel'',',
  E'RETURN ops_private.web_item_site(a.id, jsonb_build_object(\n      ''kind'', ''hotel'',',
  E'''from'', ops_private.web_hotel_from(a.id));\n  END IF;',
  E'''from'', ops_private.web_hotel_from(a.id)));\n  END IF;');

-- public quote
SELECT pg_temp.rep('public.web_hotel_quote(text, date, date)'::regprocedure,
  E'h := l.accommodation_id;\n',
  E'h := l.accommodation_id;\n  IF ops_private.web_site_on(h) THEN RETURN ops_private.web_hotel_quote_site(h, _check_in, _check_out, n); END IF;\n');

-- public wrappers + grants
CREATE OR REPLACE FUNCTION public.web_site_get(_hotel uuid) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.web_site_get(_hotel) $$;
CREATE OR REPLACE FUNCTION public.web_site_mode_set(_hotel uuid, _mode text) RETURNS void LANGUAGE sql AS $$ SELECT ops_private.web_site_mode_set(_hotel, _mode) $$;
CREATE OR REPLACE FUNCTION public.web_site_room_save(_hotel uuid, _room uuid, _p jsonb) RETURNS uuid LANGUAGE sql AS $$ SELECT ops_private.web_site_room_save(_hotel, _room, _p) $$;
CREATE OR REPLACE FUNCTION public.web_site_season_save(_hotel uuid, _season uuid, _p jsonb) RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.web_site_season_save(_hotel, _season, _p) $$;

REVOKE ALL ON FUNCTION ops_private.web_site_on(uuid), ops_private.web_site_get(uuid), ops_private.web_site_mode_set(uuid, text), ops_private.web_site_room_save(uuid, uuid, jsonb),
  ops_private.web_site_season_save(uuid, uuid, jsonb), ops_private.web_hotel_quote_site(uuid, date, date, int), ops_private.web_item_site(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.web_site_get(uuid), ops_private.web_site_mode_set(uuid, text), ops_private.web_site_room_save(uuid, uuid, jsonb),
  ops_private.web_site_season_save(uuid, uuid, jsonb) TO authenticated;
-- the public web_* functions are SECURITY DEFINER, so they reach the ops_private helpers as their owner (no anon grant needed)
REVOKE ALL ON FUNCTION public.web_site_get(uuid), public.web_site_mode_set(uuid, text), public.web_site_room_save(uuid, uuid, jsonb), public.web_site_season_save(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.web_site_get(uuid), public.web_site_mode_set(uuid, text), public.web_site_room_save(uuid, uuid, jsonb), public.web_site_season_save(uuid, uuid, jsonb) TO authenticated;
