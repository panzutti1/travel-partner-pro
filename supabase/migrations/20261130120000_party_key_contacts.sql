-- «المدير العام · مسؤول الحجوزات · المحاسب» on a customer / supplier (owner 2026-11-30: «اختياري رقم المدير العام
-- ورقم مسؤول الحجوزات ورقم تليفون المحاسب واسمهم»; companies and authorities only — not individuals — and hotels too).
-- Kept in the existing party_contacts with a role marker, so every list of contacts shows them too.
-- No table, no delete: clearing a person deactivates his row. Nothing here touches money.

ALTER TABLE public.party_contacts ADD COLUMN IF NOT EXISTS role text;
ALTER TABLE public.party_contacts
  ADD CONSTRAINT party_contacts_role_chk CHECK (role IS NULL OR role IN ('gm', 'reservations_head', 'accountant'));
CREATE UNIQUE INDEX IF NOT EXISTS party_contacts_role_uq
  ON public.party_contacts (party_id, role) WHERE role IS NOT NULL AND is_active;

-- the party behind a customer / supplier id or a hotel (a hotel's supplier account is made on the fly, as on booking)
CREATE OR REPLACE FUNCTION ops_private.key_party(_party uuid, _hotel uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _hotel IS NOT NULL THEN RETURN ops_private.hotel_account(_hotel); END IF;
  IF _party IS NULL OR NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party) THEN
    RAISE EXCEPTION 'العميل / المورد غير موجود' USING ERRCODE = '23503';
  END IF;
  RETURN _party;
END $$;

-- read: {gm: {name, phone}, reservations_head: {…}, accountant: {…}} (empty strings when not set)
CREATE OR REPLACE FUNCTION ops_private.key_contacts(_party uuid, _hotel uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pid uuid; out jsonb := '{}'::jsonb; r text;
BEGIN
  IF NOT (public.access_can('customers.view') OR public.access_can('suppliers.view') OR public.access_can('hotels.view')
          OR public.access_can('hotel_bookings.manage') OR public.access_can('customers.edit') OR public.access_can('suppliers.edit')) THEN
    RAISE EXCEPTION 'مش مسموحلك تشوف بيانات التواصل' USING ERRCODE = '42501';
  END IF;
  IF _hotel IS NOT NULL THEN
    SELECT supplier_party_id INTO pid FROM public.accommodations WHERE id = _hotel;
  ELSE
    pid := _party;
  END IF;
  FOREACH r IN ARRAY ARRAY['gm', 'reservations_head', 'accountant'] LOOP
    out := out || jsonb_build_object(r, coalesce(
      (SELECT jsonb_build_object('name', c.name, 'phone', c.phone) FROM public.party_contacts c
        WHERE c.party_id = pid AND c.role = r AND c.is_active LIMIT 1),
      jsonb_build_object('name', '', 'phone', '')));
  END LOOP;
  RETURN out;
END $$;

-- save: each of the three keys present = set it (both empty = clear it); keys left out stay as they are.
-- Whoever may only ADD customers / suppliers (booking team, contracting without edit) fills empty ones only.
CREATE OR REPLACE FUNCTION ops_private.key_contacts_save(_party uuid, _hotel uuid, _c jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pid uuid; p public.parties; r text; nm text; ph text; cur public.party_contacts;
        can_edit boolean; can_add boolean;
        lbl jsonb := '{"gm":"المدير العام","reservations_head":"مسؤول الحجوزات","accountant":"المحاسب"}';
        dep jsonb := '{"gm":"management","reservations_head":"reservations","accountant":"accounts"}';
BEGIN
  IF jsonb_typeof(_c) IS DISTINCT FROM 'object' THEN RAISE EXCEPTION 'بيانات غير صالحة' USING ERRCODE = '22023'; END IF;
  IF _hotel IS NOT NULL THEN
    IF NOT (public.access_can('hotels.manage') OR public.access_can('suppliers.edit') OR public.access_can('suppliers.create')) THEN
      RAISE EXCEPTION 'مش مسموحلك تعدّل بيانات الفندق' USING ERRCODE = '42501';
    END IF;
  END IF;
  pid := ops_private.key_party(_party, _hotel);
  SELECT * INTO p FROM public.parties WHERE id = pid FOR UPDATE;
  IF p.is_individual THEN RAISE EXCEPTION 'الخانات دي للشركات والهيئات بس' USING ERRCODE = '22023'; END IF;
  can_edit := (p.is_customer AND public.access_can('customers.edit'))
           OR (p.is_supplier AND (public.access_can('suppliers.edit') OR public.access_can('hotels.manage')));
  can_add := can_edit
          OR (p.is_customer AND (public.access_can('customers.create') OR public.access_can('hotel_bookings.manage')))
          OR (p.is_supplier AND public.access_can('suppliers.create'))
          OR _hotel IS NOT NULL;
  IF NOT can_add THEN RAISE EXCEPTION 'مش مسموحلك تعدّل بيانات التواصل' USING ERRCODE = '42501'; END IF;

  FOREACH r IN ARRAY ARRAY['gm', 'reservations_head', 'accountant'] LOOP
    CONTINUE WHEN NOT _c ? r;
    nm := left(btrim(coalesce(_c->r->>'name', '')), 120);
    ph := left(btrim(coalesce(_c->r->>'phone', '')), 40);
    IF ph <> '' AND length(regexp_replace(ph, '\D', '', 'g')) < 7 THEN
      RAISE EXCEPTION 'رقم % مش صحيح', lbl->>r USING ERRCODE = '23514';
    END IF;
    SELECT * INTO cur FROM public.party_contacts WHERE party_id = pid AND role = r AND is_active LIMIT 1;
    IF cur.id IS NOT NULL AND NOT can_edit THEN CONTINUE; END IF;  -- add-only callers never overwrite
    IF nm = '' AND ph = '' THEN
      IF cur.id IS NOT NULL THEN UPDATE public.party_contacts SET is_active = false WHERE id = cur.id; END IF;
    ELSIF cur.id IS NOT NULL THEN
      UPDATE public.party_contacts SET name = nm, phone = ph WHERE id = cur.id;
    ELSE
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary, notes, role)
      VALUES (pid, dep->>r, nm, ph, '', false, lbl->>r, r);
    END IF;
    cur := NULL;
  END LOOP;
  RETURN ops_private.key_contacts(pid, NULL);
END $$;

CREATE OR REPLACE FUNCTION public.party_key_contacts(_party uuid, _hotel uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$
  SELECT ops_private.key_contacts(_party, _hotel)
$$;
CREATE OR REPLACE FUNCTION public.party_key_contacts_save(_party uuid, _contacts jsonb, _hotel uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$
  SELECT ops_private.key_contacts_save(_party, _hotel, _contacts)
$$;

REVOKE ALL ON FUNCTION ops_private.key_party(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.key_contacts(uuid, uuid) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.key_contacts_save(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.key_party(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.key_contacts(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.key_contacts_save(uuid, uuid, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.party_key_contacts(uuid, uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.party_key_contacts_save(uuid, jsonb, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_key_contacts(uuid, uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.party_key_contacts_save(uuid, jsonb, uuid) TO authenticated;
