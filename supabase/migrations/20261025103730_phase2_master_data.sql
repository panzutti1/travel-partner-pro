-- Phase 2: master data (المرحلة الثانية: البيانات الأساسية)
--
-- New tables only. Legacy tables (clients, hotels, hotel_rates, bank_accounts, ...) stay
-- untouched and quarantined; nothing is dropped or renamed.
--
-- Model
--   party_categories   فئات الجهات + نطاق الترقيم (prefix + next_number)
--   parties            ملف موحد للجهة: عميل و/أو مورد (فندق / نقل / وكالة / أخرى)
--   party_contacts     جهات اتصال حسب القسم (حجوزات، حسابات، ...)
--   accommodations     دليل الفنادق، مربوط اختياريًا بحساب المورد الخاص بالفندق
--   accommodation_room_types  أنواع الغرف المتاحة في كل فندق
--   destinations, room_types, vehicle_types, currencies, payment_methods  بيانات مرجعية
--   cash_accounts      الخزن والحسابات البنكية والمحافظ وماكينات الفيزا
--
-- Security
--   * RLS on every table; access only through public.access_can().
--   * No DELETE privilege for API roles: records are deactivated/archived, never deleted.
--   * created_by/updated_by/timestamps are set by triggers, never trusted from the client.
--   * Every insert/update is written to audit_log with before/after values.

-- ---------------------------------------------------------------- helpers
CREATE SCHEMA IF NOT EXISTS md_private;
REVOKE ALL ON SCHEMA md_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA md_private TO authenticated, service_role;

-- Name key used for duplicate detection and search: trims, collapses spaces, lower-cases
-- and unifies common Arabic letter variants (أ إ آ → ا، ة → ه، ى → ي).
CREATE FUNCTION public.md_name_key(_value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT lower(translate(regexp_replace(btrim(coalesce(_value,'')), '\s+', ' ', 'g'), 'أإآةى', 'اااهي'))
$$;
REVOKE ALL ON FUNCTION public.md_name_key(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.md_name_key(text) TO authenticated, service_role;

-- Escapes LIKE wildcards in user input.
CREATE FUNCTION public.md_like_escape(_value text) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path = '' AS $$
  SELECT replace(replace(replace(coalesce(_value,''), '\', '\\'), '%', '\%'), '_', '\_')
$$;
REVOKE ALL ON FUNCTION public.md_like_escape(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.md_like_escape(text) TO authenticated, service_role;

-- Stamps actor/timestamps; protects created_* and immutable codes.
CREATE FUNCTION md_private.stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.created_at := now();
    NEW.created_by := auth.uid();
  ELSE
    NEW.created_at := OLD.created_at;
    NEW.created_by := OLD.created_by;
  END IF;
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.stamp() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION md_private.audit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  new_row jsonb := to_jsonb(NEW);
  old_row jsonb := CASE WHEN TG_OP = 'UPDATE' THEN to_jsonb(OLD) ELSE NULL END;
  changed jsonb := '{}'::jsonb;
  k text;
  rid uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    FOR k IN SELECT jsonb_object_keys(new_row) LOOP
      IF k NOT IN ('updated_at','updated_by') AND new_row->k IS DISTINCT FROM old_row->k THEN
        changed := changed || jsonb_build_object(k, jsonb_build_object('before', old_row->k, 'after', new_row->k));
      END IF;
    END LOOP;
    IF changed = '{}'::jsonb THEN RETURN NEW; END IF;
  ELSE
    changed := new_row - 'created_at' - 'updated_at' - 'created_by' - 'updated_by';
  END IF;
  IF (new_row->>'id') ~ '^[0-9a-f-]{36}$' THEN rid := (new_row->>'id')::uuid; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'md_' || lower(TG_OP), TG_TABLE_NAME, rid,
          jsonb_build_object('key', coalesce(new_row->>'code', new_row->>'id'), 'changes', changed));
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.audit() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- permissions
INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('system_administrator','hotels.manage'),
  ('system_administrator','cash_accounts.view'),
  ('system_administrator','cash_accounts.manage'),
  ('system_administrator','customers.view'),('system_administrator','customers.create'),('system_administrator','customers.edit'),
  ('system_administrator','suppliers.view'),('system_administrator','suppliers.create'),('system_administrator','suppliers.edit'),
  ('general_manager','customers.view'),('general_manager','suppliers.view'),('general_manager','cash_accounts.view'),('general_manager','settings.view'),
  ('operations','customers.view'),('operations','suppliers.view'),
  ('finance','customers.view'),('finance','suppliers.view'),('finance','cash_accounts.view'),('finance','cash_accounts.manage'),
  ('purchasing','hotels.manage'),
  ('viewer','customers.view'),('viewer','suppliers.view')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- reference data
CREATE TABLE public.currencies (
  code char(3) PRIMARY KEY CHECK (code ~ '^[A-Z]{3}$'),
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 60),
  symbol text NOT NULL DEFAULT '' CHECK (length(symbol) <= 8),
  decimals smallint NOT NULL DEFAULT 2 CHECK (decimals BETWEEN 0 AND 4),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);

CREATE TABLE public.destinations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX destinations_name_key_uq ON public.destinations(name_key);

CREATE TABLE public.room_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{1,12}$'),
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 60),
  base_occupancy smallint NOT NULL CHECK (base_occupancy BETWEEN 1 AND 20),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);

CREATE TABLE public.vehicle_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 60),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name_ar)) STORED,
  seats smallint NOT NULL CHECK (seats BETWEEN 1 AND 100),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX vehicle_types_name_key_uq ON public.vehicle_types(name_key);

