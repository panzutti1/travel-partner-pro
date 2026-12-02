-- «إنشاء حجز» → نقل: search the transport company by name like an outside hotel; a name that isn't registered becomes
-- a new transport supplier when the booking is saved (owner 2026-12-02: «ابحث عن مورد بالاسم لو مش موجود أضيفه كجديد
-- ويضاف كمورد زي ما بعمل في الفنادق الخارجية»). Owner's choices: the phone is required, the whole booking team may
-- register one (like `hotel_quick_add`), transport only for now. The new company gets one transport service with no
-- route («كل الخطوط»); contracting completes it later. Additions only.

CREATE OR REPLACE FUNCTION ops_private.transport_quick_add(_name text, _phone text, _contact_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, ''));
        who text := btrim(coalesce(_contact_name, '')); p public.parties; cat uuid; existing boolean := false;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('suppliers.create')) THEN
    RAISE EXCEPTION 'تسجيل شركة نقل جديدة لفريق الحجز والتعاقدات' USING ERRCODE = '42501';
  END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم شركة النقل' USING ERRCODE = '23514'; END IF;
  IF length(nm) > 200 THEN RAISE EXCEPTION 'اسم شركة النقل طويل' USING ERRCODE = '23514'; END IF;
  IF length(regexp_replace(ph, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'اكتب تليفون شركة النقل الجديدة' USING ERRCODE = '23514';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vx-transport-quick-add:' || public.md_name_key(nm)));

  SELECT * INTO p FROM public.parties WHERE name_key = public.md_name_key(nm) AND NOT is_individual FOR UPDATE;
  IF p.id IS NOT NULL THEN
    IF p.status <> 'active' THEN
      RAISE EXCEPTION '«%» متسجلة بس موقوفة — كلّم التعاقدات يرجّعوها', p.name USING ERRCODE = '23505';
    END IF;
    IF NOT p.is_supplier THEN
      RAISE EXCEPTION '«%» متسجلة كعميل مش كمورد — التعاقدات تقدر تعملها مورد كمان من صفحتها', p.name USING ERRCODE = '23505';
    END IF;
    existing := true;
    IF NOT 'transport' = ANY (p.supplier_types) THEN
      UPDATE public.parties SET supplier_types = supplier_types || ARRAY['transport'] WHERE id = p.id;
    END IF;
  ELSE
    SELECT id INTO cat FROM public.party_categories WHERE is_active AND code_prefix = 'TRN' ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_customer, notes)
    VALUES ('', nm, cat, true, ARRAY['transport'], false, 'اتسجلت من «إنشاء حجز» (شركة نقل جديدة) — كمّل بياناتها')
    RETURNING * INTO p;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.supplier_services WHERE party_id = p.id AND kind = 'transport' AND is_active) THEN
    INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active)
    VALUES (p.id, 'transport', '', '{}', '', '', '', true);
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id
                  AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(ph, '\D', '', 'g')) THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (p.id, 'reservations', left(coalesce(nullif(who, ''), nm), 120), left(ph, 40), '',
            NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.is_primary));
  END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'transport_quick_add', 'parties', p.id, jsonb_build_object('name', nm, 'existing', existing));
  RETURN jsonb_build_object('id', p.id, 'name', p.name, 'existing', existing);
END $$;

CREATE OR REPLACE FUNCTION public.transport_quick_add(_name text, _phone text, _contact_name text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.transport_quick_add(_name, _phone, _contact_name) $$;

REVOKE EXECUTE ON FUNCTION ops_private.transport_quick_add(text, text, text), public.transport_quick_add(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.transport_quick_add(text, text, text), public.transport_quick_add(text, text, text) TO authenticated;
