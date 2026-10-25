-- Phase 3B: multi-service reservations (المرحلة الثالثة ب: الحجوزات متعددة البنود)
--
-- * A reservation (ملف الحجز) has independent lines: hotel stays (with room lines), transfers
--   (seats) and extra services. Each line has its own supplier, dates, currency and status.
-- * Sell and cost are frozen on the line when it is added (copied from the applicable rate);
--   later rate changes never touch existing lines. Changes go through amendment functions that
--   require a reason and are logged (reservation_events + audit_log).
-- * Cost figures live in separate *_costs tables readable only with supplier_costs.view.
-- * Reservation status is operational only; payment status arrives in Phase 4.
-- * All writes go through the functions below (no direct table writes for API roles).

-- ---------------------------------------------------------------- tables
CREATE SEQUENCE ops_private.reservation_seq;

CREATE TABLE public.reservations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  customer_party_id uuid NOT NULL REFERENCES public.parties(id),
  source text NOT NULL DEFAULT 'direct' CHECK (source IN ('direct','social_media','phone','agency','corporate','other')),
  lead_guest text NOT NULL DEFAULT '' CHECK (length(lead_guest) <= 200),
  adults int NOT NULL DEFAULT 0 CHECK (adults BETWEEN 0 AND 5000),
  children int NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 5000),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  ops_notes text NOT NULL DEFAULT '' CHECK (length(ops_notes) <= 2000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_confirmation','confirmed','completed','cancelled')),
  pricing_request_id uuid REFERENCES public.pricing_requests(id),
  cancel_reason text NOT NULL DEFAULT '' CHECK (length(cancel_reason) <= 1000),
  cancelled_at timestamptz,
  cancelled_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX reservations_customer_idx ON public.reservations(customer_party_id);
CREATE INDEX reservations_status_idx ON public.reservations(status, created_at DESC);

CREATE TABLE public.reservation_stays (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  accommodation_id uuid NOT NULL REFERENCES public.accommodations(id),
  supplier_party_id uuid NOT NULL REFERENCES public.parties(id),
  check_in date NOT NULL,
  check_out date NOT NULL,
  nights int GENERATED ALWAYS AS (check_out - check_in) STORED,
  meal_plan text NOT NULL DEFAULT '' CHECK (meal_plan IN ('','RO','BB','HB','FB','AI')),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','completed','cancelled','no_show')),
  hotel_confirmation_no text NOT NULL DEFAULT '' CHECK (length(hotel_confirmation_no) <= 80),
  confirmed_at timestamptz,
  sell_rate_id uuid REFERENCES public.stay_rates(id),
  price_source text NOT NULL DEFAULT 'rate' CHECK (price_source IN ('rate','manual')),
  children int NOT NULL DEFAULT 0 CHECK (children BETWEEN 0 AND 500),
  child_sell_unit numeric(12,2) NOT NULL DEFAULT 0 CHECK (child_sell_unit >= 0),
  free_rooms numeric(6,2) NOT NULL DEFAULT 0 CHECK (free_rooms >= 0),
  free_sell_unit numeric(12,2) NOT NULL DEFAULT 0 CHECK (free_sell_unit >= 0),
  sell_adjustment numeric(12,2) NOT NULL DEFAULT 0,
  adjustment_reason text NOT NULL DEFAULT '' CHECK (length(adjustment_reason) <= 500),
  price_note text NOT NULL DEFAULT '' CHECK (length(price_note) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  cancel_reason text NOT NULL DEFAULT '' CHECK (length(cancel_reason) <= 1000),
  cancel_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee >= 0),
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT reservation_stays_dates CHECK (check_out > check_in AND check_out - check_in <= 60)
);
CREATE INDEX reservation_stays_reservation_idx ON public.reservation_stays(reservation_id);
CREATE INDEX reservation_stays_hotel_dates_idx ON public.reservation_stays(accommodation_id, check_in);
COMMENT ON COLUMN public.reservation_stays.free_rooms IS 'غرف مجانية بمكافئ الدبل (FOC) تُخصم بسعر الدبل.';

CREATE TABLE public.reservation_stay_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  stay_id uuid NOT NULL REFERENCES public.reservation_stays(id),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  room_type_code text NOT NULL,
  qty int NOT NULL CHECK (qty BETWEEN 1 AND 500),
  sell_unit numeric(12,2) NOT NULL CHECK (sell_unit >= 0),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  UNIQUE (stay_id, room_type_id)
);
COMMENT ON COLUMN public.reservation_stay_rooms.sell_unit IS 'سعر بيع الغرفة لليلة الواحدة، مثبت وقت الإضافة.';

