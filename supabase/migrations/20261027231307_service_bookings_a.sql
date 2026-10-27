-- Service suppliers and «حجوزات أخرى» (flights, hajj, umrah, visas, transport, other).
--
-- * Contracting registers a supplier (company) with the services it offers: kind, the countries for visas,
--   the routes (from → to, no price) for transport, a title for the rest. Same party can also be a customer.
-- * The booking team searches by kind / country / route, sees the company phone, calls for the price and
--   books: cost (what the company asked) and sell price (never below cost), service date and details.
-- * The booking reuses the hotel pipeline (hotel_bookings.kind = 'service', line = reservation_extras):
--   انتظار التأكيد → تأكيد من المورد → مؤكد تحصيل / مؤكد → تنفيذ الخدمة (the "check-in" of a service) → مكتمل,
--   with the same payments, transfer verification, credit customers and refunds.

-- ---------------------------------------------------------------- suppliers & services
ALTER TABLE public.parties DROP CONSTRAINT parties_supplier_types_valid;
ALTER TABLE public.parties ADD CONSTRAINT parties_supplier_types_valid
  CHECK (supplier_types <@ ARRAY['hotel','transport','agency','flight','hajj','umrah','visa','other']);

CREATE TABLE public.supplier_services (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  kind text NOT NULL CHECK (kind IN ('flight','hajj','umrah','visa','transport','other')),
  title text NOT NULL DEFAULT '' CHECK (length(title) <= 200),
  countries text[] NOT NULL DEFAULT '{}',
  route_from text NOT NULL DEFAULT '' CHECK (length(route_from) <= 120),
  route_to text NOT NULL DEFAULT '' CHECK (length(route_to) <= 120),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  CONSTRAINT supplier_services_visa_country CHECK (kind <> 'visa' OR cardinality(countries) > 0),
  CONSTRAINT supplier_services_route CHECK (kind <> 'transport' OR (btrim(route_from) <> '' AND btrim(route_to) <> ''))
);
CREATE INDEX supplier_services_party_idx ON public.supplier_services(party_id);
CREATE INDEX supplier_services_kind_idx ON public.supplier_services(kind) WHERE is_active;
ALTER TABLE public.supplier_services ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_services FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.supplier_services TO authenticated;
GRANT ALL ON public.supplier_services TO service_role;
CREATE POLICY ss_read ON public.supplier_services FOR SELECT TO authenticated
  USING (public.access_can('suppliers.view') OR public.access_can('hotel_bookings.manage'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.supplier_services FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.supplier_services FOR EACH ROW EXECUTE FUNCTION md_private.audit();

-- ---------------------------------------------------------------- service lines + generalized pipeline
ALTER TABLE public.reservation_extras
  ADD COLUMN service_kind text CHECK (service_kind IS NULL OR service_kind IN ('flight','hajj','umrah','visa','transport','other')),
  ADD COLUMN details jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(details) = 'object'),
  ADD COLUMN guest_names text[] NOT NULL DEFAULT '{}',
  ADD COLUMN persons integer NOT NULL DEFAULT 1 CHECK (persons BETWEEN 1 AND 999);

ALTER TABLE public.hotel_bookings ALTER COLUMN stay_id DROP NOT NULL;
ALTER TABLE public.hotel_bookings
  ADD COLUMN kind text NOT NULL DEFAULT 'hotel' CHECK (kind IN ('hotel','service')),
  ADD COLUMN extra_id uuid UNIQUE REFERENCES public.reservation_extras(id);
ALTER TABLE public.hotel_bookings ADD CONSTRAINT hotel_bookings_line
  CHECK ((kind = 'hotel' AND stay_id IS NOT NULL AND extra_id IS NULL) OR (kind = 'service' AND extra_id IS NOT NULL AND stay_id IS NULL));

-- money + dates of any booking
CREATE OR REPLACE FUNCTION ops_private.hb_money(_reservation uuid, OUT currency text, OUT due numeric, OUT paid numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.cur, fin_private.cust_due(_reservation, c.cur), fin_private.cust_paid(_reservation, c.cur)
  FROM public.hotel_bookings b
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  CROSS JOIN LATERAL (SELECT coalesce(s.currency, e.currency)::text AS cur) c
  WHERE b.reservation_id = _reservation
$$;

CREATE FUNCTION ops_private.hb_start(_reservation uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(s.check_in, e.service_date)
  FROM public.hotel_bookings b
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  WHERE b.reservation_id = _reservation
$$;

-- receiver names: rooms for hotels; optional for services
CREATE OR REPLACE FUNCTION ops_private.hb_names_complete(_stay uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _stay IS NULL OR NOT EXISTS (
    SELECT 1 FROM public.reservation_stay_rooms rm
    WHERE rm.stay_id = _stay
      AND (cardinality(rm.guest_names) < rm.qty OR EXISTS (SELECT 1 FROM unnest(rm.guest_names) g WHERE btrim(g) = '')))
$$;

-- payments: currency of the booking (stay or service)
CREATE OR REPLACE FUNCTION ops_private.hb_record_payment(_key uuid, _reservation uuid, _amount numeric, _account uuid, _method uuid,
                                              _transfer_ref text, _receiver text, _doc_date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; m public.payment_methods; r public.reservations; b public.hotel_bookings;
        cur text;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تسجيل الدفع لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'receipt');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, 'customer');
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed','checked_in']);
  cur := (ops_private.hb_money(_reservation)).currency;
  a := fin_private.active_account(_account, cur);
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر حساب الشركة أو الخزينة' USING ERRCODE = '23514'; END IF;
  m := fin_private.check_method(_method, _transfer_ref, false);
  IF a.kind = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الدفع في الخزينة يكون نقديًا' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_receiver, '')) = '' THEN RAISE EXCEPTION 'اكتب اسم مستلم المبلغ في الخزينة' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل للحساب البنكي/المحفظة' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_transfer_ref, '')) = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  d := fin_private.insert_doc(_key, 'receipt', 'posted', r.customer_party_id, NULL, a.id, NULL, m.id, a.currency, _amount,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _receiver,
                              btrim(coalesce(_notes, '') || ' — حجز ' || r.ref), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  PERFORM fin_private.alloc(d, r.id, d.amount, 'دفعة حجز');
  IF a.kind <> 'cashbox' THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id) VALUES (d.id, r.id, r.customer_party_id);
  END IF;
  RETURN fin_private.result(d, false);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_send_to_hotel(_reservation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; why text;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل الإرسال للفندق' USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, (ops_private.hb_money(_reservation)).currency);
  why := ops_private.hb_payment_block(_reservation);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', replace(why, 'للفندق', CASE WHEN b.kind = 'service' THEN 'للمورد' ELSE 'للفندق' END) USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, CASE WHEN b.kind = 'service' THEN 'sent_to_supplier' ELSE 'sent_to_hotel' END,
    CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END, coalesce(b.stay_id, b.extra_id), '', '{}');
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_try_auto_send(_reservation uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = r.customer_party_id AND payment_mode = 'credit') THEN RETURN false; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, (ops_private.hb_money(_reservation)).currency);
  IF b.stage <> 'awaiting' OR NOT ops_private.hb_names_complete(b.stay_id) OR ops_private.hb_payment_block(_reservation) IS NOT NULL THEN
    RETURN false;
  END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, CASE WHEN b.kind = 'service' THEN 'sent_to_supplier' ELSE 'sent_to_hotel' END,
    CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END, coalesce(b.stay_id, b.extra_id),
    'عميل كريديت: خصم تلقائي من الرصيد/الحد الائتماني', '{}');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_hotel_confirm(_reservation uuid, _confirmation_no text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['hotel_confirmation']);
  IF btrim(coalesce(_confirmation_no, '')) = '' THEN
    RAISE EXCEPTION '%', CASE WHEN b.kind = 'service' THEN 'أدخل رقم/مرجع تأكيد المورد' ELSE 'أدخل رقم تأكيد الفندق' END USING ERRCODE = '23514';
  END IF;
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'confirmed', confirmation_no = left(btrim(_confirmation_no), 80), confirmed_at = now()
     WHERE id = b.extra_id AND status = 'requested';
  ELSE
    UPDATE public.reservation_stays SET status = 'confirmed', hotel_confirmation_no = left(btrim(_confirmation_no), 80), confirmed_at = now()
     WHERE id = b.stay_id AND status = 'requested';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'confirmed', hotel_confirmed_at = now(), hotel_confirmed_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'line_confirmed', CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END,
    coalesce(b.stay_id, b.extra_id), '',
    jsonb_build_object('from', 'requested', 'to', 'confirmed', 'confirmation_no', btrim(_confirmation_no)));
  PERFORM ops_private.res_refresh(_reservation);
