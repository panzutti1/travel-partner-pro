-- Unified booking («حجز جديد»): one page books hotels (contracted or external) and services
-- (transport, flights, visas, hajj, umrah) for one customer and a list of passengers.
--   * Individual customers are told apart by phone: two people may share a name. Companies,
--     agencies and suppliers keep unique names (parties_name_key_uq becomes partial).
--   * Every passenger is a customer (party) with a phone; passengers are kept per booking line in
--     reservation_guests (party, room type, room number).
--   * A service offers catalog (service_offers, cost in service_offer_costs) prices flights, visas,
--     hajj, umrah and transport packages.
--   * public.unified_booking_create(payload) creates one reservation per line through the existing
--     hotel/service booking functions (same pipeline, payments and finance), grouped in
--     booking_groups and protected by an idempotency key.

-- ------------------------------------------------------------------ individuals: unique by phone
ALTER TABLE public.parties ADD COLUMN IF NOT EXISTS is_individual boolean NOT NULL DEFAULT false;

CREATE OR REPLACE FUNCTION md_private.party_individual()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.is_individual := coalesce((SELECT c.code_prefix = 'IND' FROM public.party_categories c WHERE c.id = NEW.category_id), false);
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.party_individual() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER md_party_individual BEFORE INSERT OR UPDATE OF category_id ON public.parties
  FOR EACH ROW EXECUTE FUNCTION md_private.party_individual();

-- derived flag only: don't stamp/audit the backfill as a user edit
ALTER TABLE public.parties DISABLE TRIGGER md_stamp;
ALTER TABLE public.parties DISABLE TRIGGER md_audit;
UPDATE public.parties p SET is_individual = true
  FROM public.party_categories c WHERE c.id = p.category_id AND c.code_prefix = 'IND' AND NOT p.is_individual;
ALTER TABLE public.parties ENABLE TRIGGER md_stamp;
ALTER TABLE public.parties ENABLE TRIGGER md_audit;

CREATE UNIQUE INDEX IF NOT EXISTS parties_name_key_org_uq ON public.parties (name_key) WHERE NOT is_individual;
DROP INDEX IF EXISTS public.parties_name_key_uq;
CREATE INDEX IF NOT EXISTS parties_name_key_idx ON public.parties (name_key);

CREATE INDEX IF NOT EXISTS party_contacts_phone_digits_idx
  ON public.party_contacts ((regexp_replace(phone, '\D', '', 'g')));

-- the name check of a new booking customer applies to companies only
DO $$
DECLARE fn text; src text; patched text;
BEGIN
  FOREACH fn IN ARRAY ARRAY['ops_private.hb_customer(uuid,jsonb,text)',
                            'ops_private.hb_create(uuid,date,date,text,text,jsonb,uuid,jsonb,text)'] LOOP
    src := pg_get_functiondef(fn::regprocedure);
    patched := replace(src, 'SELECT name INTO dup FROM public.parties WHERE name_key = public.md_name_key(nm);',
                        'SELECT name INTO dup FROM public.parties WHERE kind <> ''individual'' AND NOT is_individual AND name_key = public.md_name_key(nm);');
    IF patched = src THEN RAISE EXCEPTION 'patch failed: %', fn; END IF;
    EXECUTE patched;
  END LOOP;
END $$;

-- ------------------------------------------------------------------ external hotel as a service line
ALTER TABLE public.reservation_extras DROP CONSTRAINT reservation_extras_service_kind_check;
ALTER TABLE public.reservation_extras ADD CONSTRAINT reservation_extras_service_kind_check
  CHECK (service_kind IS NULL OR service_kind IN ('flight','hajj','umrah','visa','transport','hotel','other'));

DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.svc_validate(text,jsonb,numeric,numeric)'::regprocedure);
  patched := replace(src, $q$_kind NOT IN ('flight','hajj','umrah','visa','transport','other')$q$,
                      $q$_kind NOT IN ('flight','hajj','umrah','visa','transport','hotel','other')$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: svc_validate'; END IF;
  EXECUTE patched;
END $$;

-- ------------------------------------------------------------------ passengers per booking line
ALTER TABLE public.reservation_guests
  ADD COLUMN IF NOT EXISTS party_id uuid REFERENCES public.parties(id),
  ADD COLUMN IF NOT EXISTS extra_id uuid REFERENCES public.reservation_extras(id),
  ADD COLUMN IF NOT EXISTS room_type_id uuid REFERENCES public.room_types(id),
  ADD COLUMN IF NOT EXISTS room_no smallint CHECK (room_no IS NULL OR room_no BETWEEN 1 AND 500),
  ADD COLUMN IF NOT EXISTS age numeric(4,2) CHECK (age IS NULL OR age BETWEEN 0 AND 17.99),
  ADD COLUMN IF NOT EXISTS sort_no smallint NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS reservation_guests_party_idx ON public.reservation_guests (party_id);

-- ------------------------------------------------------------------ booking groups (idempotency)
CREATE TABLE IF NOT EXISTS public.booking_groups (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idem_key uuid NOT NULL UNIQUE,
  customer_party_id uuid NOT NULL REFERENCES public.parties(id),
  passengers integer NOT NULL DEFAULT 0,
  result jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.booking_groups ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_groups FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.booking_groups TO authenticated;
GRANT ALL ON public.booking_groups TO service_role;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS group_id uuid REFERENCES public.booking_groups(id);
CREATE INDEX IF NOT EXISTS reservations_group_idx ON public.reservations (group_id);
CREATE POLICY booking_groups_read ON public.booking_groups FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.reservations r WHERE r.group_id = booking_groups.id));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.booking_groups
  FOR EACH ROW EXECUTE FUNCTION md_private.stamp();


