-- web_missing: text[] || 'literal' is read as an array literal; use array_append.
CREATE OR REPLACE FUNCTION ops_private.web_missing(_kind text, _id uuid) RETURNS text[] LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m text[] := '{}'; a public.accommodations; o public.service_offers; p public.web_offer_prices; w jsonb;
BEGIN
  IF _kind = 'hotel' THEN
    SELECT * INTO a FROM public.accommodations WHERE id = _id;
    IF a.status <> 'active' THEN m := array_append(m, 'الفندق مش شغال'); END IF;
    IF a.contract_mode <> 'contracted' THEN m := array_append(m, 'الفندق مش متعاقد'); END IF;
    IF coalesce(a.cover_path, '') = '' AND NOT EXISTS (SELECT 1 FROM public.accommodation_photos WHERE accommodation_id = a.id AND is_active) THEN m := array_append(m, 'مفيش صور'); END IF;
    IF coalesce(btrim(a.description), '') = '' THEN m := array_append(m, 'مفيش وصف'); END IF;
    IF ops_private.web_hotel_from(a.id) IS NULL THEN m := array_append(m, 'مفيش سعر B2B في موسم جاي'); END IF;
  ELSE
    SELECT * INTO o FROM public.service_offers WHERE id = _id;
    SELECT * INTO p FROM public.web_offer_prices WHERE offer_id = _id;
    w := CASE WHEN o.kind IN ('umrah', 'hajj') THEN coalesce(o.program->'web', '{}') ELSE coalesce(o.web, '{}') END;
    IF NOT o.is_active THEN m := array_append(m, 'العرض مقفول'); END IF;
    IF o.valid_to IS NOT NULL AND o.valid_to < (now() AT TIME ZONE 'Africa/Cairo')::date THEN m := array_append(m, 'العرض خلص'); END IF;
    IF jsonb_array_length(coalesce(w->'photos', '[]')) = 0 THEN m := array_append(m, 'مفيش صور'); END IF;
    IF coalesce(btrim(w->>'description'), '') = '' THEN m := array_append(m, 'مفيش وصف'); END IF;
    IF p.from_price IS NULL THEN m := array_append(m, 'مفيش سعر B2B'); END IF;
  END IF;
  RETURN m;
END $$;
