-- Hotel page on the B2B site like a booking site (owner 2026-11-19: «زي بوكينج دوت كوم … الحاجات الناقصة
-- زود لها مكان في السيستم في التعاقد»). One optional column accommodations.web_extra, filled by contracting
-- on the hotel page («صفحة الفندق على موقع الشركات») through hotel_profile_save (key web_extra):
--   property_type   hotel|resort|apartment|aparthotel|villa|camp|boat|guesthouse
--   location_note   one line about the place («على البحر مباشرة · 10 دقايق من المطار»)
--   beach_note      the beach («شاطئ خاص رملي · 50 م»), center_distance («3 كم من وسط البلد»)
--   popular[]       amenity keys shown as «أشهر المميزات» (≤ 8; empty = the first ones ticked)
--   stay_highlights[{title, text}]  the «مميزات الإقامة» box (≤ 6)
--   nearby[{kind nearby|food|beach|airport|attraction|transport, name, distance}] (≤ 40)
--   rules {cancellation, prepayment, children, age_restriction, pets allowed|not_allowed|on_request,
--          pets_note, groups, smoking, parties, quiet_hours, cards[] visa|mastercard|meeza|cash|amex|transfer}
--   fine_print, faq[{q, a}] (≤ 15), languages[] (≤ 10)
--   rooms {<room_type_id>: {size_m2, beds, view, facilities[], description, smoking}}
-- hotel_profile returns it; web_item / web_catalog give the site what it needs (no prices or costs).
ALTER TABLE public.accommodations ADD COLUMN IF NOT EXISTS web_extra jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION ops_private.hotel_web_extra_clean(_w jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  WITH w AS (SELECT CASE WHEN jsonb_typeof(_w) = 'object' THEN _w ELSE '{}'::jsonb END AS j),
  t AS (SELECT j,
    CASE WHEN jsonb_typeof(j->'rules') = 'object' THEN j->'rules' ELSE '{}'::jsonb END AS r,
    CASE WHEN jsonb_typeof(j->'rooms') = 'object' THEN j->'rooms' ELSE '{}'::jsonb END AS rm FROM w)
  SELECT jsonb_strip_nulls(jsonb_build_object(
    'property_type', CASE WHEN j->>'property_type' IN ('hotel','resort','apartment','aparthotel','villa','camp','boat','guesthouse') THEN j->>'property_type' END,
    'location_note', nullif(left(btrim(coalesce(j->>'location_note', '')), 160), ''),
    'beach_note', nullif(left(btrim(coalesce(j->>'beach_note', '')), 80), ''),
    'center_distance', nullif(left(btrim(coalesce(j->>'center_distance', '')), 60), ''),
    'popular', (SELECT jsonb_agg(x) FROM (SELECT DISTINCT x FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(j->'popular') = 'array' THEN j->'popular' ELSE '[]' END) x
                 WHERE x ~ '^[a-z0-9_]{2,30}$' LIMIT 8) q),
    'stay_highlights', (SELECT jsonb_agg(jsonb_build_object('title', left(btrim(h->>'title'), 60), 'text', left(btrim(coalesce(h->>'text', '')), 200)))
                 FROM (SELECT h FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'stay_highlights') = 'array' THEN j->'stay_highlights' ELSE '[]' END) h
                       WHERE jsonb_typeof(h) = 'object' AND btrim(coalesce(h->>'title', '')) <> '' LIMIT 6) q),
    'nearby', (SELECT jsonb_agg(jsonb_build_object(
                   'kind', CASE WHEN n->>'kind' IN ('nearby','food','beach','airport','attraction','transport') THEN n->>'kind' ELSE 'nearby' END,
                   'name', left(btrim(n->>'name'), 80), 'distance', left(btrim(coalesce(n->>'distance', '')), 20)))
                 FROM (SELECT n FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'nearby') = 'array' THEN j->'nearby' ELSE '[]' END) n
                       WHERE jsonb_typeof(n) = 'object' AND btrim(coalesce(n->>'name', '')) <> '' LIMIT 40) q),
    'rules', nullif(jsonb_strip_nulls(jsonb_build_object(
        'cancellation', nullif(left(btrim(coalesce(r->>'cancellation', '')), 600), ''),
        'prepayment', nullif(left(btrim(coalesce(r->>'prepayment', '')), 400), ''),
        'children', nullif(left(btrim(coalesce(r->>'children', '')), 600), ''),
        'age_restriction', nullif(left(btrim(coalesce(r->>'age_restriction', '')), 200), ''),
        'pets', CASE WHEN r->>'pets' IN ('allowed','not_allowed','on_request') THEN r->>'pets' END,
        'pets_note', nullif(left(btrim(coalesce(r->>'pets_note', '')), 200), ''),
        'groups', nullif(left(btrim(coalesce(r->>'groups', '')), 400), ''),
        'smoking', nullif(left(btrim(coalesce(r->>'smoking', '')), 200), ''),
        'parties', nullif(left(btrim(coalesce(r->>'parties', '')), 200), ''),
        'quiet_hours', nullif(left(btrim(coalesce(r->>'quiet_hours', '')), 60), ''),
        'cards', (SELECT jsonb_agg(x) FROM (SELECT DISTINCT x FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(r->'cards') = 'array' THEN r->'cards' ELSE '[]' END) x
                   WHERE x IN ('visa','mastercard','meeza','cash','amex','transfer','instapay')) q))), '{}'::jsonb),
    'fine_print', nullif(left(btrim(coalesce(j->>'fine_print', '')), 3000), ''),
    'faq', (SELECT jsonb_agg(jsonb_build_object('q', left(btrim(f->>'q'), 200), 'a', left(btrim(coalesce(f->>'a', '')), 1200)))
            FROM (SELECT f FROM jsonb_array_elements(CASE WHEN jsonb_typeof(j->'faq') = 'array' THEN j->'faq' ELSE '[]' END) f
                  WHERE jsonb_typeof(f) = 'object' AND btrim(coalesce(f->>'q', '')) <> '' LIMIT 15) q),
    'languages', (SELECT jsonb_agg(left(btrim(x), 30)) FROM (SELECT x FROM jsonb_array_elements_text(
                    CASE WHEN jsonb_typeof(j->'languages') = 'array' THEN j->'languages' ELSE '[]' END) x
                   WHERE btrim(x) <> '' LIMIT 10) q),
    'rooms', nullif((SELECT jsonb_object_agg(k, jsonb_strip_nulls(jsonb_build_object(
                   'size_m2', CASE WHEN coalesce(v->>'size_m2', '') ~ '^\s*[0-9]{1,4}\s*$' THEN (btrim(v->>'size_m2'))::int END,
                   'beds', nullif(left(btrim(coalesce(v->>'beds', '')), 120), ''),
                   'view', nullif(left(btrim(coalesce(v->>'view', '')), 60), ''),
                   'smoking', CASE WHEN jsonb_typeof(v->'smoking') = 'boolean' THEN v->'smoking' END,
                   'description', nullif(left(btrim(coalesce(v->>'description', '')), 800), ''),
                   'facilities', (SELECT jsonb_agg(left(btrim(x), 60)) FROM (SELECT x FROM jsonb_array_elements_text(
                                    CASE WHEN jsonb_typeof(v->'facilities') = 'array' THEN v->'facilities' ELSE '[]' END) x
                                   WHERE btrim(x) <> '' LIMIT 30) q))))
              FROM jsonb_each(rm) e(k, v)
              WHERE k ~* '^[0-9a-f-]{36}$' AND jsonb_typeof(v) = 'object'), '{}'::jsonb)
  ))
  FROM t