-- ------------------------------------------------------------------ service offers catalog
CREATE TABLE IF NOT EXISTS public.service_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('flight','hajj','umrah','visa','transport','other')),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 2 AND 200),
  supplier_party_id uuid NOT NULL REFERENCES public.parties(id),
  currency character(3) NOT NULL REFERENCES public.currencies(code),
  pricing text NOT NULL DEFAULT 'person' CHECK (pricing IN ('person','booking')),
  sell_price numeric(12,2) NOT NULL CHECK (sell_price > 0),
  min_sell_price numeric(12,2) CHECK (min_sell_price IS NULL OR (min_sell_price >= 0 AND min_sell_price <= sell_price)),
  valid_from date,
  valid_to date,
  details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CHECK (valid_from IS NULL OR valid_to IS NULL OR valid_to >= valid_from)
);
CREATE TABLE IF NOT EXISTS public.service_offer_costs (
  offer_id uuid PRIMARY KEY REFERENCES public.service_offers(id),
  cost numeric(12,2) NOT NULL CHECK (cost >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.service_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.service_offer_costs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.service_offers, public.service_offer_costs FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.service_offers, public.service_offer_costs TO authenticated;
GRANT ALL ON public.service_offers, public.service_offer_costs TO service_role;
CREATE POLICY service_offers_read ON public.service_offers FOR SELECT TO authenticated USING (true);
CREATE POLICY service_offer_costs_read ON public.service_offer_costs FOR SELECT TO authenticated
  USING (public.access_can('supplier_costs.view'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.service_offers
  FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.service_offers
  FOR EACH ROW EXECUTE FUNCTION md_private.audit();
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.service_offer_costs
  FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.service_offer_costs
  FOR EACH ROW EXECUTE FUNCTION md_private.audit();
CREATE INDEX IF NOT EXISTS service_offers_kind_idx ON public.service_offers (kind) WHERE is_active;

CREATE OR REPLACE FUNCTION ops_private.offer_can_edit()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('rates.manage') OR public.access_can('sell_prices.manage')
$$;

/** Create or update an offer: {id?, kind, title, supplier_id, currency, pricing, sell, min_sell?, cost,
    valid_from?, valid_to?, details{}, notes, is_active}. */
CREATE OR REPLACE FUNCTION ops_private.offer_save(_o jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE off_id uuid := nullif(_o->>'id', '')::uuid; k text := _o->>'kind'; ttl text := btrim(coalesce(_o->>'title', ''));
        sup uuid := nullif(_o->>'supplier_id', '')::uuid; cur text := _o->>'currency';
        pr text := coalesce(_o->>'pricing', 'person');
        sell numeric := (_o->>'sell')::numeric; mn numeric := nullif(_o->>'min_sell', '')::numeric;
        cost numeric := (_o->>'cost')::numeric;
        vf date := nullif(_o->>'valid_from', '')::date; vt date := nullif(_o->>'valid_to', '')::date;
        det jsonb := coalesce(_o->'details', '{}');
BEGIN
  IF NOT ops_private.offer_can_edit() THEN
    RAISE EXCEPTION 'تعديل العروض لفريق التعاقدات والتسعير' USING ERRCODE = '42501';
  END IF;
  IF k IS NULL OR k NOT IN ('flight','hajj','umrah','visa','transport','other') THEN
    RAISE EXCEPTION 'اختر نوع الخدمة' USING ERRCODE = '22023';
  END IF;
  IF length(ttl) < 2 THEN RAISE EXCEPTION 'اكتب اسم العرض' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = sup AND is_supplier AND status = 'active') THEN
    RAISE EXCEPTION 'اختر الشركة المقدمة للخدمة' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur AND is_active) THEN
    RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514';
  END IF;
  IF pr NOT IN ('person','booking') THEN RAISE EXCEPTION 'طريقة التسعير غير صحيحة' USING ERRCODE = '22023'; END IF;
  IF cost IS NULL OR cost < 0 THEN RAISE EXCEPTION 'اكتب تكلفة العرض' USING ERRCODE = '22023'; END IF;
  IF sell IS NULL OR sell <= 0 THEN RAISE EXCEPTION 'اكتب سعر البيع' USING ERRCODE = '22023'; END IF;
  IF sell < cost THEN RAISE EXCEPTION 'سعر البيع لا يمكن أن يكون أقل من التكلفة' USING ERRCODE = '23514'; END IF;
  IF mn IS NOT NULL AND (mn < cost OR mn > sell) THEN
    RAISE EXCEPTION 'الحد الأدنى لازم يكون بين التكلفة وسعر البيع' USING ERRCODE = '23514';
  END IF;
  IF vf IS NOT NULL AND vt IS NOT NULL AND vt < vf THEN
    RAISE EXCEPTION 'تاريخ نهاية العرض قبل بدايته' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(det) <> 'object' THEN RAISE EXCEPTION 'تفاصيل غير صالحة' USING ERRCODE = '22023'; END IF;

  IF off_id IS NULL THEN
    INSERT INTO public.service_offers(kind, title, supplier_party_id, currency, pricing, sell_price, min_sell_price,
                                      valid_from, valid_to, details, notes, is_active)
    VALUES (k, left(ttl, 200), sup, cur, pr, round(sell, 2), round(mn, 2), vf, vt, det,
            left(coalesce(_o->>'notes', ''), 1000), coalesce((_o->>'is_active')::boolean, true))
    RETURNING id INTO off_id;
    INSERT INTO public.service_offer_costs(offer_id, cost) VALUES (off_id, round(cost, 2));
  ELSE
    UPDATE public.service_offers SET kind = k, title = left(ttl, 200), supplier_party_id = sup, currency = cur,
           pricing = pr, sell_price = round(sell, 2), min_sell_price = round(mn, 2), valid_from = vf, valid_to = vt,
           details = det, notes = left(coalesce(_o->>'notes', ''), 1000),
           is_active = coalesce((_o->>'is_active')::boolean, true)
     WHERE id = off_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'العرض غير موجود' USING ERRCODE = 'P0002'; END IF;
    INSERT INTO public.service_offer_costs(offer_id, cost) VALUES (off_id, round(cost, 2))
    ON CONFLICT (offer_id) DO UPDATE SET cost = excluded.cost;
  END IF;
  RETURN off_id;
END $$;

/** Offers for the booking page and the catalog: active only unless _all; cost only for supplier_costs.view. */
CREATE OR REPLACE FUNCTION ops_private.offer_list(_kind text, _q text, _on date, _all boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'kind', o.kind, 'title', o.title, 'supplier_id', o.supplier_party_id, 'supplier_name', p.name,
           'currency', o.currency, 'pricing', o.pricing, 'sell', o.sell_price, 'min_sell', o.min_sell_price,
           'cost', CASE WHEN public.access_can('supplier_costs.view') THEN c.cost END,
           'valid_from', o.valid_from, 'valid_to', o.valid_to, 'details', o.details, 'notes', o.notes,
           'is_active', o.is_active) ORDER BY o.kind, o.title), '[]')
  FROM public.service_offers o
  JOIN public.parties p ON p.id = o.supplier_party_id
  LEFT JOIN public.service_offer_costs c ON c.offer_id = o.id
  WHERE (_kind IS NULL OR _kind = '' OR o.kind = _kind)
    AND (coalesce(_all, false) OR o.is_active)
    AND (_on IS NULL OR ((o.valid_from IS NULL OR o.valid_from <= _on) AND (o.valid_to IS NULL OR o.valid_to >= _on)))
    AND (coalesce(_q, '') = '' OR o.title ILIKE '%' || _q || '%' OR p.name ILIKE '%' || _q || '%'
         OR o.details::text ILIKE '%' || _q || '%')
$$;

-- ------------------------------------------------------------------ passengers → customers
/** Customer for a passenger or a new individual customer: same phone + same name = the same person;
    otherwise a new individual customer with that phone. */
CREATE OR REPLACE FUNCTION ops_private.ub_person(_name text, _phone text, _currency text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, ''));
        digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g'); pid uuid; cat uuid;
