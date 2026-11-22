-- غرفة «أجّل» (owner 2026-11-22): بدل ما الموظف يكتب سبب، يختار تاريخ التأجيل. السيستم يحسب سعر الليالي الجديدة
-- من سعر الفندق الحالي وفرقه، ويحط الغرامتين، ويطلع للعميل المتبقي عليه (أو الراجع له) — والمدير العام يوافق.
ALTER TABLE public.hotel_room_arrivals ADD COLUMN IF NOT EXISTS postpone_to date;
ALTER TABLE public.hotel_room_arrivals DROP CONSTRAINT IF EXISTS hotel_room_arrivals_status_check;
ALTER TABLE public.hotel_room_arrivals DROP CONSTRAINT IF EXISTS hotel_room_arrivals_check;
ALTER TABLE public.hotel_room_arrivals ADD CONSTRAINT hotel_room_arrivals_status_check CHECK (status IN ('in', 'no_show', 'postponed'));
ALTER TABLE public.hotel_room_arrivals ADD CONSTRAINT hotel_room_arrivals_shape CHECK (
  CASE status WHEN 'in' THEN postpone_to IS NULL
              WHEN 'no_show' THEN postpone_to IS NULL AND btrim(note) <> ''
              ELSE postpone_to IS NOT NULL END);

ALTER TABLE public.room_noshow_requests
  ADD COLUMN IF NOT EXISTS postponed jsonb NOT NULL DEFAULT '[]',
  ADD COLUMN IF NOT EXISTS new_total numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS owes numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS pay_way text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS pay_date date;

