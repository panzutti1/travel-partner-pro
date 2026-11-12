-- Owner's decision (2026-11-12): hotels are bought «مباشر» (from the hotel itself) or «عن طريق وسيط»
-- (from a company that holds the hotel). The supplier account that the booking, the supplier balance
-- and the statements use follows that choice.
--  • Contracted hotels: accommodations.intermediary_party_id (null = direct). supplier_party_id stays
--    the hotel's own account. A new cost season starts from the intermediary when there is one, and
--    hb_supplier falls back to it.
--  • External (not contracted) hotels in «إنشاء حجز»: the line says channel direct|intermediary.
--    Direct picks a registered hotel → its own account (made on the fly); intermediary picks a company.
--    Rooms are typed as lines (room, count, cost/night, sell/night) and the server works out the totals.
--  • «وسيط فنادق» companies are registered with hotel_agent_save (supplier type «agency»).

-- 1. contracted hotel: who we buy from by default ---------------------------------------------------
ALTER TABLE public.accommodations
  ADD COLUMN IF NOT EXISTS intermediary_party_id uuid REFERENCES public.parties(id);

CREATE OR REPLACE FUNCTION md_private.accommodation_intermediary()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF NEW.intermediary_party_id IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'UPDATE' AND NEW.intermediary_party_id IS NOT DISTINCT FROM OLD.intermediary_party_id THEN RETURN NEW; END IF;
  IF NEW.intermediary_party_id = NEW.supplier_party_id THEN
    RAISE EXCEPTION 'الوسيط لازم يكون شركة غير حساب الفندق نفسه' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = NEW.intermediary_party_id AND is_supplier AND status = 'active') THEN
    RAISE EXCEPTION 'الوسيط لازم يكون مورد مسجل ونشط' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.accommodation_intermediary() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER accommodation_intermediary BEFORE INSERT OR UPDATE OF intermediary_party_id, supplier_party_id
  ON public.accommodations FOR EACH ROW EXECUTE FUNCTION md_private.accommodation_intermediary();

-- Default supplier when no cost season names one: the intermediary, else the hotel's own account.
CREATE OR REPLACE FUNCTION ops_private.hb_supplier(_hotel uuid, _meal text, _currency text, _check_in date)
RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $function$
  SELECT coalesce(
    (SELECT r.supplier_party_id FROM public.stay_rates r JOIN public.accommodations a ON a.id = r.accommodation_id
      WHERE r.accommodation_id = _hotel AND r.kind = 'cost' AND r.status = 'active' AND r.currency = _currency
        AND r.meal_plan = coalesce(_meal, '') AND _check_in BETWEEN r.valid_from AND r.valid_to AND r.supplier_party_id IS NOT NULL
      ORDER BY (r.supplier_party_id = coalesce(a.intermediary_party_id, a.supplier_party_id)) DESC NULLS LAST, r.created_at DESC LIMIT 1),
    (SELECT coalesce(intermediary_party_id, supplier_party_id) FROM public.accommodations WHERE id = _hotel))
$function$;

-- 2. the hotel's own supplier account, made when first needed (no permission check: internal) -------
CREATE OR REPLACE FUNCTION ops_private.hotel_account(_hotel uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE h public.accommodations; pid uuid; cat uuid;
BEGIN
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF h.supplier_party_id IS NOT NULL THEN RETURN h.supplier_party_id; END IF;
  SELECT id INTO pid FROM public.parties WHERE name_key = public.md_name_key(h.name) FOR UPDATE;
  IF pid IS NOT NULL THEN
    UPDATE public.parties
       SET is_supplier = true,
           supplier_types = CASE WHEN 'hotel' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY['hotel'] END,
           status = CASE WHEN status = 'archived' THEN 'active' ELSE status END,
           tax_id = CASE WHEN tax_id = '' THEN h.tax_id ELSE tax_id END,
           commercial_registration = CASE WHEN commercial_registration = '' THEN h.commercial_registration ELSE commercial_registration END
     WHERE id = pid;
  ELSE
    SELECT id INTO cat FROM public.party_categories WHERE code_prefix = 'HTL' AND is_active ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, default_currency, address, notes, tax_id, commercial_registration)
    VALUES ('', h.name, cat, true, ARRAY['hotel'], h.default_currency, h.address, 'أُنشئ تلقائيًا كحساب مورد للفندق', h.tax_id, h.commercial_registration)
    RETURNING id INTO pid;
  END IF;
  UPDATE public.accommodations SET supplier_party_id = pid WHERE id = _hotel;
  RETURN pid;