CREATE TABLE public.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[a-z0-9_]{2,30}$'),
  name_ar text NOT NULL CHECK (length(btrim(name_ar)) BETWEEN 1 AND 60),
  kind text NOT NULL CHECK (kind IN ('cash','bank_transfer','bank_deposit','wallet','instant_transfer','card','hotel_direct','other')),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
COMMENT ON COLUMN public.payment_methods.kind IS 'hotel_direct = تحصيل مباشر لدى الفندق: لا يدخل خزينة الشركة (Phase 4 rule).';

CREATE TABLE public.party_categories (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  code_prefix text NOT NULL UNIQUE CHECK (code_prefix ~ '^[A-Z]{1,6}$'),
  next_number int NOT NULL DEFAULT 1 CHECK (next_number >= 1),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX party_categories_name_key_uq ON public.party_categories(name_key);

-- ---------------------------------------------------------------- parties
CREATE TABLE public.parties (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  legal_name text NOT NULL DEFAULT '' CHECK (length(legal_name) <= 200),
  category_id uuid NOT NULL REFERENCES public.party_categories(id),
  is_customer boolean NOT NULL DEFAULT false,
  is_supplier boolean NOT NULL DEFAULT false,
  supplier_types text[] NOT NULL DEFAULT '{}',
  tax_id text NOT NULL DEFAULT '' CHECK (length(tax_id) <= 40),
  commercial_registration text NOT NULL DEFAULT '' CHECK (length(commercial_registration) <= 40),
  default_currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  payment_terms_days int NOT NULL DEFAULT 0 CHECK (payment_terms_days BETWEEN 0 AND 365),
  credit_limit numeric(14,2) CHECK (credit_limit IS NULL OR credit_limit >= 0),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT parties_has_role CHECK (is_customer OR is_supplier),
  CONSTRAINT parties_supplier_types_valid CHECK (supplier_types <@ ARRAY['hotel','transport','agency','other']::text[]),
  CONSTRAINT parties_supplier_types_need_supplier CHECK (is_supplier OR cardinality(supplier_types) = 0),
  CONSTRAINT parties_supplier_has_type CHECK (NOT is_supplier OR cardinality(supplier_types) > 0)
);
CREATE UNIQUE INDEX parties_name_key_uq ON public.parties(name_key);
CREATE INDEX parties_category_idx ON public.parties(category_id);
CREATE INDEX parties_status_idx ON public.parties(status);
COMMENT ON TABLE public.parties IS 'ملف موحد للجهة. حسابا العميل والمورد منفصلان في المراحل المالية حتى لو كانت الجهة واحدة.';

CREATE TABLE public.party_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  department text NOT NULL DEFAULT 'reservations' CHECK (department IN ('reservations','accounts','management','operations','other')),
  name text NOT NULL DEFAULT '' CHECK (length(name) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  email text NOT NULL DEFAULT '' CHECK (email = '' OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  is_primary boolean NOT NULL DEFAULT false,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT party_contacts_has_value CHECK (btrim(name) <> '' OR btrim(phone) <> '' OR btrim(email) <> '')
);
CREATE INDEX party_contacts_party_idx ON public.party_contacts(party_id);

-- ---------------------------------------------------------------- hotels
CREATE TABLE public.accommodations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  destination_id uuid REFERENCES public.destinations(id),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 500),
  stars smallint CHECK (stars IS NULL OR stars BETWEEN 1 AND 7),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  email text NOT NULL DEFAULT '' CHECK (email = '' OR email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  contract_mode text NOT NULL DEFAULT 'on_request' CHECK (contract_mode IN ('contracted','on_request')),
  supplier_party_id uuid REFERENCES public.parties(id),
  default_currency char(3) NOT NULL DEFAULT 'EGP' REFERENCES public.currencies(code),
  rules text NOT NULL DEFAULT '' CHECK (length(rules) <= 2000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','inactive','archived')),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX accommodations_name_key_uq ON public.accommodations(name_key);
CREATE INDEX accommodations_destination_idx ON public.accommodations(destination_id);
CREATE INDEX accommodations_supplier_idx ON public.accommodations(supplier_party_id);
COMMENT ON COLUMN public.accommodations.contract_mode IS 'contracted = متعاقد بأسعار معروفة، on_request = بالطلب عبر فريق التعاقدات';
COMMENT ON COLUMN public.accommodations.supplier_party_id IS 'حساب الفندق نفسه كمورد (اختياري). الشراء عبر وكالة يُحدد في بند الحجز.';
CREATE SEQUENCE md_private.accommodation_code_seq;

CREATE TABLE public.accommodation_room_types (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  max_adults smallint CHECK (max_adults IS NULL OR max_adults BETWEEN 1 AND 20),
  max_children smallint CHECK (max_children IS NULL OR max_children BETWEEN 0 AND 20),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  UNIQUE (accommodation_id, room_type_id)
);

-- ---------------------------------------------------------------- cash accounts
CREATE TABLE public.cash_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[A-Za-z0-9_-]{1,20}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  kind text NOT NULL CHECK (kind IN ('cashbox','bank','wallet','card_terminal')),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  bank_name text NOT NULL DEFAULT '' CHECK (length(bank_name) <= 120),
  account_number text NOT NULL DEFAULT '' CHECK (length(account_number) <= 40),
  iban text NOT NULL DEFAULT '' CHECK (length(iban) <= 40),
  holder_name text NOT NULL DEFAULT '' CHECK (length(holder_name) <= 120),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX cash_accounts_name_key_uq ON public.cash_accounts(name_key);
COMMENT ON TABLE public.cash_accounts IS 'الخزن والحسابات. الأرصدة الافتتاحية والحركات تُضاف في المرحلة الرابعة.';

-- ---------------------------------------------------------------- business-rule triggers
-- Party code: <category prefix>-<number>, generated under a row lock; immutable afterwards.
CREATE FUNCTION md_private.party_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE prefix text; n int;
BEGIN
  IF TG_OP = 'INSERT' THEN
    UPDATE public.party_categories SET next_number = next_number + 1
      WHERE id = NEW.category_id AND is_active
      RETURNING code_prefix, next_number - 1 INTO prefix, n;
    IF prefix IS NULL THEN RAISE EXCEPTION 'الفئة غير موجودة أو موقوفة' USING ERRCODE = '23503'; END IF;
    NEW.code := prefix || '-' || lpad(n::text, 4, '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'لا يمكن تعديل كود الجهة' USING ERRCODE = '42501';
  END IF;
  IF NOT NEW.is_supplier THEN NEW.supplier_types := '{}'; END IF;
  SELECT coalesce(array_agg(DISTINCT t ORDER BY t), '{}') INTO NEW.supplier_types FROM unnest(NEW.supplier_types) t;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.party_code() FROM PUBLIC, anon, authenticated;

-- Hotel code H-0001; immutable. Linked supplier must be an active supplier party of type hotel/agency.
CREATE FUNCTION md_private.accommodation_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.code := 'H-' || lpad(nextval('md_private.accommodation_code_seq')::text, 4, '0');
  ELSIF NEW.code IS DISTINCT FROM OLD.code THEN
    RAISE EXCEPTION 'لا يمكن تعديل كود الفندق' USING ERRCODE = '42501';
  END IF;
  IF NEW.supplier_party_id IS NOT NULL
     AND (TG_OP = 'INSERT' OR NEW.supplier_party_id IS DISTINCT FROM OLD.supplier_party_id)
     AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = NEW.supplier_party_id AND p.is_supplier
                     AND p.status = 'active' AND p.supplier_types && ARRAY['hotel','agency']) THEN
    RAISE EXCEPTION 'حساب المورد يجب أن يكون موردًا نشطًا من نوع فندق أو وكالة' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.accommodation_rules() FROM PUBLIC, anon, authenticated;

-- A party keeps its roles while hotels or (later) documents point at it.
CREATE FUNCTION md_private.party_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (NOT NEW.is_supplier OR NOT (NEW.supplier_types && ARRAY['hotel','agency']))
     AND EXISTS (SELECT 1 FROM public.accommodations a WHERE a.supplier_party_id = NEW.id) THEN
    RAISE EXCEPTION 'هذه الجهة مربوطة كمورد لفندق؛ لا يمكن إزالة صفة المورد' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION md_private.party_guard() FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- triggers, grants, RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['currencies','destinations','room_types','vehicle_types','payment_methods','party_categories',
                           'parties','party_contacts','accommodations','accommodation_room_types','cash_accounts'] LOOP
    EXECUTE format('CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.stamp()', t);
    EXECUTE format('CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
  -- parties.code / accommodations.code are always generated by triggers and cannot change.
END $$;
CREATE TRIGGER md_party_code BEFORE INSERT OR UPDATE ON public.parties FOR EACH ROW EXECUTE FUNCTION md_private.party_code();
CREATE TRIGGER md_party_guard BEFORE UPDATE ON public.parties FOR EACH ROW EXECUTE FUNCTION md_private.party_guard();
CREATE TRIGGER md_accommodation_rules BEFORE INSERT OR UPDATE ON public.accommodations FOR EACH ROW EXECUTE FUNCTION md_private.accommodation_rules();

-- Reference data: every workspace user reads; settings.edit writes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['currencies','destinations','room_types','vehicle_types','payment_methods','party_categories'] LOOP
    EXECUTE format('CREATE POLICY md_read ON public.%I FOR SELECT TO authenticated USING (public.access_can(''workspace.view''))', t);
    EXECUTE format('CREATE POLICY md_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.access_can(''settings.edit''))', t);
    EXECUTE format('CREATE POLICY md_update ON public.%I FOR UPDATE TO authenticated USING (public.access_can(''settings.edit'')) WITH CHECK (public.access_can(''settings.edit''))', t);
  END LOOP;
END $$;

-- Parties: visibility and edits follow the side(s) the party plays.
CREATE POLICY md_read ON public.parties FOR SELECT TO authenticated USING (
  (is_customer AND public.access_can('customers.view')) OR (is_supplier AND public.access_can('suppliers.view')));
CREATE POLICY md_insert ON public.parties FOR INSERT TO authenticated WITH CHECK (
  (NOT is_customer OR public.access_can('customers.create')) AND (NOT is_supplier OR public.access_can('suppliers.create')));
CREATE POLICY md_update ON public.parties FOR UPDATE TO authenticated
  USING ((is_customer AND public.access_can('customers.edit')) OR (is_supplier AND public.access_can('suppliers.edit')))
  WITH CHECK ((NOT is_customer OR public.access_can('customers.edit')) AND (NOT is_supplier OR public.access_can('suppliers.edit')));

CREATE POLICY md_read ON public.party_contacts FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id));
CREATE POLICY md_insert ON public.party_contacts FOR INSERT TO authenticated WITH CHECK (
  EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id AND
    ((p.is_customer AND (public.access_can('customers.edit') OR public.access_can('customers.create'))) OR
     (p.is_supplier AND (public.access_can('suppliers.edit') OR public.access_can('suppliers.create'))))));
CREATE POLICY md_update ON public.party_contacts FOR UPDATE TO authenticated
  USING (EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id AND
    ((p.is_customer AND public.access_can('customers.edit')) OR (p.is_supplier AND public.access_can('suppliers.edit')))))
  WITH CHECK (EXISTS (SELECT 1 FROM public.parties p WHERE p.id = party_id AND
    ((p.is_customer AND public.access_can('customers.edit')) OR (p.is_supplier AND public.access_can('suppliers.edit')))));

