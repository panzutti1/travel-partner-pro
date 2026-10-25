-- Phase 3A: hotel & transport rates, pricing requests (المرحلة الثالثة أ: الأسعار وطلبات التسعير)
--
-- Pricing model taken from the company's Excel: staff enter the DBL room price per night;
-- other room prices are derived per rate:
--   TBL  = 3 × (DBL/2 − tbl_person_discount)
--   SGL  = DBL/2 × sgl_factor            (1.5 sell / 1.5–1.6 cost in the Excel)
--   child (per child per night) = DBL × child_factor   (0.25 in the Excel)
--   any room type can be overridden with an explicit price (required for FAM etc.).
-- Cost and sell are separate rows (kind). Cost rows are visible only with supplier_costs.view.
-- Sell priority when quoting: customer-specific → customer category → general.
-- A stay must fit inside one rate period; overlapping active rates are rejected.

CREATE SCHEMA IF NOT EXISTS ops_private;
REVOKE ALL ON SCHEMA ops_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA ops_private TO authenticated, service_role;
COMMENT ON SCHEMA ops_private IS 'Phase 3+ operational functions (SECURITY DEFINER bodies behind public invoker wrappers).';

-- ---------------------------------------------------------------- permissions
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('purchasing','rates.manage'), ('purchasing','rates.view'), ('purchasing','pricing_requests.view'), ('purchasing','pricing_requests.respond'),
  ('sales','rates.view'), ('sales','pricing_requests.view'), ('sales','pricing_requests.create'),
  ('operations','rates.view'), ('operations','pricing_requests.view'), ('operations','pricing_requests.create'),
  ('general_manager','rates.view'), ('general_manager','pricing_requests.view'), ('general_manager','supplier_costs.view'),
  ('finance','rates.view'), ('finance','supplier_costs.view'),
  ('viewer','rates.view'), ('viewer','pricing_requests.view')
ON CONFLICT DO NOTHING;
-- The system administrator holds every defined permission.
INSERT INTO public.access_permissions(role_code, permission)
  SELECT DISTINCT 'system_administrator', permission FROM public.access_permissions ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- price helpers
CREATE FUNCTION public.stay_room_price(_dbl numeric, _tbl_discount numeric, _sgl_factor numeric, _overrides jsonb, _code text)
RETURNS numeric LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT round(CASE
    WHEN _overrides ? _code THEN (_overrides->>_code)::numeric
    WHEN _code = 'DBL' THEN _dbl
    WHEN _code = 'TBL' THEN 3 * (_dbl / 2 - _tbl_discount)
    WHEN _code = 'SGL' THEN _dbl / 2 * _sgl_factor
    ELSE NULL END, 2)
