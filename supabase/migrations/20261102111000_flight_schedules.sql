-- Flight routes with fixed schedules, recorded once on the ticketing supplier («موردو الخدمات»):
-- a flight service has route_from/route_to and schedules
-- [{side go|back, airline, flight_no, time HH:MM, arrival_time HH:MM, days [1..7 ISO; empty = every day]}].
-- «حجز جديد» shows them on the company card; picking one fills the flight details.
ALTER TABLE public.supplier_services ADD COLUMN IF NOT EXISTS schedules jsonb NOT NULL DEFAULT '[]'
  CHECK (jsonb_typeof(schedules) = 'array');

CREATE OR REPLACE FUNCTION ops_private.svc_schedules(_j jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE x jsonb; out jsonb := '[]'; side text; airline text; fno text; tm text; ar text; days jsonb; d jsonb;
BEGIN
  IF _j IS NULL OR jsonb_typeof(_j) <> 'array' THEN RETURN '[]'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(_j) LOOP
    CONTINUE WHEN jsonb_typeof(x) <> 'object';
    airline := left(btrim(coalesce(x->>'airline', '')), 80);
    fno := upper(left(btrim(coalesce(x->>'flight_no', '')), 20));
    CONTINUE WHEN airline = '' AND fno = '';
    side := CASE WHEN x->>'side' = 'back' THEN 'back' ELSE 'go' END;
    tm := btrim(coalesce(x->>'time', ''));
    ar := btrim(coalesce(x->>'arrival_time', ''));
    IF tm <> '' AND tm !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'ميعاد الإقلاع «%» غير صحيح (مثال 07:30)', tm USING ERRCODE = '22023';
    END IF;
    IF ar <> '' AND ar !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'ميعاد الوصول «%» غير صحيح (مثال 10:15)', ar USING ERRCODE = '22023';
    END IF;
    days := '[]';
    IF jsonb_typeof(x->'days') = 'array' THEN
      FOR d IN SELECT value FROM jsonb_array_elements(x->'days') LOOP
        IF jsonb_typeof(d) = 'number' AND (d::text)::int BETWEEN 1 AND 7 AND NOT days @> jsonb_build_array(d) THEN
          days := days || jsonb_build_array((d::text)::int);
        END IF;
      END LOOP;
    END IF;
    IF jsonb_array_length(days) = 7 THEN days := '[]'; END IF;
    out := out || jsonb_build_array(jsonb_build_object('side', side, 'airline', airline, 'flight_no', fno,
                                                       'time', tm, 'arrival_time', ar, 'days', days));
  END LOOP;
  IF jsonb_array_length(out) > 40 THEN RAISE EXCEPTION 'مواعيد الطيران كتير (40 بالكتير)' USING ERRCODE = '22023'; END IF;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION ops_private.svc_schedules(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.svc_schedules(jsonb) TO authenticated, service_role;

DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.svc_supplier_save(uuid,text,text,text,boolean,jsonb,text)'::regprocedure);
  patched := replace(src,
    $q$stops = CASE WHEN item ? 'stops' THEN ops_private.svc_stops(item->'stops') ELSE stops END
       WHERE id = sid;$q$,
    $q$stops = CASE WHEN item ? 'stops' THEN ops_private.svc_stops(item->'stops') ELSE stops END,
             schedules = CASE WHEN item ? 'schedules' THEN ops_private.svc_schedules(item->'schedules') ELSE schedules END
       WHERE id = sid;$q$);
  patched := replace(patched,
    $q$INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active, stops)$q$,
    $q$INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active, stops, schedules)$q$);
  patched := replace(patched,
    $q$ops_private.svc_stops(item->'stops'))
      RETURNING id INTO sid;$q$,
    $q$ops_private.svc_stops(item->'stops'), ops_private.svc_schedules(item->'schedules'))
      RETURNING id INTO sid;$q$);
  IF patched = src OR patched NOT LIKE '%svc_schedules(item->''schedules''))%' OR patched NOT LIKE '%ELSE schedules END%' THEN
    RAISE EXCEPTION 'patch failed: svc_supplier_save';
  END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.svc_search(text,text,text,text,text)'::regprocedure);
  patched := replace(src, $q$'is_active', s.is_active, 'stops', s.stops)$q$,
                          $q$'is_active', s.is_active, 'stops', s.stops, 'schedules', s.schedules)$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: svc_search'; END IF;
  EXECUTE patched;
END $$;
