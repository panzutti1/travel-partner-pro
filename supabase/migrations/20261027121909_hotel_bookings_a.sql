-- Hotel bookings ("حجز فنادق"): a booking-team pipeline on top of reservations.
--
-- Stages (hotel_bookings.stage) and the derived sections shown to the team:
--   awaiting            → «انتظار التأكيد»   (created; names + first payment still needed)
--   hotel_confirmation  → «تأكيد من الفندق»  (paid something, names complete, waiting for the hotel)
--   confirmed           → «حجز مؤكد تحصيل» while money is still due, «حجز مؤكد» when fully paid,
--                          «تسكين» from the check-in day (Cairo time)
--   checked_in          → locked; still due → «تحصيل», overpaid (rooms were reduced) → «مطلوب رد»
--                          for finance, settled → closed «حجز مؤكد»
--   cancelled
--
-- Decisions (from the business owner):
--   * the booking team records payments (deposit or full) themselves: company account + transfer number,
--     or a cashbox + receiver name. These are normal posted receipts that finance can review/reverse.
--   * the booking goes to the hotel only after a payment > 0 and every room has a receiver name.
--   * the same booking team confirms with the hotel and confirms check-in.
--   * reduced rooms after payment → after check-in finance refunds the difference to the customer.
--
-- New permission hotel_bookings.manage: sales, operations, system administrator (roles that can create
-- reservations). Recording a payment is also allowed to finance (receipts.create); refunds are finance only.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('sales','hotel_bookings.manage'), ('operations','hotel_bookings.manage'), ('system_administrator','hotel_bookings.manage')
ON CONFLICT DO NOTHING;

-- 1) hotel cover photo (public bucket so cards load fast)
ALTER TABLE public.accommodations ADD COLUMN cover_path text NOT NULL DEFAULT '' CHECK (length(cover_path) <= 500);

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('hotel-photos', 'hotel-photos', true, 5242880, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY hotel_photos_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'hotel-photos' AND public.access_can('hotels.manage'));
CREATE POLICY hotel_photos_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'hotel-photos');

-- 2) receiver name per room
ALTER TABLE public.reservation_stay_rooms ADD COLUMN guest_names text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.reservation_stay_rooms ADD CONSTRAINT reservation_stay_rooms_guest_names_fit CHECK (cardinality(guest_names) <= qty);

-- 3) pipeline table (one hotel stay per booking)
CREATE TABLE public.hotel_bookings (
  reservation_id uuid PRIMARY KEY REFERENCES public.reservations(id),
  stay_id uuid NOT NULL UNIQUE REFERENCES public.reservation_stays(id),
  stage text NOT NULL DEFAULT 'awaiting' CHECK (stage IN ('awaiting','hotel_confirmation','confirmed','checked_in','cancelled')),
  sent_to_hotel_at timestamptz, sent_to_hotel_by uuid,
  hotel_confirmed_at timestamptz, hotel_confirmed_by uuid,
  checked_in_at timestamptz, checked_in_by uuid,
  refund_document_id uuid REFERENCES public.fin_documents(id),
  refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid
);
CREATE INDEX hotel_bookings_stage_idx ON public.hotel_bookings(stage);
ALTER TABLE public.hotel_bookings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.hotel_bookings FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.hotel_bookings TO authenticated;
GRANT ALL ON public.hotel_bookings TO service_role;
CREATE POLICY hb_read ON public.hotel_bookings FOR SELECT TO authenticated
  USING (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') OR public.access_can('reservations.view'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.hotel_bookings FOR EACH ROW EXECUTE FUNCTION md_private.stamp();

-- 4) after check-in nothing on the reservation can be edited
CREATE OR REPLACE FUNCTION ops_private.res_require_modify(r reservations)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF r.status IN ('cancelled','completed') THEN
    RAISE EXCEPTION 'لا يمكن تعديل حجز ملغى أو مكتمل' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.hotel_bookings b WHERE b.reservation_id = r.id AND b.stage = 'checked_in') THEN
    RAISE EXCEPTION 'تم تسكين هذا الحجز؛ لا يمكن تعديله' USING ERRCODE = '23514';
  END IF;
  IF public.access_can('reservations.edit') THEN RETURN; END IF;
  IF public.access_can('reservations.create') AND r.status = 'draft' AND r.created_by = auth.uid() THEN RETURN; END IF;
  RAISE EXCEPTION 'تعديل هذا الحجز يحتاج صلاحية تعديل الحجوزات' USING ERRCODE = '42501';
END $function$;

-- ---------------------------------------------------------------- helpers
CREATE FUNCTION ops_private.hb_today() RETURNS date LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT (now() AT TIME ZONE 'Africa/Cairo')::date $$;

CREATE FUNCTION ops_private.hb_require() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('hotel_bookings.manage') THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق حجز الفنادق' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION ops_private.hb_can_view() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') OR public.access_can('finance.view')
$$;