END $function$;
REVOKE ALL ON FUNCTION ops_private.hotel_account(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.hotel_ensure_supplier(_hotel uuid)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
BEGIN
  IF NOT ((public.access_can('rates.manage') AND public.access_can('supplier_costs.view')) OR public.access_can('hotels.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إدارة أسعار التكلفة' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.hotel_account(_hotel);
END $function$;

-- 3. «وسيط فنادق»: a company we buy hotel rooms through ------------------------------------------------
CREATE OR REPLACE FUNCTION ops_private.hotel_agent_save(_name text, _phone text, _email text, _notes text)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $function$
DECLARE pid uuid; cat uuid; nm text := btrim(coalesce(_name, ''));
BEGIN
  IF NOT public.access_can('suppliers.create') THEN RAISE EXCEPTION 'إضافة الموردين للتعاقدات' USING ERRCODE = '42501'; END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم الشركة' USING ERRCODE = '23514'; END IF;
  IF length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون الشركة' USING ERRCODE = '23514'; END IF;
  SELECT id INTO pid FROM public.parties WHERE name_key = public.md_name_key(nm) FOR UPDATE;
  IF pid IS NOT NULL THEN
    UPDATE public.parties
       SET is_supplier = true,
           supplier_types = CASE WHEN 'agency' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY['agency'] END,
           status = CASE WHEN status = 'archived' THEN 'active' ELSE status END
     WHERE id = pid;
  ELSE
    SELECT id INTO cat FROM public.party_categories WHERE is_active AND code_prefix = 'TA' ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, notes)
    VALUES ('', nm, cat, true, ARRAY['agency'], left(coalesce(_notes, ''), 2000))
    RETURNING id INTO pid;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND regexp_replace(phone, '\D', '', 'g') = regexp_replace(_phone, '\D', '', 'g')) THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (pid, 'reservations', left(nm, 120), left(btrim(_phone), 40), coalesce(btrim(_email), ''),
            NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_primary));
  END IF;
  RETURN pid;
END $function$;
REVOKE ALL ON FUNCTION ops_private.hotel_agent_save(text, text, text, text) FROM PUBLIC, anon, authenticated;
CREATE OR REPLACE FUNCTION public.hotel_agent_save(_name text, _phone text, _email text DEFAULT '', _notes text DEFAULT '')
RETURNS uuid LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.hotel_agent_save(_name, _phone, _email, _notes) $$;
REVOKE ALL ON FUNCTION public.hotel_agent_save(text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_agent_save(text, text, text, text) TO authenticated;

-- 4. external hotel rooms: [{room, qty, cost_night, sell_night}] × nights → totals --------------------
CREATE OR REPLACE FUNCTION ops_private.ext_hotel_rooms(_lines jsonb, _nights int)
RETURNS jsonb
LANGUAGE plpgsql IMMUTABLE SET search_path = public
AS $function$
DECLARE x jsonb; nm text; q int; c numeric; s numeric; cost numeric := 0; sell numeric := 0;
        clean jsonb := '[]'; txt text[] := '{}';
BEGIN
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'اختار نوع غرفة واحد على الأقل للفندق الخارجي' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_lines) > 20 THEN RAISE EXCEPTION 'أنواع الغرف كتير' USING ERRCODE = '22023'; END IF;
  IF _nights IS NULL OR _nights < 1 THEN RAISE EXCEPTION 'تاريخ المغادرة لازم يكون بعد الوصول' USING ERRCODE = '22023'; END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(_lines) LOOP
    nm := left(btrim(coalesce(x->>'room', '')), 60);
    BEGIN
      q := (x->>'qty')::int; c := round((x->>'cost_night')::numeric, 2); s := round((x->>'sell_night')::numeric, 2);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'رقم غلط في غرف الفندق الخارجي' USING ERRCODE = '22023';
    END;
    IF nm = '' THEN RAISE EXCEPTION 'اختار نوع الغرفة' USING ERRCODE = '22023'; END IF;
    IF q IS NULL OR q < 1 OR q > 200 THEN RAISE EXCEPTION 'عدد غرف «%» لازم يكون من 1 لـ 200', nm USING ERRCODE = '22023'; END IF;
    IF c IS NULL OR c < 0 THEN RAISE EXCEPTION 'اكتب تكلفة الليلة لغرفة «%»', nm USING ERRCODE = '22023'; END IF;
    IF s IS NULL OR s <= 0 THEN RAISE EXCEPTION 'اكتب سعر بيع الليلة لغرفة «%»', nm USING ERRCODE = '22023'; END IF;
    cost := cost + c * q * _nights;
    sell := sell + s * q * _nights;
    clean := clean || jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s);
    txt := txt || (q || ' ' || nm);
  END LOOP;
  RETURN jsonb_build_object('cost', cost, 'sell', sell, 'lines', clean, 'text', array_to_string(txt, ' + '), 'nights', _nights);
