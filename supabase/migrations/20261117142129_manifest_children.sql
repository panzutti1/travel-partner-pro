-- «كشف الوصول» shows children (owner 2026-11-17): how many and their ages for every booking — contracted
-- hotels (ages per room), outside hotels (room lines), services (child travellers / party size / trip counts).
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.manifest_kids(_stay uuid, _extra uuid, _res uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE ages numeric[] := '{}'; n int := 0; e public.reservation_extras; ps jsonb; g numeric[];
BEGIN
  IF _stay IS NOT NULL THEN
    SELECT coalesce(array_agg(a::numeric) FILTER (WHERE a IS NOT NULL AND a <> 'null'), '{}'), count(a)
      INTO ages, n
      FROM public.reservation_stay_rooms rm,
           LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(to_jsonb(rm.child_ages)) = 'array' THEN to_jsonb(rm.child_ages) ELSE '[]' END) u,
           LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(u) = 'array' THEN u ELSE '[]' END) a
     WHERE rm.stay_id = _stay;
    RETURN jsonb_build_object('count', n, 'ages', to_jsonb(ages));
  END IF;
  SELECT * INTO e FROM public.reservation_extras WHERE id = _extra;
  IF e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array' THEN
    SELECT coalesce(array_agg(a::numeric) FILTER (WHERE a IS NOT NULL AND a <> 'null'), '{}'), count(a)
      INTO ages, n
      FROM jsonb_array_elements(e.details->'room_lines') l,
           LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(l->'children') = 'array' THEN l->'children' ELSE '[]' END) u,
           LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(u) = 'array' THEN u ELSE '[]' END) a;
    RETURN jsonb_build_object('count', n, 'ages', to_jsonb(ages));
  END IF;
  SELECT party_size INTO ps FROM public.reservations WHERE id = _res;
  SELECT coalesce(array_agg(age ORDER BY sort_no) FILTER (WHERE age IS NOT NULL), '{}'), count(*)
    INTO g, n
    FROM public.reservation_guests WHERE reservation_id = _res AND guest_type = 'child'
     AND (_extra IS NULL OR extra_id = _extra OR extra_id IS NULL);
  ages := g;
  IF jsonb_typeof(ps) = 'object' THEN
    n := greatest(n, coalesce((ps->>'children')::int, 0));
    IF jsonb_typeof(ps->'ages') = 'array' AND jsonb_array_length(ps->'ages') >= cardinality(ages) THEN
      SELECT coalesce(array_agg(a::numeric) FILTER (WHERE a ~ '^[0-9.]+$'), '{}') INTO ages FROM jsonb_array_elements_text(ps->'ages') a;
    END IF;
  END IF;
  IF e.service_kind = 'daytrip' THEN
    n := greatest(n, coalesce(nullif(e.details->>'children', '')::numeric::int, 0) + coalesce(nullif(e.details->>'infants', '')::numeric::int, 0));
  END IF;
  RETURN jsonb_build_object('count', n, 'ages', to_jsonb(ages));
EXCEPTION WHEN invalid_text_representation OR numeric_value_out_of_range THEN
  RETURN jsonb_build_object('count', n, 'ages', to_jsonb(ages));
END $$;
REVOKE ALL ON FUNCTION ops_private.manifest_kids(uuid, uuid, uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.manifest_kids(uuid, uuid, uuid) TO authenticated;

DO $do$
DECLARE src text;
BEGIN
  src := pg_get_functiondef('ops_private.booking_manifest'::regproc);
  EXECUTE pg_temp.rep(src, $a$'created_by_name', pr.full_name) AS row$a$,
    $a$'created_by_name', pr.full_name, 'kids', ops_private.manifest_kids(s.id, e.id, r.id)) AS row$a$);
END $do$;
