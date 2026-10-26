-- Hotels A: governorates/cities, weekend days per hotel, room-by-room rate calendar, room allotment.
--
-- Rate model (owner decision 2026-10-26, replaces the Phase 3 "DBL + derived rules" model):
--   * stay_rates is now a SEASON: hotel + scope (cost: supplier / sell: general, category or customer)
--     + meal plan + currency + period + child price.
--   * stay_rate_rooms: an explicit price per room type for that season, with an optional weekend price.
--     Weekend nights are the hotel's own weekend_days (ISO 1=Mon … 7=Sun; default Thu+Fri nights).
--   * stay_rate_dates: a specific price for a room type on a specific date (holidays, events).
--   Price of a night = date price → weekend price (if that night is a hotel weekend day) → weekday price.
--   A stay may now span several seasons: every night is priced on its own and frozen on the booking.
--   The Excel "TBL/SGL from DBL" rules survive only as a fill helper in the screen.
-- Allotment: rooms contracted per hotel, room type and night (+ stop sale). Bookings consume it.

-- ---------------------------------------------------------------- governorates & cities
CREATE TABLE public.governorates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
  name_key text GENERATED ALWAYS AS (public.md_name_key(name)) STORED,
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 100,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE UNIQUE INDEX governorates_name_key_uq ON public.governorates(name_key);
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.governorates FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.governorates FOR EACH ROW EXECUTE FUNCTION md_private.audit();
ALTER TABLE public.governorates ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.governorates FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.governorates TO authenticated;
GRANT ALL ON public.governorates TO service_role;
CREATE POLICY md_read ON public.governorates FOR SELECT TO authenticated USING (public.access_can('workspace.view'));
CREATE POLICY md_insert ON public.governorates FOR INSERT TO authenticated WITH CHECK (public.access_can('settings.edit'));
CREATE POLICY md_update ON public.governorates FOR UPDATE TO authenticated USING (public.access_can('settings.edit')) WITH CHECK (public.access_can('settings.edit'));
COMMENT ON TABLE public.governorates IS 'المحافظات. المدن/المناطق السياحية (destinations) تتبع محافظة.';

ALTER TABLE public.destinations ADD COLUMN governorate_id uuid REFERENCES public.governorates(id);
CREATE INDEX destinations_governorate_idx ON public.destinations(governorate_id);
COMMENT ON TABLE public.destinations IS 'المدن والمناطق السياحية، كل منها تابع لمحافظة.';

INSERT INTO public.governorates(name, sort_order) VALUES
 ('القاهرة',10),('الجيزة',20),('الإسكندرية',30),('البحر الأحمر',40),('جنوب سيناء',50),('مطروح',60),('الأقصر',70),('أسوان',80),
 ('السويس',90),('الإسماعيلية',100),('بورسعيد',110),('شمال سيناء',120),('الفيوم',130),('دمياط',140),('الدقهلية',150),('الشرقية',160),
 ('القليوبية',170),('كفر الشيخ',180),('الغربية',190),('المنوفية',200),('البحيرة',210),('بني سويف',220),('المنيا',230),('أسيوط',240),
 ('سوهاج',250),('قنا',260),('الوادي الجديد',270);

INSERT INTO public.destinations(name, governorate_id, sort_order)
SELECT d.name, g.id, d.sort_order FROM (VALUES
  ('القاهرة','القاهرة',10),('الجيزة','الجيزة',20),('الإسكندرية','الإسكندرية',30),
  ('الغردقة','البحر الأحمر',40),('الجونة','البحر الأحمر',41),('سهل حشيش','البحر الأحمر',42),('مكادي','البحر الأحمر',43),('سفاجا','البحر الأحمر',44),
  ('القصير','البحر الأحمر',45),('مرسى علم','البحر الأحمر',46),
  ('شرم الشيخ','جنوب سيناء',50),('دهب','جنوب سيناء',51),('نويبع','جنوب سيناء',52),('طابا','جنوب سيناء',53),('سانت كاترين','جنوب سيناء',54),('رأس سدر','جنوب سيناء',55),
  ('الساحل الشمالي','مطروح',60),('العلمين','مطروح',61),('مرسى مطروح','مطروح',62),('سيوة','مطروح',63),
  ('الأقصر','الأقصر',70),('أسوان','أسوان',80),
  ('العين السخنة','السويس',90),('الجلالة','السويس',91),
  ('الإسماعيلية','الإسماعيلية',100),('بورسعيد','بورسعيد',110),('الفيوم','الفيوم',130),('الواحات','الوادي الجديد',270)
) AS d(name, gov, sort_order) JOIN public.governorates g ON g.name = d.gov
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- hotel weekend days
ALTER TABLE public.accommodations ADD COLUMN weekend_days smallint[] NOT NULL DEFAULT '{4,5}'
  CHECK (weekend_days <@ '{1,2,3,4,5,6,7}'::smallint[]);
COMMENT ON COLUMN public.accommodations.weekend_days IS 'ليالي الويك إند للفندق (ISO: 1=الإثنين … 4=الخميس، 5=الجمعة، 6=السبت، 7=الأحد). تحدد أي ليلة تأخذ سعر الويك إند.';

-- ---------------------------------------------------------------- seasons (stay_rates)
CREATE OR REPLACE FUNCTION ops_private.stay_rate_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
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
  IF TG_OP = 'UPDATE' AND (NEW.valid_from > OLD.valid_from OR NEW.valid_to < OLD.valid_to)
     AND EXISTS (SELECT 1 FROM public.stay_rate_dates d WHERE d.rate_id = NEW.id AND (d.rate_date < NEW.valid_from OR d.rate_date > NEW.valid_to)) THEN
    RAISE EXCEPTION 'يوجد أسعار لأيام محددة خارج الفترة الجديدة؛ احذفها أولًا' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.stay_rate_rules() FROM PUBLIC, anon, authenticated;

