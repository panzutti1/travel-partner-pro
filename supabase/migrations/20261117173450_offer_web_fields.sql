-- Website data for every offer that is not an umrah / hajj program (owner 2026-11-17: «أي حاجة ناقصة في
-- السيستم زوّدها»): day trips, transport, flights, visas, other. One column service_offers.web, cleaned
-- like program.web plus includes, what to bring, vehicle and duration; saved by offer_save only when the
-- payload carries «web» (older callers keep it), returned by offer_list. Umrah / hajj keep program.web.
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

ALTER TABLE public.service_offers ADD COLUMN IF NOT EXISTS web jsonb NOT NULL DEFAULT '{}'::jsonb;

CREATE OR REPLACE FUNCTION ops_private.offer_web_clean(_w jsonb)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN _w IS NULL OR jsonb_typeof(_w) <> 'object' THEN '{}'::jsonb ELSE
    ops_private.program_web_clean(_w) || jsonb_strip_nulls(jsonb_build_object(
      'bring', nullif(left(coalesce(_w->>'bring', ''), 600), ''),
      'vehicle', nullif(left(btrim(coalesce(_w->>'vehicle', '')), 120), ''),
      'duration', nullif(left(btrim(coalesce(_w->>'duration', '')), 60), ''),
      'includes', (SELECT jsonb_agg(left(btrim(x), 120)) FROM (SELECT x FROM jsonb_array_elements_text(
                     CASE WHEN jsonb_typeof(_w->'includes') = 'array' THEN _w->'includes' ELSE '[]' END) x
                    WHERE btrim(x) <> '' LIMIT 20) q)))
  END
$$;

DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.offer_save'::regproc);
  out := pg_temp.rep(src, $a$  RETURN off_id;
END$a$, $a$  IF _o ? 'web' THEN
    UPDATE public.service_offers SET web = ops_private.offer_web_clean(_o->'web') WHERE id = off_id;
  END IF;
  RETURN off_id;
END$a$);
  EXECUTE out;
  src := pg_get_functiondef('ops_private.offer_list'::regproc);
  out := pg_temp.rep(src, $a$'program', o.program,$a$, $a$'program', o.program, 'web', o.web,$a$);
  EXECUTE out;
END $do$;