END $$;

-- check-in (hotel) / service carried out (service)
CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; d date;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['confirmed']);
  d := ops_private.hb_start(_reservation);
  IF d > ops_private.hb_today() THEN
    RAISE EXCEPTION '%', CASE WHEN b.kind = 'service' THEN format('تنفيذ الخدمة يبدأ يوم الخدمة (%s)', d)
                              ELSE format('التسكين يبدأ يوم الوصول (%s)', d) END USING ERRCODE = '23514';
  END IF;
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل تأكيد التسكين' USING ERRCODE = '23514';
  END IF;
  IF ops_private.hb_pending_transfers(_reservation) > 0 THEN
    RAISE EXCEPTION '%', CASE WHEN b.kind = 'service' THEN 'يوجد تحويل لم تؤكده الحسابات بعد؛ التنفيذ بعد تأكيد التحويلات'
                              ELSE 'يوجد تحويل لم تؤكده الحسابات بعد؛ التسكين بعد تأكيد التحويلات' END USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;
  IF b.kind = 'service' THEN
    PERFORM ops_private.res_event(_reservation, 'service_done', 'extra', b.extra_id, coalesce(_note, ''), '{}');
  ELSE
    PERFORM ops_private.res_event(_reservation, 'checked_in', 'stay', b.stay_id, coalesce(_note, ''),
      (SELECT jsonb_build_object('rooms', jsonb_object_agg(room_type_code, qty)) FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_cancel(_reservation uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  IF (ops_private.hb_money(_reservation)).paid > 0 THEN
    RAISE EXCEPTION 'تم تسجيل دفعة على الحجز؛ الإلغاء بعد الدفع يتم من إدارة الحجوزات والمالية' USING ERRCODE = '23514';
  END IF;
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'cancelled', cancel_reason = btrim(_reason), cancelled_at = now() WHERE id = b.extra_id;
  ELSE
    UPDATE public.reservation_stays SET status = 'cancelled', cancel_reason = btrim(_reason), cancelled_at = now() WHERE id = b.stay_id;
  END IF;
  UPDATE public.reservations SET status = 'cancelled', cancel_reason = btrim(_reason), cancelled_at = now(), cancelled_by = auth.uid()
   WHERE id = _reservation;
  UPDATE public.hotel_bookings SET stage = 'cancelled' WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'cancelled', NULL, NULL, btrim(_reason), jsonb_build_object('from', 'awaiting'));
END $$;

-- balance spending: any booking kind, earliest service/arrival first
CREATE OR REPLACE FUNCTION ops_private.apply_customer_balance(_party uuid, _currency text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; bk record; avail numeric; free numeric; need numeric; amt numeric; used numeric := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party AND payment_mode = 'credit') THEN RETURN 0; END IF;
  FOR d IN SELECT x.* FROM public.fin_documents x
            WHERE x.party_id = _party AND x.currency = _currency AND x.kind = 'receipt' AND x.status = 'posted'
              AND x.amount > fin_private.doc_allocated(x.id)
              AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = x.id AND t.status = 'pending')
            ORDER BY x.doc_date, x.created_at LOOP
    FOR bk IN SELECT b.reservation_id
               FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
               CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
               WHERE r.customer_party_id = _party AND m.currency = _currency AND b.stage <> 'cancelled' AND m.due - m.paid > 0
               ORDER BY ops_private.hb_start(b.reservation_id), r.created_at LOOP
      free := d.amount - fin_private.doc_allocated(d.id);
      EXIT WHEN free <= 0;
      avail := fin_private.confirmed_credit(_party, _currency);
      EXIT WHEN avail <= 0;
      SELECT m.due - m.paid INTO need FROM ops_private.hb_money(bk.reservation_id) m;
      amt := least(free, need, avail);
      CONTINUE WHEN amt <= 0;
      IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE document_id = d.id AND reservation_id = bk.reservation_id AND status = 'active') THEN
        CONTINUE;
      END IF;
      PERFORM fin_private.alloc(d, bk.reservation_id, amt, 'خصم من رصيد العميل');
      used := used + amt;
    END LOOP;
  END LOOP;
  RETURN used;
