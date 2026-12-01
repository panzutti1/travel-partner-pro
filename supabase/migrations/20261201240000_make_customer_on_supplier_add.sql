-- «الشركة دي كمان بتحجز عندنا (عميل)» while ADDING a supplier now asks his kind as a customer and saves it through
-- `party_make_customer` (owner 2026-12-01: «يقدر يعمله عميل ومورد من الأول وهو بيضيفه … أو يعملها من جوه … optional»).
-- Whoever may add a supplier (`suppliers.create`) could already tick «عميل» before; he may now do it with the kind.
-- Only the permission list changes.
CREATE OR REPLACE FUNCTION ops_private.party_make_customer(_party uuid, _kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.parties;
  ctype text := CASE WHEN _kind IN ('travel_agency', 'staff_travel') THEN _kind END;
BEGIN
  IF NOT (public.access_can('customers.create') OR public.access_can('customers.edit')
          OR public.access_can('suppliers.create') OR public.access_can('suppliers.edit')
          OR public.access_can('customers.classify')) THEN
    RAISE EXCEPTION 'مش مسموحلك تضيف عملاء' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_kind, '') NOT IN ('travel_agency', 'staff_travel', 'authority') THEN
    RAISE EXCEPTION 'اختار نوع العميل: شركة سياحة / شركة لموظفيها / هيئة' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  IF p.is_customer THEN RAISE EXCEPTION 'هو عميل أصلاً — غيّر نوعه من «غيّر النوع»' USING ERRCODE = '23514'; END IF;
  IF p.status::text <> 'active' THEN RAISE EXCEPTION 'الجهة موقوفة' USING ERRCODE = '23514'; END IF;
  IF (p.org_kind IS NOT NULL OR p.company_type IS NOT NULL)
     AND (CASE WHEN p.org_kind = 'authority' THEN 'authority' ELSE coalesce(p.company_type, 'company') END) <> _kind THEN
    -- he was classified before (as a customer) and the kind changes: the GM's rule
    UPDATE public.parties SET is_customer = true WHERE id = _party;
    PERFORM ops_private.customer_set_kind(_party, _kind);
  ELSE
    UPDATE public.parties SET is_customer = true,
           org_kind = CASE WHEN _kind = 'authority' THEN 'authority' ELSE 'company' END,
           company_type = ctype
     WHERE id = _party;
  END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_make_customer', 'parties', _party, jsonb_build_object('kind', _kind));
  SELECT * INTO p FROM public.parties WHERE id = _party;
  RETURN jsonb_build_object('id', p.id, 'kind', ops_private.customer_kind(p), 'company_type', p.company_type);
END $function$;