-- normalise a JSON array of names to at most _qty trimmed entries
CREATE FUNCTION ops_private.hb_names(_j jsonb, _qty int) RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT coalesce(array_agg(left(btrim(t.x), 120) ORDER BY t.i), '{}')
  FROM jsonb_array_elements_text(CASE WHEN jsonb_typeof(_j) = 'array' THEN _j ELSE '[]'::jsonb END) WITH ORDINALITY t(x, i)
  WHERE t.i <= _qty
$$;

CREATE FUNCTION ops_private.hb_names_complete(_stay uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM public.reservation_stay_rooms rm
    WHERE rm.stay_id = _stay
      AND (cardinality(rm.guest_names) < rm.qty OR EXISTS (SELECT 1 FROM unnest(rm.guest_names) g WHERE btrim(g) = '')))
$$;

-- money of a booking in its stay currency
CREATE FUNCTION ops_private.hb_money(_reservation uuid, OUT currency text, OUT due numeric, OUT paid numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT s.currency::text, fin_private.cust_due(_reservation, s.currency), fin_private.cust_paid(_reservation, s.currency)
  FROM public.hotel_bookings b JOIN public.reservation_stays s ON s.id = b.stay_id
  WHERE b.reservation_id = _reservation
$$;

-- lock the reservation + booking row; check the stage
CREATE FUNCTION ops_private.hb_lock(_reservation uuid, _stages text[]) RETURNS public.hotel_bookings
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM 1 FROM public.reservations WHERE id = _reservation FOR UPDATE;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'حجز الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF NOT (b.stage = ANY (_stages)) THEN
    RAISE EXCEPTION 'لا يمكن تنفيذ هذا الإجراء في مرحلة الحجز الحالية' USING ERRCODE = '23514';
  END IF;
  RETURN b;
END $$;

-- the supplier we buy from: a cost season covering the arrival (the hotel's own account first)
CREATE FUNCTION ops_private.hb_supplier(_hotel uuid, _meal text, _currency text, _check_in date) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT r.supplier_party_id FROM public.stay_rates r JOIN public.accommodations a ON a.id = r.accommodation_id
      WHERE r.accommodation_id = _hotel AND r.kind = 'cost' AND r.status = 'active' AND r.currency = _currency
        AND r.meal_plan = coalesce(_meal, '') AND _check_in BETWEEN r.valid_from AND r.valid_to AND r.supplier_party_id IS NOT NULL
      ORDER BY (r.supplier_party_id = a.supplier_party_id) DESC NULLS LAST, r.created_at DESC LIMIT 1),
    (SELECT supplier_party_id FROM public.accommodations WHERE id = _hotel))
$$;

-- ---------------------------------------------------------------- create
CREATE FUNCTION ops_private.hb_create(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
                                      _rooms jsonb, _customer uuid, _new_customer jsonb, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cust uuid := _customer; nm text; ph text; kind text; cat uuid; dup text; sup uuid; res jsonb; rid uuid; sid uuid;
        item jsonb; clean jsonb := '[]'; lead text := ''; adults int := 0; q int; occ int;
BEGIN
  PERFORM ops_private.hb_require();
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' THEN RAISE EXCEPTION 'اختر الغرف' USING ERRCODE = '22023'; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    q := coalesce((item->>'qty')::int, 0);
    IF q < 0 OR q > 500 THEN RAISE EXCEPTION 'عدد الغرف غير صالح' USING ERRCODE = '22023'; END IF;
    CONTINUE WHEN q = 0;
    SELECT base_occupancy INTO occ FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    adults := adults + q * coalesce(occ, 2);
    clean := clean || jsonb_build_array(jsonb_build_object('room_type_id', item->>'room_type_id', 'qty', q));
    IF lead = '' THEN
      SELECT coalesce(min(n) FILTER (WHERE n <> ''), '') INTO lead FROM unnest(ops_private.hb_names(item->'guest_names', q)) n;
    END IF;
  END LOOP;
  IF jsonb_array_length(clean) = 0 THEN RAISE EXCEPTION 'اختر غرفة واحدة على الأقل' USING ERRCODE = '22023'; END IF;

  IF cust IS NULL THEN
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
    VALUES ('', nm, cat, true, _currency, 'أُضيف من حجز الفنادق')
    RETURNING id INTO cust;
    INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary)
    VALUES (cust, 'reservations', left(nm, 120), left(ph, 40), true);
  END IF;
  IF lead = '' THEN SELECT name INTO lead FROM public.parties WHERE id = cust; END IF;

  sup := ops_private.hb_supplier(_hotel, _meal_plan, _currency, _check_in);
  IF sup IS NULL THEN
    RAISE EXCEPTION 'لا يوجد سعر تكلفة لهذا الفندق في هذه الفترة؛ تواصل مع فريق التعاقدات' USING ERRCODE = '23514';
  END IF;

  res := ops_private.reservation_create(cust, 'direct', left(lead, 200), adults, 0, left(coalesce(_notes, ''), 2000), '', NULL);
  rid := (res->>'id')::uuid;
  sid := ops_private.reservation_add_stay(rid, _hotel, sup, _check_in, _check_out, coalesce(_meal_plan, ''), _currency, clean,
                                          0, NULL, 0, 0, '', '', NULL, '');
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    CONTINUE WHEN coalesce((item->>'qty')::int, 0) = 0;
    UPDATE public.reservation_stay_rooms SET guest_names = ops_private.hb_names(item->'guest_names', qty)
     WHERE stay_id = sid AND room_type_id = (item->>'room_type_id')::uuid;
  END LOOP;
  PERFORM ops_private.reservation_set_status(rid, 'submit', 'حجز فنادق');
  INSERT INTO public.hotel_bookings(reservation_id, stay_id) VALUES (rid, sid);
  PERFORM ops_private.res_event(rid, 'hotel_booking_created', 'stay', sid, '', jsonb_build_object('stage', 'awaiting'));
  RETURN res || jsonb_build_object('customer_id', cust);