END $$;

-- ---------------------------------------------------------------- customer helper (existing or quick-add)
CREATE FUNCTION ops_private.hb_customer(_customer uuid, _new_customer jsonb, _currency text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cust uuid := _customer; nm text; ph text; kind text; cat uuid; dup text;
BEGIN
  IF cust IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = cust AND is_customer AND status = 'active') THEN
      RAISE EXCEPTION 'اختر عميلًا نشطًا' USING ERRCODE = '23514';
    END IF;
    RETURN cust;
  END IF;
  nm := btrim(coalesce(_new_customer->>'name', ''));
  ph := btrim(coalesce(_new_customer->>'phone', ''));
  kind := _new_customer->>'kind';
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم العميل' USING ERRCODE = '23514'; END IF;
  IF length(regexp_replace(ph, '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح للعميل' USING ERRCODE = '23514'; END IF;
  IF kind IS NULL OR kind NOT IN ('individual','company') THEN RAISE EXCEPTION 'اختر نوع العميل: فرد أو شركة' USING ERRCODE = '23514'; END IF;
  SELECT p.name INTO dup FROM public.parties p JOIN public.party_contacts c ON c.party_id = p.id
   WHERE p.is_customer AND regexp_replace(c.phone, '\D', '', 'g') = regexp_replace(ph, '\D', '', 'g') LIMIT 1;
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION 'يوجد عميل مسجل بنفس رقم التليفون: %؛ اختره من العملاء المسجلين', dup USING ERRCODE = '23505';
  END IF;
  SELECT name INTO dup FROM public.parties WHERE name_key = public.md_name_key(nm);
  IF dup IS NOT NULL THEN
    RAISE EXCEPTION 'يوجد عميل/جهة مسجلة بنفس الاسم «%»؛ اختره من العملاء المسجلين أو أضف ما يميز الاسم', dup USING ERRCODE = '23505';
  END IF;
  SELECT id INTO cat FROM public.party_categories
   WHERE is_active AND code_prefix = CASE kind WHEN 'individual' THEN 'IND' ELSE 'CRP' END ORDER BY sort_order LIMIT 1;
  IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
  INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes)
  VALUES ('', nm, cat, true, _currency, 'أُضيف من الحجوزات')
  RETURNING id INTO cust;
  INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary)
  VALUES (cust, 'reservations', left(nm, 120), left(ph, 40), true);
  RETURN cust;