END $function$;
REVOKE ALL ON FUNCTION ops_private.ext_hotel_rooms(jsonb, int) FROM PUBLIC, anon, authenticated;

-- 5. «إنشاء حجز»: the external hotel line understands channel / hotel_id / address / room_lines ------
DO $patch$
DECLARE d text; o text;
BEGIN
  SELECT pg_get_functiondef(p.oid) INTO d FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
   WHERE n.nspname = 'ops_private' AND p.proname = 'ub_create';
  o := d;
  d := replace(d, 'rids uuid[] := ''{}''; paid jsonb;', 'rids uuid[] := ''{}''; paid jsonb; xr jsonb; xh public.accommodations; chan text;');
  d := replace(d, $old$        kd := 'hotel';
        sdate := (ln->>'check_in')::date;$old$, $new$        kd := 'hotel';
        sdate := (ln->>'check_in')::date;
        xh := NULL; xr := NULL;  -- per line (the loop keeps variables)
        chan := coalesce(nullif(ln->>'channel', ''), 'intermediary');
        IF chan NOT IN ('direct', 'intermediary') THEN RAISE EXCEPTION 'طريقة الحجز غير معروفة' USING ERRCODE = '22023'; END IF;
        IF chan = 'direct' THEN
          -- bought from the hotel itself: its own supplier account (made the first time)
          IF nullif(ln->>'hotel_id', '') IS NULL THEN
            RAISE EXCEPTION 'اختار الفندق اللي هنحجز منه مباشر' USING ERRCODE = '22023';
          END IF;
          SELECT * INTO xh FROM public.accommodations WHERE id = (ln->>'hotel_id')::uuid;
          IF xh.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
          sup := ops_private.hotel_account(xh.id);
          IF length(btrim(coalesce(ln->>'hotel_name', ''))) < 2 THEN ln := ln || jsonb_build_object('hotel_name', xh.name); END IF;
        ELSIF sup IS NULL THEN
          RAISE EXCEPTION 'اختار الشركة الوسيط اللي هنحجز منها' USING ERRCODE = '22023';
        END IF;
        IF jsonb_typeof(ln->'room_lines') = 'array' AND jsonb_array_length(ln->'room_lines') > 0
           AND (ln->>'check_out')::date > sdate THEN
          xr := ops_private.ext_hotel_rooms(ln->'room_lines', (ln->>'check_out')::date - sdate);
          cost := (xr->>'cost')::numeric;
          sell := (xr->>'sell')::numeric;
          ln := ln || jsonb_build_object('rooms_text', xr->>'text');
          det := det || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights');
        END IF;
        det := det || jsonb_build_object('channel', chan, 'hotel_id', coalesce(xh.id::text, ''),
                                         'address', left(btrim(coalesce(ln->>'address', '')), 300));$new$);
  IF d = o OR position('ext_hotel_rooms' IN d) = 0 OR position('xr jsonb' IN d) = 0 THEN
    RAISE EXCEPTION 'ub_create patch did not apply';
  END IF;
  EXECUTE d;
END $patch$;
