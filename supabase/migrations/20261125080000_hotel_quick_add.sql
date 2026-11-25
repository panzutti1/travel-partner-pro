-- «فندق جديد» while booking an outside hotel bought direct (owner 2026-11-25: «ممكن أتعامل مع فندق ما اتعاملتش معاه
-- قبل كده … يقول لي فندق عندنا ولا فندق جديد … يسجل لي الفندق ده أوتوماتيك عندي كمورد عشان الحسابات … يفتح لي تاب صغيرة
-- سجل البيانات البيزك … ويروح مكمل بياناته»).
-- The booking team registers the hotel with its basic data: the hotel (not contracted, `on_request`) and at once its
-- own supplier account (`ops_private.hotel_account`, the same account a direct outside booking posts to), with the
-- phone / email as the reservations contact. The rest is completed later on the hotel page. A name already
-- registered gives that hotel back instead of a second one.

CREATE OR REPLACE FUNCTION ops_private.hotel_quick_add(
  _name text, _city text, _address text, _phone text, _email text, _stars integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  nm text := btrim(coalesce(_name, ''));
  city text := btrim(coalesce(_city, ''));
  addr text := btrim(coalesce(_address, ''));
  ph text := btrim(coalesce(_phone, ''));
  em text := lower(btrim(coalesce(_email, '')));
  h public.accommodations%ROWTYPE;
  dest uuid;
  pid uuid;
  existing boolean := false;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('suppliers.create')
          OR public.access_can('hotels.manage')) THEN
    RAISE EXCEPTION 'تسجيل فندق جديد لفريق الحجز والتعاقدات' USING ERRCODE = '42501';
  END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم الفندق' USING ERRCODE = '23514'; END IF;
  IF length(nm) > 200 THEN RAISE EXCEPTION 'اسم الفندق طويل' USING ERRCODE = '23514'; END IF;
  IF ph <> '' AND length(regexp_replace(ph, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'رقم تليفون الفندق مش مظبوط' USING ERRCODE = '23514';
  END IF;
  IF em <> '' AND em !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' THEN
    RAISE EXCEPTION 'إيميل الفندق مكتوب غلط' USING ERRCODE = '23514';
  END IF;
  IF _stars IS NOT NULL AND (_stars < 1 OR _stars > 7) THEN
    RAISE EXCEPTION 'عدد النجوم من 1 لـ 7' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO h FROM public.accommodations a WHERE a.name_key = public.md_name_key(nm) FOR UPDATE;
  IF h.id IS NOT NULL THEN
    IF h.status <> 'active' THEN
      RAISE EXCEPTION 'الفندق «%» متسجل بس موقوف — كلّم التعاقدات يرجّعوه', h.name USING ERRCODE = '23505';
    END IF;
    existing := true;
  ELSE
    IF city <> '' THEN
      SELECT d.id INTO dest FROM public.destinations d
       WHERE d.is_active AND (d.name_key = public.md_name_key(city) OR btrim(d.name) = city)
       ORDER BY d.sort_order LIMIT 1;
    END IF;
    INSERT INTO public.accommodations(code, name, destination_id, address, phone, email, stars, contract_mode, notes)
    VALUES ('', nm, dest,
            left(CASE WHEN dest IS NULL AND city <> '' THEN concat_ws(' — ', city, nullif(addr, '')) ELSE addr END, 500),
            left(ph, 40), em, _stars, 'on_request',
            'اتسجل من «إنشاء حجز» (فندق خارجي جديد) — كمّل بياناته')
    RETURNING * INTO h;
  END IF;

  -- the hotel's own supplier account: what the booking, the statements and the books use
  pid := ops_private.hotel_account(h.id);
  IF ph <> '' AND NOT EXISTS (SELECT 1 FROM public.party_contacts c
                               WHERE c.party_id = pid AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(ph, '\D', '', 'g')) THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (pid, 'reservations', left(nm, 120), left(ph, 40), em,
            NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pid AND c.is_active AND c.is_primary));
  END IF;

  RETURN jsonb_build_object(
    'id', h.id, 'name', h.name, 'code', h.code,
    'city', coalesce((SELECT d.name FROM public.destinations d WHERE d.id = h.destination_id), city),
    'address', h.address, 'supplier_id', pid, 'existing', existing);
END $$;

CREATE OR REPLACE FUNCTION public.hotel_quick_add(
  _name text, _city text DEFAULT '', _address text DEFAULT '', _phone text DEFAULT '', _email text DEFAULT '',
  _stars integer DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.hotel_quick_add(_name, _city, _address, _phone, _email, _stars)
$$;

REVOKE ALL ON FUNCTION public.hotel_quick_add(text, text, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_quick_add(text, text, text, text, text, integer) TO authenticated;
