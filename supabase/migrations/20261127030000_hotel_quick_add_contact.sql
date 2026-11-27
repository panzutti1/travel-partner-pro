-- An outside hotel bought direct no longer has to be registered (owner 2026-11-27: «مش لازم يكون فندق متسجل عندنا …
-- يكتب اسمه والسيستم يسجله كمورد على طول … يظهر إنه يحط تليفون تواصل واسم … ويكمّل بياناته بعدين»).
-- The agent types the name, a contact name and phone; the page registers it right before the booking with
-- `hotel_quick_add` (now with the contact's name). Same rules as 20261125080000; the 6-argument version is kept
-- for older pages but no longer granted.

CREATE OR REPLACE FUNCTION ops_private.hotel_quick_add(
  _name text, _city text, _address text, _phone text, _email text, _stars integer, _contact_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  nm text := btrim(coalesce(_name, ''));
  city text := btrim(coalesce(_city, ''));
  addr text := btrim(coalesce(_address, ''));
  ph text := btrim(coalesce(_phone, ''));
  em text := lower(btrim(coalesce(_email, '')));
  who text := btrim(coalesce(_contact_name, ''));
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
    VALUES (pid, 'reservations', left(coalesce(nullif(who, ''), nm), 120), left(ph, 40), em,
            NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pid AND c.is_active AND c.is_primary));
  END IF;

  RETURN jsonb_build_object(
    'id', h.id, 'name', h.name, 'code', h.code,
    'city', coalesce((SELECT d.name FROM public.destinations d WHERE d.id = h.destination_id), city),
    'address', h.address, 'supplier_id', pid, 'existing', existing);
END $$;

CREATE OR REPLACE FUNCTION public.hotel_quick_add(
  _name text, _city text, _address text, _phone text, _email text, _stars integer, _contact_name text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.hotel_quick_add(_name, _city, _address, _phone, _email, _stars, _contact_name)
$$;

REVOKE ALL ON FUNCTION public.hotel_quick_add(text, text, text, text, text, integer, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_quick_add(text, text, text, text, text, integer, text) TO authenticated;
REVOKE ALL ON FUNCTION public.hotel_quick_add(text, text, text, text, text, integer) FROM PUBLIC, anon, authenticated;