CREATE OR REPLACE FUNCTION ops_private.hb_room_arrivals(_reservation uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; st public.reservation_stays; n int; out jsonb := '[]';
        rm record; i int; a public.hotel_room_arrivals;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.stay_id IS NULL THEN RETURN '[]'; END IF;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  n := greatest(st.check_out - st.check_in, 1);
  FOR rm IN SELECT x.*, t.name_ar FROM public.reservation_stay_rooms x JOIN public.room_types t ON t.id = x.room_type_id
             WHERE x.stay_id = st.id ORDER BY t.name_ar LOOP
    FOR i IN 0 .. rm.qty - 1 LOOP
      SELECT * INTO a FROM public.hotel_room_arrivals WHERE reservation_id = _reservation AND room_type_id = rm.room_type_id AND unit_idx = i;
      out := out || jsonb_build_object('room_type_id', rm.room_type_id, 'code', rm.room_type_code, 'name', rm.name_ar, 'unit_idx', i,
               'guest', coalesce(rm.guest_names[i + 1], ''), 'status', a.status, 'note', coalesce(a.note, ''), 'postpone_to', a.postpone_to,
               'sell', round(rm.sell_total / greatest(rm.qty, 1), 2), 'nights', n);
    END LOOP;
  END LOOP;
  RETURN out;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_mark(_reservation uuid, _marks jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; m jsonb; qty int; s text; to_d date;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL OR b.stay_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  IF b.stage NOT IN ('hotel_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'تسكين الغرف لحجز اتبعت للفندق ولسه ما اتسكنش' USING ERRCODE = '23514';
  END IF;
  IF ops_private.hb_start(_reservation) > ops_private.hb_today() THEN
    RAISE EXCEPTION 'يوم الوصول لسه ما جاش (%)', ops_private.hb_start(_reservation) USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.room_noshow_requests WHERE reservation_id = _reservation AND status = 'pending') THEN
    RAISE EXCEPTION 'فيه طلب تسوية مفتوح عند المدير العام للحجز ده' USING ERRCODE = '23514';
  END IF;
  FOR m IN SELECT value FROM jsonb_array_elements(_marks) LOOP
    s := m->>'status';
    SELECT x.qty INTO qty FROM public.reservation_stay_rooms x WHERE x.stay_id = b.stay_id AND x.room_type_id = (m->>'room_type_id')::uuid;
    IF qty IS NULL OR (m->>'unit_idx')::int >= qty THEN RAISE EXCEPTION 'غرفة غير موجودة في الحجز' USING ERRCODE = '22023'; END IF;
    IF s = 'clear' THEN
      DELETE FROM public.hotel_room_arrivals WHERE reservation_id = _reservation AND room_type_id = (m->>'room_type_id')::uuid AND unit_idx = (m->>'unit_idx')::int;
      CONTINUE;
    END IF;
    IF s NOT IN ('in', 'no_show', 'postponed') THEN RAISE EXCEPTION 'حالة غير صالحة' USING ERRCODE = '22023'; END IF;
    IF s = 'no_show' AND btrim(coalesce(m->>'note', '')) = '' THEN RAISE EXCEPTION 'اكتب سبب «لم يسكن»' USING ERRCODE = '23514'; END IF;
    to_d := NULL;
    IF s = 'postponed' THEN
      to_d := nullif(m->>'to', '')::date;
      IF to_d IS NULL THEN RAISE EXCEPTION 'اختار تاريخ التأجيل' USING ERRCODE = '23514'; END IF;
      IF to_d <= ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ التأجيل لازم يكون بعد النهارده' USING ERRCODE = '23514'; END IF;
    END IF;
    INSERT INTO public.hotel_room_arrivals(reservation_id, room_type_id, unit_idx, status, note, postpone_to)
    VALUES (_reservation, (m->>'room_type_id')::uuid, (m->>'unit_idx')::int, s, btrim(coalesce(m->>'note', '')), to_d)
    ON CONFLICT (reservation_id, room_type_id, unit_idx)
    DO UPDATE SET status = excluded.status, note = excluded.note, postpone_to = excluded.postpone_to, marked_at = now(), marked_by = auth.uid();
  END LOOP;
  PERFORM ops_private.res_event(_reservation, 'rooms_marked', NULL, NULL, '', jsonb_build_object('marks', _marks));
  RETURN ops_private.hb_room_arrivals(_reservation);
END $function$;

-- التسوية: غرف سكنت / لم تسكن (إلغاء) / مؤجلة (بسعر الفندق الحالي للتواريخ الجديدة)
CREATE OR REPLACE FUNCTION ops_private.hb_room_settlement(_reservation uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; st public.reservation_stays; c public.reservation_stay_costs; r public.reservations; cur text;
        paid numeric; due numeric; rooms jsonb := '[]'; pp jsonb := '[]'; ns numeric := 0; nsc numeric := 0; pp_old numeric := 0; pp_new numeric := 0;
        marked int; total int; x record; unit_cost numeric; n int; sp jsonb; sell_new numeric; ok boolean; k int; all_ok boolean := true; nd date;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  cur := st.currency; n := greatest(st.check_out - st.check_in, 1);
  paid := (ops_private.hb_money(_reservation)).paid; due := (ops_private.hb_money(_reservation)).due;
  SELECT coalesce(sum(qty), 0) INTO total FROM public.reservation_stay_rooms WHERE stay_id = st.id;
  SELECT count(*) INTO marked FROM public.hotel_room_arrivals WHERE reservation_id = _reservation;
  FOR x IN SELECT a.*, rr.qty, rr.sell_total, rr.room_type_code, t.name_ar
             FROM public.hotel_room_arrivals a
             JOIN public.reservation_stay_rooms rr ON rr.stay_id = st.id AND rr.room_type_id = a.room_type_id
             JOIN public.room_types t ON t.id = a.room_type_id
            WHERE a.reservation_id = _reservation AND a.status = 'no_show' ORDER BY t.name_ar, a.unit_idx LOOP
    unit_cost := CASE WHEN c.room_cost_totals ? x.room_type_code THEN round((c.room_cost_totals->>x.room_type_code)::numeric / greatest(x.qty, 1), 2) END;
    rooms := rooms || jsonb_build_object('room_type_id', x.room_type_id, 'code', x.room_type_code, 'name', x.name_ar, 'unit_idx', x.unit_idx,
               'note', x.note, 'sell', round(x.sell_total / greatest(x.qty, 1), 2), 'cost', unit_cost);
    ns := ns + round(x.sell_total / greatest(x.qty, 1), 2);
    nsc := nsc + coalesce(unit_cost, 0);
  END LOOP;
  FOR x IN SELECT a.*, rr.qty, rr.sell_total, rr.room_type_code, t.name_ar
             FROM public.hotel_room_arrivals a
             JOIN public.reservation_stay_rooms rr ON rr.stay_id = st.id AND rr.room_type_id = a.room_type_id
             JOIN public.room_types t ON t.id = a.room_type_id
            WHERE a.reservation_id = _reservation AND a.status = 'postponed' ORDER BY a.postpone_to, t.name_ar, a.unit_idx LOOP
    nd := x.postpone_to;
    sp := ops_private.price_summary('sell', st.accommodation_id, NULL, r.customer_party_id, st.meal_plan, cur, nd, nd + n);
    ok := true; sell_new := 0;
    FOR k IN 0 .. n - 1 LOOP
      SELECT coalesce(sum((e->>'price')::numeric), NULL) INTO unit_cost
        FROM jsonb_array_elements(coalesce(sp->x.room_type_code->'nights', '[]')) e WHERE e->>'date' = (nd + k)::text;
      IF unit_cost IS NULL THEN ok := false; ELSE sell_new := sell_new + unit_cost; END IF;
    END LOOP;
    pp := pp || jsonb_build_object('room_type_id', x.room_type_id, 'code', x.room_type_code, 'name', x.name_ar, 'unit_idx', x.unit_idx,
            'to', nd, 'check_out', nd + n, 'old_sell', round(x.sell_total / greatest(x.qty, 1), 2),
            'new_sell', CASE WHEN ok THEN round(sell_new, 2) END, 'priced', ok,
            'price_up', ok AND round(sell_new, 2) > round(x.sell_total / greatest(x.qty, 1), 2));
    pp_old := pp_old + round(x.sell_total / greatest(x.qty, 1), 2);
    IF ok THEN pp_new := pp_new + round(sell_new, 2); ELSE all_ok := false; END IF;
  END LOOP;
  RETURN jsonb_build_object('currency', cur, 'paid', paid, 'due', due, 'rooms', rooms, 'ns_sell', ns, 'ns_cost', nsc,
                            'postponed', pp, 'pp_old', pp_old, 'pp_new', pp_new, 'pp_priced', all_ok,
                            'kept_sell', greatest(due - ns - pp_old, 0), 'total_rooms', total, 'marked', marked,
                            'open', (SELECT to_jsonb(q) FROM public.room_noshow_requests q WHERE q.reservation_id = _reservation AND q.status = 'pending' LIMIT 1));
END $function$;

DROP FUNCTION IF EXISTS public.hotel_room_noshow_request(uuid, numeric, numeric, jsonb, text);
DROP FUNCTION IF EXISTS ops_private.hb_room_noshow_request(uuid, numeric, numeric, jsonb, text);
CREATE OR REPLACE FUNCTION ops_private.hb_room_noshow_request(_reservation uuid, _hotel_fee numeric, _customer_fee numeric, _refund jsonb,
                                                              _reason text, _pay_way text DEFAULT '', _pay_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s jsonb; hf numeric := round(coalesce(_hotel_fee, 0), 2); cf numeric := round(coalesce(_customer_fee, 0), 2);
        net numeric; back numeric; owes numeric; rid uuid; nsell numeric;
BEGIN
  PERFORM ops_private.hb_require();
  s := ops_private.hb_room_settlement(_reservation);
  IF jsonb_array_length(s->'rooms') = 0 AND jsonb_array_length(s->'postponed') = 0 THEN
    RAISE EXCEPTION 'مفيش غرف معلّمة «لم يسكن» أو «أجّل»' USING ERRCODE = '23514';
  END IF;
  IF (s->>'marked')::int < (s->>'total_rooms')::int THEN
    RAISE EXCEPTION 'علّم كل الغرف (سكن / لم يسكن / أجّل) قبل إرسال التسوية' USING ERRCODE = '23514';
  END IF;
  IF NOT (s->>'pp_priced')::boolean THEN
    RAISE EXCEPTION 'مفيش سعر للفندق في تاريخ التأجيل؛ اطلب من التعاقدات تسعير التواريخ دي' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب التسوية' USING ERRCODE = '23514'; END IF;
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > (s->>'ns_sell')::numeric + (s->>'pp_old')::numeric THEN
    RAISE EXCEPTION 'غرامة العميل أكبر من سعر الغرف اللي لم تسكن أو اتأجلت' USING ERRCODE = '23514';
  END IF;
  nsell := (s->>'pp_new')::numeric;
  -- المدفوع - الغرف اللي سكنت - غرامة العميل - سعر الغرف المؤجلة الجديد: موجب يرجع للعميل، سالب هو اللي عليه
  net := round((s->>'paid')::numeric - (s->>'kept_sell')::numeric - cf - nsell, 2);
  back := greatest(net, 0); owes := greatest(-net, 0);
  IF back > 0 THEN
    IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN RAISE EXCEPTION 'اختار حساب رد العميل' USING ERRCODE = '23514'; END IF;
    IF coalesce(_refund->>'pledge', '') <> 'true' THEN RAISE EXCEPTION 'لازم تتعهد بصحة بيانات حساب العميل' USING ERRCODE = '23514'; END IF;
  END IF;
  INSERT INTO public.room_noshow_requests(reservation_id, rooms, reason, currency, paid, kept_sell, ns_sell, ns_cost, hotel_fee, customer_fee,
                                          refund_amount, refund, postponed, new_total, owes, pay_way, pay_date)
  VALUES (_reservation, s->'rooms', btrim(_reason), s->>'currency', (s->>'paid')::numeric, (s->>'kept_sell')::numeric,
          (s->>'ns_sell')::numeric, nullif(s->>'ns_cost', '')::numeric, hf, cf, back, CASE WHEN back > 0 THEN _refund END,
          s->'postponed', nsell, owes, coalesce(_pay_way, ''), _pay_date)
  RETURNING id INTO rid;
  PERFORM ops_private.res_event(_reservation, 'rooms_noshow_requested', NULL, NULL, btrim(_reason),
    jsonb_build_object('request', rid, 'hotel_fee', hf, 'customer_fee', cf, 'refund', back, 'owes', owes,
                       'cancelled', s->'rooms', 'postponed', s->'postponed'));
  RETURN jsonb_build_object('id', rid, 'refund_amount', back, 'owes', owes);
END $function$;
CREATE OR REPLACE FUNCTION public.hotel_room_noshow_request(_reservation uuid, _hotel_fee numeric, _customer_fee numeric, _refund jsonb,
                                                            _reason text, _pay_way text DEFAULT '', _pay_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_noshow_request(_reservation, _hotel_fee, _customer_fee, _refund, _reason, _pay_way, _pay_date) $f$;
REVOKE ALL ON FUNCTION public.hotel_room_noshow_request(uuid, numeric, numeric, jsonb, text, text, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_room_noshow_request(uuid, numeric, numeric, jsonb, text, text, date) TO authenticated;
