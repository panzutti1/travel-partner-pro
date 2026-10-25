-- Phase 3B (2/3): create, header and adding/removing lines. See 20261025125949 for the model.

-- ---------------------------------------------------------------- create / header
CREATE FUNCTION ops_private.reservation_create(_customer uuid, _source text, _lead_guest text, _adults int, _children int,
                                               _notes text, _ops_notes text, _pricing_request uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; ref text;
BEGIN
  IF NOT public.access_can('reservations.create') THEN RAISE EXCEPTION 'ليس لديك صلاحية إنشاء حجز' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _customer AND p.is_customer AND p.status = 'active') THEN
    RAISE EXCEPTION 'اختر عميلًا نشطًا' USING ERRCODE = '23514';
  END IF;
  IF _pricing_request IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.pricing_requests q WHERE q.id = _pricing_request AND q.status = 'accepted') THEN
    RAISE EXCEPTION 'طلب التسعير المرتبط يجب أن يكون مقبولًا' USING ERRCODE = '23514';
  END IF;
  ref := 'R' || to_char(current_date, 'YY') || '-' || lpad(nextval('ops_private.reservation_seq')::text, 5, '0');
  INSERT INTO public.reservations(ref, customer_party_id, source, lead_guest, adults, children, notes, ops_notes, pricing_request_id)
  VALUES (ref, _customer, coalesce(_source,'direct'), coalesce(_lead_guest,''), coalesce(_adults,0), coalesce(_children,0),
          coalesce(_notes,''), coalesce(_ops_notes,''), _pricing_request)
  RETURNING id INTO rid;
  PERFORM ops_private.res_event(rid, 'created', NULL, NULL, '', jsonb_build_object('ref', ref));
  RETURN jsonb_build_object('id', rid, 'ref', ref);
END $$;