$$;
REVOKE ALL ON FUNCTION public.stay_room_price(numeric,numeric,numeric,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.stay_room_price(numeric,numeric,numeric,jsonb,text) TO authenticated, service_role;

-- ---------------------------------------------------------------- stay rates
CREATE TABLE public.stay_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('cost','sell')),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  supplier_party_id uuid REFERENCES public.parties(id),
  customer_party_id uuid REFERENCES public.parties(id),
  category_id uuid REFERENCES public.party_categories(id),
  currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  meal_plan text NOT NULL DEFAULT '' CHECK (meal_plan IN ('','RO','BB','HB','FB','AI')),
  dbl_rate numeric(12,2) NOT NULL CHECK (dbl_rate > 0),
  tbl_person_discount numeric(12,2) NOT NULL DEFAULT 0 CHECK (tbl_person_discount >= 0),
  sgl_factor numeric(5,3) NOT NULL DEFAULT 1.5 CHECK (sgl_factor BETWEEN 0.5 AND 3),
  child_factor numeric(5,3) NOT NULL DEFAULT 0.25 CHECK (child_factor BETWEEN 0 AND 1),
  overrides jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(overrides) = 'object'),
  source text NOT NULL DEFAULT 'contract' CHECK (source IN ('contract','pricing_request')),
  source_request_id uuid,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT stay_rates_period CHECK (valid_to >= valid_from),
  CONSTRAINT stay_rates_tbl_positive CHECK (tbl_person_discount < dbl_rate / 2),
  CONSTRAINT stay_rates_cost_shape CHECK (kind <> 'cost' OR (supplier_party_id IS NOT NULL AND customer_party_id IS NULL AND category_id IS NULL)),
  CONSTRAINT stay_rates_sell_shape CHECK (kind <> 'sell' OR (supplier_party_id IS NULL AND NOT (customer_party_id IS NOT NULL AND category_id IS NOT NULL))),
  CONSTRAINT stay_rates_no_overlap EXCLUDE USING gist (
    kind WITH =, accommodation_id WITH =,
    (coalesce(supplier_party_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    (coalesce(customer_party_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    (coalesce(category_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    meal_plan WITH =, currency WITH =,
    (daterange(valid_from, valid_to, '[]')) WITH &&
  ) WHERE (status = 'active')
);
CREATE INDEX stay_rates_lookup_idx ON public.stay_rates(accommodation_id, kind, status, valid_from, valid_to);
COMMENT ON TABLE public.stay_rates IS 'أسعار الإقامة: تكلفة (من المورد) أو بيع (عام/فئة/عميل). سعر الدبل لليلة أساس، وباقي الغرف محسوبة بالقواعد أو بسعر صريح.';
COMMENT ON COLUMN public.stay_rates.valid_to IS 'آخر ليلة يغطيها السعر (شاملة).';

-- ---------------------------------------------------------------- transfer rates
CREATE TABLE public.transfer_rates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('cost','sell')),
  supplier_party_id uuid REFERENCES public.parties(id),
  customer_party_id uuid REFERENCES public.parties(id),
  route_from text NOT NULL CHECK (length(btrim(route_from)) BETWEEN 1 AND 120),
  route_to text NOT NULL CHECK (length(btrim(route_to)) BETWEEN 1 AND 120),
  route_key text GENERATED ALWAYS AS (public.md_name_key(route_from) || ' > ' || public.md_name_key(route_to)) STORED,
  vehicle_type_id uuid REFERENCES public.vehicle_types(id),
  currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  price_per_seat numeric(12,2) NOT NULL CHECK (price_per_seat > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('draft','active','archived')),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT transfer_rates_period CHECK (valid_to >= valid_from),
  CONSTRAINT transfer_rates_cost_shape CHECK (kind <> 'cost' OR (supplier_party_id IS NOT NULL AND customer_party_id IS NULL)),
  CONSTRAINT transfer_rates_sell_shape CHECK (kind <> 'sell' OR supplier_party_id IS NULL),
  CONSTRAINT transfer_rates_no_overlap EXCLUDE USING gist (
    kind WITH =,
    (coalesce(supplier_party_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    (coalesce(customer_party_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    route_key WITH =,
    (coalesce(vehicle_type_id, '00000000-0000-0000-0000-000000000000'::uuid)) WITH =,
    currency WITH =,
    (daterange(valid_from, valid_to, '[]')) WITH &&
  ) WHERE (status = 'active')
);
COMMENT ON TABLE public.transfer_rates IS 'أسعار الكرسي: تكلفة من شركة النقل أو بيع (عام أو لعميل).';

-- ---------------------------------------------------------------- pricing requests
CREATE SEQUENCE ops_private.pricing_request_seq;
CREATE TABLE public.pricing_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  customer_party_id uuid REFERENCES public.parties(id),
  accommodation_id uuid REFERENCES public.accommodations(id),
  hotel_name text NOT NULL DEFAULT '' CHECK (length(hotel_name) <= 200),
  destination_id uuid REFERENCES public.destinations(id),
  check_in date NOT NULL,
  check_out date NOT NULL,
  meal_plan text NOT NULL DEFAULT '' CHECK (meal_plan IN ('','RO','BB','HB','FB','AI')),
  currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  rooms jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(rooms) = 'object'),
  adults int NOT NULL DEFAULT 0 CHECK (adults BETWEEN 0 AND 2000),
  children int NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 2000),
  needed_by timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new','in_progress','priced','accepted','declined','cancelled')),
  assigned_to uuid REFERENCES public.profiles(id),
  responded_at timestamptz,
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT pricing_requests_dates CHECK (check_out > check_in AND check_out - check_in <= 60),
  CONSTRAINT pricing_requests_hotel CHECK (accommodation_id IS NOT NULL OR btrim(hotel_name) <> '')
);
CREATE INDEX pricing_requests_status_idx ON public.pricing_requests(status, needed_by);
ALTER TABLE public.stay_rates ADD CONSTRAINT stay_rates_source_request_fk FOREIGN KEY (source_request_id) REFERENCES public.pricing_requests(id);

CREATE TABLE public.pricing_request_options (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.pricing_requests(id),
  sell_rate_id uuid NOT NULL REFERENCES public.stay_rates(id),
  cost_rate_id uuid NOT NULL REFERENCES public.stay_rates(id),
  offer_valid_until date NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  is_selected boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  UNIQUE (request_id, sell_rate_id)
);
CREATE INDEX pricing_request_options_request_idx ON public.pricing_request_options(request_id);

-- ---------------------------------------------------------------- rules triggers
CREATE FUNCTION ops_private.stay_rate_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text;
BEGIN
  IF TG_OP = 'INSERT' AND NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = NEW.accommodation_id AND a.status = 'active') THEN
    RAISE EXCEPTION 'الفندق غير موجود أو غير نشط' USING ERRCODE = '23514';
  END IF;
  IF NEW.kind = 'cost' AND (TG_OP = 'INSERT' OR NEW.supplier_party_id IS DISTINCT FROM OLD.supplier_party_id)
     AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.supplier_party_id AND p.is_supplier AND p.status = 'active'
                     AND p.supplier_types && ARRAY['hotel','agency']) THEN
    RAISE EXCEPTION 'مورد السعر يجب أن يكون موردًا نشطًا من نوع فندق أو وكالة' USING ERRCODE = '23514';
  END IF;
  IF NEW.customer_party_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.customer_party_id IS DISTINCT FROM OLD.customer_party_id)
     AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.customer_party_id AND p.is_customer) THEN
    RAISE EXCEPTION 'السعر الخاص يجب أن يكون لجهة عميل' USING ERRCODE = '23514';
  END IF;
  FOR k IN SELECT jsonb_object_keys(NEW.overrides) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.room_types r WHERE r.code = k) THEN
      RAISE EXCEPTION 'نوع غرفة غير معروف في الأسعار الخاصة: %', k USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(NEW.overrides->k) <> 'number' OR (NEW.overrides->>k)::numeric <= 0 THEN
      RAISE EXCEPTION 'سعر الغرفة % يجب أن يكون رقمًا أكبر من صفر', k USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.stay_rate_rules() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION ops_private.transfer_rate_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.kind = 'cost' AND (TG_OP = 'INSERT' OR NEW.supplier_party_id IS DISTINCT FROM OLD.supplier_party_id)
     AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.supplier_party_id AND p.is_supplier AND p.status = 'active'
                     AND p.supplier_types && ARRAY['transport','agency']) THEN
    RAISE EXCEPTION 'مورد سعر النقل يجب أن يكون شركة نقل أو وكالة نشطة' USING ERRCODE = '23514';
  END IF;
  IF NEW.customer_party_id IS NOT NULL AND (TG_OP = 'INSERT' OR NEW.customer_party_id IS DISTINCT FROM OLD.customer_party_id)
     AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.customer_party_id AND p.is_customer) THEN
    RAISE EXCEPTION 'السعر الخاص يجب أن يكون لجهة عميل' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.transfer_rate_rules() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION ops_private.pricing_request_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.ref := 'PR-' || lpad(nextval('ops_private.pricing_request_seq')::text, 5, '0');
  NEW.status := 'new';
  NEW.assigned_to := NULL; NEW.responded_at := NULL; NEW.decided_at := NULL; NEW.decision_note := '';
  IF NEW.customer_party_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.customer_party_id AND p.is_customer) THEN
    RAISE EXCEPTION 'العميل غير صالح' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.pricing_request_rules() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- triggers, grants, RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stay_rates','transfer_rates','pricing_requests','pricing_request_options'] LOOP
    EXECUTE format('CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.stamp()', t);
    EXECUTE format('CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;
CREATE TRIGGER ops_stay_rate_rules BEFORE INSERT OR UPDATE ON public.stay_rates FOR EACH ROW EXECUTE FUNCTION ops_private.stay_rate_rules();
CREATE TRIGGER ops_transfer_rate_rules BEFORE INSERT OR UPDATE ON public.transfer_rates FOR EACH ROW EXECUTE FUNCTION ops_private.transfer_rate_rules();
CREATE TRIGGER ops_pricing_request_rules BEFORE INSERT ON public.pricing_requests FOR EACH ROW EXECUTE FUNCTION ops_private.pricing_request_rules();

-- Rates: direct writes by rates.manage (cost rows also need supplier_costs.view).
GRANT SELECT, INSERT, UPDATE ON public.stay_rates, public.transfer_rates TO authenticated;
CREATE POLICY ops_read ON public.stay_rates FOR SELECT TO authenticated USING (
  (kind = 'sell' AND public.access_can('rates.view')) OR (kind = 'cost' AND public.access_can('supplier_costs.view')));
CREATE POLICY ops_insert ON public.stay_rates FOR INSERT TO authenticated WITH CHECK (
  public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')));
CREATE POLICY ops_update ON public.stay_rates FOR UPDATE TO authenticated
  USING (public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')))
  WITH CHECK (public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')));
CREATE POLICY ops_read ON public.transfer_rates FOR SELECT TO authenticated USING (
  (kind = 'sell' AND public.access_can('rates.view')) OR (kind = 'cost' AND public.access_can('supplier_costs.view')));
CREATE POLICY ops_insert ON public.transfer_rates FOR INSERT TO authenticated WITH CHECK (
  public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')));
CREATE POLICY ops_update ON public.transfer_rates FOR UPDATE TO authenticated
  USING (public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')))
  WITH CHECK (public.access_can('rates.manage') AND (kind = 'sell' OR public.access_can('supplier_costs.view')));

-- Requests: created directly; every later transition goes through functions below.
GRANT SELECT, INSERT ON public.pricing_requests TO authenticated;
GRANT SELECT ON public.pricing_request_options TO authenticated;
CREATE POLICY ops_read ON public.pricing_requests FOR SELECT TO authenticated USING (public.access_can('pricing_requests.view'));
CREATE POLICY ops_insert ON public.pricing_requests FOR INSERT TO authenticated WITH CHECK (public.access_can('pricing_requests.create'));
CREATE POLICY ops_read ON public.pricing_request_options FOR SELECT TO authenticated USING (public.access_can('pricing_requests.view'));

-- ---------------------------------------------------------------- quoting
-- Finds the applicable rates for a stay and returns per-room prices. Cost figures are
-- included only for users allowed to see supplier costs.
CREATE FUNCTION ops_private.quote_stay(_accommodation uuid, _supplier uuid, _customer uuid, _check_in date, _check_out date,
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
      issues := issues || 'الإقامة تمتد عبر أكثر من فترة أسعار؛ قسّمها إلى بندين حسب الفترات.';
    ELSE
      issues := issues || 'لا يوجد سعر بيع لهذا الفندق في هذه الفترة؛ أرسل طلب تسعير لفريق التعاقدات.';
    END IF;
  END IF;
  IF _supplier IS NOT NULL AND c.id IS NULL THEN
    issues := issues || 'لا يوجد سعر تكلفة من هذا المورد في هذه الفترة.';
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
REVOKE ALL ON FUNCTION ops_private.quote_stay(uuid,uuid,uuid,date,date,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.quote_stay(uuid,uuid,uuid,date,date,text,text) TO authenticated, service_role;
CREATE FUNCTION public.quote_stay(_accommodation uuid, _supplier uuid, _customer uuid, _check_in date, _check_out date,
                                  _meal_plan text DEFAULT '', _currency text DEFAULT 'EGP')
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.quote_stay(_accommodation, _supplier, _customer, _check_in, _check_out, _meal_plan, _currency)
$$;
REVOKE ALL ON FUNCTION public.quote_stay(uuid,uuid,uuid,date,date,text,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quote_stay(uuid,uuid,uuid,date,date,text,text) TO authenticated, service_role;

CREATE FUNCTION ops_private.quote_transfer(_supplier uuid, _customer uuid, _from text, _to text, _vehicle uuid, _date date, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE s public.transfer_rates; c public.transfer_rates; k text := public.md_name_key(_from) || ' > ' || public.md_name_key(_to);
BEGIN
  IF NOT (public.access_can('rates.view') OR public.access_can('reservations.create') OR public.access_can('reservations.edit')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الأسعار' USING ERRCODE = '42501';
  END IF;
  SELECT r.* INTO s FROM public.transfer_rates r
   WHERE r.kind = 'sell' AND r.status = 'active' AND r.route_key = k AND r.currency = _currency
     AND _date BETWEEN r.valid_from AND r.valid_to
     AND (r.vehicle_type_id IS NULL OR r.vehicle_type_id = _vehicle)
     AND (r.customer_party_id IS NULL OR r.customer_party_id = _customer)
   ORDER BY (r.customer_party_id IS NULL), (r.vehicle_type_id IS NULL) LIMIT 1;
  IF _supplier IS NOT NULL THEN
    SELECT r.* INTO c FROM public.transfer_rates r
     WHERE r.kind = 'cost' AND r.status = 'active' AND r.supplier_party_id = _supplier AND r.route_key = k AND r.currency = _currency
       AND _date BETWEEN r.valid_from AND r.valid_to AND (r.vehicle_type_id IS NULL OR r.vehicle_type_id = _vehicle)
     ORDER BY (r.vehicle_type_id IS NULL) LIMIT 1;
  END IF;
  RETURN jsonb_build_object(
    'sell', CASE WHEN s.id IS NULL THEN NULL ELSE jsonb_build_object('rate_id', s.id, 'per_seat', s.price_per_seat) END,
    'cost_found', c.id IS NOT NULL,
    'cost', CASE WHEN c.id IS NULL OR NOT public.access_can('supplier_costs.view') THEN NULL
                 ELSE jsonb_build_object('rate_id', c.id, 'per_seat', c.price_per_seat) END);
END $$;
REVOKE ALL ON FUNCTION ops_private.quote_transfer(uuid,uuid,text,text,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.quote_transfer(uuid,uuid,text,text,uuid,date,text) TO authenticated, service_role;
CREATE FUNCTION public.quote_transfer(_supplier uuid, _customer uuid, _from text, _to text, _vehicle uuid, _date date, _currency text DEFAULT 'EGP')
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.quote_transfer(_supplier, _customer, _from, _to, _vehicle, _date, _currency)
$$;
REVOKE ALL ON FUNCTION public.quote_transfer(uuid,uuid,text,text,uuid,date,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.quote_transfer(uuid,uuid,text,text,uuid,date,text) TO authenticated, service_role;

-- ---------------------------------------------------------------- pricing request workflow
-- Contracting adds an option = a cost rate + a recommended sell rate (customer-specific when
-- the request has a customer, so other customers keep their own prices). Saved rates stay
-- active for their period and are reused by later bookings.
CREATE FUNCTION ops_private.pricing_request_add_option(
  _request uuid, _accommodation uuid, _supplier uuid, _currency text, _meal_plan text,
  _valid_from date, _valid_to date, _offer_valid_until date,
  _cost_dbl numeric, _cost_tbl_discount numeric, _cost_sgl_factor numeric, _cost_child_factor numeric, _cost_overrides jsonb,
  _sell_dbl numeric, _sell_tbl_discount numeric, _sell_sgl_factor numeric, _sell_child_factor numeric, _sell_overrides jsonb,
  _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.pricing_requests; cost_id uuid; sell_id uuid; opt uuid;
BEGIN
  IF NOT (public.access_can('pricing_requests.respond') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'الرد على طلبات التسعير متاح لفريق التعاقدات فقط' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.pricing_requests WHERE id = _request FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'طلب التسعير غير موجود' USING ERRCODE = '23503'; END IF;
  IF r.status NOT IN ('new','in_progress','priced') THEN RAISE EXCEPTION 'لا يمكن إضافة عرض لطلب حالته %', r.status USING ERRCODE = '23514'; END IF;
  IF _valid_from > r.check_in OR _valid_to < r.check_out - 1 THEN
    RAISE EXCEPTION 'فترة السعر يجب أن تغطي ليالي الطلب كاملة' USING ERRCODE = '23514';
  END IF;
  IF _offer_valid_until < current_date THEN RAISE EXCEPTION 'تاريخ صلاحية العرض في الماضي' USING ERRCODE = '23514'; END IF;
  IF _sell_dbl < _cost_dbl THEN RAISE EXCEPTION 'سعر البيع المقترح أقل من التكلفة' USING ERRCODE = '23514'; END IF;

  INSERT INTO public.stay_rates(kind, accommodation_id, supplier_party_id, currency, valid_from, valid_to, meal_plan, dbl_rate,
                                tbl_person_discount, sgl_factor, child_factor, overrides, source, source_request_id, notes)
  VALUES ('cost', _accommodation, _supplier, _currency, _valid_from, _valid_to, coalesce(_meal_plan,''), _cost_dbl,
          coalesce(_cost_tbl_discount,0), coalesce(_cost_sgl_factor,1.5), coalesce(_cost_child_factor,0.25), coalesce(_cost_overrides,'{}'),
          'pricing_request', r.id, 'طلب تسعير ' || r.ref)
  RETURNING id INTO cost_id;
  INSERT INTO public.stay_rates(kind, accommodation_id, customer_party_id, currency, valid_from, valid_to, meal_plan, dbl_rate,
                                tbl_person_discount, sgl_factor, child_factor, overrides, source, source_request_id, notes)
  VALUES ('sell', _accommodation, r.customer_party_id, _currency, _valid_from, _valid_to, coalesce(_meal_plan,''), _sell_dbl,
          coalesce(_sell_tbl_discount,0), coalesce(_sell_sgl_factor,1.5), coalesce(_sell_child_factor,0.25), coalesce(_sell_overrides,'{}'),
          'pricing_request', r.id, 'طلب تسعير ' || r.ref)
  RETURNING id INTO sell_id;
  INSERT INTO public.pricing_request_options(request_id, sell_rate_id, cost_rate_id, offer_valid_until, notes)
  VALUES (r.id, sell_id, cost_id, _offer_valid_until, coalesce(_notes,''))
  RETURNING id INTO opt;
  UPDATE public.pricing_requests SET status = 'priced', responded_at = now(), assigned_to = coalesce(assigned_to, auth.uid()) WHERE id = r.id;
  RETURN opt;
END $$;
REVOKE ALL ON FUNCTION ops_private.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) TO authenticated, service_role;
CREATE FUNCTION public.pricing_request_add_option(
  _request uuid, _accommodation uuid, _supplier uuid, _currency text, _meal_plan text,
  _valid_from date, _valid_to date, _offer_valid_until date,
  _cost_dbl numeric, _cost_tbl_discount numeric, _cost_sgl_factor numeric, _cost_child_factor numeric, _cost_overrides jsonb,
  _sell_dbl numeric, _sell_tbl_discount numeric, _sell_sgl_factor numeric, _sell_child_factor numeric, _sell_overrides jsonb,
  _notes text DEFAULT '')
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.pricing_request_add_option(_request, _accommodation, _supplier, _currency, _meal_plan, _valid_from, _valid_to, _offer_valid_until,
    _cost_dbl, _cost_tbl_discount, _cost_sgl_factor, _cost_child_factor, _cost_overrides,
    _sell_dbl, _sell_tbl_discount, _sell_sgl_factor, _sell_child_factor, _sell_overrides, _notes)
$$;
REVOKE ALL ON FUNCTION public.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_request_add_option(uuid,uuid,uuid,text,text,date,date,date,numeric,numeric,numeric,numeric,jsonb,numeric,numeric,numeric,numeric,jsonb,text) TO authenticated, service_role;

-- Transitions: start (contracting), accept / decline (requester side), cancel (requester side).
CREATE FUNCTION ops_private.pricing_request_transition(_request uuid, _action text, _note text, _option uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.pricing_requests;
BEGIN
  SELECT * INTO r FROM public.pricing_requests WHERE id = _request FOR UPDATE;
  IF r.id IS NULL OR NOT public.access_can('pricing_requests.view') THEN RAISE EXCEPTION 'طلب التسعير غير موجود' USING ERRCODE = '23503'; END IF;
  IF _action = 'start' THEN
    IF NOT public.access_can('pricing_requests.respond') THEN RAISE EXCEPTION 'متاح لفريق التعاقدات فقط' USING ERRCODE = '42501'; END IF;
    IF r.status <> 'new' THEN RAISE EXCEPTION 'الطلب ليس جديدًا' USING ERRCODE = '23514'; END IF;
    UPDATE public.pricing_requests SET status = 'in_progress', assigned_to = auth.uid() WHERE id = r.id;
  ELSIF _action IN ('accept','decline','cancel') THEN
    IF NOT public.access_can('pricing_requests.create') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
    IF _action = 'cancel' THEN
      IF r.status NOT IN ('new','in_progress','priced') THEN RAISE EXCEPTION 'لا يمكن إلغاء الطلب في حالته الحالية' USING ERRCODE = '23514'; END IF;
      IF btrim(coalesce(_note,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
      UPDATE public.pricing_requests SET status = 'cancelled', decided_at = now(), decision_note = _note WHERE id = r.id;
    ELSE
      IF r.status <> 'priced' THEN RAISE EXCEPTION 'الطلب لم يُسعّر بعد' USING ERRCODE = '23514'; END IF;
      IF _action = 'accept' THEN
        IF NOT EXISTS (SELECT 1 FROM public.pricing_request_options o WHERE o.id = _option AND o.request_id = r.id) THEN
          RAISE EXCEPTION 'اختر أحد العروض' USING ERRCODE = '23514';
        END IF;
        IF EXISTS (SELECT 1 FROM public.pricing_request_options o WHERE o.id = _option AND o.offer_valid_until < current_date) THEN
          RAISE EXCEPTION 'انتهت صلاحية هذا العرض؛ اطلب تحديث السعر' USING ERRCODE = '23514';
        END IF;
        UPDATE public.pricing_request_options SET is_selected = (id = _option) WHERE request_id = r.id;
        UPDATE public.pricing_requests SET status = 'accepted', decided_at = now(), decision_note = coalesce(_note,'') WHERE id = r.id;
      ELSE
        UPDATE public.pricing_requests SET status = 'declined', decided_at = now(), decision_note = coalesce(_note,'') WHERE id = r.id;
      END IF;
    END IF;
  ELSE
    RAISE EXCEPTION 'إجراء غير معروف' USING ERRCODE = '22023';
  END IF;
END $$;
REVOKE ALL ON FUNCTION ops_private.pricing_request_transition(uuid,text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.pricing_request_transition(uuid,text,text,uuid) TO authenticated, service_role;
CREATE FUNCTION public.pricing_request_transition(_request uuid, _action text, _note text DEFAULT '', _option uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.pricing_request_transition(_request, _action, _note, _option)
$$;
REVOKE ALL ON FUNCTION public.pricing_request_transition(uuid,text,text,uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.pricing_request_transition(uuid,text,text,uuid) TO authenticated, service_role;
