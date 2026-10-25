-- Fix: text[] || unknown literal was parsed as an array literal; use array_append.
CREATE OR REPLACE FUNCTION ops_private.quote_stay(_accommodation uuid, _supplier uuid, _customer uuid, _check_in date, _check_out date,
                                       _meal_plan text, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  s public.stay_rates; c public.stay_rates; src text; cat uuid; rooms_sell jsonb := '{}'; rooms_cost jsonb := '{}';
  rt record; issues text[] := '{}'; can_cost boolean := public.access_can('supplier_costs.view');
BEGIN
  IF NOT (public.access_can('rates.view') OR public.access_can('reservations.create') OR public.access_can('reservations.edit')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الأسعار' USING ERRCODE = '42501';
  END IF;
  IF _check_out <= _check_in THEN RAISE EXCEPTION 'تاريخ المغادرة يجب أن يكون بعد تاريخ الوصول' USING ERRCODE = '22023'; END IF;
  SELECT p.category_id INTO cat FROM public.parties p WHERE p.id = _customer;

  SELECT r.* INTO s
  FROM public.stay_rates r
  WHERE r.kind = 'sell' AND r.status = 'active' AND r.accommodation_id = _accommodation
    AND r.meal_plan = coalesce(_meal_plan,'') AND r.currency = _currency
    AND r.valid_from <= _check_in AND r.valid_to >= _check_out - 1
    AND (r.customer_party_id = _customer OR (r.customer_party_id IS NULL AND (r.category_id = cat OR r.category_id IS NULL)))
  ORDER BY (r.customer_party_id IS NULL), (r.category_id IS NULL)
  LIMIT 1;
  src := CASE WHEN s.id IS NULL THEN NULL WHEN s.customer_party_id IS NOT NULL THEN 'customer'
              WHEN s.category_id IS NOT NULL THEN 'category' ELSE 'general' END;

  IF _supplier IS NOT NULL THEN
    SELECT r.* INTO c FROM public.stay_rates r
    WHERE r.kind = 'cost' AND r.status = 'active' AND r.accommodation_id = _accommodation AND r.supplier_party_id = _supplier
      AND r.meal_plan = coalesce(_meal_plan,'') AND r.currency = _currency
      AND r.valid_from <= _check_in AND r.valid_to >= _check_out - 1
    LIMIT 1;
  END IF;

  IF s.id IS NULL THEN
    IF EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.kind = 'sell' AND r.status = 'active' AND r.accommodation_id = _accommodation
               AND r.meal_plan = coalesce(_meal_plan,'') AND r.currency = _currency
               AND daterange(r.valid_from, r.valid_to, '[]') && daterange(_check_in, _check_out, '[)')) THEN
      issues := array_append(issues, 'الإقامة تمتد عبر أكثر من فترة أسعار؛ قسّمها إلى بندين حسب الفترات.'::text);
    ELSE
      issues := array_append(issues, 'لا يوجد سعر بيع لهذا الفندق في هذه الفترة؛ أرسل طلب تسعير لفريق التعاقدات.'::text);
    END IF;
  END IF;
  IF _supplier IS NOT NULL AND c.id IS NULL THEN
    issues := array_append(issues, 'لا يوجد سعر تكلفة من هذا المورد في هذه الفترة.'::text);
  END IF;

  FOR rt IN SELECT r.code FROM public.room_types r WHERE r.is_active ORDER BY r.sort_order LOOP
    IF s.id IS NOT NULL THEN
      rooms_sell := rooms_sell || jsonb_build_object(rt.code, public.stay_room_price(s.dbl_rate, s.tbl_person_discount, s.sgl_factor, s.overrides, rt.code));
    END IF;
    IF c.id IS NOT NULL THEN
      rooms_cost := rooms_cost || jsonb_build_object(rt.code, public.stay_room_price(c.dbl_rate, c.tbl_person_discount, c.sgl_factor, c.overrides, rt.code));
    END IF;
  END LOOP;

  RETURN jsonb_build_object(
    'nights', _check_out - _check_in,
    'sell', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object(
      'rate_id', s.id, 'source', src, 'origin', s.source, 'rooms', rooms_sell,
      'child', round(s.dbl_rate * s.child_factor, 2), 'free', s.dbl_rate) END,
    'cost_found', c.id IS NOT NULL,
    'cost', CASE WHEN c.id IS NULL OR NOT can_cost THEN NULL ELSE jsonb_build_object(
      'rate_id', c.id, 'rooms', rooms_cost, 'child', round(c.dbl_rate * c.child_factor, 2), 'free', c.dbl_rate) END,
    'issues', to_jsonb(issues));
END $$;
