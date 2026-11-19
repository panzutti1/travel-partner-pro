-- Day-trip page on the B2B site (owner 2026-11-19: «زي طريقة عرض التور… لو في معلومات مش موجودة عندنا
-- زودها في السيستم إن حد يدخلها»). Extra website facts for offers kept in service_offers.web, all optional:
-- tour_type (e.g. «بحر، مغامرة»), location (where it happens), map_url (Google Maps link), video_url
-- (YouTube / https), badge (short label on the card, e.g. «خصم 10%»), min_age, features[] (what the
-- trip has), faq[{q, a}]. web_catalog gives the card its location / type / badge / min age / times / capacity.
CREATE OR REPLACE FUNCTION ops_private.offer_web_clean(_w jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _w IS NULL OR jsonb_typeof(_w) <> 'object' THEN '{}'::jsonb ELSE
    ops_private.program_web_clean(_w) || jsonb_strip_nulls(jsonb_build_object(
      'bring', nullif(left(coalesce(_w->>'bring', ''), 600), ''),
      'vehicle', nullif(left(btrim(coalesce(_w->>'vehicle', '')), 120), ''),
      'duration', nullif(left(btrim(coalesce(_w->>'duration', '')), 60), ''),
      'includes', (SELECT jsonb_agg(left(btrim(x), 120)) FROM (SELECT x FROM jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(_w->'includes') = 'array' THEN _w->'includes' ELSE '[]' END) x
                    WHERE btrim(x) <> '' LIMIT 20) q),
      'tour_type', nullif(left(btrim(coalesce(_w->>'tour_type', '')), 80), ''),
      'location', nullif(left(btrim(coalesce(_w->>'location', '')), 160), ''),
      'map_url', CASE WHEN btrim(coalesce(_w->>'map_url', '')) ~* '^https://' THEN left(btrim(_w->>'map_url'), 600) END,
      'video_url', CASE WHEN btrim(coalesce(_w->>'video_url', '')) ~* '^https://' THEN left(btrim(_w->>'video_url'), 300) END,
      'badge', nullif(left(btrim(coalesce(_w->>'badge', '')), 30), ''),
      'min_age', CASE WHEN coalesce(_w->>'min_age', '') ~ '^\s*[0-9]{1,2}\s*$' THEN (btrim(_w->>'min_age'))::int END,
      'features', (SELECT jsonb_agg(left(btrim(x), 80)) FROM (SELECT x FROM jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(_w->'features') = 'array' THEN _w->'features' ELSE '[]' END) x
                    WHERE btrim(x) <> '' LIMIT 24) q),
      'faq', (SELECT jsonb_agg(jsonb_build_object('q', left(btrim(f->>'q'), 200), 'a', left(btrim(coalesce(f->>'a', '')), 1200)))
              FROM (SELECT f FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_w->'faq') = 'array' THEN _w->'faq' ELSE '[]' END) f
                    WHERE jsonb_typeof(f) = 'object' AND btrim(coalesce(f->>'q', '')) <> '' LIMIT 15) q)))
  END
$$;

CREATE FUNCTION pg_temp.rep(_fn regprocedure, _old text, _new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(_fn);
BEGIN
  IF position(_old IN d) = 0 THEN RAISE EXCEPTION 'pattern not found in %', _fn; END IF;
  EXECUTE replace(d, _old, _new);
END $$;
SELECT pg_temp.rep('public.web_catalog()'::regprocedure,
  $o$'start_time', o.program->>'start_time',$o$,
  $n$'start_time', o.program->>'start_time', 'end_time', o.program->>'end_time', 'capacity', o.program->'capacity',
        'location', o.web->>'location', 'tour_type', o.web->>'tour_type', 'badge', o.web->>'badge', 'min_age', o.web->'min_age',
        'photos', CASE WHEN o.kind = 'daytrip' THEN (SELECT count(*) FROM jsonb_array_elements(coalesce(o.web->'photos', '[]'))) END,
        'has_video', (o.web->>'video_url') IS NOT NULL,$n$);
