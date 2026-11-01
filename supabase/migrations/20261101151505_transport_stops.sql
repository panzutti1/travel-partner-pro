-- Pickup points per transport route: contracting records them once on the supplier
-- («موردو الخدمات»): where the bus leaves from and at what time, going (in the «from» city) and
-- coming back (in the «to» city). «حجز جديد» shows them ready; the agent may change the time.
ALTER TABLE public.supplier_services ADD COLUMN IF NOT EXISTS stops jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(stops) = 'array');

/** [{side go|back, place, time HH:MM or ''}] cleaned; blank places dropped; at most 30. */
CREATE OR REPLACE FUNCTION ops_private.svc_stops(_j jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE x jsonb; out jsonb := '[]'; side text; place text; tm text;
BEGIN
  IF _j IS NULL OR jsonb_typeof(_j) <> 'array' THEN RETURN '[]'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(_j) LOOP
    CONTINUE WHEN jsonb_typeof(x) <> 'object';
    place := left(btrim(coalesce(x->>'place', '')), 150);
    CONTINUE WHEN place = '';
    side := CASE WHEN x->>'side' = 'back' THEN 'back' ELSE 'go' END;
    tm := btrim(coalesce(x->>'time', ''));
    IF tm <> '' AND tm !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'ميعاد التحرك «%» غير صحيح (مثال 07:30)', tm USING ERRCODE = '22023';
    END IF;
    out := out || jsonb_build_array(jsonb_build_object('side', side, 'place', place, 'time', tm));
  END LOOP;
  IF jsonb_array_length(out) > 30 THEN RAISE EXCEPTION 'أماكن التحرك كتير (30 بالكتير)' USING ERRCODE = '22023'; END IF;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION ops_private.svc_stops(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.svc_stops(jsonb) TO authenticated, service_role;

DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.svc_supplier_save(uuid,text,text,text,boolean,jsonb,text)'::regprocedure);
  patched := replace(src,
    $q$notes = left(coalesce(item->>'notes', ''), 1000), is_active = coalesce((item->>'is_active')::boolean, true)
       WHERE id = sid;$q$,
    $q$notes = left(coalesce(item->>'notes', ''), 1000), is_active = coalesce((item->>'is_active')::boolean, true),
             stops = CASE WHEN item ? 'stops' THEN ops_private.svc_stops(item->'stops') ELSE stops END
       WHERE id = sid;$q$);
  patched := replace(patched,
    $q$INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active)$q$,
    $q$INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active, stops)$q$);
  patched := replace(patched,
    $q$coalesce((item->>'is_active')::boolean, true))
      RETURNING id INTO sid;$q$,
    $q$coalesce((item->>'is_active')::boolean, true), ops_private.svc_stops(item->'stops'))
      RETURNING id INTO sid;$q$);
  IF patched = src OR patched NOT LIKE '%svc_stops(item->''stops''))%' OR patched NOT LIKE '%ELSE stops END%' THEN
    RAISE EXCEPTION 'patch failed: svc_supplier_save';
  END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.svc_search(text,text,text,text,text)'::regprocedure);
  patched := replace(src, $q$'notes', s.notes, 'is_active', s.is_active)$q$,
                          $q$'notes', s.notes, 'is_active', s.is_active, 'stops', s.stops)$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: svc_search'; END IF;
  EXECUTE patched;
END $$;