END $$;

-- ---------------------------------------------------------------- service booking
CREATE FUNCTION ops_private.svc_validate(_kind text, _details jsonb, _cost numeric, _sell numeric) RETURNS void
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
BEGIN
  IF _kind IS NULL OR _kind NOT IN ('flight','hajj','umrah','visa','transport','other') THEN
    RAISE EXCEPTION 'اختر نوع الخدمة' USING ERRCODE = '22023';
  END IF;
  IF _details IS NOT NULL AND jsonb_typeof(_details) <> 'object' THEN RAISE EXCEPTION 'تفاصيل غير صالحة' USING ERRCODE = '22023'; END IF;
  IF _cost IS NULL OR _cost < 0 OR _cost <> round(_cost, 2) THEN RAISE EXCEPTION 'اكتب التكلفة التي حددتها الشركة' USING ERRCODE = '22023'; END IF;
  IF _sell IS NULL OR _sell <= 0 OR _sell <> round(_sell, 2) THEN RAISE EXCEPTION 'اكتب سعر البيع للعميل' USING ERRCODE = '22023'; END IF;
  IF _sell < _cost THEN RAISE EXCEPTION 'سعر البيع لا يمكن أن يكون أقل من التكلفة' USING ERRCODE = '23514'; END IF;
END $$;