BEGIN
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم كل مسافر' USING ERRCODE = '23514'; END IF;
  IF length(digits) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح للمسافر «%»', nm USING ERRCODE = '23514'; END IF;
  SELECT p.id INTO pid FROM public.parties p JOIN public.party_contacts c ON c.party_id = p.id
   WHERE p.is_customer AND p.status = 'active' AND regexp_replace(c.phone, '\D', '', 'g') = digits
     AND p.name_key = public.md_name_key(nm)
   ORDER BY p.created_at LIMIT 1;
  IF pid IS NOT NULL THEN RETURN pid; END IF;
  SELECT id INTO cat FROM public.party_categories WHERE is_active AND code_prefix = 'IND' ORDER BY sort_order LIMIT 1;
  IF cat IS NULL THEN RAISE EXCEPTION 'لا يوجد تصنيف «الأفراد» للعملاء' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes)
  VALUES ('', left(nm, 200), cat, true, coalesce(_currency, 'EGP'), 'أُضيف من حجز جديد')
  RETURNING id INTO pid;
  INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary)
  VALUES (pid, 'reservations', left(nm, 120), left(ph, 40), true);
  RETURN pid;
END $$;

/** The booking customer: an existing one, a new company (unique name), or an individual by phone —
    an individual whose phone is already a customer under another name must be picked from the list. */
CREATE OR REPLACE FUNCTION ops_private.ub_customer(_customer uuid, _new jsonb, _currency text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nm text; digits text; dup text; pid uuid;
BEGIN
  IF _customer IS NOT NULL OR coalesce(_new->>'kind', '') <> 'individual' THEN
    RETURN ops_private.hb_customer(_customer, _new, _currency);
  END IF;
  nm := btrim(coalesce(_new->>'name', ''));
  digits := regexp_replace(coalesce(_new->>'phone', ''), '\D', '', 'g');
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم العميل' USING ERRCODE = '23514'; END IF;
  IF length(digits) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح للعميل' USING ERRCODE = '23514'; END IF;
  SELECT p.id, p.name INTO pid, dup FROM public.parties p JOIN public.party_contacts c ON c.party_id = p.id
   WHERE p.is_customer AND p.status = 'active' AND regexp_replace(c.phone, '\D', '', 'g') = digits
   ORDER BY (p.name_key = public.md_name_key(nm)) DESC, p.created_at LIMIT 1;
  IF pid IS NOT NULL AND public.md_name_key(dup) <> public.md_name_key(nm) THEN
    RAISE EXCEPTION 'الرقم ده مسجل باسم «%»؛ اختاره من العملاء أو اكتب رقم تاني', dup USING ERRCODE = '23505';
  END IF;
  RETURN coalesce(pid, ops_private.ub_person(nm, _new->>'phone', _currency));
END $$;

/** Customers matching a phone (the booking page looks the customer up while the phone is typed). */
CREATE OR REPLACE FUNCTION ops_private.ub_find_phone(_phone text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(DISTINCT jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                                                        'phone', c.phone, 'is_individual', p.is_individual)), '[]')
  FROM public.parties p JOIN public.party_contacts c ON c.party_id = p.id
  WHERE public.access_can('hotel_bookings.manage')
    AND p.is_customer AND p.status = 'active'
    AND length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) >= 7
    AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(_phone, '\D', '', 'g')
