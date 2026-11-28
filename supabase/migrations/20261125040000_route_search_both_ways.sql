-- Searching transport / flight companies by route (owner 2026-11-25: «اتأكد إن البحث من إلى شغال كويس»):
--   * a route matches both ways — a company saved «القاهرة ← الغردقة» is found for «الغردقة ← القاهرة» too
--     (the page already swaps its pickup points / flights);
--   * Arabic spellings fold the same way as the page (`norm` in features/new-booking/model.ts):
--     أ / إ / آ / ٱ → ا, ة → ه, ى → ي, no tashkeel or tatweel — «القاهره ← الغردقه», «الاسكندرية» match.
-- Before, such a search found nobody and the page fell back to every transport company.

CREATE OR REPLACE FUNCTION ops_private.ar_fold(_s text)
RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path TO 'public' AS $$
  SELECT lower(translate(regexp_replace(coalesce(_s, ''), '[ًٌٍَُِّْـ]', '', 'g'), 'أإآٱةى', 'ااااهي'))
$$;

DO $mig$
DECLARE def text; old_ text; new_ text;
BEGIN
  def := pg_get_functiondef('ops_private.svc_search(text,text,text,text,text)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$nf text := public.md_like_escape(lower(btrim(coalesce(_from, ''))));$o$,
     $n$nf text := public.md_like_escape(ops_private.ar_fold(btrim(coalesce(_from, ''))));$n$),
    ($o$nt text := public.md_like_escape(lower(btrim(coalesce(_to, ''))));$o$,
     $n$nt text := public.md_like_escape(ops_private.ar_fold(btrim(coalesce(_to, ''))));$n$),
    ($o$AND (nf = '' OR lower(s.route_from) LIKE '%' || nf || '%')$o$,
     $n$AND (((nf = '' OR ops_private.ar_fold(s.route_from) LIKE '%' || nf || '%') AND (nt = '' OR ops_private.ar_fold(s.route_to) LIKE '%' || nt || '%'))
        OR ((nf = '' OR ops_private.ar_fold(s.route_to) LIKE '%' || nf || '%') AND (nt = '' OR ops_private.ar_fold(s.route_from) LIKE '%' || nt || '%')))$n$),
    ($o$AND (nt = '' OR lower(s.route_to) LIKE '%' || nt || '%'))$o$, $n$)$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'svc_search changed: %', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;
END $mig$;