-- Hotels: every workspace user reads the directory (no prices here); hotels.manage writes.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['accommodations','accommodation_room_types'] LOOP
    EXECUTE format('CREATE POLICY md_read ON public.%I FOR SELECT TO authenticated USING (public.access_can(''workspace.view''))', t);
    EXECUTE format('CREATE POLICY md_insert ON public.%I FOR INSERT TO authenticated WITH CHECK (public.access_can(''hotels.manage''))', t);
    EXECUTE format('CREATE POLICY md_update ON public.%I FOR UPDATE TO authenticated USING (public.access_can(''hotels.manage'')) WITH CHECK (public.access_can(''hotels.manage''))', t);
  END LOOP;
END $$;

-- Cash accounts carry bank details: finance-scoped.
CREATE POLICY md_read ON public.cash_accounts FOR SELECT TO authenticated USING (public.access_can('cash_accounts.view'));
CREATE POLICY md_insert ON public.cash_accounts FOR INSERT TO authenticated WITH CHECK (public.access_can('cash_accounts.manage'));
CREATE POLICY md_update ON public.cash_accounts FOR UPDATE TO authenticated
  USING (public.access_can('cash_accounts.manage')) WITH CHECK (public.access_can('cash_accounts.manage'));

-- ---------------------------------------------------------------- search (RLS applies: invoker)
CREATE FUNCTION public.search_parties(
  _q text DEFAULT '', _kind text DEFAULT 'all', _category uuid DEFAULT NULL,
  _status text DEFAULT 'active', _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS TABLE (id uuid, code text, name text, category_id uuid, category_name text, is_customer boolean,
               is_supplier boolean, supplier_types text[], status text, phone text, total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH q AS (
    SELECT public.md_like_escape(public.md_name_key(_q)) AS name_q,
           public.md_like_escape(btrim(coalesce(_q,''))) AS raw_q,
           nullif(regexp_replace(coalesce(_q,''), '\D', '', 'g'), '') AS digits
  )
  SELECT p.id, p.code, p.name, p.category_id, c.name, p.is_customer, p.is_supplier, p.supplier_types, p.status,
         (SELECT pc.phone FROM public.party_contacts pc WHERE pc.party_id = p.id AND pc.is_active AND pc.phone <> ''
            ORDER BY pc.is_primary DESC, pc.created_at LIMIT 1),
         count(*) OVER ()
  FROM public.parties p
  JOIN public.party_categories c ON c.id = p.category_id
  CROSS JOIN q
  WHERE (_kind = 'all'
         OR (_kind = 'customer' AND p.is_customer)
         OR (_kind = 'supplier' AND p.is_supplier)
         OR (_kind = 'both' AND p.is_customer AND p.is_supplier)
         OR (_kind IN ('hotel','transport','agency','other') AND _kind = ANY (p.supplier_types)))
    AND (_category IS NULL OR p.category_id = _category)
    AND (_status = 'all' OR p.status = _status)
    AND (q.raw_q = ''
         OR p.name_key LIKE '%' || q.name_q || '%'
         OR p.code ILIKE '%' || q.raw_q || '%'
         OR p.tax_id ILIKE '%' || q.raw_q || '%'
         OR (q.digits IS NOT NULL AND length(q.digits) >= 4 AND EXISTS (
               SELECT 1 FROM public.party_contacts pc
               WHERE pc.party_id = p.id AND regexp_replace(pc.phone, '\D', '', 'g') LIKE '%' || q.digits || '%')))
  ORDER BY p.name
  LIMIT least(greatest(coalesce(_limit, 25), 1), 100) OFFSET greatest(coalesce(_offset, 0), 0)
$$;
REVOKE ALL ON FUNCTION public.search_parties(text,text,uuid,text,int,int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_parties(text,text,uuid,text,int,int) TO authenticated, service_role;

-- ---------------------------------------------------------------- seed reference data
-- Editable from the settings screens. Seeded from the requirements documents and the
-- company's Excel log; no customers, suppliers, hotels or cash accounts are invented.
INSERT INTO public.currencies(code, name_ar, symbol, decimals, sort_order) VALUES
  ('EGP','جنيه مصري','ج.م',2,1), ('USD','دولار أمريكي','$',2,2);

INSERT INTO public.room_types(code, name_ar, base_occupancy, sort_order) VALUES
  ('DBL','دبل',2,1), ('TBL','تربل',3,2), ('SGL','سنجل',1,3), ('FAM','غرفة عائلية',4,4);

INSERT INTO public.payment_methods(code, name_ar, kind, sort_order) VALUES
  ('cash','نقدي بالخزينة','cash',1),
  ('bank_transfer','تحويل بنكي','bank_transfer',2),
  ('bank_deposit','إيداع بنكي','bank_deposit',3),
  ('vodafone_cash','فودافون كاش','wallet',4),
  ('instapay','إنستاباي','instant_transfer',5),
  ('visa','فيزا','card',6),
  ('hotel_cash','تحصيل نقدي في الفندق','hotel_direct',7);

INSERT INTO public.party_categories(name, code_prefix, description, sort_order) VALUES
  ('شركات السياحة','TA','شركات ووكالات سياحة تتعامل معنا',1),
  ('الأفراد','IND','عملاء أفراد مباشرة، مثل صفحات التواصل الاجتماعي',2),
  ('الجهات والمؤسسات','CRP','بنوك وشركات بترول وجهات حكومية وخاصة',3),
  ('الفنادق','HTL','حسابات الفنادق كموردين',4),
  ('شركات النقل','TRN','شركات النقل وحجز الكراسي',5);

COMMENT ON SCHEMA md_private IS 'Phase 2 master-data trigger functions and sequences. Not exposed through the Data API.';
