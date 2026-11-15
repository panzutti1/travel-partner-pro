-- Outside hotels: weekday and weekend night prices (owner, 2026-11-15). Each room line may carry
-- cost_weekend / sell_weekend (empty = same as the weekday night); the line says which week days are
-- weekend (weekend_days, ISO 1=Mon … 7=Sun). Totals count the actual weekday and weekend nights.
CREATE OR REPLACE FUNCTION ops_private.ext_hotel_rooms_dates(_lines jsonb, _in date, _out date, _weekend int[])
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE x jsonb; nm text; q int; c numeric; s numeric; cw numeric; sw numeric; cost numeric := 0; sell numeric := 0;
        clean jsonb := '[]'; txt text[] := '{}'; n int; wk int; wd int[];
BEGIN
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RAISE EXCEPTION 'اختار نوع غرفة واحد على الأقل للفندق الخارجي' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_lines) > 20 THEN RAISE EXCEPTION 'أنواع الغرف كتير' USING ERRCODE = '22023'; END IF;
  n := _out - _in;
  IF n IS NULL OR n < 1 THEN RAISE EXCEPTION 'تاريخ المغادرة لازم يكون بعد الوصول' USING ERRCODE = '22023'; END IF;
  wd := ARRAY(SELECT DISTINCT d FROM unnest(coalesce(_weekend, '{}')) d WHERE d BETWEEN 1 AND 7 ORDER BY d);
  SELECT count(*) INTO wk FROM generate_series(_in, _out - 1, interval '1 day') g WHERE extract(isodow FROM g)::int = ANY (wd);
  FOR x IN SELECT value FROM jsonb_array_elements(_lines) LOOP
    nm := left(btrim(coalesce(x->>'room', '')), 60);
    BEGIN
      q := (x->>'qty')::int; c := round((x->>'cost_night')::numeric, 2); s := round((x->>'sell_night')::numeric, 2);
      cw := round(nullif(x->>'cost_weekend', '')::numeric, 2); sw := round(nullif(x->>'sell_weekend', '')::numeric, 2);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'رقم غلط في غرف الفندق الخارجي' USING ERRCODE = '22023';
    END;
    IF nm = '' THEN RAISE EXCEPTION 'اختار نوع الغرفة' USING ERRCODE = '22023'; END IF;
    IF q IS NULL OR q < 1 OR q > 200 THEN RAISE EXCEPTION 'عدد غرف «%» لازم يكون من 1 لـ 200', nm USING ERRCODE = '22023'; END IF;
    IF c IS NULL OR c < 0 THEN RAISE EXCEPTION 'اكتب تكلفة الليلة لغرفة «%»', nm USING ERRCODE = '22023'; END IF;
    IF s IS NULL OR s <= 0 THEN RAISE EXCEPTION 'اكتب سعر بيع الليلة لغرفة «%»', nm USING ERRCODE = '22023'; END IF;
    IF cw IS NOT NULL AND cw < 0 THEN RAISE EXCEPTION 'تكلفة ليلة الويك إند لغرفة «%» غلط', nm USING ERRCODE = '22023'; END IF;
    IF sw IS NOT NULL AND sw <= 0 THEN RAISE EXCEPTION 'سعر بيع ليلة الويك إند لغرفة «%» غلط', nm USING ERRCODE = '22023'; END IF;
    cost := cost + (c * (n - wk) + coalesce(cw, c) * wk) * q;
    sell := sell + (s * (n - wk) + coalesce(sw, s) * wk) * q;
    clean := clean || jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s)
                   || CASE WHEN cw IS NOT NULL THEN jsonb_build_object('cost_weekend', cw) ELSE '{}' END
                   || CASE WHEN sw IS NOT NULL THEN jsonb_build_object('sell_weekend', sw) ELSE '{}' END;
    txt := txt || (q || ' ' || nm);
  END LOOP;
  RETURN jsonb_build_object('cost', round(cost, 2), 'sell', round(sell, 2), 'lines', clean, 'text', array_to_string(txt, ' + '),
                            'nights', n, 'weekend_nights', wk, 'weekend_days', to_jsonb(wd));
END $$;
REVOKE ALL ON FUNCTION ops_private.ext_hotel_rooms_dates(jsonb, date, date, int[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ext_hotel_rooms_dates(jsonb, date, date, int[]) TO authenticated;

-- booking: priced by the actual nights
DO $do$
DECLARE d text := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
        o1 text := $o$xr := ops_private.ext_hotel_rooms(ln->'room_lines', (ln->>'check_out')::date - sdate);$o$;
        n1 text := $n$xr := ops_private.ext_hotel_rooms_dates(ln->'room_lines', sdate, (ln->>'check_out')::date, ops_private.ub_ints(ln->'weekend_days'));$n$;
        o2 text := $o$det := det || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights');$o$;
        n2 text := $n$det := det || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights',
                                            'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights');$n$;
BEGIN
  IF strpos(d, o1) = 0 OR strpos(d, o2) = 0 THEN RAISE EXCEPTION 'ub_create: outside hotel lines not found'; END IF;
  EXECUTE replace(replace(d, o1, n1), o2, n2);
END $do$;

-- the customer's statement never shows our cost
DO $do$
DECLARE d text := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
        o text := $o$rl - 'cost_night' - 'cost'$o$;
BEGIN
  IF strpos(d, o) = 0 THEN RAISE EXCEPTION 'party_statement_detail: room lines not found'; END IF;
  EXECUTE replace(d, o, $n$rl - 'cost_night' - 'cost_weekend' - 'cost'$n$);
END $do$;

-- changing a booked outside hotel uses the same prices
CREATE OR REPLACE FUNCTION ops_private.hb_amend_external(_reservation uuid, _ln jsonb, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; r public.reservations; ci date; co date; xr jsonb; xa jsonb;
        cost numeric; sell numeric; det jsonb; before jsonb; after jsonb; m_before numeric; m_after numeric; rel jsonb;
        why text := btrim(coalesce(_reason, '')); stage_to text; hotel_changed boolean; old_cost numeric; old_sell numeric;
        room_s numeric; room_k numeric; wk int[]; ox jsonb;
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

  wk := CASE WHEN _ln ? 'weekend_days' THEN ops_private.ub_ints(_ln->'weekend_days')
             ELSE ops_private.ub_ints(e.details->'weekend_days') END;
  xr := ops_private.ext_hotel_rooms_dates(_ln->'room_lines', ci, co, wk);
  cost := (xr->>'cost')::numeric; sell := (xr->>'sell')::numeric;
  det := (e.details - 'addons' - 'addons_cost') || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights',
           'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights',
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
    -- the old rooms' price (weekday / weekend nights as booked)
    ox := ops_private.ext_hotel_rooms_dates(e.details->'room_lines', ops_private.voucher_date(e.details->>'check_in'),
            ops_private.voucher_date(e.details->>'check_out'), ops_private.ub_ints(e.details->'weekend_days'));
    room_s := (ox->>'sell')::numeric; room_k := (ox->>'cost')::numeric;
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
