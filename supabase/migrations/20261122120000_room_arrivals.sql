-- «كشف الوصول» لكل غرفة (owner 2026-11-22): كل غرفة في الحجز ليها حالتها (سكن / لم يسكن + سبب)، والغرف اللي
-- لم تسكن بتتسوّى في طلب واحد للمدير العام (غرامة الفندق، غرامة العميل، اللي يرجع للعميل وحسابه وتعهد الموظف).
-- مفيش فلوس بتتحرك هنا: القرار والتنفيذ للمدير العام.

CREATE TABLE IF NOT EXISTS public.hotel_room_arrivals (
  reservation_id uuid NOT NULL REFERENCES public.reservations(id) ON DELETE CASCADE,
  room_type_id   uuid NOT NULL REFERENCES public.room_types(id),
  unit_idx       int  NOT NULL CHECK (unit_idx >= 0),
  status         text NOT NULL CHECK (status IN ('in', 'no_show')),
  note           text NOT NULL DEFAULT '' CHECK (status = 'in' OR btrim(note) <> ''),
  marked_at      timestamptz NOT NULL DEFAULT now(),
  marked_by      uuid DEFAULT auth.uid(),
  PRIMARY KEY (reservation_id, room_type_id, unit_idx)
);
ALTER TABLE public.hotel_room_arrivals ENABLE ROW LEVEL SECURITY; -- الوصول من الدوال بس

CREATE TABLE IF NOT EXISTS public.room_noshow_requests (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  rooms          jsonb NOT NULL,             -- [{room_type_id, code, name, unit_idx, note, sell, cost}]
  reason         text NOT NULL CHECK (btrim(reason) <> ''),
  currency       text NOT NULL,
  paid           numeric NOT NULL,
  kept_sell      numeric NOT NULL,           -- سعر الغرف اللي سكنت
  ns_sell        numeric NOT NULL,           -- سعر الغرف اللي لم تسكن
  ns_cost        numeric,                    -- تكلفتها علينا
  hotel_fee      numeric NOT NULL DEFAULT 0 CHECK (hotel_fee >= 0),
  customer_fee   numeric NOT NULL DEFAULT 0 CHECK (customer_fee >= 0),
  refund_amount  numeric NOT NULL DEFAULT 0 CHECK (refund_amount >= 0),
  refund         jsonb,                      -- الحساب + التعهد
  status         text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  decided_by     uuid, decided_at timestamptz, decision_note text NOT NULL DEFAULT '',
  created_by     uuid DEFAULT auth.uid(), created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS room_noshow_one_open ON public.room_noshow_requests(reservation_id) WHERE status = 'pending';
ALTER TABLE public.room_noshow_requests ENABLE ROW LEVEL SECURITY;

-- الغرف وحالتها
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
               'guest', coalesce(rm.guest_names[i + 1], ''), 'status', a.status, 'note', coalesce(a.note, ''),
               'sell', round(rm.sell_total / greatest(rm.qty, 1), 2), 'nights', n);
    END LOOP;
  END LOOP;
  RETURN out;
END $function$;