END $$;

-- ---------------------------------------------------------------- rooms & names (any stage before check-in)
CREATE FUNCTION ops_private.hb_set_rooms(_reservation uuid, _rooms jsonb, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; r public.reservations; c public.reservation_stay_costs;
        n int; sp jsonb; cp jsonb; item jsonb; rm public.reservation_stay_rooms; rt public.room_types; q int; names text[];
        before jsonb; after jsonb; seen uuid[] := '{}'; grow jsonb := '{}'; alloc jsonb; changed boolean := false;
        rc jsonb; rct jsonb; nc jsonb; tot numeric; ctot numeric; m_before numeric; m_after numeric;
BEGIN
  PERFORM ops_private.hb_require();
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' THEN RAISE EXCEPTION 'قائمة الغرف غير صالحة' USING ERRCODE = '22023'; END IF;
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = b.stay_id FOR UPDATE;
  n := st.check_out - st.check_in;
  rc := coalesce(c.room_costs, '{}'); rct := coalesce(c.room_cost_totals, '{}'); nc := coalesce(c.nightly_cost, '{}');
  SELECT coalesce(jsonb_object_agg(room_type_code, qty), '{}') INTO before FROM public.reservation_stay_rooms WHERE stay_id = st.id;
  m_before := (ops_private.hb_money(_reservation)).due;

  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    SELECT * INTO rt FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    IF rt.id IS NULL THEN RAISE EXCEPTION 'نوع غرفة غير معروف' USING ERRCODE = '23503'; END IF;
    IF rt.id = ANY (seen) THEN RAISE EXCEPTION 'نوع الغرفة % مكرر', rt.name_ar USING ERRCODE = '23505'; END IF;
    seen := seen || rt.id;
    q := coalesce((item->>'qty')::int, 0);
    IF q < 0 OR q > 500 THEN RAISE EXCEPTION 'عدد الغرف غير صالح' USING ERRCODE = '22023'; END IF;
    SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = rt.id FOR UPDATE;
    IF rm.id IS NOT NULL THEN
      names := CASE WHEN item ? 'guest_names' THEN ops_private.hb_names(item->'guest_names', q) ELSE rm.guest_names[1:q] END;
      IF q = 0 THEN
        DELETE FROM public.reservation_stay_rooms WHERE id = rm.id;
        rc := rc - rm.room_type_code; rct := rct - rm.room_type_code; nc := nc - rm.room_type_code;
        changed := true;
      ELSIF q <> rm.qty THEN
        -- keep the price agreed for this room type, scaled to the new number of rooms
        UPDATE public.reservation_stay_rooms SET guest_names = names, qty = q,
               sell_total = round(rm.sell_total / rm.qty * q, 2),
               min_total = CASE WHEN rm.min_total IS NULL THEN NULL ELSE round(rm.min_total / rm.qty * q, 2) END
         WHERE id = rm.id;
        IF rct ? rm.room_type_code THEN
          rct := rct || jsonb_build_object(rm.room_type_code, round((rct->>rm.room_type_code)::numeric / rm.qty * q, 2));
        END IF;
        IF q > rm.qty THEN grow := grow || jsonb_build_object(rt.id::text, q); END IF;
        changed := true;
      ELSE
        UPDATE public.reservation_stay_rooms SET guest_names = names WHERE id = rm.id;
      END IF;
    ELSIF q > 0 THEN
      -- a room type that is not on the booking yet: today's approved sell price and the cost of the same supplier
      IF sp IS NULL THEN
        sp := ops_private.price_summary('sell', st.accommodation_id, NULL, r.customer_party_id, st.meal_plan, st.currency, st.check_in, st.check_out);
        cp := ops_private.price_summary('cost', st.accommodation_id, st.supplier_party_id, NULL, st.meal_plan, st.currency, st.check_in, st.check_out);
      END IF;
      IF NOT coalesce((sp->rt.code->>'complete')::boolean, false) THEN
        RAISE EXCEPTION 'لا يوجد سعر بيع للغرفة % لكل ليالي الإقامة', rt.name_ar USING ERRCODE = '23514';
      END IF;
      IF NOT coalesce((cp->rt.code->>'complete')::boolean, false) THEN
        RAISE EXCEPTION 'لا يوجد سعر تكلفة للغرفة % لكل ليالي الإقامة؛ تواصل مع التعاقدات', rt.name_ar USING ERRCODE = '23514';
      END IF;
      tot := (sp->rt.code->>'total')::numeric; ctot := (cp->rt.code->>'total')::numeric;
      INSERT INTO public.reservation_stay_rooms(stay_id, room_type_id, room_type_code, qty, sell_unit, sell_total, nightly_sell, min_total, guest_names)
      VALUES (st.id, rt.id, rt.code, q, round(tot / n, 2), tot * q,
              (SELECT coalesce(jsonb_agg(jsonb_build_object('date', x->>'date', 'price', (x->>'price')::numeric)), '[]') FROM jsonb_array_elements(sp->rt.code->'nights') x),
              coalesce((sp->rt.code->>'min_total')::numeric, tot) * q,
              ops_private.hb_names(item->'guest_names', q));
      rc := rc || jsonb_build_object(rt.code, round(ctot / n, 2));
      rct := rct || jsonb_build_object(rt.code, ctot * q);
      nc := nc || jsonb_build_object(rt.code, cp->rt.code->'nights');
      grow := grow || jsonb_build_object(rt.id::text, q);
      changed := true;
    END IF;
  END LOOP;

  IF NOT EXISTS (SELECT 1 FROM public.reservation_stay_rooms WHERE stay_id = st.id) THEN
    RAISE EXCEPTION 'الحجز يجب أن يحتوي غرفة واحدة على الأقل؛ لإلغاء الحجز استخدم الإلغاء' USING ERRCODE = '23514';
  END IF;
  IF grow <> '{}'::jsonb THEN
    alloc := ops_private.take_allotment(st.accommodation_id, grow, st.check_in, st.check_out, st.id);
    IF jsonb_array_length(alloc->'overbooked') > 0 AND NOT public.access_can('reservations.approve') THEN
      RAISE EXCEPTION 'لا توجد غرف متاحة كافية: % ليلة % (المتاح %، المطلوب %)',
        alloc->'overbooked'->0->>'code', alloc->'overbooked'->0->>'date', alloc->'overbooked'->0->>'available', alloc->'overbooked'->0->>'requested'
        USING ERRCODE = '23514';
    END IF;
  END IF;
  IF changed THEN
    IF btrim(coalesce(_reason, '')) = '' AND b.stage <> 'awaiting' THEN
      RAISE EXCEPTION 'اكتب سبب تعديل الغرف' USING ERRCODE = '23514';
    END IF;
    UPDATE public.reservation_stay_costs SET room_costs = rc, room_cost_totals = rct, nightly_cost = nc WHERE stay_id = st.id;
    SELECT coalesce(jsonb_object_agg(room_type_code, qty), '{}') INTO after FROM public.reservation_stay_rooms WHERE stay_id = st.id;
    UPDATE public.reservations SET adults = (SELECT coalesce(sum(rm2.qty * coalesce(t.base_occupancy, 2)), 0)
                                              FROM public.reservation_stay_rooms rm2 JOIN public.room_types t ON t.id = rm2.room_type_id
                                              WHERE rm2.stay_id = st.id)
     WHERE id = _reservation;
    m_after := (ops_private.hb_money(_reservation)).due;
    PERFORM ops_private.res_event(_reservation, 'rooms_changed', 'stay', st.id, coalesce(_reason, ''),
      jsonb_build_object('before', before, 'after', after, 'due_before', m_before, 'due_after', m_after, 'stage', b.stage));
  ELSE
    PERFORM ops_private.res_event(_reservation, 'guest_names_saved', 'stay', st.id, '', '{}');
  END IF;
  RETURN jsonb_build_object('changed', changed, 'due', (ops_private.hb_money(_reservation)).due);
END $$;

-- ---------------------------------------------------------------- payments (booking team or finance)
CREATE FUNCTION ops_private.hb_record_payment(_key uuid, _reservation uuid, _amount numeric, _account uuid, _method uuid,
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
  SELECT currency INTO cur FROM public.reservation_stays WHERE id = b.stay_id;
  a := fin_private.active_account(_account, cur);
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
                              btrim(coalesce(_notes, '') || ' — حجز فندق ' || r.ref), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  PERFORM fin_private.alloc(d, r.id, d.amount, 'دفعة حجز فندق');
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- stage moves
CREATE FUNCTION ops_private.hb_send_to_hotel(_reservation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل الإرسال للفندق' USING ERRCODE = '23514';
  END IF;
  IF (ops_private.hb_money(_reservation)).paid <= 0 THEN
    RAISE EXCEPTION 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق' USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'sent_to_hotel', 'stay', b.stay_id, '', '{}');
END $$;

CREATE FUNCTION ops_private.hb_hotel_confirm(_reservation uuid, _confirmation_no text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['hotel_confirmation']);
  IF btrim(coalesce(_confirmation_no, '')) = '' THEN RAISE EXCEPTION 'أدخل رقم تأكيد الفندق' USING ERRCODE = '23514'; END IF;
  UPDATE public.reservation_stays SET status = 'confirmed', hotel_confirmation_no = left(btrim(_confirmation_no), 80), confirmed_at = now()
   WHERE id = b.stay_id AND status = 'requested';
  UPDATE public.hotel_bookings SET stage = 'confirmed', hotel_confirmed_at = now(), hotel_confirmed_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'line_confirmed', 'stay', b.stay_id, '',
    jsonb_build_object('from', 'requested', 'to', 'confirmed', 'confirmation_no', btrim(_confirmation_no)));
  PERFORM ops_private.res_refresh(_reservation);
END $$;

CREATE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['confirmed']);
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  IF st.check_in > ops_private.hb_today() THEN
    RAISE EXCEPTION 'التسكين يبدأ يوم الوصول (%)', st.check_in USING ERRCODE = '23514';
  END IF;
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل تأكيد التسكين' USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'checked_in', 'stay', b.stay_id, coalesce(_note, ''),
    (SELECT jsonb_build_object('rooms', jsonb_object_agg(room_type_code, qty)) FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id));