CREATE TABLE public.reservation_stay_costs (
  stay_id uuid PRIMARY KEY REFERENCES public.reservation_stays(id),
  cost_rate_id uuid REFERENCES public.stay_rates(id),
  cost_source text NOT NULL DEFAULT 'rate' CHECK (cost_source IN ('rate','manual')),
  room_costs jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(room_costs) = 'object'),
  child_cost_unit numeric(12,2) NOT NULL DEFAULT 0 CHECK (child_cost_unit >= 0),
  free_cost_unit numeric(12,2) NOT NULL DEFAULT 0 CHECK (free_cost_unit >= 0),
  cost_adjustment numeric(12,2) NOT NULL DEFAULT 0,
  cancel_fee_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee_cost >= 0),
  cost_note text NOT NULL DEFAULT '' CHECK (length(cost_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
COMMENT ON COLUMN public.reservation_stay_costs.room_costs IS 'تكلفة الغرفة لليلة حسب كود النوع، مثبتة وقت الإضافة.';

CREATE TABLE public.reservation_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  supplier_party_id uuid NOT NULL REFERENCES public.parties(id),
  service_date date NOT NULL,
  service_time time,
  route_from text NOT NULL CHECK (length(btrim(route_from)) BETWEEN 1 AND 120),
  route_to text NOT NULL CHECK (length(btrim(route_to)) BETWEEN 1 AND 120),
  vehicle_type_id uuid REFERENCES public.vehicle_types(id),
  seats int NOT NULL CHECK (seats BETWEEN 1 AND 2000),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','completed','cancelled','no_show')),
  confirmation_no text NOT NULL DEFAULT '' CHECK (length(confirmation_no) <= 80),
  confirmed_at timestamptz,
  sell_rate_id uuid REFERENCES public.transfer_rates(id),
  price_source text NOT NULL DEFAULT 'rate' CHECK (price_source IN ('rate','manual')),
  sell_per_seat numeric(12,2) NOT NULL CHECK (sell_per_seat >= 0),
  sell_adjustment numeric(12,2) NOT NULL DEFAULT 0,
  adjustment_reason text NOT NULL DEFAULT '' CHECK (length(adjustment_reason) <= 500),
  price_note text NOT NULL DEFAULT '' CHECK (length(price_note) <= 500),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  cancel_reason text NOT NULL DEFAULT '' CHECK (length(cancel_reason) <= 1000),
  cancel_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee >= 0),
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX reservation_transfers_reservation_idx ON public.reservation_transfers(reservation_id);
CREATE INDEX reservation_transfers_date_idx ON public.reservation_transfers(service_date);

CREATE TABLE public.reservation_transfer_costs (
  transfer_id uuid PRIMARY KEY REFERENCES public.reservation_transfers(id),
  cost_rate_id uuid REFERENCES public.transfer_rates(id),
  cost_source text NOT NULL DEFAULT 'rate' CHECK (cost_source IN ('rate','manual')),
  cost_per_seat numeric(12,2) NOT NULL CHECK (cost_per_seat >= 0),
  cost_adjustment numeric(12,2) NOT NULL DEFAULT 0,
  cancel_fee_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee_cost >= 0),
  cost_note text NOT NULL DEFAULT '' CHECK (length(cost_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);

CREATE TABLE public.reservation_extras (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 300),
  supplier_party_id uuid REFERENCES public.parties(id),
  service_date date,
  qty numeric(10,2) NOT NULL CHECK (qty > 0),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  sell_unit numeric(12,2) NOT NULL CHECK (sell_unit >= 0),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested','confirmed','completed','cancelled','no_show')),
  confirmation_no text NOT NULL DEFAULT '' CHECK (length(confirmation_no) <= 80),
  confirmed_at timestamptz,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  cancel_reason text NOT NULL DEFAULT '' CHECK (length(cancel_reason) <= 1000),
  cancel_fee numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee >= 0),
  cancelled_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX reservation_extras_reservation_idx ON public.reservation_extras(reservation_id);

CREATE TABLE public.reservation_extra_costs (
  extra_id uuid PRIMARY KEY REFERENCES public.reservation_extras(id),
  cost_unit numeric(12,2) NOT NULL CHECK (cost_unit >= 0),
  cancel_fee_cost numeric(12,2) NOT NULL DEFAULT 0 CHECK (cancel_fee_cost >= 0),
  cost_note text NOT NULL DEFAULT '' CHECK (length(cost_note) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);

CREATE TABLE public.reservation_guests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  stay_id uuid REFERENCES public.reservation_stays(id),
  full_name text NOT NULL CHECK (length(btrim(full_name)) BETWEEN 1 AND 200),
  guest_type text NOT NULL DEFAULT 'adult' CHECK (guest_type IN ('adult','child')),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX reservation_guests_reservation_idx ON public.reservation_guests(reservation_id);

CREATE TABLE public.reservation_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  event text NOT NULL,
  line_kind text CHECK (line_kind IN ('stay','transfer','extra','guest')),
  line_id uuid,
  reason text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  actor_id uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reservation_events_reservation_idx ON public.reservation_events(reservation_id, created_at);
COMMENT ON TABLE public.reservation_events IS 'سجل تاريخ الحجز (جانب البيع والحالات). تعديلات التكلفة تُسجل في audit_log.';

-- ---------------------------------------------------------------- triggers, grants, RLS
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reservations','reservation_stays','reservation_stay_rooms','reservation_stay_costs','reservation_transfers',
                           'reservation_transfer_costs','reservation_extras','reservation_extra_costs','reservation_guests'] LOOP
    EXECUTE format('CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.stamp()', t);
    EXECUTE format('CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['reservations','reservation_stays','reservation_stay_rooms','reservation_stay_costs','reservation_transfers',
                           'reservation_transfer_costs','reservation_extras','reservation_extra_costs','reservation_guests','reservation_events'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
  END LOOP;
END $$;

CREATE POLICY ops_read ON public.reservations FOR SELECT TO authenticated USING (public.access_can('reservations.view'));
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['reservation_stays','reservation_transfers','reservation_extras','reservation_guests','reservation_events'] LOOP
    EXECUTE format('CREATE POLICY ops_read ON public.%I FOR SELECT TO authenticated USING (EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = reservation_id))', t);
  END LOOP;
END $$;
CREATE POLICY ops_read ON public.reservation_stay_rooms FOR SELECT TO authenticated USING (
  EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.id = stay_id));
CREATE POLICY ops_read ON public.reservation_stay_costs FOR SELECT TO authenticated USING (
  public.access_can('supplier_costs.view') AND EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.id = stay_id));