CREATE FUNCTION ops_private.svc_create(_supplier uuid, _kind text, _title text, _service_date date, _details jsonb, _persons int,
                                       _guest_names jsonb, _currency text, _cost numeric, _sell numeric,
                                       _customer uuid, _new_customer jsonb, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cust uuid; res jsonb; rid uuid; eid uuid; names text[]; lead text; sent boolean; sup public.parties; ttl text;
BEGIN
  PERFORM ops_private.hb_require();
  PERFORM ops_private.svc_validate(_kind, _details, _cost, _sell);
  SELECT * INTO sup FROM public.parties WHERE id = _supplier AND is_supplier AND status = 'active';
  IF sup.id IS NULL THEN RAISE EXCEPTION 'اختر الشركة المقدمة للخدمة' USING ERRCODE = '23514'; END IF;
  IF _service_date IS NULL THEN RAISE EXCEPTION 'حدد تاريخ الخدمة' USING ERRCODE = '22023'; END IF;
  IF coalesce(_persons, 0) < 1 OR _persons > 999 THEN RAISE EXCEPTION 'عدد الأفراد غير صالح' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = _currency AND is_active) THEN
    RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514';
  END IF;
  ttl := left(btrim(coalesce(_title, '')), 300);
  IF ttl = '' THEN RAISE EXCEPTION 'اكتب وصف الخدمة' USING ERRCODE = '22023'; END IF;
  names := ops_private.hb_names(_guest_names, _persons);
  cust := ops_private.hb_customer(_customer, _new_customer, _currency);
  SELECT coalesce(min(n) FILTER (WHERE n <> ''), '') INTO lead FROM unnest(names) n;
  IF lead = '' THEN SELECT name INTO lead FROM public.parties WHERE id = cust; END IF;

  res := ops_private.reservation_create(cust, 'direct', left(lead, 200), _persons, 0, left(coalesce(_notes, ''), 2000), '', NULL);
  rid := (res->>'id')::uuid;
  INSERT INTO public.reservation_extras(reservation_id, description, supplier_party_id, service_date, qty, currency, sell_unit, notes,
                                        service_kind, details, guest_names, persons)
  VALUES (rid, ttl, sup.id, _service_date, 1, _currency, _sell, '', _kind, coalesce(_details, '{}'), names, _persons)
  RETURNING id INTO eid;
  INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cost_note) VALUES (eid, _cost, 'سعر الشركة وقت الحجز');
  PERFORM ops_private.res_event(rid, 'extra_added', 'extra', eid, '', jsonb_build_object('description', ttl, 'kind', _kind));
  PERFORM ops_private.reservation_set_status(rid, 'submit', 'حجوزات أخرى');
  INSERT INTO public.hotel_bookings(reservation_id, kind, extra_id) VALUES (rid, 'service', eid);
  PERFORM ops_private.res_event(rid, 'service_booking_created', 'extra', eid, '', jsonb_build_object('stage', 'awaiting'));
  sent := ops_private.hb_try_auto_send(rid);
  RETURN res || jsonb_build_object('customer_id', cust, 'auto_sent', sent);
END $$;