END $$;

CREATE FUNCTION ops_private.hb_cancel(_reservation uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  IF (ops_private.hb_money(_reservation)).paid > 0 THEN
    RAISE EXCEPTION 'تم تسجيل دفعة على الحجز؛ الإلغاء بعد الدفع يتم من إدارة الحجوزات والمالية' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservation_stays SET status = 'cancelled', cancel_reason = btrim(_reason), cancelled_at = now() WHERE id = b.stay_id;
  UPDATE public.reservations SET status = 'cancelled', cancel_reason = btrim(_reason), cancelled_at = now(), cancelled_by = auth.uid()
   WHERE id = _reservation;
  UPDATE public.hotel_bookings SET stage = 'cancelled' WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'cancelled', NULL, NULL, btrim(_reason), jsonb_build_object('from', 'awaiting'));
END $$;

-- ---------------------------------------------------------------- refund of the overpaid part (finance, after check-in)
CREATE FUNCTION ops_private.hb_refund(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text,
                                      _counterparty text, _doc_date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; src public.fin_documents; a public.cash_accounts; r public.reservations; b public.hotel_bookings;
        mon record; excess numeric; remaining numeric; al public.fin_allocations;
BEGIN
  PERFORM fin_private.require('receipts.create', 'رد المبالغ للعملاء من المالية');
  d := fin_private.existing(_key, 'customer_refund');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, 'customer');
  b := ops_private.hb_lock(_reservation, ARRAY['checked_in']);
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  excess := mon.paid - mon.due;
  IF excess <= 0 THEN RAISE EXCEPTION 'لا يوجد مبلغ زائد لرده على هذا الحجز' USING ERRCODE = '23514'; END IF;
  a := fin_private.active_account(_account, mon.currency);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);

  -- free the overpaid part from the latest receipts, keep the rest allocated
  remaining := excess;
  FOR al IN SELECT * FROM public.fin_allocations
             WHERE reservation_id = r.id AND side = 'customer' AND status = 'active' AND currency = mon.currency
             ORDER BY created_at DESC FOR UPDATE LOOP
    EXIT WHEN remaining <= 0;
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'رد الزيادة للعميل بعد تقليل الغرف'
     WHERE id = al.id;
    IF al.amount > remaining THEN
      SELECT * INTO src FROM public.fin_documents WHERE id = al.document_id;
      PERFORM fin_private.alloc(src, r.id, al.amount - remaining, 'إعادة تخصيص بعد رد الزيادة');
      remaining := 0;
    ELSE
      remaining := remaining - al.amount;
    END IF;
  END LOOP;
  IF remaining > 0 THEN
    RAISE EXCEPTION 'جزء من الزيادة مسجل كدفع مباشر للفندق؛ راجعه من شاشة السندات' USING ERRCODE = '23514';
  END IF;

  d := fin_private.insert_doc(_key, 'customer_refund', 'posted', r.customer_party_id, NULL, a.id, NULL, _method, a.currency, excess,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _counterparty,
                              btrim(coalesce(_notes, '') || ' — رد زيادة حجز فندق ' || r.ref), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  UPDATE public.hotel_bookings SET refund_document_id = d.id, refunded_at = now() WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'refund_paid', NULL, NULL, '',
    jsonb_build_object('document', d.ref, 'amount', excess, 'currency', a.currency));
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- reads
-- hotel cards: cover, location, phone, "from" price, meal plans/currencies and room types on sale
CREATE FUNCTION ops_private.hb_catalog() RETURNS TABLE(
  id uuid, name text, stars smallint, destination text, governorate text, governorate_id uuid, destination_id uuid,
  address text, phone text, cover_path text, from_price numeric, from_currency text, offers jsonb, room_types jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := ops_private.hb_today();
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('rates.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية عرض الفنادق للحجز' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH s AS (
    SELECT r.id AS rid, r.accommodation_id AS hid, r.meal_plan, r.currency::text AS cur
    FROM public.stay_rates r
    WHERE r.kind = 'sell' AND r.status = 'active' AND r.customer_party_id IS NULL AND r.category_id IS NULL AND r.valid_to >= today
  ), p AS (
    SELECT s.hid, s.cur, least(rr.weekday_price, coalesce(rr.weekend_price, rr.weekday_price)) AS price, rr.room_type_id
    FROM s JOIN public.stay_rate_rooms rr ON rr.rate_id = s.rid
  )
  SELECT a.id, a.name, a.stars, d.name, g.name, g.id, d.id, a.address, a.phone, a.cover_path,
         (SELECT min(p.price) FROM p WHERE p.hid = a.id),
         (SELECT p.cur FROM p WHERE p.hid = a.id ORDER BY p.price LIMIT 1),
         coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('meal_plan', s.meal_plan, 'currency', s.cur)) FROM s WHERE s.hid = a.id), '[]'),
         coalesce((SELECT jsonb_agg(jsonb_build_object('id', t.id, 'code', t.code, 'name', t.name_ar, 'occupancy', t.base_occupancy) ORDER BY t.sort_order)
                   FROM public.room_types t WHERE t.id IN (SELECT p.room_type_id FROM p WHERE p.hid = a.id)), '[]')
  FROM public.accommodations a
  LEFT JOIN public.destinations d ON d.id = a.destination_id
  LEFT JOIN public.governorates g ON g.id = d.governorate_id
  WHERE a.status = 'active'
  ORDER BY (SELECT min(p.price) FROM p WHERE p.hid = a.id) IS NULL, a.name;