-- تعليم غرف: [{room_type_id, unit_idx, status: in|no_show|clear, note}]
CREATE OR REPLACE FUNCTION ops_private.hb_room_mark(_reservation uuid, _marks jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; m jsonb; qty int; s text;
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
    ELSIF s IN ('in', 'no_show') THEN
      IF s = 'no_show' AND btrim(coalesce(m->>'note', '')) = '' THEN RAISE EXCEPTION 'اكتب سبب «لم يسكن»' USING ERRCODE = '23514'; END IF;
      INSERT INTO public.hotel_room_arrivals(reservation_id, room_type_id, unit_idx, status, note)
      VALUES (_reservation, (m->>'room_type_id')::uuid, (m->>'unit_idx')::int, s, btrim(coalesce(m->>'note', '')))
      ON CONFLICT (reservation_id, room_type_id, unit_idx)
      DO UPDATE SET status = excluded.status, note = excluded.note, marked_at = now(), marked_by = auth.uid();
    ELSE RAISE EXCEPTION 'حالة غير صالحة' USING ERRCODE = '22023'; END IF;
  END LOOP;
  PERFORM ops_private.res_event(_reservation, 'rooms_marked', NULL, NULL, '', jsonb_build_object('marks', _marks));
  RETURN ops_private.hb_room_arrivals(_reservation);
END $function$;

-- أرقام التسوية للغرف اللي لم تسكن (للعرض قبل الإرسال)
CREATE OR REPLACE FUNCTION ops_private.hb_room_settlement(_reservation uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; st public.reservation_stays; c public.reservation_stay_costs; cur text; paid numeric; due numeric;
        rooms jsonb := '[]'; ns numeric := 0; nsc numeric := 0; marked int; total int; x record; unit_cost numeric;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  cur := st.currency;
  paid := (ops_private.hb_money(_reservation)).paid; due := (ops_private.hb_money(_reservation)).due;
  SELECT coalesce(sum(qty), 0) INTO total FROM public.reservation_stay_rooms WHERE stay_id = st.id;
  SELECT count(*) INTO marked FROM public.hotel_room_arrivals WHERE reservation_id = _reservation;
  FOR x IN SELECT a.*, r.qty, r.sell_total, r.room_type_code, t.name_ar
             FROM public.hotel_room_arrivals a
             JOIN public.reservation_stay_rooms r ON r.stay_id = st.id AND r.room_type_id = a.room_type_id
             JOIN public.room_types t ON t.id = a.room_type_id
            WHERE a.reservation_id = _reservation AND a.status = 'no_show' ORDER BY t.name_ar, a.unit_idx LOOP
    unit_cost := CASE WHEN c.room_cost_totals ? x.room_type_code THEN round((c.room_cost_totals->>x.room_type_code)::numeric / greatest(x.qty, 1), 2) END;
    rooms := rooms || jsonb_build_object('room_type_id', x.room_type_id, 'code', x.room_type_code, 'name', x.name_ar, 'unit_idx', x.unit_idx,
               'note', x.note, 'sell', round(x.sell_total / greatest(x.qty, 1), 2), 'cost', unit_cost);
    ns := ns + round(x.sell_total / greatest(x.qty, 1), 2);
    nsc := nsc + coalesce(unit_cost, 0);
  END LOOP;
  RETURN jsonb_build_object('currency', cur, 'paid', paid, 'due', due, 'rooms', rooms, 'ns_sell', ns, 'ns_cost', nsc,
                            'kept_sell', greatest(due - ns, 0), 'total_rooms', total, 'marked', marked,
                            'open', (SELECT to_jsonb(r) FROM public.room_noshow_requests r WHERE r.reservation_id = _reservation AND r.status = 'pending' LIMIT 1));
END $function$;

-- إرسال التسوية للمدير العام
CREATE OR REPLACE FUNCTION ops_private.hb_room_noshow_request(_reservation uuid, _hotel_fee numeric, _customer_fee numeric, _refund jsonb, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s jsonb; total int; marked int; hf numeric := round(coalesce(_hotel_fee, 0), 2); cf numeric := round(coalesce(_customer_fee, 0), 2);
        back numeric; rid uuid;
BEGIN
  PERFORM ops_private.hb_require();
  s := ops_private.hb_room_settlement(_reservation);
  IF jsonb_array_length(s->'rooms') = 0 THEN RAISE EXCEPTION 'مفيش غرف معلّمة «لم يسكن»' USING ERRCODE = '23514'; END IF;
  IF (s->>'marked')::int < (s->>'total_rooms')::int THEN
    RAISE EXCEPTION 'علّم كل الغرف (سكن / لم يسكن) قبل إرسال التسوية' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب التسوية' USING ERRCODE = '23514'; END IF;
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > (s->>'ns_sell')::numeric THEN RAISE EXCEPTION 'غرامة العميل أكبر من سعر الغرف اللي لم تسكن' USING ERRCODE = '23514'; END IF;
  -- اللي يرجع للعميل = المدفوع - سعر الغرف اللي سكنت - غرامته
  back := greatest(round((s->>'paid')::numeric - (s->>'kept_sell')::numeric - cf, 2), 0);
  IF back > 0 THEN
    IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN RAISE EXCEPTION 'اختار حساب رد العميل' USING ERRCODE = '23514'; END IF;
    IF coalesce(_refund->>'pledge', '') <> 'true' THEN RAISE EXCEPTION 'لازم تتعهد بصحة بيانات حساب العميل' USING ERRCODE = '23514'; END IF;
  END IF;
  INSERT INTO public.room_noshow_requests(reservation_id, rooms, reason, currency, paid, kept_sell, ns_sell, ns_cost, hotel_fee, customer_fee, refund_amount, refund)
  VALUES (_reservation, s->'rooms', btrim(_reason), s->>'currency', (s->>'paid')::numeric, (s->>'kept_sell')::numeric,
          (s->>'ns_sell')::numeric, nullif(s->>'ns_cost', '')::numeric, hf, cf, back, CASE WHEN back > 0 THEN _refund END)
  RETURNING id INTO rid;
  PERFORM ops_private.res_event(_reservation, 'rooms_noshow_requested', NULL, NULL, btrim(_reason),
    jsonb_build_object('request', rid, 'hotel_fee', hf, 'customer_fee', cf, 'refund', back, 'rooms', s->'rooms'));
  RETURN jsonb_build_object('id', rid, 'refund_amount', back);
END $function$;

CREATE OR REPLACE FUNCTION public.hotel_room_arrivals(_reservation uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_arrivals(_reservation) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_mark(_reservation uuid, _marks jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_mark(_reservation, _marks) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_settlement(_reservation uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_settlement(_reservation) $f$;
CREATE OR REPLACE FUNCTION public.hotel_room_noshow_request(_reservation uuid, _hotel_fee numeric, _customer_fee numeric, _refund jsonb, _reason text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_room_noshow_request(_reservation, _hotel_fee, _customer_fee, _refund, _reason) $f$;
REVOKE ALL ON FUNCTION public.hotel_room_arrivals(uuid), public.hotel_room_mark(uuid, jsonb), public.hotel_room_settlement(uuid),
  public.hotel_room_noshow_request(uuid, numeric, numeric, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_room_arrivals(uuid), public.hotel_room_mark(uuid, jsonb), public.hotel_room_settlement(uuid),
  public.hotel_room_noshow_request(uuid, numeric, numeric, jsonb, text) TO authenticated;
