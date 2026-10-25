-- Phase 3B (3/3): line status, amendments, costs, reservation status, guests, search, public wrappers.

-- ---------------------------------------------------------------- line status
-- requested → confirmed (stays need the hotel confirmation number) → completed
-- requested/confirmed → cancelled (reason; optional customer fee and supplier penalty)
-- confirmed → no_show
CREATE FUNCTION ops_private.reservation_line_status(_kind text, _line uuid, _status text, _confirmation_no text, _reason text,
                                                    _cancel_fee numeric, _cancel_fee_cost numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; cur text; r public.reservations;
BEGIN
  IF _kind = 'stay' THEN SELECT reservation_id, status INTO rid, cur FROM public.reservation_stays WHERE id = _line;
  ELSIF _kind = 'transfer' THEN SELECT reservation_id, status INTO rid, cur FROM public.reservation_transfers WHERE id = _line;
  ELSIF _kind = 'extra' THEN SELECT reservation_id, status INTO rid, cur FROM public.reservation_extras WHERE id = _line;
  END IF;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  IF r.status IN ('draft','cancelled','completed') THEN
    RAISE EXCEPTION 'تغيير حالة البنود متاح بعد إرسال الحجز وقبل إغلاقه' USING ERRCODE = '23514';
  END IF;
  IF _status = 'cancelled' THEN
    IF NOT public.access_can('reservations.cancel') THEN RAISE EXCEPTION 'إلغاء البنود يحتاج صلاحية الإلغاء' USING ERRCODE = '42501'; END IF;
    IF cur = 'confirmed' AND NOT public.access_can('cancellations.approve') THEN
      RAISE EXCEPTION 'إلغاء بند مؤكد يحتاج اعتماد الإلغاء' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT public.access_can('reservations.edit') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية تعديل الحجوزات' USING ERRCODE = '42501';
  END IF;
  IF NOT ((cur = 'requested' AND _status IN ('confirmed','cancelled'))
       OR (cur = 'confirmed' AND _status IN ('completed','cancelled','no_show','requested'))) THEN
    RAISE EXCEPTION 'لا يمكن تغيير الحالة من % إلى %', cur, _status USING ERRCODE = '23514';
  END IF;
  IF _status IN ('cancelled','no_show','requested') AND btrim(coalesce(_reason,'')) = '' THEN
    RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '23514';
  END IF;
  IF _status = 'confirmed' AND _kind = 'stay' AND btrim(coalesce(_confirmation_no,'')) = '' THEN
    RAISE EXCEPTION 'أدخل رقم تأكيد الفندق' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_cancel_fee,0) < 0 OR coalesce(_cancel_fee_cost,0) < 0 THEN RAISE EXCEPTION 'رسوم غير صالحة' USING ERRCODE = '22023'; END IF;
  IF coalesce(_cancel_fee_cost,0) > 0 AND NOT public.access_can('supplier_costs.view') THEN
    RAISE EXCEPTION 'غرامة المورد يسجلها من لديه صلاحية التكاليف' USING ERRCODE = '42501';
  END IF;

  IF _kind = 'stay' THEN
    UPDATE public.reservation_stays SET status = _status,
      hotel_confirmation_no = CASE WHEN _status = 'confirmed' THEN btrim(_confirmation_no) ELSE hotel_confirmation_no END,
      confirmed_at = CASE WHEN _status = 'confirmed' THEN now() WHEN _status = 'requested' THEN NULL ELSE confirmed_at END,
      cancel_reason = CASE WHEN _status = 'cancelled' THEN _reason ELSE cancel_reason END,
      cancel_fee = CASE WHEN _status = 'cancelled' THEN coalesce(_cancel_fee,0) ELSE cancel_fee END,
      cancelled_at = CASE WHEN _status = 'cancelled' THEN now() ELSE cancelled_at END
    WHERE id = _line;
    IF _status = 'cancelled' THEN UPDATE public.reservation_stay_costs SET cancel_fee_cost = coalesce(_cancel_fee_cost,0) WHERE stay_id = _line; END IF;
  ELSIF _kind = 'transfer' THEN
    UPDATE public.reservation_transfers SET status = _status,
      confirmation_no = CASE WHEN _status = 'confirmed' THEN coalesce(btrim(_confirmation_no),'') ELSE confirmation_no END,
      confirmed_at = CASE WHEN _status = 'confirmed' THEN now() WHEN _status = 'requested' THEN NULL ELSE confirmed_at END,
      cancel_reason = CASE WHEN _status = 'cancelled' THEN _reason ELSE cancel_reason END,
      cancel_fee = CASE WHEN _status = 'cancelled' THEN coalesce(_cancel_fee,0) ELSE cancel_fee END,
      cancelled_at = CASE WHEN _status = 'cancelled' THEN now() ELSE cancelled_at END
    WHERE id = _line;
    IF _status = 'cancelled' THEN UPDATE public.reservation_transfer_costs SET cancel_fee_cost = coalesce(_cancel_fee_cost,0) WHERE transfer_id = _line; END IF;
  ELSE
    UPDATE public.reservation_extras SET status = _status,
      confirmation_no = CASE WHEN _status = 'confirmed' THEN coalesce(btrim(_confirmation_no),'') ELSE confirmation_no END,
      confirmed_at = CASE WHEN _status = 'confirmed' THEN now() WHEN _status = 'requested' THEN NULL ELSE confirmed_at END,
      cancel_reason = CASE WHEN _status = 'cancelled' THEN _reason ELSE cancel_reason END,
      cancel_fee = CASE WHEN _status = 'cancelled' THEN coalesce(_cancel_fee,0) ELSE cancel_fee END,
      cancelled_at = CASE WHEN _status = 'cancelled' THEN now() ELSE cancelled_at END
    WHERE id = _line;
    IF _status = 'cancelled' THEN UPDATE public.reservation_extra_costs SET cancel_fee_cost = coalesce(_cancel_fee_cost,0) WHERE extra_id = _line; END IF;
  END IF;
  PERFORM ops_private.res_event(rid, 'line_' || _status, _kind, _line, coalesce(_reason,''),
    jsonb_build_object('from', cur, 'to', _status, 'confirmation_no', coalesce(_confirmation_no,''), 'cancel_fee', coalesce(_cancel_fee,0)));
  PERFORM ops_private.res_refresh(rid);