END $$;

-- accounts the booking team may record money into (they can't open the cash-accounts screen)
CREATE FUNCTION ops_private.hb_accounts() RETURNS TABLE(id uuid, name text, kind text, currency text, bank_name text, account_number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT c.id, c.name, c.kind, c.currency::text, c.bank_name,
                      CASE WHEN length(c.account_number) > 4 THEN '…' || right(c.account_number, 4) ELSE c.account_number END
               FROM public.cash_accounts c WHERE c.is_active AND c.kind <> 'card_terminal' ORDER BY c.kind, c.name;
END $$;

-- one row per booking with the section it belongs to
CREATE FUNCTION ops_private.hb_board(_q text) RETURNS TABLE(
  reservation_id uuid, ref text, stage text, section text, created_at timestamptz, created_by_name text,
  customer_id uuid, customer_name text, customer_phone text, hotel_id uuid, hotel_name text, cover_path text,
  check_in date, check_out date, nights int, meal_plan text, rooms jsonb, rooms_count int, names_complete boolean,
  currency text, due numeric, paid numeric, outstanding numeric, hotel_confirmation_no text, checked_in_at timestamptz,
  refunded_at timestamptz)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE today date := ops_private.hb_today(); nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على حجوزات الفنادق' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  WITH x AS (
    SELECT b.*, r.ref AS rref, r.customer_party_id, r.created_at AS rcreated, r.created_by AS rcreator, s.accommodation_id, s.check_in AS ci,
           s.check_out AS co, s.meal_plan AS mp, s.currency::text AS cur, s.hotel_confirmation_no AS hcn,
           fin_private.cust_due(r.id, s.currency) AS d, fin_private.cust_paid(r.id, s.currency) AS p
    FROM public.hotel_bookings b
    JOIN public.reservations r ON r.id = b.reservation_id
    JOIN public.reservation_stays s ON s.id = b.stay_id
  )
  SELECT x.reservation_id, x.rref, x.stage,
         CASE WHEN x.stage = 'awaiting' THEN 'awaiting'
              WHEN x.stage = 'hotel_confirmation' THEN 'hotel'
              WHEN x.stage = 'cancelled' THEN 'cancelled'
              WHEN x.stage = 'confirmed' AND x.ci <= today THEN 'checkin'
              WHEN x.d - x.p > 0 THEN 'collect'
              WHEN x.stage = 'checked_in' AND x.d - x.p < 0 THEN 'refund'
              WHEN x.stage = 'checked_in' THEN 'done'
              ELSE 'confirmed' END,
         x.rcreated, pr.full_name, x.customer_party_id, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         x.accommodation_id, h.name, h.cover_path, x.ci, x.co, x.co - x.ci, x.mp,
         (SELECT coalesce(jsonb_agg(jsonb_build_object('code', rm.room_type_code, 'name', t.name_ar, 'qty', rm.qty) ORDER BY t.sort_order), '[]')
            FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = x.stay_id),
         (SELECT coalesce(sum(rm.qty), 0)::int FROM public.reservation_stay_rooms rm WHERE rm.stay_id = x.stay_id),
         ops_private.hb_names_complete(x.stay_id),
         x.cur, x.d, x.p, x.d - x.p, x.hcn, x.checked_in_at, x.refunded_at
  FROM x
  JOIN public.parties pa ON pa.id = x.customer_party_id
  JOIN public.accommodations h ON h.id = x.accommodation_id
  LEFT JOIN public.profiles pr ON pr.id = x.rcreator
  WHERE nq = '' OR lower(x.rref) LIKE '%' || nq || '%' OR lower(pa.name) LIKE '%' || nq || '%' OR lower(h.name) LIKE '%' || nq || '%'
     OR EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = pa.id AND c.phone LIKE '%' || nq || '%')
     OR EXISTS (SELECT 1 FROM public.reservation_stay_rooms rm, unnest(rm.guest_names) g WHERE rm.stay_id = x.stay_id AND lower(g) LIKE '%' || nq || '%')
  ORDER BY x.ci, x.rcreated DESC
  LIMIT 500;