ALTER TABLE public.stay_rates DROP CONSTRAINT stay_rates_tbl_positive;
ALTER TABLE public.stay_rates
  DROP COLUMN dbl_rate, DROP COLUMN tbl_person_discount, DROP COLUMN sgl_factor, DROP COLUMN child_factor, DROP COLUMN overrides,
  ADD COLUMN child_price numeric(12,2) CHECK (child_price IS NULL OR child_price >= 0),
  ADD COLUMN child_weekend_price numeric(12,2) CHECK (child_weekend_price IS NULL OR child_weekend_price >= 0);
COMMENT ON TABLE public.stay_rates IS 'موسم أسعار: فندق + نطاق (تكلفة من مورد / بيع عام أو لفئة أو لعميل) + نظام وجبات + عملة + فترة. أسعار الغرف في stay_rate_rooms.';
COMMENT ON COLUMN public.stay_rates.child_price IS 'سعر الطفل في الليلة (اختياري؛ بدونه لا يُقبل أطفال بسعر تلقائي).';

CREATE TABLE public.stay_rate_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rate_id uuid NOT NULL REFERENCES public.stay_rates(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  weekday_price numeric(12,2) NOT NULL CHECK (weekday_price > 0),
  weekend_price numeric(12,2) CHECK (weekend_price IS NULL OR weekend_price > 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  UNIQUE (rate_id, room_type_id)
);
COMMENT ON TABLE public.stay_rate_rooms IS 'سعر الليلة لكل نوع غرفة في الموسم: أيام الأسبوع والويك إند.';

CREATE TABLE public.stay_rate_dates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  rate_id uuid NOT NULL REFERENCES public.stay_rates(id) ON DELETE CASCADE,
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  rate_date date NOT NULL,
  price numeric(12,2) NOT NULL CHECK (price > 0),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 200),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  UNIQUE (rate_id, room_type_id, rate_date)
);
CREATE INDEX stay_rate_dates_lookup_idx ON public.stay_rate_dates(rate_id, rate_date);
COMMENT ON TABLE public.stay_rate_dates IS 'سعر خاص لنوع غرفة في يوم محدد (أعياد/مناسبات) يتقدم على سعر الموسم.';

CREATE FUNCTION ops_private.stay_rate_date_rules() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = NEW.rate_id AND NEW.rate_date BETWEEN r.valid_from AND r.valid_to) THEN
    RAISE EXCEPTION 'تاريخ السعر الخاص خارج فترة الموسم' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.stay_rate_date_rules() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ops_rate_date_rules BEFORE INSERT OR UPDATE ON public.stay_rate_dates FOR EACH ROW EXECUTE FUNCTION ops_private.stay_rate_date_rules();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['stay_rate_rooms','stay_rate_dates'] LOOP
    EXECUTE format('CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.stamp()', t);
    EXECUTE format('CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    -- reading follows the season's own visibility (cost seasons only with supplier_costs.view)
    EXECUTE format('CREATE POLICY ops_read ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id))', t);
    EXECUTE format($p$CREATE POLICY ops_write ON public.%I FOR ALL TO authenticated
      USING (public.access_can('rates.manage') AND EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND (r.kind = 'sell' OR public.access_can('supplier_costs.view'))))
      WITH CHECK (public.access_can('rates.manage') AND EXISTS (SELECT 1 FROM public.stay_rates r WHERE r.id = rate_id AND (r.kind = 'sell' OR public.access_can('supplier_costs.view'))))$p$, t);
  END LOOP;
END $$;

-- Deletions of room/date prices are configuration changes; record them in the audit log too.
CREATE FUNCTION ops_private.audit_delete() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'md_delete', TG_TABLE_NAME, OLD.id, jsonb_build_object('before', to_jsonb(OLD)));
  RETURN OLD;
END $$;
REVOKE ALL ON FUNCTION ops_private.audit_delete() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER ops_audit_delete AFTER DELETE ON public.stay_rate_rooms FOR EACH ROW EXECUTE FUNCTION ops_private.audit_delete();
CREATE TRIGGER ops_audit_delete AFTER DELETE ON public.stay_rate_dates FOR EACH ROW EXECUTE FUNCTION ops_private.audit_delete();

-- ---------------------------------------------------------------- allotment
CREATE TABLE public.room_allotments (
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  allot_date date NOT NULL,
  rooms int NOT NULL DEFAULT 0 CHECK (rooms BETWEEN 0 AND 5000),
  stop_sale boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  PRIMARY KEY (accommodation_id, room_type_id, allot_date)
);
CREATE INDEX room_allotments_date_idx ON public.room_allotments(allot_date);
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.room_allotments FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
ALTER TABLE public.room_allotments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.room_allotments FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.room_allotments TO authenticated;
GRANT ALL ON public.room_allotments TO service_role;
CREATE POLICY ops_read ON public.room_allotments FOR SELECT TO authenticated
  USING (public.access_can('rates.view') OR public.access_can('reservations.view'));
COMMENT ON TABLE public.room_allotments IS 'عدد الغرف المتعاقد عليها لكل فندق ونوع غرفة وليلة، وإيقاف البيع. الحجوزات تخصم منها. تُعدل فقط عبر set_allotment.';