CREATE FUNCTION ops_private.reservation_update_header(_id uuid, _source text, _lead_guest text, _adults int, _children int, _notes text, _ops_notes text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations := ops_private.res_lock(_id);
BEGIN
  PERFORM ops_private.res_require_modify(r);
  UPDATE public.reservations SET source = coalesce(_source, source), lead_guest = coalesce(_lead_guest, lead_guest),
    adults = coalesce(_adults, adults), children = coalesce(_children, children), notes = coalesce(_notes, notes), ops_notes = coalesce(_ops_notes, ops_notes)
  WHERE id = _id;
  PERFORM ops_private.res_event(_id, 'header_updated', NULL, NULL, '', '{}');
END $$;

-- ---------------------------------------------------------------- stays
-- _rooms: [{"room_type_id": uuid, "qty": int, "sell_unit": number|null}]
-- _manual_costs (only with supplier_costs.view, when no cost rate exists): {"rooms": {"DBL": n, ...}, "child": n}
CREATE FUNCTION ops_private.reservation_add_stay(
  _reservation uuid, _accommodation uuid, _supplier uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
  _rooms jsonb, _children int, _child_sell_unit numeric, _free_rooms numeric, _sell_adjustment numeric, _adjustment_reason text,
  _price_note text, _manual_costs jsonb, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.reservations := ops_private.res_lock(_reservation);
  cat uuid; s public.stay_rates; c public.stay_rates; item jsonb; rt public.room_types; q int;
  rate_price numeric; sell numeric; cost numeric; sid uuid; room_costs jsonb := '{}';
  below boolean := false; manual boolean := false; cost_manual boolean := false;
  child_sell numeric; child_cost numeric := 0; free_sell numeric := 0; free_cost numeric := 0;
BEGIN
  PERFORM ops_private.res_require_modify(r);
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in THEN
    RAISE EXCEPTION 'تاريخ المغادرة يجب أن يكون بعد تاريخ الوصول' USING ERRCODE = '22023';
  END IF;
  IF _check_out - _check_in > 60 THEN RAISE EXCEPTION 'مدة الإقامة في البند الواحد لا تتجاوز 60 ليلة' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = _accommodation AND a.status = 'active') THEN
    RAISE EXCEPTION 'الفندق غير موجود أو غير نشط' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _supplier AND p.is_supplier AND p.status = 'active' AND p.supplier_types && ARRAY['hotel','agency']) THEN
    RAISE EXCEPTION 'اختر المورد الذي نشتري منه (الفندق أو وكالة)' USING ERRCODE = '23514';
  END IF;
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' OR jsonb_array_length(_rooms) = 0 THEN
    RAISE EXCEPTION 'أضف نوع غرفة واحد على الأقل' USING ERRCODE = '22023';
  END IF;
  IF coalesce(_children,0) < 0 OR coalesce(_free_rooms,0) < 0 THEN RAISE EXCEPTION 'قيم غير صالحة' USING ERRCODE = '22023'; END IF;

  SELECT p.category_id INTO cat FROM public.parties p WHERE p.id = r.customer_party_id;
  SELECT x.* INTO s FROM public.stay_rates x
   WHERE x.kind = 'sell' AND x.status = 'active' AND x.accommodation_id = _accommodation AND x.meal_plan = coalesce(_meal_plan,'')
     AND x.currency = _currency AND x.valid_from <= _check_in AND x.valid_to >= _check_out - 1
     AND (x.customer_party_id = r.customer_party_id OR (x.customer_party_id IS NULL AND (x.category_id = cat OR x.category_id IS NULL)))
   ORDER BY (x.customer_party_id IS NULL), (x.category_id IS NULL) LIMIT 1;
  SELECT x.* INTO c FROM public.stay_rates x
   WHERE x.kind = 'cost' AND x.status = 'active' AND x.accommodation_id = _accommodation AND x.supplier_party_id = _supplier
     AND x.meal_plan = coalesce(_meal_plan,'') AND x.currency = _currency AND x.valid_from <= _check_in AND x.valid_to >= _check_out - 1
   LIMIT 1;
  IF c.id IS NULL THEN
    IF _manual_costs IS NULL OR NOT public.access_can('supplier_costs.view') THEN
      RAISE EXCEPTION 'لا يوجد سعر تكلفة من هذا المورد لكل ليالي الإقامة؛ أضف السعر أو أرسل طلب تسعير، أو قسّم الإقامة حسب فترات الأسعار' USING ERRCODE = '23514';
    END IF;
    cost_manual := true;
  END IF;

  INSERT INTO public.reservation_stays(reservation_id, accommodation_id, supplier_party_id, check_in, check_out, meal_plan, currency,
                                       children, free_rooms, sell_adjustment, adjustment_reason, price_note, notes, sell_rate_id)
  VALUES (_reservation, _accommodation, _supplier, _check_in, _check_out, coalesce(_meal_plan,''), _currency,
          coalesce(_children,0), coalesce(_free_rooms,0), coalesce(_sell_adjustment,0), coalesce(_adjustment_reason,''),
          coalesce(_price_note,''), coalesce(_notes,''), s.id)
  RETURNING id INTO sid;

  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    SELECT * INTO rt FROM public.room_types WHERE id = (item->>'room_type_id')::uuid;
    IF rt.id IS NULL THEN RAISE EXCEPTION 'نوع غرفة غير معروف' USING ERRCODE = '23503'; END IF;
    q := (item->>'qty')::int;
    IF q IS NULL OR q < 1 THEN RAISE EXCEPTION 'عدد الغرف يجب أن يكون 1 أو أكثر' USING ERRCODE = '22023'; END IF;
    rate_price := CASE WHEN s.id IS NULL THEN NULL ELSE public.stay_room_price(s.dbl_rate, s.tbl_person_discount, s.sgl_factor, s.overrides, rt.code) END;
    sell := CASE WHEN jsonb_typeof(item->'sell_unit') = 'number' THEN (item->>'sell_unit')::numeric ELSE NULL END;
    IF sell IS NULL THEN
      IF rate_price IS NULL THEN
        RAISE EXCEPTION 'لا يوجد سعر بيع معتمد للغرفة % في هذه الفترة؛ أدخل السعر يدويًا أو أرسل طلب تسعير', rt.code USING ERRCODE = '23514';
      END IF;
      sell := rate_price;
    ELSIF rate_price IS NULL THEN manual := true;
    ELSIF sell < rate_price THEN below := true;
    END IF;
    IF sell < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
    cost := CASE WHEN cost_manual THEN CASE WHEN jsonb_typeof(_manual_costs->'rooms'->rt.code) = 'number' THEN (_manual_costs->'rooms'->>rt.code)::numeric END
                 ELSE public.stay_room_price(c.dbl_rate, c.tbl_person_discount, c.sgl_factor, c.overrides, rt.code) END;
    IF cost IS NULL OR cost < 0 THEN RAISE EXCEPTION 'لا توجد تكلفة لنوع الغرفة % لدى المورد' , rt.code USING ERRCODE = '23514'; END IF;
    IF sell < cost THEN below := true; END IF;
    room_costs := room_costs || jsonb_build_object(rt.code, cost);
    BEGIN
      INSERT INTO public.reservation_stay_rooms(stay_id, room_type_id, room_type_code, qty, sell_unit) VALUES (sid, rt.id, rt.code, q, sell);
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'نوع الغرفة % مكرر في نفس البند' , rt.code USING ERRCODE = '23505';
    END;
  END LOOP;

  -- children and free rooms
  IF coalesce(_children,0) > 0 THEN
    IF _child_sell_unit IS NOT NULL THEN
      child_sell := _child_sell_unit;
      IF s.id IS NULL THEN manual := true; ELSIF child_sell < round(s.dbl_rate * s.child_factor, 2) THEN below := true; END IF;
    ELSIF s.id IS NOT NULL THEN child_sell := round(s.dbl_rate * s.child_factor, 2);
    ELSE RAISE EXCEPTION 'أدخل سعر بيع الطفل' USING ERRCODE = '23514';
    END IF;
    child_cost := CASE WHEN cost_manual THEN coalesce(nullif(_manual_costs->>'child','')::numeric, 0) ELSE round(c.dbl_rate * c.child_factor, 2) END;
    IF child_sell < child_cost THEN below := true; END IF;
  ELSE
    child_sell := 0;
  END IF;
  IF coalesce(_free_rooms,0) > 0 THEN
    IF s.id IS NULL OR cost_manual THEN RAISE EXCEPTION 'الغرف المجانية تحتاج سعر بيع وتكلفة معتمدين' USING ERRCODE = '23514'; END IF;
    free_sell := s.dbl_rate; free_cost := c.dbl_rate;
  END IF;

  IF coalesce(_sell_adjustment,0) <> 0 AND btrim(coalesce(_adjustment_reason,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب التسوية على السعر' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_sell_adjustment,0) < 0 THEN below := true; END IF;
  IF (manual OR below) AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'السعر أقل من السعر المعتمد أو من التكلفة أو يدوي بدون سعر معتمد؛ يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
  END IF;
  IF (manual OR below OR cost_manual) AND btrim(coalesce(_price_note,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب السعر المختلف عن السعر المعتمد' USING ERRCODE = '23514';
  END IF;

  UPDATE public.reservation_stays SET child_sell_unit = child_sell, free_sell_unit = free_sell,
         price_source = CASE WHEN manual THEN 'manual' ELSE 'rate' END WHERE id = sid;
  INSERT INTO public.reservation_stay_costs(stay_id, cost_rate_id, cost_source, room_costs, child_cost_unit, free_cost_unit, cost_note)
  VALUES (sid, c.id, CASE WHEN cost_manual THEN 'manual' ELSE 'rate' END, room_costs, child_cost, free_cost,
          CASE WHEN cost_manual THEN coalesce(_price_note,'') ELSE '' END);

  PERFORM ops_private.res_event(_reservation, 'stay_added', 'stay', sid, coalesce(_price_note,''),
    jsonb_build_object('accommodation_id', _accommodation, 'check_in', _check_in, 'check_out', _check_out,
                       'price_source', CASE WHEN manual THEN 'manual' ELSE 'rate' END, 'below_rate_or_cost', below));
  PERFORM ops_private.res_refresh(_reservation);
  RETURN sid;
END $$;

-- ---------------------------------------------------------------- transfers
CREATE FUNCTION ops_private.reservation_add_transfer(
  _reservation uuid, _supplier uuid, _service_date date, _service_time time, _route_from text, _route_to text, _vehicle uuid,
  _seats int, _currency text, _sell_per_seat numeric, _sell_adjustment numeric, _adjustment_reason text, _price_note text,
  _manual_cost_per_seat numeric, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r public.reservations := ops_private.res_lock(_reservation);
  k text := public.md_name_key(_route_from) || ' > ' || public.md_name_key(_route_to);
  s public.transfer_rates; c public.transfer_rates; sell numeric; cost numeric; tid uuid;
  below boolean := false; manual boolean := false; cost_manual boolean := false;
BEGIN
  PERFORM ops_private.res_require_modify(r);
  IF NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _supplier AND p.is_supplier AND p.status = 'active' AND p.supplier_types && ARRAY['transport','agency']) THEN
    RAISE EXCEPTION 'اختر شركة النقل' USING ERRCODE = '23514';
  END IF;
  IF _service_date IS NULL OR coalesce(_seats,0) < 1 THEN RAISE EXCEPTION 'أدخل تاريخ الرحلة وعدد الكراسي' USING ERRCODE = '22023'; END IF;
  SELECT x.* INTO s FROM public.transfer_rates x
   WHERE x.kind = 'sell' AND x.status = 'active' AND x.route_key = k AND x.currency = _currency
     AND _service_date BETWEEN x.valid_from AND x.valid_to AND (x.vehicle_type_id IS NULL OR x.vehicle_type_id = _vehicle)
     AND (x.customer_party_id IS NULL OR x.customer_party_id = r.customer_party_id)
   ORDER BY (x.customer_party_id IS NULL), (x.vehicle_type_id IS NULL) LIMIT 1;
  SELECT x.* INTO c FROM public.transfer_rates x
   WHERE x.kind = 'cost' AND x.status = 'active' AND x.supplier_party_id = _supplier AND x.route_key = k AND x.currency = _currency
     AND _service_date BETWEEN x.valid_from AND x.valid_to AND (x.vehicle_type_id IS NULL OR x.vehicle_type_id = _vehicle)
   ORDER BY (x.vehicle_type_id IS NULL) LIMIT 1;

  IF _sell_per_seat IS NULL THEN
    IF s.id IS NULL THEN RAISE EXCEPTION 'لا يوجد سعر بيع لهذا المسار؛ أدخل سعر الكرسي' USING ERRCODE = '23514'; END IF;
    sell := s.price_per_seat;
  ELSE
    sell := _sell_per_seat;
    IF s.id IS NULL THEN manual := true; ELSIF sell < s.price_per_seat THEN below := true; END IF;
  END IF;
  IF sell < 0 THEN RAISE EXCEPTION 'سعر غير صالح' USING ERRCODE = '22023'; END IF;
  IF c.id IS NOT NULL THEN cost := c.price_per_seat;
  ELSIF _manual_cost_per_seat IS NOT NULL AND public.access_can('supplier_costs.view') THEN cost := _manual_cost_per_seat; cost_manual := true;
  END IF;   -- otherwise the cost stays pending until contracting records it
  IF cost IS NOT NULL AND sell < cost THEN below := true; END IF;
  IF coalesce(_sell_adjustment,0) <> 0 AND btrim(coalesce(_adjustment_reason,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب التسوية على السعر' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_sell_adjustment,0) < 0 THEN below := true; END IF;
  IF (manual OR below) AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'السعر أقل من السعر المعتمد أو من التكلفة أو يدوي بدون سعر معتمد؛ يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
  END IF;
  IF (manual OR below OR cost_manual) AND btrim(coalesce(_price_note,'')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب السعر المختلف عن السعر المعتمد' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.reservation_transfers(reservation_id, supplier_party_id, service_date, service_time, route_from, route_to, vehicle_type_id,
     seats, currency, sell_rate_id, price_source, sell_per_seat, sell_adjustment, adjustment_reason, price_note, notes)
  VALUES (_reservation, _supplier, _service_date, _service_time, btrim(_route_from), btrim(_route_to), _vehicle, _seats, _currency, s.id,
     CASE WHEN manual THEN 'manual' ELSE 'rate' END, sell, coalesce(_sell_adjustment,0), coalesce(_adjustment_reason,''),
     coalesce(_price_note,''), coalesce(_notes,''))
  RETURNING id INTO tid;
  IF cost IS NOT NULL THEN
    INSERT INTO public.reservation_transfer_costs(transfer_id, cost_rate_id, cost_source, cost_per_seat, cost_note)
    VALUES (tid, c.id, CASE WHEN cost_manual THEN 'manual' ELSE 'rate' END, cost, CASE WHEN cost_manual THEN coalesce(_price_note,'') ELSE '' END);
  END IF;
  PERFORM ops_private.res_event(_reservation, 'transfer_added', 'transfer', tid, coalesce(_price_note,''),
    jsonb_build_object('service_date', _service_date, 'seats', _seats, 'cost_pending', cost IS NULL, 'below_rate_or_cost', below));
  PERFORM ops_private.res_refresh(_reservation);
  RETURN tid;
END $$;

-- ---------------------------------------------------------------- extras
CREATE FUNCTION ops_private.reservation_add_extra(
  _reservation uuid, _description text, _supplier uuid, _service_date date, _qty numeric, _currency text,
  _sell_unit numeric, _cost_unit numeric, _notes text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations := ops_private.res_lock(_reservation); eid uuid;
BEGIN
  PERFORM ops_private.res_require_modify(r);
  IF _supplier IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _supplier AND p.is_supplier AND p.status = 'active') THEN
    RAISE EXCEPTION 'المورد غير صالح' USING ERRCODE = '23514';
  END IF;
  IF _sell_unit IS NULL OR _sell_unit < 0 OR coalesce(_qty,0) <= 0 THEN RAISE EXCEPTION 'أدخل الكمية وسعر البيع' USING ERRCODE = '22023'; END IF;
  IF _cost_unit IS NOT NULL AND _sell_unit < _cost_unit AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع أقل من التكلفة؛ يحتاج اعتماد الخصومات' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.reservation_extras(reservation_id, description, supplier_party_id, service_date, qty, currency, sell_unit, notes)
  VALUES (_reservation, btrim(_description), _supplier, _service_date, _qty, _currency, _sell_unit, coalesce(_notes,''))
  RETURNING id INTO eid;
  IF _cost_unit IS NOT NULL AND public.access_can('supplier_costs.view') THEN
    INSERT INTO public.reservation_extra_costs(extra_id, cost_unit) VALUES (eid, _cost_unit);
  END IF;
  PERFORM ops_private.res_event(_reservation, 'extra_added', 'extra', eid, '', jsonb_build_object('description', _description));
  PERFORM ops_private.res_refresh(_reservation);
  RETURN eid;
END $$;

-- ---------------------------------------------------------------- remove line (draft only)
CREATE FUNCTION ops_private.reservation_remove_draft_line(_kind text, _line uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid; r public.reservations;
BEGIN
  rid := CASE _kind WHEN 'stay' THEN (SELECT reservation_id FROM public.reservation_stays WHERE id = _line)
                    WHEN 'transfer' THEN (SELECT reservation_id FROM public.reservation_transfers WHERE id = _line)
                    WHEN 'extra' THEN (SELECT reservation_id FROM public.reservation_extras WHERE id = _line) END;
  IF rid IS NULL THEN RAISE EXCEPTION 'البند غير موجود' USING ERRCODE = '23503'; END IF;
  r := ops_private.res_lock(rid);
  PERFORM ops_private.res_require_modify(r);
  IF r.status <> 'draft' THEN RAISE EXCEPTION 'بعد إرسال الحجز يُلغى البند بسبب ولا يُحذف' USING ERRCODE = '23514'; END IF;
  IF _kind = 'stay' THEN
    UPDATE public.reservation_guests SET stay_id = NULL WHERE stay_id = _line;
    DELETE FROM public.reservation_stay_costs WHERE stay_id = _line;
    DELETE FROM public.reservation_stay_rooms WHERE stay_id = _line;
    DELETE FROM public.reservation_stays WHERE id = _line;
  ELSIF _kind = 'transfer' THEN
    DELETE FROM public.reservation_transfer_costs WHERE transfer_id = _line;
    DELETE FROM public.reservation_transfers WHERE id = _line;
  ELSE
    DELETE FROM public.reservation_extra_costs WHERE extra_id = _line;
    DELETE FROM public.reservation_extras WHERE id = _line;
  END IF;
  PERFORM ops_private.res_event(rid, 'draft_line_removed', _kind, _line, '', '{}');
END $$;