END $$;

-- ---------------------------------------------------------------- sell amendments
-- _values: stay {"rooms": {"DBL": n}, "child_sell_unit": n, "sell_adjustment": n, "adjustment_reason": t}
--          transfer {"sell_per_seat": n, "sell_adjustment": n, "adjustment_reason": t}
--          extra {"sell_unit": n}
CREATE FUNCTION ops_private.reservation_amend_sell(_kind text, _line uuid, _values jsonb, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.reservations; before jsonb; after jsonb; lowered boolean := false; k text; v numeric; old numeric;
BEGIN
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب تعديل السعر' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN SELECT reservation_id INTO rid FROM public.reservation_stays WHERE id = _line AND status <> 'cancelled';
  ELSIF _kind = 'transfer' THEN SELECT reservation_id INTO rid FROM public.reservation_transfers WHERE id = _line AND status <> 'cancelled';
  ELSIF _kind = 'extra' THEN SELECT reservation_id INTO rid FROM public.reservation_extras WHERE id = _line AND status <> 'cancelled';
  END IF;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود أو ملغى' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  PERFORM ops_private.res_require_modify(r);

  IF _kind = 'stay' THEN
    SELECT jsonb_build_object('rooms', (SELECT jsonb_object_agg(room_type_code, sell_unit) FROM public.reservation_stay_rooms WHERE stay_id = _line),
                              'child_sell_unit', s.child_sell_unit, 'sell_adjustment', s.sell_adjustment)
      INTO before FROM public.reservation_stays s WHERE s.id = _line;
    FOR k IN SELECT jsonb_object_keys(coalesce(_values->'rooms','{}')) LOOP
      v := (_values->'rooms'->>k)::numeric;
      SELECT sell_unit INTO old FROM public.reservation_stay_rooms WHERE stay_id = _line AND room_type_code = k;
      IF old IS NULL THEN RAISE EXCEPTION 'نوع الغرفة % غير موجود في البند', k USING ERRCODE = '23503'; END IF;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      IF v < old THEN lowered := true; END IF;
      UPDATE public.reservation_stay_rooms SET sell_unit = v WHERE stay_id = _line AND room_type_code = k;
    END LOOP;
    IF _values ? 'child_sell_unit' THEN
      v := (_values->>'child_sell_unit')::numeric;
      IF v < (before->>'child_sell_unit')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_stays SET child_sell_unit = v WHERE id = _line;
    END IF;
    IF _values ? 'sell_adjustment' THEN
      v := (_values->>'sell_adjustment')::numeric;
      IF v < (before->>'sell_adjustment')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_stays SET sell_adjustment = v, adjustment_reason = coalesce(_values->>'adjustment_reason', _reason) WHERE id = _line;
    END IF;
    UPDATE public.reservation_stays SET price_note = _reason WHERE id = _line;
    SELECT jsonb_build_object('rooms', (SELECT jsonb_object_agg(room_type_code, sell_unit) FROM public.reservation_stay_rooms WHERE stay_id = _line),
                              'child_sell_unit', s.child_sell_unit, 'sell_adjustment', s.sell_adjustment)
      INTO after FROM public.reservation_stays s WHERE s.id = _line;
  ELSIF _kind = 'transfer' THEN
    SELECT jsonb_build_object('sell_per_seat', sell_per_seat, 'sell_adjustment', sell_adjustment) INTO before FROM public.reservation_transfers WHERE id = _line;
    IF _values ? 'sell_per_seat' THEN
      v := (_values->>'sell_per_seat')::numeric;
      IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
      IF v < (before->>'sell_per_seat')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_transfers SET sell_per_seat = v WHERE id = _line;
    END IF;
    IF _values ? 'sell_adjustment' THEN
      v := (_values->>'sell_adjustment')::numeric;
      IF v < (before->>'sell_adjustment')::numeric THEN lowered := true; END IF;
      UPDATE public.reservation_transfers SET sell_adjustment = v, adjustment_reason = coalesce(_values->>'adjustment_reason', _reason) WHERE id = _line;
    END IF;
    UPDATE public.reservation_transfers SET price_note = _reason WHERE id = _line;
    SELECT jsonb_build_object('sell_per_seat', sell_per_seat, 'sell_adjustment', sell_adjustment) INTO after FROM public.reservation_transfers WHERE id = _line;
  ELSE
    SELECT jsonb_build_object('sell_unit', sell_unit) INTO before FROM public.reservation_extras WHERE id = _line;
    v := (_values->>'sell_unit')::numeric;
    IF v IS NULL OR v < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
    IF v < (before->>'sell_unit')::numeric THEN lowered := true; END IF;
    UPDATE public.reservation_extras SET sell_unit = v WHERE id = _line;
    after := jsonb_build_object('sell_unit', v);
  END IF;
  IF lowered AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'تخفيض السعر يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
  END IF;
  PERFORM ops_private.res_event(rid, 'sell_amended', _kind, _line, _reason, jsonb_build_object('before', before, 'after', after));
END $$;

-- Cost recording / amendment (contracting or finance). Logged to audit_log by the table trigger.
-- stay {"rooms": {"DBL": n}, "child_cost_unit": n, "cost_adjustment": n}; transfer {"cost_per_seat": n, "cost_adjustment": n}; extra {"cost_unit": n}
CREATE FUNCTION ops_private.reservation_set_cost(_kind text, _line uuid, _values jsonb, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.reservations; k text;
BEGIN
  IF NOT (public.access_can('supplier_costs.view') AND (public.access_can('rates.manage') OR public.access_can('reservations.edit'))) THEN
    RAISE EXCEPTION 'تسجيل التكلفة متاح لمن لديه صلاحية التكاليف' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب تسجيل أو تعديل التكلفة' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN SELECT reservation_id INTO rid FROM public.reservation_stays WHERE id = _line;
  ELSIF _kind = 'transfer' THEN SELECT reservation_id INTO rid FROM public.reservation_transfers WHERE id = _line;
  ELSIF _kind = 'extra' THEN SELECT reservation_id INTO rid FROM public.reservation_extras WHERE id = _line;
  END IF;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  IF r.status = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغى' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN
    FOR k IN SELECT jsonb_object_keys(coalesce(_values->'rooms','{}')) LOOP
      IF NOT EXISTS (SELECT 1 FROM public.reservation_stay_rooms WHERE stay_id = _line AND room_type_code = k) THEN
        RAISE EXCEPTION 'نوع الغرفة % غير موجود في البند', k USING ERRCODE = '23503';
      END IF;
      IF jsonb_typeof(_values->'rooms'->k) <> 'number' OR (_values->'rooms'->>k)::numeric < 0 THEN RAISE EXCEPTION 'تكلفة غير صالحة' USING ERRCODE = '22023'; END IF;
    END LOOP;
    UPDATE public.reservation_stay_costs SET
      room_costs = room_costs || coalesce(_values->'rooms','{}'),
      child_cost_unit = coalesce((_values->>'child_cost_unit')::numeric, child_cost_unit),
      cost_adjustment = coalesce((_values->>'cost_adjustment')::numeric, cost_adjustment),
      cost_source = 'manual', cost_note = _reason
    WHERE stay_id = _line;
  ELSIF _kind = 'transfer' THEN
    INSERT INTO public.reservation_transfer_costs(transfer_id, cost_source, cost_per_seat, cost_adjustment, cost_note)
    VALUES (_line, 'manual', coalesce((_values->>'cost_per_seat')::numeric, 0), coalesce((_values->>'cost_adjustment')::numeric, 0), _reason)
    ON CONFLICT (transfer_id) DO UPDATE SET cost_source = 'manual',
      cost_per_seat = coalesce((_values->>'cost_per_seat')::numeric, reservation_transfer_costs.cost_per_seat),
      cost_adjustment = coalesce((_values->>'cost_adjustment')::numeric, reservation_transfer_costs.cost_adjustment),
      cost_note = _reason;
  ELSE
    INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cost_note)
    VALUES (_line, coalesce((_values->>'cost_unit')::numeric, 0), _reason)
    ON CONFLICT (extra_id) DO UPDATE SET cost_unit = coalesce((_values->>'cost_unit')::numeric, reservation_extra_costs.cost_unit), cost_note = _reason;
  END IF;
  PERFORM ops_private.res_event(rid, 'cost_recorded', _kind, _line, _reason, '{}');
END $$;

-- ---------------------------------------------------------------- reservation status
CREATE FUNCTION ops_private.reservation_set_status(_id uuid, _action text, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations := ops_private.res_lock(_id); open_lines int; future int;
BEGIN
  IF _action = 'submit' THEN
    PERFORM ops_private.res_require_modify(r);
    IF r.status <> 'draft' THEN RAISE EXCEPTION 'الحجز ليس مسودة' USING ERRCODE = '23514'; END IF;
    SELECT count(*) INTO open_lines FROM ops_private.res_lines(_id) l WHERE l.status <> 'cancelled';
    IF open_lines = 0 THEN RAISE EXCEPTION 'أضف بندًا واحدًا على الأقل قبل الإرسال' USING ERRCODE = '23514'; END IF;
    UPDATE public.reservations SET status = 'pending_confirmation' WHERE id = _id;
    PERFORM ops_private.res_event(_id, 'submitted', NULL, NULL, coalesce(_reason,''), '{}');
    PERFORM ops_private.res_refresh(_id);
  ELSIF _action = 'complete' THEN
    IF NOT public.access_can('reservations.edit') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
    IF r.status <> 'confirmed' THEN RAISE EXCEPTION 'يُغلق الحجز المؤكد فقط' USING ERRCODE = '23514'; END IF;
    SELECT count(*) INTO future FROM ops_private.res_lines(_id) l WHERE l.status NOT IN ('cancelled','no_show') AND l.end_date > current_date;
    IF future > 0 THEN RAISE EXCEPTION 'يوجد بنود لم تنتهِ بعد' USING ERRCODE = '23514'; END IF;
    UPDATE public.reservation_stays SET status = 'completed' WHERE reservation_id = _id AND status = 'confirmed';
    UPDATE public.reservation_transfers SET status = 'completed' WHERE reservation_id = _id AND status = 'confirmed';
    UPDATE public.reservation_extras SET status = 'completed' WHERE reservation_id = _id AND status = 'confirmed';
    UPDATE public.reservations SET status = 'completed' WHERE id = _id;
    PERFORM ops_private.res_event(_id, 'completed', NULL, NULL, coalesce(_reason,''), '{}');
  ELSIF _action = 'cancel' THEN
    IF NOT public.access_can('reservations.cancel') AND NOT (r.status = 'draft' AND r.created_by = auth.uid() AND public.access_can('reservations.create')) THEN
      RAISE EXCEPTION 'إلغاء الحجز يحتاج صلاحية الإلغاء' USING ERRCODE = '42501';
    END IF;
    IF r.status IN ('cancelled','completed') THEN RAISE EXCEPTION 'الحجز مغلق بالفعل' USING ERRCODE = '23514'; END IF;
    IF r.status = 'confirmed' AND NOT public.access_can('cancellations.approve') THEN
      RAISE EXCEPTION 'إلغاء حجز مؤكد يحتاج اعتماد الإلغاء' USING ERRCODE = '42501';
    END IF;
    IF btrim(coalesce(_reason,'')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
    UPDATE public.reservation_stays SET status = 'cancelled', cancel_reason = _reason, cancelled_at = now() WHERE reservation_id = _id AND status IN ('requested','confirmed');
    UPDATE public.reservation_transfers SET status = 'cancelled', cancel_reason = _reason, cancelled_at = now() WHERE reservation_id = _id AND status IN ('requested','confirmed');
    UPDATE public.reservation_extras SET status = 'cancelled', cancel_reason = _reason, cancelled_at = now() WHERE reservation_id = _id AND status IN ('requested','confirmed');
    UPDATE public.reservations SET status = 'cancelled', cancel_reason = _reason, cancelled_at = now(), cancelled_by = auth.uid() WHERE id = _id;
    PERFORM ops_private.res_event(_id, 'cancelled', NULL, NULL, _reason, jsonb_build_object('from', r.status));
  ELSE
    RAISE EXCEPTION 'إجراء غير معروف' USING ERRCODE = '22023';
  END IF;
END $$;

-- ---------------------------------------------------------------- guests
CREATE FUNCTION ops_private.reservation_save_guest(_reservation uuid, _id uuid, _stay uuid, _full_name text, _guest_type text, _phone text, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations := ops_private.res_lock(_reservation); gid uuid;
BEGIN
  PERFORM ops_private.res_require_modify(r);
  IF _stay IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.id = _stay AND s.reservation_id = _reservation) THEN
    RAISE EXCEPTION 'الإقامة لا تتبع هذا الحجز' USING ERRCODE = '23514';
  END IF;
  IF _id IS NULL THEN
    INSERT INTO public.reservation_guests(reservation_id, stay_id, full_name, guest_type, phone, notes)
    VALUES (_reservation, _stay, btrim(_full_name), coalesce(_guest_type,'adult'), coalesce(_phone,''), coalesce(_notes,'')) RETURNING id INTO gid;
  ELSE
    UPDATE public.reservation_guests SET stay_id = _stay, full_name = btrim(_full_name), guest_type = coalesce(_guest_type,'adult'),
      phone = coalesce(_phone,''), notes = coalesce(_notes,'')
    WHERE id = _id AND reservation_id = _reservation RETURNING id INTO gid;
    IF gid IS NULL THEN RAISE EXCEPTION 'النزيل غير موجود' USING ERRCODE = '23503'; END IF;
  END IF;
  RETURN gid;
END $$;

CREATE FUNCTION ops_private.reservation_remove_guest(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.reservation_guests; r public.reservations;
BEGIN
  SELECT * INTO g FROM public.reservation_guests WHERE id = _id;
  IF g.id IS NULL THEN RAISE EXCEPTION 'النزيل غير موجود' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(g.reservation_id);
  PERFORM ops_private.res_require_modify(r);
  DELETE FROM public.reservation_guests WHERE id = _id;
  PERFORM ops_private.res_event(g.reservation_id, 'guest_removed', 'guest', _id, '', jsonb_build_object('full_name', g.full_name));
END $$;

-- ---------------------------------------------------------------- search (invoker → RLS)
CREATE FUNCTION public.search_reservations(
  _q text DEFAULT '', _status text DEFAULT 'all', _customer uuid DEFAULT NULL, _accommodation uuid DEFAULT NULL,
  _date_from date DEFAULT NULL, _date_to date DEFAULT NULL, _limit int DEFAULT 25, _offset int DEFAULT 0)
RETURNS TABLE (id uuid, ref text, status text, customer_party_id uuid, customer_code text, customer_name text, lead_guest text,
               first_date date, last_date date, hotels text, open_lines bigint, requested_lines bigint, totals jsonb,
               created_at timestamptz, total_count bigint)
LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  WITH q AS (
    SELECT public.md_like_escape(public.md_name_key(_q)) AS name_q, public.md_like_escape(btrim(coalesce(_q,''))) AS raw_q
  ), base AS (
    SELECT r.*, p.code AS p_code, p.name AS p_name,
      (SELECT min(d) FROM (SELECT s.check_in d FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.status <> 'cancelled'
                           UNION ALL SELECT t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = r.id AND t.status <> 'cancelled') x) AS f_date,
      (SELECT max(d) FROM (SELECT s.check_out d FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.status <> 'cancelled'
                           UNION ALL SELECT t.service_date FROM public.reservation_transfers t WHERE t.reservation_id = r.id AND t.status <> 'cancelled') x) AS l_date
    FROM public.reservations r JOIN public.parties p ON p.id = r.customer_party_id CROSS JOIN q
    WHERE (_status = 'all' OR r.status = _status)
      AND (_customer IS NULL OR r.customer_party_id = _customer)
      AND (_accommodation IS NULL OR EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.accommodation_id = _accommodation))
      AND (q.raw_q = '' OR r.ref ILIKE '%' || q.raw_q || '%' OR p.name_key LIKE '%' || q.name_q || '%'
           OR public.md_name_key(r.lead_guest) LIKE '%' || q.name_q || '%' OR p.code ILIKE '%' || q.raw_q || '%'
           OR EXISTS (SELECT 1 FROM public.reservation_guests g WHERE g.reservation_id = r.id AND public.md_name_key(g.full_name) LIKE '%' || q.name_q || '%')
           OR EXISTS (SELECT 1 FROM public.reservation_stays s WHERE s.reservation_id = r.id AND s.hotel_confirmation_no ILIKE '%' || q.raw_q || '%'))
  )
  SELECT b.id, b.ref, b.status, b.customer_party_id, b.p_code, b.p_name, b.lead_guest, b.f_date, b.l_date,
    (SELECT string_agg(DISTINCT a.name, '، ') FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
      WHERE s.reservation_id = b.id AND s.status <> 'cancelled'),
    (SELECT count(*) FROM public.reservation_line_totals t WHERE t.reservation_id = b.id AND t.status <> 'cancelled'),
    (SELECT count(*) FROM public.reservation_line_totals t WHERE t.reservation_id = b.id AND t.status = 'requested'),
    coalesce((SELECT jsonb_object_agg(x.currency, x.sell) FROM (SELECT t.currency, sum(t.sell_total) sell FROM public.reservation_line_totals t
      WHERE t.reservation_id = b.id GROUP BY t.currency) x), '{}'),
    b.created_at, count(*) OVER ()
  FROM base b
  WHERE (_date_from IS NULL OR b.l_date >= _date_from) AND (_date_to IS NULL OR b.f_date <= _date_to)
  ORDER BY b.created_at DESC
  LIMIT least(greatest(coalesce(_limit,25),1),100) OFFSET greatest(coalesce(_offset,0),0)
$$;
REVOKE ALL ON FUNCTION public.search_reservations(text,text,uuid,uuid,date,date,int,int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.search_reservations(text,text,uuid,uuid,date,date,int,int) TO authenticated, service_role;

-- ---------------------------------------------------------------- public wrappers
DO $$
DECLARE
  defs text[][] := ARRAY[
    ARRAY['reservation_create', '_customer uuid, _source text DEFAULT ''direct'', _lead_guest text DEFAULT '''', _adults int DEFAULT 0, _children int DEFAULT 0, _notes text DEFAULT '''', _ops_notes text DEFAULT '''', _pricing_request uuid DEFAULT NULL', '_customer, _source, _lead_guest, _adults, _children, _notes, _ops_notes, _pricing_request', 'jsonb', 'uuid,text,text,int,int,text,text,uuid'],
    ARRAY['reservation_update_header', '_id uuid, _source text DEFAULT NULL, _lead_guest text DEFAULT NULL, _adults int DEFAULT NULL, _children int DEFAULT NULL, _notes text DEFAULT NULL, _ops_notes text DEFAULT NULL', '_id, _source, _lead_guest, _adults, _children, _notes, _ops_notes', 'void', 'uuid,text,text,int,int,text,text'],
    ARRAY['reservation_add_stay', '_reservation uuid, _accommodation uuid, _supplier uuid, _check_in date, _check_out date, _meal_plan text, _currency text, _rooms jsonb, _children int DEFAULT 0, _child_sell_unit numeric DEFAULT NULL, _free_rooms numeric DEFAULT 0, _sell_adjustment numeric DEFAULT 0, _adjustment_reason text DEFAULT '''', _price_note text DEFAULT '''', _manual_costs jsonb DEFAULT NULL, _notes text DEFAULT ''''', '_reservation, _accommodation, _supplier, _check_in, _check_out, _meal_plan, _currency, _rooms, _children, _child_sell_unit, _free_rooms, _sell_adjustment, _adjustment_reason, _price_note, _manual_costs, _notes', 'uuid', 'uuid,uuid,uuid,date,date,text,text,jsonb,int,numeric,numeric,numeric,text,text,jsonb,text'],
    ARRAY['reservation_add_transfer', '_reservation uuid, _supplier uuid, _service_date date, _service_time time, _route_from text, _route_to text, _vehicle uuid, _seats int, _currency text, _sell_per_seat numeric DEFAULT NULL, _sell_adjustment numeric DEFAULT 0, _adjustment_reason text DEFAULT '''', _price_note text DEFAULT '''', _manual_cost_per_seat numeric DEFAULT NULL, _notes text DEFAULT ''''', '_reservation, _supplier, _service_date, _service_time, _route_from, _route_to, _vehicle, _seats, _currency, _sell_per_seat, _sell_adjustment, _adjustment_reason, _price_note, _manual_cost_per_seat, _notes', 'uuid', 'uuid,uuid,date,time,text,text,uuid,int,text,numeric,numeric,text,text,numeric,text'],
    ARRAY['reservation_add_extra', '_reservation uuid, _description text, _supplier uuid, _service_date date, _qty numeric, _currency text, _sell_unit numeric, _cost_unit numeric DEFAULT NULL, _notes text DEFAULT ''''', '_reservation, _description, _supplier, _service_date, _qty, _currency, _sell_unit, _cost_unit, _notes', 'uuid', 'uuid,text,uuid,date,numeric,text,numeric,numeric,text'],
    ARRAY['reservation_remove_draft_line', '_kind text, _line uuid', '_kind, _line', 'void', 'text,uuid'],
    ARRAY['reservation_line_status', '_kind text, _line uuid, _status text, _confirmation_no text DEFAULT '''', _reason text DEFAULT '''', _cancel_fee numeric DEFAULT 0, _cancel_fee_cost numeric DEFAULT 0', '_kind, _line, _status, _confirmation_no, _reason, _cancel_fee, _cancel_fee_cost', 'void', 'text,uuid,text,text,text,numeric,numeric'],
    ARRAY['reservation_amend_sell', '_kind text, _line uuid, _values jsonb, _reason text', '_kind, _line, _values, _reason', 'void', 'text,uuid,jsonb,text'],
    ARRAY['reservation_set_cost', '_kind text, _line uuid, _values jsonb, _reason text', '_kind, _line, _values, _reason', 'void', 'text,uuid,jsonb,text'],
    ARRAY['reservation_set_status', '_id uuid, _action text, _reason text DEFAULT ''''', '_id, _action, _reason', 'void', 'uuid,text,text'],
    ARRAY['reservation_save_guest', '_reservation uuid, _id uuid, _stay uuid, _full_name text, _guest_type text DEFAULT ''adult'', _phone text DEFAULT '''', _notes text DEFAULT ''''', '_reservation, _id, _stay, _full_name, _guest_type, _phone, _notes', 'uuid', 'uuid,uuid,uuid,text,text,text,text'],
    ARRAY['reservation_remove_guest', '_id uuid', '_id', 'void', 'uuid']
  ];
  d text[];
BEGIN
  FOREACH d SLICE 1 IN ARRAY defs LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION ops_private.%s(%s) FROM PUBLIC, anon', d[1], d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops_private.%s(%s) TO authenticated, service_role', d[1], d[5]);
    EXECUTE format('CREATE FUNCTION public.%s(%s) RETURNS %s LANGUAGE sql SECURITY INVOKER SET search_path = public AS $f$ SELECT ops_private.%s(%s) $f$',
                   d[1], d[2], d[4], d[1], d[3]);
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s(%s) FROM PUBLIC, anon', d[1], d[5]);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s(%s) TO authenticated, service_role', d[1], d[5]);
  END LOOP;
END $$;
