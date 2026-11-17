-- Hajj / umrah programs carry what the B2B website shows (owner 2026-11-17): «بيانات الموقع» — a description,
-- photos, departures with seats, day-by-day plan, flights, what's not included, visa, supervisor,
-- cancellation and last booking date; and per hotel stay: stars, distance to the Haram, meals, photo.
-- All optional, kept under program.web and on each stay; old programs stay valid. Photos live in the
-- public bucket offer-photos (upload: rates.manage / sell_prices.manage).
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

INSERT INTO storage.buckets(id, name, public) VALUES ('offer-photos', 'offer-photos', true) ON CONFLICT (id) DO NOTHING;
CREATE POLICY offer_photos_read ON storage.objects FOR SELECT USING (bucket_id = 'offer-photos');
CREATE POLICY offer_photos_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'offer-photos' AND (public.access_can('rates.manage') OR public.access_can('sell_prices.manage')));

CREATE OR REPLACE FUNCTION ops_private.program_web_clean(_w jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE t text := ''; w jsonb := coalesce(_w, '{}');
BEGIN
  IF jsonb_typeof(w) <> 'object' THEN RETURN '{}'; END IF;
  RETURN jsonb_strip_nulls(jsonb_build_object(
    'description', nullif(left(coalesce(w->>'description', ''), 3000), ''),
    'visa', nullif(left(btrim(coalesce(w->>'visa', '')), 120), ''),
    'supervisor', nullif(left(btrim(coalesce(w->>'supervisor', '')), 120), ''),
    'baggage', nullif(left(btrim(coalesce(w->>'baggage', '')), 120), ''),
    'cancellation', nullif(left(coalesce(w->>'cancellation', ''), 1500), ''),
    'book_by', CASE WHEN coalesce(w->>'book_by', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN w->>'book_by' END,
    'photos', (SELECT jsonb_agg(left(x, 300)) FROM (SELECT x FROM jsonb_array_elements_text(
                 CASE WHEN jsonb_typeof(w->'photos') = 'array' THEN w->'photos' ELSE '[]' END) x
                WHERE btrim(x) <> '' LIMIT 20) q),
    'excludes', (SELECT jsonb_agg(left(btrim(x), 120)) FROM (SELECT x FROM jsonb_array_elements_text(
                 CASE WHEN jsonb_typeof(w->'excludes') = 'array' THEN w->'excludes' ELSE '[]' END) x
                WHERE btrim(x) <> '' LIMIT 20) q),
    'departures', (SELECT jsonb_agg(jsonb_build_object('date', d->>'date',
                     'seats', CASE WHEN coalesce(d->>'seats', '') ~ '^\d{1,4}$' THEN (d->>'seats')::int END,
                     'full', coalesce((d->>'full')::boolean, false)) ORDER BY d->>'date')
                   FROM (SELECT d FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w->'departures') = 'array' THEN w->'departures' ELSE '[]' END) d
                          WHERE coalesce(d->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$' LIMIT 24) q),
    'itinerary', (SELECT jsonb_agg(jsonb_build_object('day', left(btrim(coalesce(d->>'day', '')), 20),
                     'title', left(btrim(coalesce(d->>'title', '')), 120), 'text', left(btrim(coalesce(d->>'text', '')), 600)))
                  FROM (SELECT d FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w->'itinerary') = 'array' THEN w->'itinerary' ELSE '[]' END) d
                         WHERE btrim(coalesce(d->>'title', '')) <> '' OR btrim(coalesce(d->>'text', '')) <> '' LIMIT 40) q),
    'flights', (SELECT jsonb_agg(jsonb_build_object(
                     'leg', CASE WHEN d->>'leg' = 'back' THEN 'back' ELSE 'go' END,
                     'from', left(btrim(coalesce(d->>'from', '')), 60), 'to', left(btrim(coalesce(d->>'to', '')), 60),
                     'date', CASE WHEN coalesce(d->>'date', '') ~ '^\d{4}-\d{2}-\d{2}$' THEN d->>'date' ELSE '' END,
                     'time', CASE WHEN coalesce(d->>'time', '') ~ '^\d{2}:\d{2}$' THEN d->>'time' ELSE '' END,
                     'flight_no', left(btrim(coalesce(d->>'flight_no', '')), 20)))
                FROM (SELECT d FROM jsonb_array_elements(CASE WHEN jsonb_typeof(w->'flights') = 'array' THEN w->'flights' ELSE '[]' END) d
                       WHERE btrim(coalesce(d->>'from', '')) <> '' OR btrim(coalesce(d->>'to', '')) <> '' LIMIT 6) q)));
END $$;

DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.program_clean'::regproc);
  out := pg_temp.rep(src, $a$        'note', left(btrim(coalesce(st->>'note', '')), 150)));$a$,
    $a$        'note', left(btrim(coalesce(st->>'note', '')), 150)) || jsonb_strip_nulls(jsonb_build_object(
        'stars', CASE WHEN coalesce(st->>'stars', '') ~ '^[1-7]$' THEN (st->>'stars')::int END,
        'distance', nullif(left(btrim(coalesce(st->>'distance', '')), 60), ''),
        'meals', nullif(left(btrim(coalesce(st->>'meals', '')), 60), ''),
        'photo', nullif(left(btrim(coalesce(st->>'photo', '')), 300), ''))));$a$);
  out := pg_temp.rep(out, $a$    'options', opts) || strs;$a$,
    $a$    'options', opts) || strs
    || CASE WHEN ops_private.program_web_clean(_p->'web') <> '{}'::jsonb
            THEN jsonb_build_object('web', ops_private.program_web_clean(_p->'web')) ELSE '{}'::jsonb END;$a$);
  EXECUTE out;
END $do$;