CREATE POLICY ops_read ON public.reservation_transfer_costs FOR SELECT TO authenticated USING (
  public.access_can('supplier_costs.view') AND EXISTS (SELECT 1 FROM public.reservation_transfers s WHERE s.id = transfer_id));
CREATE POLICY ops_read ON public.reservation_extra_costs FOR SELECT TO authenticated USING (
  public.access_can('supplier_costs.view') AND EXISTS (SELECT 1 FROM public.reservation_extras s WHERE s.id = extra_id));

-- ---------------------------------------------------------------- totals (RLS-aware view)
-- sell_total / cost_total per line. Cancelled lines count only their cancellation fees.
-- cost_total is NULL when the caller cannot see costs or the cost is still pending.
CREATE VIEW public.reservation_line_totals WITH (security_invoker = true) AS
SELECT 'stay'::text AS line_kind, s.id AS line_id, s.reservation_id, s.currency, s.status,
  CASE WHEN s.status = 'cancelled' THEN s.cancel_fee ELSE
    (coalesce((SELECT sum(rm.qty * rm.sell_unit) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * s.child_sell_unit - s.free_rooms * s.free_sell_unit) * s.nights + s.sell_adjustment END AS sell_total,
  CASE WHEN c.stay_id IS NULL THEN NULL WHEN s.status = 'cancelled' THEN c.cancel_fee_cost ELSE
    (coalesce((SELECT sum(rm.qty * coalesce((c.room_costs->>rm.room_type_code)::numeric, 0)) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * c.child_cost_unit - s.free_rooms * c.free_cost_unit) * s.nights + c.cost_adjustment END AS cost_total
FROM public.reservation_stays s LEFT JOIN public.reservation_stay_costs c ON c.stay_id = s.id
UNION ALL
SELECT 'transfer', t.id, t.reservation_id, t.currency, t.status,
  CASE WHEN t.status = 'cancelled' THEN t.cancel_fee ELSE t.seats * t.sell_per_seat + t.sell_adjustment END,
  CASE WHEN c.transfer_id IS NULL THEN NULL WHEN t.status = 'cancelled' THEN c.cancel_fee_cost ELSE t.seats * c.cost_per_seat + c.cost_adjustment END
FROM public.reservation_transfers t LEFT JOIN public.reservation_transfer_costs c ON c.transfer_id = t.id
UNION ALL
SELECT 'extra', e.id, e.reservation_id, e.currency, e.status,
  CASE WHEN e.status = 'cancelled' THEN e.cancel_fee ELSE round(e.qty * e.sell_unit, 2) END,
  CASE WHEN c.extra_id IS NULL THEN NULL WHEN e.status = 'cancelled' THEN c.cancel_fee_cost ELSE round(e.qty * c.cost_unit, 2) END
FROM public.reservation_extras e LEFT JOIN public.reservation_extra_costs c ON c.extra_id = e.id;
REVOKE ALL ON public.reservation_line_totals FROM PUBLIC, anon;
GRANT SELECT ON public.reservation_line_totals TO authenticated;

-- ---------------------------------------------------------------- internal helpers
CREATE FUNCTION ops_private.res_lock(_id uuid) RETURNS public.reservations
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations;
BEGIN
  IF NOT public.access_can('reservations.view') THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _id FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  RETURN r;
END $$;

-- reservations.edit: any open reservation. reservations.create: own drafts only.
CREATE FUNCTION ops_private.res_require_modify(r public.reservations) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF r.status IN ('cancelled','completed') THEN
    RAISE EXCEPTION 'لا يمكن تعديل حجز ملغى أو مكتمل' USING ERRCODE = '23514';
  END IF;
  IF public.access_can('reservations.edit') THEN RETURN; END IF;
  IF public.access_can('reservations.create') AND r.status = 'draft' AND r.created_by = auth.uid() THEN RETURN; END IF;
  RAISE EXCEPTION 'تعديل هذا الحجز يحتاج صلاحية تعديل الحجوزات' USING ERRCODE = '42501';
END $$;

CREATE FUNCTION ops_private.res_event(_reservation uuid, _event text, _kind text, _line uuid, _reason text, _details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.reservation_events(reservation_id, event, line_kind, line_id, reason, details, actor_id)
  VALUES (_reservation, _event, _kind, _line, coalesce(_reason,''), coalesce(_details,'{}'), auth.uid())
$$;

CREATE FUNCTION ops_private.res_lines(_reservation uuid)
RETURNS TABLE (kind text, id uuid, status text, end_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT 'stay', s.id, s.status, s.check_out FROM public.reservation_stays s WHERE s.reservation_id = _reservation
  UNION ALL SELECT 'transfer', t.id, t.status, t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = _reservation
  UNION ALL SELECT 'extra', e.id, e.status, e.service_date FROM public.reservation_extras e WHERE e.reservation_id = _reservation
$$;

-- Keeps pending_confirmation / confirmed in step with the lines.
CREATE FUNCTION ops_private.res_refresh(_reservation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE st text; open_lines int; pending int;
BEGIN
  SELECT status INTO st FROM public.reservations WHERE id = _reservation;
  IF st NOT IN ('pending_confirmation','confirmed') THEN RETURN; END IF;
  SELECT count(*) FILTER (WHERE l.status <> 'cancelled'), count(*) FILTER (WHERE l.status = 'requested')
    INTO open_lines, pending FROM ops_private.res_lines(_reservation) l;
  IF open_lines = 0 THEN RETURN; END IF;
  IF pending = 0 AND st = 'pending_confirmation' THEN
    UPDATE public.reservations SET status = 'confirmed' WHERE id = _reservation;
    PERFORM ops_private.res_event(_reservation, 'status_confirmed', NULL, NULL, 'تم تأكيد كل البنود', '{}');
  ELSIF pending > 0 AND st = 'confirmed' THEN
    UPDATE public.reservations SET status = 'pending_confirmation' WHERE id = _reservation;
    PERFORM ops_private.res_event(_reservation, 'status_pending', NULL, NULL, 'يوجد بند بانتظار التأكيد', '{}');
  END IF;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.res_lock(uuid)','ops_private.res_require_modify(public.reservations)',
                           'ops_private.res_event(uuid,text,text,uuid,text,jsonb)','ops_private.res_lines(uuid)','ops_private.res_refresh(uuid)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;

