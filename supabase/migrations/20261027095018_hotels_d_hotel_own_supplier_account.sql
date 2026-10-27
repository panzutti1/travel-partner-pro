-- Hotels D: the hotel itself is the default supplier when entering cost prices.
-- If the hotel has no supplier account yet, one is created (category HTL) and linked to the hotel.
-- An existing party with the same name is reused (a customer file just gains the supplier role).
CREATE FUNCTION ops_private.hotel_ensure_supplier(_hotel uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; pid uuid; cat uuid;
BEGIN
  IF NOT ((public.access_can('rates.manage') AND public.access_can('supplier_costs.view')) OR public.access_can('hotels.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إدارة أسعار التكلفة' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF h.supplier_party_id IS NOT NULL THEN RETURN h.supplier_party_id; END IF;

  SELECT id INTO pid FROM public.parties WHERE name_key = public.md_name_key(h.name) FOR UPDATE;
  IF pid IS NOT NULL THEN
    UPDATE public.parties
       SET is_supplier = true,
           supplier_types = CASE WHEN 'hotel' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY['hotel'] END,
           status = CASE WHEN status = 'archived' THEN 'active' ELSE status END
     WHERE id = pid AND (NOT is_supplier OR NOT ('hotel' = ANY(supplier_types)) OR status = 'archived');
  ELSE
    SELECT id INTO cat FROM public.party_categories WHERE code_prefix = 'HTL' AND is_active ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, default_currency, address, notes)
    VALUES ('', h.name, cat, true, ARRAY['hotel'], h.default_currency, h.address, 'أُنشئ تلقائيًا كحساب مورد للفندق')
    RETURNING id INTO pid;
  END IF;
  UPDATE public.accommodations SET supplier_party_id = pid WHERE id = _hotel;
  RETURN pid;
END $$;
REVOKE ALL ON FUNCTION ops_private.hotel_ensure_supplier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hotel_ensure_supplier(uuid) TO authenticated, service_role;

CREATE FUNCTION public.hotel_ensure_supplier(_hotel uuid) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hotel_ensure_supplier(_hotel) $$;
REVOKE ALL ON FUNCTION public.hotel_ensure_supplier(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_ensure_supplier(uuid) TO authenticated, service_role;