$$;

CREATE FUNCTION pg_temp.rep(_fn regprocedure, _old text, _new text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d text := pg_get_functiondef(_fn);
BEGIN
  IF position(_old IN d) = 0 THEN RAISE EXCEPTION 'pattern not found in %: %', _fn, left(_old, 60); END IF;
  EXECUTE replace(d, _old, _new);
END $$;

-- save: key web_extra replaces the whole block (the editor always sends all of it)
SELECT pg_temp.rep('ops_private.hotel_profile_save(uuid, jsonb)'::regprocedure,
  $o$    check_out_time = CASE WHEN _p ? 'check_out_time' THEN coalesce(_p->>'check_out_time', '') ELSE check_out_time END$o$,
  $n$    check_out_time = CASE WHEN _p ? 'check_out_time' THEN coalesce(_p->>'check_out_time', '') ELSE check_out_time END,
    web_extra = CASE WHEN _p ? 'web_extra' THEN ops_private.hotel_web_extra_clean(_p->'web_extra') ELSE web_extra END$n$);
-- read
SELECT pg_temp.rep('ops_private.hotel_profile(uuid)'::regprocedure,
  $o$'check_in_time', h.check_in_time, 'check_out_time', h.check_out_time,$o$,
  $n$'check_in_time', h.check_in_time, 'check_out_time', h.check_out_time, 'web_extra', h.web_extra,$n$);
-- site: one hotel
SELECT pg_temp.rep('public.web_item(text, text)'::regprocedure,
  $o$'check_in_time', a.check_in_time, 'check_out_time', a.check_out_time, 'cover', a.cover_path,$o$,
  $n$'check_in_time', a.check_in_time, 'check_out_time', a.check_out_time, 'cover', a.cover_path,
      'web_extra', ops_private.web_strip(a.web_extra), 'rules_text', nullif(a.rules, ''),
      'child_policy', ops_private.web_strip(a.child_policy),$n$);
-- site: list
SELECT pg_temp.rep('public.web_catalog()'::regprocedure,
  $o$'from', ops_private.web_hotel_from(a.id)) ORDER BY$o$,
  $n$'from', ops_private.web_hotel_from(a.id),
        'address', a.address, 'amenities', to_jsonb(coalesce(a.amenities, '{}')),
        'latitude', a.latitude, 'longitude', a.longitude,
        'property_type', a.web_extra->>'property_type', 'location_note', a.web_extra->>'location_note',
        'beach_note', a.web_extra->>'beach_note', 'center_distance', a.web_extra->>'center_distance',
        'photos', (SELECT count(*) FROM public.accommodation_photos p WHERE p.accommodation_id = a.id AND p.is_active)) ORDER BY$n$);
