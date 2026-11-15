-- outside hotel: extras not sent are kept
CREATE OR REPLACE FUNCTION ops_private.hb_amend_external(_reservation uuid, _ln jsonb, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; r public.reservations; ci date; co date; xr jsonb; xa jsonb;
        cost numeric; sell numeric; det jsonb; before jsonb; after jsonb; m_before numeric; m_after numeric; rel jsonb;
        why text := btrim(coalesce(_reason, '')); stage_to text; hotel_changed boolean; old_cost numeric; old_sell numeric;
        old_n int; room_s numeric; room_k numeric;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  IF e.id IS NULL OR e.service_kind <> 'hotel' THEN RAISE EXCEPTION 'الحجز ده مش فندق خارجي' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  ci := (_ln->>'check_in')::date; co := (_ln->>'check_out')::date;
  IF ci IS NULL OR co IS NULL OR co <= ci THEN RAISE EXCEPTION 'حدد تاريخ الدخول والخروج للفندق الخارجي' USING ERRCODE = '22023'; END IF;
  IF ci <> e.service_date AND ci < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الوصول الجديد فات' USING ERRCODE = '22023'; END IF;
  before := jsonb_build_object('check_in', e.details->>'check_in', 'check_out', e.details->>'check_out',
                               'meal_plan', e.details->>'meal_plan', 'rooms', e.details->'room_lines');
  m_before := (ops_private.hb_money(_reservation)).due;
  old_sell := e.sell_unit * e.qty;
  SELECT cost_unit INTO old_cost FROM public.reservation_extra_costs WHERE extra_id = e.id;

  xr := ops_private.ext_hotel_rooms(_ln->'room_lines', co - ci);
  cost := (xr->>'cost')::numeric; sell := (xr->>'sell')::numeric;
  det := (e.details - 'addons' - 'addons_cost') || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights',
           'check_in', ci, 'check_out', co, 'meal_plan', coalesce(_ln->>'meal_plan', e.details->>'meal_plan', ''),
           'rooms', xr->>'text');
  IF jsonb_typeof(_ln->'addons') = 'object' THEN
    xa := ops_private.ub_addons(_ln->'addons');
    IF (xa->>'any')::boolean THEN
      cost := cost + (xa->>'cost_delta')::numeric;
      sell := sell + (xa->>'sell_delta')::numeric;
      IF sell <= 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الفندق' USING ERRCODE = '23514'; END IF;
      IF cost < 0 THEN RAISE EXCEPTION 'خصم الفندق أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
      det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
    END IF;
  ELSIF e.details ? 'addons' OR e.details ? 'addons_cost' THEN
    -- extras not sent: keep them (their effect = the old price minus the old rooms)
    old_n := greatest(coalesce((e.details->>'nights')::int,
               (ops_private.voucher_date(e.details->>'check_out') - ops_private.voucher_date(e.details->>'check_in'))), 1);
    SELECT coalesce(sum((x->>'sell_night')::numeric * (x->>'qty')::int), 0) * old_n,
           coalesce(sum((x->>'cost_night')::numeric * (x->>'qty')::int), 0) * old_n
      INTO room_s, room_k FROM jsonb_array_elements(coalesce(e.details->'room_lines', '[]')) x;
    sell := sell + (old_sell - room_s);
    cost := cost + (coalesce(old_cost, 0) - room_k);
    det := det || jsonb_build_object('addons', e.details->'addons', 'addons_cost', e.details->'addons_cost');
  END IF;
  IF sell < cost AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'سعر البيع (%) أقل من التكلفة (%)؛ محتاج موافقة على الخصم', sell, cost USING ERRCODE = '23514';
  END IF;

  after := jsonb_build_object('check_in', ci::text, 'check_out', co::text, 'meal_plan', det->>'meal_plan', 'rooms', xr->'lines');
  hotel_changed := before->>'check_in' IS DISTINCT FROM after->>'check_in' OR before->>'check_out' IS DISTINCT FROM after->>'check_out'
                   OR coalesce(before->>'meal_plan', '') IS DISTINCT FROM coalesce(after->>'meal_plan', '')
                   OR (SELECT coalesce(jsonb_agg(jsonb_build_object('room', x->>'room', 'qty', (x->>'qty')::int)), '[]') FROM jsonb_array_elements(coalesce(before->'rooms', '[]')) x)
                      IS DISTINCT FROM (SELECT coalesce(jsonb_agg(jsonb_build_object('room', x->>'room', 'qty', (x->>'qty')::int)), '[]') FROM jsonb_array_elements(after->'rooms') x);
  IF NOT hotel_changed AND round(sell, 2) = round(old_sell, 2) AND round(cost, 2) = round(coalesce(old_cost, 0), 2) THEN
    RETURN jsonb_build_object('changed', false, 'due', m_before, 'stage', b.stage);
  END IF;
  IF why = '' AND b.stage <> 'awaiting' THEN RAISE EXCEPTION 'اكتب سبب التعديل' USING ERRCODE = '23514'; END IF;

  UPDATE public.reservation_extras SET service_date = ci, details = det, qty = 1, sell_unit = round(sell, 2) WHERE id = e.id;
  UPDATE public.reservation_extra_costs SET cost_unit = round(cost, 2) WHERE extra_id = e.id;
  IF NOT FOUND THEN INSERT INTO public.reservation_extra_costs(extra_id, cost_unit) VALUES (e.id, round(cost, 2)); END IF;

  m_after := (ops_private.hb_money(_reservation)).due;
  rel := ops_private.hb_release_over(_reservation, why);
  stage_to := b.stage;
  IF hotel_changed AND b.stage = 'confirmed' THEN
    stage_to := 'hotel_confirmation';
    UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', hotel_confirmed_at = NULL, hotel_confirmed_by = NULL
     WHERE reservation_id = _reservation;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'hotel_amended', 'extra', e.id, why,
    jsonb_build_object('before', before, 'after', after, 'due_before', m_before, 'due_after', m_after,
                       'stage', b.stage, 'stage_after', stage_to, 'back_to_customer', rel->'back_to_customer'));
  RETURN jsonb_build_object('changed', true, 'due', m_after, 'stage', stage_to,
                            'back_to_customer', rel->'back_to_customer', 'currency', rel->'currency');
END $$;
