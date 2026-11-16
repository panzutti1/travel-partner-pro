-- «إضافة خدمة» (owner 2026-11-16): a «خارجي» service (no prices with us — we ask each time) is added to
-- ONE supplier without touching its other services. Same service again (kind + route / title /
-- countries) is not duplicated: its stops / schedules / notes are updated instead.
CREATE OR REPLACE FUNCTION ops_private.supplier_service_add(_party uuid, _item jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text := btrim(coalesce(_item->>'kind', '')); ttl text := left(btrim(coalesce(_item->>'title', '')), 200);
        rf text := left(btrim(coalesce(_item->>'route_from', '')), 120); rt text := left(btrim(coalesce(_item->>'route_to', '')), 120);
        nts text := left(coalesce(_item->>'notes', ''), 1000); ctry text[]; sid uuid; p public.parties;
BEGIN
  IF NOT (public.access_can('suppliers.edit') OR public.access_can('suppliers.create')) THEN
    RAISE EXCEPTION 'إضافة الخدمات للتعاقدات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'اختار المورد' USING ERRCODE = '23503'; END IF;
  IF p.status <> 'active' THEN RAISE EXCEPTION 'المورد ده موقوف' USING ERRCODE = '23514'; END IF;
  IF k NOT IN ('flight', 'hajj', 'umrah', 'visa', 'transport', 'daytrip', 'other') THEN
    RAISE EXCEPTION 'اختار نوع الخدمة' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(array_agg(DISTINCT btrim(c) ORDER BY btrim(c)) FILTER (WHERE btrim(c) <> ''), '{}') INTO ctry
    FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_item->'countries') = 'array' THEN _item->'countries' ELSE '[]' END) c;
  IF k = 'transport' AND (rf = '' OR rt = '') THEN RAISE EXCEPTION 'اكتب خط النقل: من وإلى' USING ERRCODE = '23514'; END IF;
  IF k = 'visa' AND cardinality(ctry) = 0 THEN RAISE EXCEPTION 'اكتب دولة واحدة على الأقل' USING ERRCODE = '23514'; END IF;
  IF k IN ('daytrip', 'other') AND length(ttl) < 2 THEN
    RAISE EXCEPTION '%', CASE k WHEN 'daytrip' THEN 'اكتب نوع الرحلة' ELSE 'اكتب الخدمة بالظبط' END USING ERRCODE = '23514';
  END IF;
  IF k <> 'transport' AND k <> 'flight' THEN rf := ''; rt := ''; END IF;
  IF k <> 'visa' THEN ctry := '{}'; END IF;

  SELECT id INTO sid FROM public.supplier_services s
   WHERE s.party_id = _party AND s.kind = k AND s.is_active
     AND lower(s.route_from) = lower(rf) AND lower(s.route_to) = lower(rt) AND lower(s.title) = lower(ttl)
     AND (SELECT coalesce(array_agg(x ORDER BY x), '{}') FROM unnest(s.countries) x) = ctry
   LIMIT 1;
  IF sid IS NOT NULL THEN
    UPDATE public.supplier_services SET
      notes = CASE WHEN nts <> '' THEN nts ELSE notes END,
      stops = CASE WHEN _item ? 'stops' AND jsonb_array_length(ops_private.svc_stops(_item->'stops')) > 0 THEN ops_private.svc_stops(_item->'stops') ELSE stops END,
      schedules = CASE WHEN _item ? 'schedules' AND jsonb_array_length(ops_private.svc_schedules(_item->'schedules')) > 0 THEN ops_private.svc_schedules(_item->'schedules') ELSE schedules END
     WHERE id = sid;
  ELSE
    INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active, stops, schedules)
    VALUES (_party, k, ttl, ctry, rf, rt, nts, true, ops_private.svc_stops(_item->'stops'), ops_private.svc_schedules(_item->'schedules'))
    RETURNING id INTO sid;
  END IF;
  UPDATE public.parties SET is_supplier = true,
         supplier_types = CASE WHEN k = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY[k] END
   WHERE id = _party;
  RETURN sid;
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_service_add(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_service_add(uuid, jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_service_add(_party uuid, _item jsonb)
RETURNS uuid LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.supplier_service_add(_party, _item) $$;
REVOKE ALL ON FUNCTION public.supplier_service_add(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_service_add(uuid, jsonb) TO authenticated;
