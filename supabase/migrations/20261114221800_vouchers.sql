-- Official vouchers (owner, 2026-11-15): one issued document per service (or the whole trip),
-- numbered, versioned, verifiable by QR, with configurable terms per service type and language.
-- Never carries money: no prices, costs, payment status or supplier settlement (owner's decision).

CREATE SEQUENCE IF NOT EXISTS public.voucher_no_seq;

CREATE TABLE public.vouchers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  number text NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version >= 1),
  reservation_id uuid REFERENCES public.reservations(id),
  group_id uuid REFERENCES public.booking_groups(id),
  kind text NOT NULL CHECK (kind IN ('hotel','transport','transfer','tour','activity','package','service')),
  status text NOT NULL CHECK (status IN ('pending','confirmed','amended','cancelled')),
  lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar','en')),
  data jsonb NOT NULL,
  data_hash text NOT NULL,
  extras jsonb NOT NULL DEFAULT '{}'::jsonb,
  terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  token text NOT NULL UNIQUE,
  is_current boolean NOT NULL DEFAULT true,
  replaced_by uuid REFERENCES public.vouchers(id),
  auto boolean NOT NULL DEFAULT false,
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid DEFAULT auth.uid(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  UNIQUE (number, version),
  CHECK ((reservation_id IS NULL) <> (group_id IS NULL)),
  CHECK ((kind = 'package') = (group_id IS NOT NULL))
);
CREATE UNIQUE INDEX vouchers_current_res_uq ON public.vouchers (reservation_id) WHERE is_current AND reservation_id IS NOT NULL;
CREATE UNIQUE INDEX vouchers_current_group_uq ON public.vouchers (group_id) WHERE is_current AND group_id IS NOT NULL;
CREATE INDEX vouchers_number_idx ON public.vouchers (number);

CREATE TABLE public.voucher_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  voucher_id uuid NOT NULL REFERENCES public.vouchers(id),
  event text NOT NULL CHECK (event IN ('issued','reissued','cancelled','pdf','print','whatsapp','copy_link')),
  note text NOT NULL DEFAULT '',
  actor_id uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX voucher_events_voucher_idx ON public.voucher_events (voucher_id, created_at);

-- terms per voucher kind ('all' = fallback) and language
CREATE TABLE public.voucher_terms (
  kind text NOT NULL CHECK (kind IN ('all','hotel','transport','transfer','tour','activity','package','service')),
  lang text NOT NULL CHECK (lang IN ('ar','en')),
  terms jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid(),
  PRIMARY KEY (kind, lang)
);

CREATE TABLE public.voucher_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  default_lang text NOT NULL DEFAULT 'ar' CHECK (default_lang IN ('ar','en')),
  emergency_phone text NOT NULL DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
INSERT INTO public.voucher_settings DEFAULT VALUES;

ALTER TABLE public.vouchers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_terms ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.voucher_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.vouchers, public.voucher_events, public.voucher_terms, public.voucher_settings FROM anon, authenticated;
GRANT SELECT ON public.voucher_terms, public.voucher_settings TO authenticated;
CREATE POLICY voucher_terms_read ON public.voucher_terms FOR SELECT TO authenticated USING (true);
CREATE POLICY voucher_settings_read ON public.voucher_settings FOR SELECT TO authenticated USING (true);

-- ---------------------------------------------------------------------------------------------
-- What a voucher shows for one booking line: a whitelist, never prices / costs / supplier settlement.
CREATE OR REPLACE FUNCTION ops_private.voucher_clean_details(_d jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(k,
           CASE WHEN k = 'room_lines' AND jsonb_typeof(v) = 'array' THEN
                  (SELECT coalesce(jsonb_agg(jsonb_build_object('room', x->>'room', 'qty', x->'qty')), '[]') FROM jsonb_array_elements(v) x)
                WHEN k = 'program' AND jsonb_typeof(v) = 'object' THEN
                  v - 'options' - 'child_price' - 'infant_price' - 'prices'
                WHEN k = 'option' AND jsonb_typeof(v) = 'object' THEN v - 'prices'
                ELSE v END), '{}'::jsonb)
  FROM jsonb_each(coalesce(_d, '{}'::jsonb)) AS t(k, v)
  WHERE k !~* '(cost|price|sell|agreed|addons|channel|supplier|margin|profit|total|hotel_id|external)'
$$;

CREATE OR REPLACE FUNCTION ops_private.voucher_date(_t text) RETURNS date
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF _t IS NULL OR _t !~ '^\d{4}-\d{2}-\d{2}' THEN RETURN NULL; END IF;
  RETURN left(_t, 10)::date;