$$;

-- ------------------------------------------------------------------ the unified booking
CREATE OR REPLACE FUNCTION ops_private.ub_ints(_j jsonb)
RETURNS int[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(array_agg(x::int ORDER BY i), '{}')
  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_j) = 'array' THEN _j ELSE '[]' END) WITH ORDINALITY t(x, i)
$$;

/**
 * _p = {
 *   idem_key, currency, notes,
 *   customer_id | new_customer {name, phone, kind},
 *   passengers: [{name, phone, type adult|child, age?}],
 *   lines: [
 *     {type:'hotel', hotel_id, check_in, check_out, meal_plan, currency?, sell_total?,
 *        rooms:[{room_type_id, qty, guests:[[passenger index…] per room]}]},
 *     {type:'service', kind, offer_id?, supplier_id?, title?, service_date, details{}, cost?, sell?, currency?,
 *        passengers:[index…]},
 *     {type:'external_hotel', supplier_id, hotel_name, city, check_in, check_out, meal_plan, rooms_text,
 *        cost, sell, currency?, passengers:[index…]}
 *   ]
 * }
 * Each line becomes its own reservation in the existing pipeline; all share booking_groups.
 */
CREATE OR REPLACE FUNCTION ops_private.ub_create(_p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k uuid; g public.booking_groups; cur text := _p->>'currency'; notes text := left(coalesce(_p->>'notes', ''), 2000);
        cust uuid; pax jsonb := coalesce(_p->'passengers', '[]'); np int; pids uuid[] := '{}'; pnames text[] := '{}';
        pphones text[] := '{}'; ptypes text[] := '{}'; pages numeric[] := '{}';
        ln jsonb; rm jsonb; i int; j int; r int; idx int; lcur text; res jsonb; rid uuid; sid uuid; eid uuid;
        rooms jsonb; names text[]; phones text[]; kids jsonb; members int[]; room_kids jsonb;
        outj jsonb := '[]'; used int[]; t text; kd text; off record; persons int; cost numeric; sell numeric;
        det jsonb; ttl text; sdate date; sup uuid; gid uuid; nm text; a numeric;
BEGIN
  PERFORM ops_private.hb_require();
  BEGIN k := (_p->>'idem_key')::uuid; EXCEPTION WHEN others THEN k := NULL; END;
  IF k IS NULL THEN RAISE EXCEPTION 'مفتاح الحجز مفقود؛ أعد تحميل الصفحة' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(k::text, 7));
  SELECT * INTO g FROM public.booking_groups WHERE idem_key = k;
  IF g.id IS NOT NULL THEN RETURN g.result || jsonb_build_object('replayed', true); END IF;

  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur AND is_active) THEN
    RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(pax) <> 'array' OR jsonb_array_length(pax) = 0 THEN
    RAISE EXCEPTION 'اكتب المسافرين (الاسم والتليفون)' USING ERRCODE = '22023';
  END IF;
  np := jsonb_array_length(pax);
  IF np > 500 THEN RAISE EXCEPTION 'عدد المسافرين كبير جدًا' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(_p->'lines') <> 'array' OR jsonb_array_length(_p->'lines') = 0 THEN
    RAISE EXCEPTION 'اختر خدمة واحدة على الأقل' USING ERRCODE = '22023';
  END IF;

  cust := ops_private.ub_customer(nullif(_p->>'customer_id', '')::uuid, _p->'new_customer', cur);

  FOR i IN 0 .. np - 1 LOOP
    t := coalesce(pax->i->>'type', 'adult');
    IF t NOT IN ('adult','child') THEN RAISE EXCEPTION 'نوع المسافر غير صحيح' USING ERRCODE = '22023'; END IF;
    a := nullif(pax->i->>'age', '')::numeric;
    IF t = 'child' AND (a IS NULL OR a < 0 OR a > 17.99) THEN
      RAISE EXCEPTION 'اكتب سن الطفل «%» (من 0 لحد 17)', coalesce(pax->i->>'name', '') USING ERRCODE = '22023';
    END IF;
    pids := array_append(pids, ops_private.ub_person(pax->i->>'name', pax->i->>'phone', cur));
    pnames := array_append(pnames, left(btrim(pax->i->>'name'), 120));
    pphones := array_append(pphones, left(btrim(pax->i->>'phone'), 40));
    ptypes := array_append(ptypes, t);
    pages := array_append(pages, CASE WHEN t = 'child' THEN a END);
  END LOOP;

  INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers) VALUES (k, cust, np) RETURNING id INTO gid;

  FOR ln IN SELECT value FROM jsonb_array_elements(_p->'lines') LOOP
    lcur := coalesce(nullif(ln->>'currency', ''), cur);
    t := ln->>'type';
    IF t = 'hotel' THEN
      rooms := '[]'; used := '{}';
      FOR rm IN SELECT value FROM jsonb_array_elements(coalesce(ln->'rooms', '[]')) LOOP
        CONTINUE WHEN coalesce((rm->>'qty')::int, 0) = 0;
        names := '{}'; phones := '{}'; kids := '[]';
        FOR r IN 1 .. (rm->>'qty')::int LOOP
          members := ops_private.ub_ints(rm->'guests'->(r - 1));
          room_kids := '[]'; nm := '';
          FOREACH idx IN ARRAY members LOOP
            IF idx < 0 OR idx >= np THEN RAISE EXCEPTION 'مسافر غير موجود في الغرفة' USING ERRCODE = '22023'; END IF;
            IF idx = ANY(used) THEN
              RAISE EXCEPTION 'المسافر «%» في أكتر من غرفة', pnames[idx + 1] USING ERRCODE = '22023';
            END IF;
            used := array_append(used, idx);
            IF ptypes[idx + 1] = 'child' THEN
              room_kids := room_kids || to_jsonb(pages[idx + 1]);
            ELSE
              nm := CASE WHEN nm = '' THEN pnames[idx + 1] ELSE nm || ' + ' || pnames[idx + 1] END;
            END IF;
          END LOOP;
          IF nm = '' AND cardinality(members) > 0 THEN nm := pnames[members[1] + 1]; END IF;
          names := array_append(names, left(nm, 120));
          phones := array_append(phones, coalesce((SELECT pphones[m + 1] FROM unnest(members) m
                                         WHERE ptypes[m + 1] = 'adult' LIMIT 1),
                                        CASE WHEN cardinality(members) > 0 THEN pphones[members[1] + 1] END, ''));
          kids := kids || jsonb_build_array(room_kids);
        END LOOP;
        rooms := rooms || jsonb_build_array(jsonb_build_object(
          'room_type_id', rm->>'room_type_id', 'qty', (rm->>'qty')::int,
          'guest_names', to_jsonb(names), 'children', kids, '_phones', to_jsonb(phones), '_guests', rm->'guests'));
      END LOOP;
      res := ops_private.hb_book(nullif(ln->>'hotel_id', '')::uuid, (ln->>'check_in')::date, (ln->>'check_out')::date,
                                 coalesce(ln->>'meal_plan', ''), lcur, rooms, cust, NULL, notes,
                                 nullif(ln->>'sell_total', '')::numeric);
      rid := (res->>'id')::uuid;
      SELECT stay_id INTO sid FROM public.hotel_bookings WHERE reservation_id = rid;
      FOR rm IN SELECT value FROM jsonb_array_elements(rooms) LOOP
        UPDATE public.reservation_stay_rooms SET guest_phones = ARRAY(SELECT jsonb_array_elements_text(rm->'_phones'))
         WHERE stay_id = sid AND room_type_id = (rm->>'room_type_id')::uuid;
        FOR r IN 1 .. (rm->>'qty')::int LOOP
          j := 0;
          FOREACH idx IN ARRAY ops_private.ub_ints(rm->'_guests'->(r - 1)) LOOP
            j := j + 1;
            INSERT INTO public.reservation_guests(reservation_id, stay_id, full_name, guest_type, phone, party_id,
                                                  room_type_id, room_no, age, sort_no)
            VALUES (rid, sid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1],
                    (rm->>'room_type_id')::uuid, r, pages[idx + 1], j);
          END LOOP;
        END LOOP;
      END LOOP;
      -- passengers not put in a room still belong to the booking
      FOR idx IN 0 .. np - 1 LOOP
        CONTINUE WHEN idx = ANY(used);
        INSERT INTO public.reservation_guests(reservation_id, stay_id, full_name, guest_type, phone, party_id, age, sort_no)
        VALUES (rid, sid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1], pages[idx + 1], 0);
      END LOOP;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', 'hotel',
                                                         'auto_sent', coalesce((res->>'auto_sent')::boolean, false)));

    ELSIF t IN ('service', 'external_hotel') THEN
      members := ops_private.ub_ints(ln->'passengers');
      IF cardinality(members) = 0 THEN members := ARRAY(SELECT generate_series(0, np - 1)); END IF;
      FOREACH idx IN ARRAY members LOOP
        IF idx < 0 OR idx >= np THEN RAISE EXCEPTION 'مسافر غير موجود في الخدمة' USING ERRCODE = '22023'; END IF;
      END LOOP;
      persons := cardinality(members);
      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m);
      det := CASE WHEN jsonb_typeof(ln->'details') = 'object' THEN ln->'details' ELSE '{}' END;
      cost := nullif(ln->>'cost', '')::numeric;
      sell := nullif(ln->>'sell', '')::numeric;
      sup := nullif(ln->>'supplier_id', '')::uuid;
      ttl := btrim(coalesce(ln->>'title', ''));
      IF t = 'external_hotel' THEN
        kd := 'hotel';
        sdate := (ln->>'check_in')::date;
        IF sdate IS NULL OR (ln->>'check_out')::date IS NULL OR (ln->>'check_out')::date <= sdate THEN
          RAISE EXCEPTION 'حدد تاريخ الدخول والخروج للفندق الخارجي' USING ERRCODE = '22023';
        END IF;
        IF length(btrim(coalesce(ln->>'hotel_name', ''))) < 2 THEN
          RAISE EXCEPTION 'اكتب اسم الفندق الخارجي' USING ERRCODE = '22023';
        END IF;
        det := det || jsonb_build_object('external', true, 'hotel_name', btrim(ln->>'hotel_name'),
                                         'city', coalesce(ln->>'city', ''), 'check_in', ln->>'check_in',
                                         'check_out', ln->>'check_out', 'meal_plan', coalesce(ln->>'meal_plan', ''),
                                         'rooms', coalesce(ln->>'rooms_text', ''));
        IF ttl = '' THEN
          ttl := 'فندق ' || btrim(ln->>'hotel_name') || CASE WHEN coalesce(ln->>'city', '') <> '' THEN ' — ' || (ln->>'city') ELSE '' END;
        END IF;
      ELSE
        kd := ln->>'kind';
        sdate := (ln->>'service_date')::date;
        IF nullif(ln->>'offer_id', '') IS NOT NULL THEN
          SELECT o.*, c.cost AS offer_cost INTO off FROM public.service_offers o
            LEFT JOIN public.service_offer_costs c ON c.offer_id = o.id
           WHERE o.id = (ln->>'offer_id')::uuid AND o.is_active;
          IF NOT FOUND THEN RAISE EXCEPTION 'العرض غير متاح' USING ERRCODE = '23514'; END IF;
          IF sdate IS NOT NULL AND ((off.valid_from IS NOT NULL AND sdate < off.valid_from)
                                    OR (off.valid_to IS NOT NULL AND sdate > off.valid_to)) THEN
            RAISE EXCEPTION 'العرض «%» مش ساري في التاريخ ده', off.title USING ERRCODE = '23514';
          END IF;
          kd := off.kind; sup := off.supplier_party_id; lcur := off.currency;
          IF ttl = '' THEN ttl := off.title; END IF;
          det := off.details || det || jsonb_build_object('offer_id', off.id);
          cost := coalesce(off.offer_cost, 0) * CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END;
          IF sell IS NULL THEN
            sell := off.sell_price * CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END;
          ELSIF off.min_sell_price IS NOT NULL
                AND sell < off.min_sell_price * CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END
                AND NOT public.access_can('discounts.approve') THEN
            RAISE EXCEPTION 'السعر أقل من الحد الأدنى للعرض «%»', off.title USING ERRCODE = '23514';
          END IF;
        END IF;
      END IF;
      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons, to_jsonb(names), lcur, round(cost, 2), round(sell, 2),
                                    cust, NULL, notes);
      rid := (res->>'id')::uuid;
      SELECT extra_id INTO eid FROM public.hotel_bookings WHERE reservation_id = rid;
      j := 0;
      FOREACH idx IN ARRAY members LOOP
        j := j + 1;
        INSERT INTO public.reservation_guests(reservation_id, extra_id, full_name, guest_type, phone, party_id, age, sort_no)
        VALUES (rid, eid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1], pages[idx + 1], j);
      END LOOP;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', t, 'kind', kd,
                                                         'auto_sent', coalesce((res->>'auto_sent')::boolean, false)));
    ELSE
      RAISE EXCEPTION 'نوع خدمة غير معروف' USING ERRCODE = '22023';
    END IF;
    UPDATE public.reservations SET group_id = gid WHERE id = rid;
  END LOOP;

  res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', outj);
  UPDATE public.booking_groups SET result = res WHERE id = gid;
  RETURN res;