END $$;

CREATE FUNCTION ops_private.hb_detail(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; s public.reservation_stays; mon record; out jsonb;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على حجوزات الفنادق' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'حجز الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  SELECT jsonb_build_object(
    'reservation_id', r.id, 'ref', r.ref, 'stage', b.stage, 'notes', r.notes, 'created_at', r.created_at,
    'created_by_name', (SELECT full_name FROM public.profiles WHERE id = r.created_by),
    'customer', (SELECT jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                   'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1))
                 FROM public.parties p WHERE p.id = r.customer_party_id),
    'hotel', (SELECT jsonb_build_object('id', h.id, 'name', h.name, 'phone', h.phone, 'address', h.address, 'cover_path', h.cover_path)
              FROM public.accommodations h WHERE h.id = s.accommodation_id),
    'check_in', s.check_in, 'check_out', s.check_out, 'nights', s.check_out - s.check_in, 'meal_plan', s.meal_plan,
    'currency', mon.currency, 'due', mon.due, 'paid', mon.paid, 'outstanding', mon.due - mon.paid,
    'hotel_confirmation_no', s.hotel_confirmation_no, 'today', ops_private.hb_today(),
    'names_complete', ops_private.hb_names_complete(s.id),
    'sent_to_hotel_at', b.sent_to_hotel_at, 'hotel_confirmed_at', b.hotel_confirmed_at, 'checked_in_at', b.checked_in_at,
    'refunded_at', b.refunded_at,
    'rooms', (SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', rm.room_type_id, 'code', rm.room_type_code, 'name', t.name_ar,
                      'qty', rm.qty, 'unit_total', round(rm.sell_total / rm.qty, 2), 'per_night', rm.sell_unit, 'total', rm.sell_total,
                      'guest_names', to_jsonb(rm.guest_names)) ORDER BY t.sort_order), '[]')
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = s.id),
    'payments', (SELECT coalesce(jsonb_agg(jsonb_build_object('ref', d.ref, 'date', d.doc_date, 'amount', al.amount, 'currency', al.currency,
                      'account', ca.name, 'account_kind', ca.kind, 'method', pm.name_ar, 'transfer_ref', d.transfer_ref,
                      'receiver', d.counterparty_name, 'by', pr.full_name, 'created_at', al.created_at) ORDER BY al.created_at), '[]')
                 FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
                 LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
                 LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
                 LEFT JOIN public.profiles pr ON pr.id = d.created_by
                 WHERE al.reservation_id = r.id AND al.side IN ('customer','direct') AND al.status = 'active'),
    'refund', (SELECT jsonb_build_object('ref', d.ref, 'date', d.doc_date, 'amount', d.amount, 'account', ca.name, 'transfer_ref', d.transfer_ref)
               FROM public.fin_documents d LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id WHERE d.id = b.refund_document_id),
    'events', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', e.event, 'reason', e.reason, 'details', e.details,
                      'at', e.created_at, 'by', pr.full_name) ORDER BY e.created_at DESC), '[]')
               FROM public.reservation_events e LEFT JOIN public.profiles pr ON pr.id = e.actor_id WHERE e.reservation_id = r.id)
  ) INTO out;
  RETURN out;
