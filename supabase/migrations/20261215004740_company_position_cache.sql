-- «المركز المالي» was slowing the whole system (2026-12-15, owner: «السيستم مهنج وبطيء»): one `company_position(366)`
-- costs ~8 s of database time (`cp_sup_live` ≈ 3.4 s, every past day rebuilt by `cp_at`, the insurance loop) and
-- `company_position_parties()` ~2.3 s, and every open tab asked for them again and again. Now the two public RPCs keep
-- their last answer for 60 seconds and give it to every reader (both general managers, every tab) instead of
-- computing it again: at most one computation a minute, whatever the number of tabs. The figures and their rules are
-- unchanged — the `ops_private` functions are not touched (later migrations may keep replacing them); only the public
-- wrappers change. Same permission: the cache is read and written only after the general-manager check.
CREATE TABLE IF NOT EXISTS ops_private.cp_cache (
  key text PRIMARY KEY,
  computed_at timestamptz NOT NULL DEFAULT now(),
  v jsonb NOT NULL
);
REVOKE ALL ON ops_private.cp_cache FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.cp_cache_check() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager')
     OR NOT public.access_can('company_position.view') THEN
    RAISE EXCEPTION 'المركز المالي للمدير العام فقط' USING ERRCODE = '42501';
  END IF;
END $f$;

CREATE OR REPLACE FUNCTION ops_private.cp_cache_get(_key text, _ttl interval) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  PERFORM ops_private.cp_cache_check();
  RETURN (SELECT c.v FROM ops_private.cp_cache c WHERE c.key = _key AND c.computed_at > now() - _ttl);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.cp_cache_put(_key text, _v jsonb) RETURNS void
LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path TO 'public' AS $f$
BEGIN
  PERFORM ops_private.cp_cache_check();
  IF _v IS NULL THEN RETURN; END IF;
  INSERT INTO ops_private.cp_cache AS c (key, computed_at, v) VALUES (_key, now(), _v)
  ON CONFLICT (key) DO UPDATE SET computed_at = excluded.computed_at, v = excluded.v;
END $f$;

REVOKE ALL ON FUNCTION ops_private.cp_cache_check() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.cp_cache_get(text, interval) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.cp_cache_put(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cp_cache_check() TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.cp_cache_get(text, interval) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.cp_cache_put(text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.company_position(_days integer DEFAULT 90) RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $f$
DECLARE k text := 'position:' || coalesce(_days, 90); r jsonb;
BEGIN
  r := ops_private.cp_cache_get(k, interval '60 seconds');
  IF r IS NULL THEN
    r := ops_private.company_position(_days);
    PERFORM ops_private.cp_cache_put(k, r);
  END IF;
  RETURN r;
END $f$;

CREATE OR REPLACE FUNCTION public.company_position_parties() RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $f$
DECLARE r jsonb;
BEGIN
  r := ops_private.cp_cache_get('parties', interval '60 seconds');
  IF r IS NULL THEN
    r := ops_private.company_position_parties();
    PERFORM ops_private.cp_cache_put('parties', r);
  END IF;
  RETURN r;
END $f$;

REVOKE ALL ON FUNCTION public.company_position(integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.company_position_parties() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_position(integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.company_position_parties() TO authenticated;