-- change a service before it is carried out (date, details, travellers, cost, sell price)
CREATE FUNCTION ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons int, _guest_names jsonb,
                                       _cost numeric, _sell numeric, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; c public.reservation_extra_costs; money boolean;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  IF b.kind <> 'service' THEN RAISE EXCEPTION 'هذا ليس حجز خدمة' USING ERRCODE = '23514'; END IF;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  SELECT * INTO c FROM public.reservation_extra_costs WHERE extra_id = e.id FOR UPDATE;
  PERFORM ops_private.svc_validate(e.service_kind, _details, coalesce(_cost, c.cost_unit), coalesce(_sell, e.sell_unit));
  IF coalesce(_persons, e.persons) < 1 OR coalesce(_persons, e.persons) > 999 THEN RAISE EXCEPTION 'عدد الأفراد غير صالح' USING ERRCODE = '22023'; END IF;
  money := coalesce(_cost, c.cost_unit) <> c.cost_unit OR coalesce(_sell, e.sell_unit) <> e.sell_unit;
  IF money AND b.stage <> 'awaiting' AND btrim(coalesce(_reason, '')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب تعديل السعر' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservation_extras SET
    service_date = coalesce(_service_date, service_date),
    details = coalesce(_details, details),
    persons = coalesce(_persons, persons),
    guest_names = CASE WHEN _guest_names IS NULL THEN guest_names[1:coalesce(_persons, persons)]
                       ELSE ops_private.hb_names(_guest_names, coalesce(_persons, persons)) END,
    sell_unit = coalesce(_sell, sell_unit)
  WHERE id = e.id;
  UPDATE public.reservation_extra_costs SET cost_unit = coalesce(_cost, cost_unit) WHERE extra_id = e.id;
  PERFORM ops_private.res_event(_reservation, CASE WHEN money THEN 'service_repriced' ELSE 'service_updated' END, 'extra', e.id,
    coalesce(_reason, ''),
    jsonb_build_object('sell_before', e.sell_unit, 'sell_after', coalesce(_sell, e.sell_unit),
                       'cost_before', c.cost_unit, 'cost_after', coalesce(_cost, c.cost_unit)));
  RETURN jsonb_build_object('due', (ops_private.hb_money(_reservation)).due);
END $$;

-- ---------------------------------------------------------------- contracting: register a service supplier
CREATE FUNCTION ops_private.svc_supplier_save(_party uuid, _name text, _phone text, _email text, _is_customer boolean,
                                              _services jsonb, _notes text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid := _party; p public.parties; item jsonb; kinds text[]; cat uuid; sid uuid; keep uuid[] := '{}';
        k text; ctry text[];
BEGIN
  IF pid IS NULL AND NOT public.access_can('suppliers.create') THEN RAISE EXCEPTION 'إضافة الموردين للتعاقدات' USING ERRCODE = '42501'; END IF;
  IF pid IS NOT NULL AND NOT public.access_can('suppliers.edit') THEN RAISE EXCEPTION 'تعديل الموردين للتعاقدات' USING ERRCODE = '42501'; END IF;
  IF _services IS NULL OR jsonb_typeof(_services) <> 'array' OR jsonb_array_length(_services) = 0 THEN
    RAISE EXCEPTION 'اختر خدمة واحدة على الأقل يقدمها المورد' USING ERRCODE = '23514';
  END IF;
  IF length(regexp_replace(coalesce(_phone, ''), '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون الشركة' USING ERRCODE = '23514'; END IF;
  SELECT array_agg(DISTINCT x->>'kind') INTO kinds FROM jsonb_array_elements(_services) x WHERE coalesce((x->>'is_active')::boolean, true);
  IF kinds IS NULL THEN RAISE EXCEPTION 'اختر خدمة واحدة على الأقل يقدمها المورد' USING ERRCODE = '23514'; END IF;

  IF pid IS NULL THEN
    IF btrim(coalesce(_name, '')) = '' THEN RAISE EXCEPTION 'اكتب اسم الشركة' USING ERRCODE = '23514'; END IF;
    SELECT id INTO cat FROM public.party_categories
     WHERE is_active AND code_prefix = CASE WHEN kinds = ARRAY['transport'] THEN 'TRN' ELSE 'TA' END ORDER BY sort_order LIMIT 1;
    IF cat IS NULL THEN SELECT id INTO cat FROM public.party_categories WHERE is_active ORDER BY sort_order LIMIT 1; END IF;
    INSERT INTO public.parties(code, name, category_id, is_supplier, supplier_types, is_customer, notes)
    VALUES ('', btrim(_name), cat, true, kinds, coalesce(_is_customer, false), coalesce(_notes, ''))
    RETURNING id INTO pid;
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (pid, 'reservations', left(btrim(_name), 120), left(btrim(_phone), 40), coalesce(btrim(_email), ''), true);
  ELSE
    SELECT * INTO p FROM public.parties WHERE id = pid FOR UPDATE;
    IF p.id IS NULL THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
    UPDATE public.parties SET
      name = CASE WHEN btrim(coalesce(_name, '')) <> '' THEN btrim(_name) ELSE name END,
      is_supplier = true,
      supplier_types = (SELECT array_agg(DISTINCT t) FROM unnest(p.supplier_types || kinds) t),
      is_customer = p.is_customer OR coalesce(_is_customer, false),
      notes = coalesce(_notes, notes)
    WHERE id = pid;
    IF NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND regexp_replace(phone, '\D', '', 'g') = regexp_replace(_phone, '\D', '', 'g')) THEN
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', left(coalesce(nullif(btrim(_name), ''), p.name), 120), left(btrim(_phone), 40), coalesce(btrim(_email), ''),
              NOT EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid AND is_primary));
    END IF;
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(_services) LOOP
    k := item->>'kind';
    SELECT coalesce(array_agg(DISTINCT btrim(c)) FILTER (WHERE btrim(c) <> ''), '{}') INTO ctry
      FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(item->'countries') = 'array' THEN item->'countries' ELSE '[]' END) c;
    sid := NULLIF(item->>'id', '')::uuid;
    IF sid IS NOT NULL AND EXISTS (SELECT 1 FROM public.supplier_services WHERE id = sid AND party_id = pid) THEN
      UPDATE public.supplier_services SET kind = k, title = left(coalesce(item->>'title', ''), 200), countries = ctry,
             route_from = left(btrim(coalesce(item->>'route_from', '')), 120), route_to = left(btrim(coalesce(item->>'route_to', '')), 120),
             notes = left(coalesce(item->>'notes', ''), 1000), is_active = coalesce((item->>'is_active')::boolean, true)
       WHERE id = sid;
    ELSE
      INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active)
      VALUES (pid, k, left(coalesce(item->>'title', ''), 200), ctry, left(btrim(coalesce(item->>'route_from', '')), 120),
              left(btrim(coalesce(item->>'route_to', '')), 120), left(coalesce(item->>'notes', ''), 1000),
              coalesce((item->>'is_active')::boolean, true))
      RETURNING id INTO sid;
    END IF;
    keep := keep || sid;
  END LOOP;
  -- services not sent any more are switched off (never deleted)
  UPDATE public.supplier_services SET is_active = false WHERE party_id = pid AND NOT (id = ANY (keep)) AND is_active;
  RETURN pid;