END $$;

REVOKE ALL ON FUNCTION ops_private.offer_can_edit(), ops_private.offer_save(jsonb),
  ops_private.offer_list(text,text,date,boolean), ops_private.ub_person(text,text,text),
  ops_private.ub_customer(uuid,jsonb,text), ops_private.ub_find_phone(text), ops_private.ub_ints(jsonb),
  ops_private.ub_create(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.offer_can_edit(), ops_private.offer_save(jsonb),
  ops_private.offer_list(text,text,date,boolean), ops_private.ub_find_phone(text), ops_private.ub_create(jsonb)
  TO authenticated, service_role;

-- ------------------------------------------------------------------ public wrappers
CREATE OR REPLACE FUNCTION public.unified_booking_create(_payload jsonb)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.ub_create(_payload) $$;
CREATE OR REPLACE FUNCTION public.customer_by_phone(_phone text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.ub_find_phone(_phone) $$;
CREATE OR REPLACE FUNCTION public.service_offer_save(_offer jsonb)
RETURNS uuid LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.offer_save(_offer) $$;
CREATE OR REPLACE FUNCTION public.service_offers_list(_kind text DEFAULT NULL, _q text DEFAULT '',
                                                      _on date DEFAULT NULL, _all boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.offer_list(_kind, _q, _on, _all) $$;
CREATE OR REPLACE FUNCTION public.service_offer_can_edit()
RETURNS boolean LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.offer_can_edit() $$;

REVOKE ALL ON FUNCTION public.unified_booking_create(jsonb), public.customer_by_phone(text),
  public.service_offer_save(jsonb), public.service_offers_list(text,text,date,boolean),
  public.service_offer_can_edit() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.unified_booking_create(jsonb), public.customer_by_phone(text),
  public.service_offer_save(jsonb), public.service_offers_list(text,text,date,boolean),
  public.service_offer_can_edit() TO authenticated, service_role;