END $$;

-- ---------------------------------------------------------------- grants + public wrappers
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ops_private.hb_today()', 'ops_private.hb_require()', 'ops_private.hb_can_view()', 'ops_private.hb_names(jsonb, integer)',
    'ops_private.hb_names_complete(uuid)', 'ops_private.hb_money(uuid)', 'ops_private.hb_lock(uuid, text[])',
    'ops_private.hb_supplier(uuid, text, text, date)',
    'ops_private.hb_create(uuid, date, date, text, text, jsonb, uuid, jsonb, text)', 'ops_private.hb_set_rooms(uuid, jsonb, text)',
    'ops_private.hb_record_payment(uuid, uuid, numeric, uuid, uuid, text, text, date, text)',
    'ops_private.hb_send_to_hotel(uuid)', 'ops_private.hb_hotel_confirm(uuid, text)', 'ops_private.hb_check_in(uuid, text)',
    'ops_private.hb_cancel(uuid, text)', 'ops_private.hb_refund(uuid, uuid, uuid, uuid, text, text, date, text)',
    'ops_private.hb_catalog()', 'ops_private.hb_accounts()', 'ops_private.hb_board(text)', 'ops_private.hb_detail(uuid)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

CREATE FUNCTION public.hotel_booking_create(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
  _rooms jsonb, _customer uuid DEFAULT NULL, _new_customer jsonb DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.hb_create(_hotel, _check_in, _check_out, _meal_plan, _currency, _rooms, _customer, _new_customer, _notes) $$;

CREATE FUNCTION public.hotel_booking_set_rooms(_reservation uuid, _rooms jsonb, _reason text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_set_rooms(_reservation, _rooms, _reason) $$;

CREATE FUNCTION public.hotel_booking_record_payment(_key uuid, _reservation uuid, _amount numeric, _account uuid, _method uuid,
  _transfer_ref text DEFAULT '', _receiver text DEFAULT '', _doc_date date DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.hb_record_payment(_key, _reservation, _amount, _account, _method, _transfer_ref, _receiver, _doc_date, _notes) $$;

CREATE FUNCTION public.hotel_booking_send_to_hotel(_reservation uuid) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_send_to_hotel(_reservation) $$;

CREATE FUNCTION public.hotel_booking_hotel_confirm(_reservation uuid, _confirmation_no text) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_hotel_confirm(_reservation, _confirmation_no) $$;

CREATE FUNCTION public.hotel_booking_check_in(_reservation uuid, _note text DEFAULT '') RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_check_in(_reservation, _note) $$;

CREATE FUNCTION public.hotel_booking_cancel(_reservation uuid, _reason text) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_cancel(_reservation, _reason) $$;

CREATE FUNCTION public.hotel_booking_refund(_key uuid, _reservation uuid, _account uuid, _method uuid, _transfer_ref text DEFAULT '',
  _counterparty text DEFAULT '', _doc_date date DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.hb_refund(_key, _reservation, _account, _method, _transfer_ref, _counterparty, _doc_date, _notes) $$;

CREATE FUNCTION public.hotel_booking_catalog() RETURNS TABLE(
  id uuid, name text, stars smallint, destination text, governorate text, governorate_id uuid, destination_id uuid,
  address text, phone text, cover_path text, from_price numeric, from_currency text, offers jsonb, room_types jsonb)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.hb_catalog() $$;

CREATE FUNCTION public.hotel_booking_accounts() RETURNS TABLE(id uuid, name text, kind text, currency text, bank_name text, account_number text)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.hb_accounts() $$;

CREATE FUNCTION public.hotel_booking_board(_q text DEFAULT '') RETURNS TABLE(
  reservation_id uuid, ref text, stage text, section text, created_at timestamptz, created_by_name text,
  customer_id uuid, customer_name text, customer_phone text, hotel_id uuid, hotel_name text, cover_path text,
  check_in date, check_out date, nights int, meal_plan text, rooms jsonb, rooms_count int, names_complete boolean,
  currency text, due numeric, paid numeric, outstanding numeric, hotel_confirmation_no text, checked_in_at timestamptz,
  refunded_at timestamptz)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.hb_board(_q) $$;

CREATE FUNCTION public.hotel_booking_detail(_reservation uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_detail(_reservation) $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.hotel_booking_create(uuid, date, date, text, text, jsonb, uuid, jsonb, text)',
    'public.hotel_booking_set_rooms(uuid, jsonb, text)',
    'public.hotel_booking_record_payment(uuid, uuid, numeric, uuid, uuid, text, text, date, text)',
    'public.hotel_booking_send_to_hotel(uuid)', 'public.hotel_booking_hotel_confirm(uuid, text)',
    'public.hotel_booking_check_in(uuid, text)', 'public.hotel_booking_cancel(uuid, text)',
    'public.hotel_booking_refund(uuid, uuid, uuid, uuid, text, text, date, text)',
    'public.hotel_booking_catalog()', 'public.hotel_booking_accounts()', 'public.hotel_booking_board(text)',
    'public.hotel_booking_detail(uuid)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