END $$;

-- suppliers + their services (contracting list and booking search)
CREATE FUNCTION ops_private.svc_search(_kind text, _q text, _country text, _from text, _to text) RETURNS TABLE(
  party_id uuid, code text, name text, phone text, email text, also_customer boolean, services jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
        nc text := public.md_like_escape(lower(btrim(coalesce(_country, ''))));
        nf text := public.md_like_escape(lower(btrim(coalesce(_from, ''))));
        nt text := public.md_like_escape(lower(btrim(coalesce(_to, ''))));
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('suppliers.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على موردي الخدمات' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.code, p.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         (SELECT c.email FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.email <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         p.is_customer,
         (SELECT jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind, 'title', s.title, 'countries', to_jsonb(s.countries),
                  'route_from', s.route_from, 'route_to', s.route_to, 'notes', s.notes, 'is_active', s.is_active) ORDER BY s.kind, s.created_at)
            FROM public.supplier_services s WHERE s.party_id = p.id AND (s.is_active OR _kind IS NULL))
  FROM public.parties p
  WHERE p.is_supplier AND p.status = 'active'
    AND EXISTS (SELECT 1 FROM public.supplier_services s WHERE s.party_id = p.id AND s.is_active
                  AND (_kind IS NULL OR _kind = '' OR s.kind = _kind)
                  AND (nc = '' OR EXISTS (SELECT 1 FROM unnest(s.countries) x WHERE lower(x) LIKE '%' || nc || '%'))
                  AND (nf = '' OR lower(s.route_from) LIKE '%' || nf || '%')
                  AND (nt = '' OR lower(s.route_to) LIKE '%' || nt || '%'))
    AND (nq = '' OR lower(p.name) LIKE '%' || nq || '%'
         OR EXISTS (SELECT 1 FROM public.supplier_services s WHERE s.party_id = p.id AND lower(s.title) LIKE '%' || nq || '%'))
  ORDER BY p.name
  LIMIT 300;
END $$;