EXCEPTION WHEN others THEN RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_data(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; b public.hotel_bookings; s public.reservation_stays; e public.reservation_extras;
        h public.accommodations; city text; cust record; guests jsonb; rooms jsonb; ad int; ch int; ages jsonb;
        lead text; sup jsonb; skind text;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF r.id IS NULL OR b.reservation_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
  SELECT * INTO h FROM public.accommodations WHERE id = s.accommodation_id;
  SELECT d.name INTO city FROM public.destinations d WHERE d.id = h.destination_id;
  SELECT p.name, p.is_individual,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> ''
           ORDER BY c.is_primary DESC, c.created_at LIMIT 1) AS phone
    INTO cust FROM public.parties p WHERE p.id = r.customer_party_id;
  skind := CASE WHEN b.kind = 'hotel' THEN 'hotel' ELSE e.service_kind END;

  SELECT coalesce(jsonb_agg(jsonb_build_object('name', g.full_name, 'type', g.guest_type, 'age', g.age,
            'room', (SELECT t.name_ar FROM public.room_types t WHERE t.id = g.room_type_id),
            'room_code', (SELECT t.code FROM public.room_types t WHERE t.id = g.room_type_id), 'room_no', g.room_no)
            ORDER BY g.sort_no NULLS LAST, g.created_at), '[]')
    INTO guests FROM public.reservation_guests g
   WHERE g.reservation_id = _reservation AND (g.stay_id IS NOT DISTINCT FROM b.stay_id OR b.stay_id IS NULL);

  IF s.id IS NOT NULL THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('code', rm.room_type_code, 'name', t.name_ar, 'qty', rm.qty,
              'occupancy', t.base_occupancy, 'guest_names', to_jsonb(rm.guest_names), 'guest_notes', to_jsonb(rm.guest_notes),
              'child_ages', coalesce(rm.child_ages, '[]'::jsonb)) ORDER BY t.sort_order), '[]'),
           coalesce(sum(rm.qty * t.base_occupancy), 0)
      INTO rooms, ad
      FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = s.id;
    SELECT coalesce(jsonb_agg(a ORDER BY a), '[]') INTO ages
      FROM public.reservation_stay_rooms rm, jsonb_array_elements(coalesce(rm.child_ages, '[]'::jsonb)) per_room,
           jsonb_array_elements(CASE WHEN jsonb_typeof(per_room) = 'array' THEN per_room ELSE '[]'::jsonb END) a
     WHERE rm.stay_id = s.id;
    ch := coalesce(s.children, jsonb_array_length(ages));
    IF (SELECT count(*) FROM jsonb_array_elements(guests) x WHERE x->>'type' = 'adult') > 0 THEN
      ad := (SELECT count(*) FROM jsonb_array_elements(guests) x WHERE x->>'type' = 'adult');
    END IF;
  ELSE
    rooms := '[]'; ages := coalesce((SELECT jsonb_agg((x->>'age')::numeric) FROM jsonb_array_elements(guests) x
                                      WHERE x->>'type' = 'child' AND x->>'age' IS NOT NULL), '[]');
    ch := (SELECT count(*) FROM jsonb_array_elements(guests) x WHERE x->>'type' = 'child');
    ad := greatest(coalesce(e.persons, 0) - ch, 0);
  END IF;

  lead := coalesce(nullif(btrim(r.lead_guest), ''),
                   (SELECT x->>'name' FROM jsonb_array_elements(guests) x WHERE coalesce(x->>'name','') <> '' LIMIT 1),
                   (SELECT btrim(split_part(n, '+', 1)) FROM public.reservation_stay_rooms rm, unnest(rm.guest_names) n
                     WHERE rm.stay_id = s.id AND coalesce(n,'') <> '' LIMIT 1),
                   (SELECT n FROM unnest(e.guest_names) n WHERE coalesce(n,'') <> '' LIMIT 1),
                   cust.name);

  -- the provider's contact for services (driver / operator); an outside hotel bought through an
  -- intermediary never names the intermediary
  IF e.id IS NOT NULL AND NOT (e.service_kind = 'hotel' AND coalesce(e.details->>'channel', 'intermediary') <> 'direct') THEN
    SELECT jsonb_build_object('name', sp.name, 'phone',
             (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = sp.id AND c.is_active AND c.phone <> ''
               ORDER BY c.is_primary DESC, c.created_at LIMIT 1))
      INTO sup FROM public.parties sp WHERE sp.id = e.supplier_party_id;
  END IF;

  RETURN jsonb_build_object(
    'reservation_id', r.id, 'ref', r.ref, 'booking_kind', b.kind, 'service_kind', skind, 'stage', b.stage,
    'lead_guest', lead,
    'customer', jsonb_build_object('name', cust.name, 'phone', coalesce(cust.phone, ''), 'individual', coalesce(cust.is_individual, false)),
    'adults', coalesce(ad, 0), 'children', coalesce(ch, 0), 'child_ages', coalesce(ages, '[]'::jsonb),
    'guests', guests,
    'confirmation_no', coalesce(nullif(s.hotel_confirmation_no, ''), e.confirmation_no, ''),
    'start', coalesce(s.check_in, e.service_date, ops_private.voucher_date(e.details->>'check_in')),
    'end', coalesce(s.check_out, ops_private.voucher_date(e.details->>'check_out'), ops_private.voucher_date(e.details->>'return_date'), e.service_date),
    'nights', coalesce(s.check_out - s.check_in,
                       (ops_private.voucher_date(e.details->>'check_out') - ops_private.voucher_date(e.details->>'check_in')), 0),
    'meal_plan', coalesce(s.meal_plan, e.details->>'meal_plan', ''),
    'hotel', CASE WHEN h.id IS NOT NULL THEN jsonb_build_object('name', h.name, 'address', coalesce(h.address,''),
               'phone', coalesce(h.phone,''), 'city', coalesce(city,''), 'stars', h.stars,
               'check_in_time', coalesce(h.check_in_time,''), 'check_out_time', coalesce(h.check_out_time,''))
             WHEN e.service_kind = 'hotel' THEN jsonb_build_object('name', coalesce(e.details->>'hotel_name', e.description),
               'address', coalesce(e.details->>'address',''), 'phone', '', 'city', coalesce(e.details->>'city',''), 'stars', NULL,
               'check_in_time', '', 'check_out_time', '') END,
    'rooms', rooms,
    'rooms_text', coalesce(e.details->>'rooms', ''),
    'included', coalesce((SELECT jsonb_agg(x->>'name') FROM jsonb_array_elements(
                   coalesce(CASE WHEN s.id IS NOT NULL THEN s.addons ELSE e.details->'addons' END, '{}'::jsonb)->'extras') x
                 WHERE coalesce(x->>'name','') <> ''), '[]'),
    'service', CASE WHEN e.id IS NOT NULL THEN jsonb_build_object('title', e.description, 'date', e.service_date,
                 'persons', e.persons, 'names', to_jsonb(e.guest_names), 'details', ops_private.voucher_clean_details(e.details),
                 'provider', sup) END
  );
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_group_data(_group uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('group_id', _group,
    'services', coalesce(jsonb_agg(ops_private.voucher_data(x.id) ORDER BY coalesce(s.check_in, e.service_date), x.created_at, x.ref), '[]'))
  FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  WHERE x.group_id = _group AND b.stage <> 'cancelled'
$$;

-- default voucher kind for a booking line
CREATE OR REPLACE FUNCTION ops_private.voucher_kind_for(_reservation uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN b.kind = 'hotel' OR e.service_kind = 'hotel' THEN 'hotel'
              WHEN e.service_kind = 'transport' THEN 'transport'
              WHEN e.service_kind = 'transfer' THEN 'transfer'
              ELSE 'service' END
  FROM public.hotel_bookings b LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  WHERE b.reservation_id = _reservation
$$;

CREATE OR REPLACE FUNCTION ops_private.voucher_terms_for(_kind text, _lang text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT terms FROM public.voucher_terms WHERE kind = 'all' AND lang = _lang), '{}'::jsonb)
      || coalesce((SELECT jsonb_strip_nulls(terms) FROM public.voucher_terms WHERE kind = _kind AND lang = _lang), '{}'::jsonb)
$$;

-- status of a booking line / group for a voucher
CREATE OR REPLACE FUNCTION ops_private.voucher_confirmed(_reservation uuid, _group uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN _group IS NULL THEN
           EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage IN ('confirmed','checked_in'))
         ELSE NOT EXISTS (SELECT 1 FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
                          WHERE x.group_id = _group AND b.stage NOT IN ('confirmed','checked_in','cancelled'))
              AND EXISTS (SELECT 1 FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
                          WHERE x.group_id = _group AND b.stage <> 'cancelled') END
$$;

CREATE OR REPLACE FUNCTION ops_private.voucher_json(v public.vouchers, _with_data boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', v.id, 'number', v.number, 'version', v.version, 'reservation_id', v.reservation_id,
    'group_id', v.group_id, 'kind', v.kind, 'status', v.status, 'lang', v.lang, 'token', v.token, 'is_current', v.is_current,
    'auto', v.auto, 'issued_at', v.issued_at, 'issued_by', (SELECT full_name FROM public.profiles WHERE id = v.issued_by),
    'cancelled_at', v.cancelled_at, 'cancel_reason', v.cancel_reason,
    'cancelled_by', (SELECT full_name FROM public.profiles WHERE id = v.cancelled_by),
    'extras', v.extras, 'terms', v.terms,
    'ref', coalesce(v.data->>'ref', (SELECT string_agg(x->>'ref', ' + ') FROM jsonb_array_elements(v.data->'services') x)),
    'lead_guest', coalesce(v.data->>'lead_guest', v.data->'services'->0->>'lead_guest'),
    'title', coalesce(v.data->'hotel'->>'name', v.data->'service'->>'title',
                      (SELECT string_agg(coalesce(x->'hotel'->>'name', x->'service'->>'title'), ' · ') FROM jsonb_array_elements(v.data->'services') x)),
    'start', coalesce(v.data->>'start', (SELECT min(x->>'start') FROM jsonb_array_elements(v.data->'services') x)),
    'end', coalesce(v.data->>'end', (SELECT max(x->>'end') FROM jsonb_array_elements(v.data->'services') x)),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', ev.event, 'note', ev.note, 'at', ev.created_at,
                 'by', (SELECT full_name FROM public.profiles WHERE id = ev.actor_id)) ORDER BY ev.created_at DESC), '[]')
               FROM public.voucher_events ev WHERE ev.voucher_id = v.id))
  || CASE WHEN _with_data THEN jsonb_build_object('data', v.data) ELSE '{}'::jsonb END
$$;
