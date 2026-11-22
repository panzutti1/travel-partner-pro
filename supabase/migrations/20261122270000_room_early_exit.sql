-- «خروج مبكر» (owner 2026-11-22): غرفة سكنت وخرجت قبل نهاية الحجز. الموظف يحدد يوم الخروج الفعلي والسبب وغرامة الفندق
-- وغرامة العميل، والنظام يحسب الليالي اللي اتخصمت، والطلب يروح للمدير العام. أول ما يوافق بيتنفذ على نفس الحجز
-- (تعديل بيع وتكلفة)، ولو العميل له فلوس بيتفتح طلب تحويل لوحده.
CREATE TABLE IF NOT EXISTS public.room_early_exit_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  room_type_id uuid NOT NULL REFERENCES public.room_types(id),
  unit_idx int NOT NULL CHECK (unit_idx >= 0),
  old_out date NOT NULL,
  new_out date NOT NULL,
  nights_used int NOT NULL,
  nights_cut int NOT NULL,
  currency text NOT NULL,
  cut_sell numeric(14,2) NOT NULL DEFAULT 0,
  cut_cost numeric(14,2),
  hotel_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (hotel_fee >= 0),
  customer_fee numeric(14,2) NOT NULL DEFAULT 0 CHECK (customer_fee >= 0),
  paid numeric(14,2) NOT NULL DEFAULT 0,
  refund_amount numeric(14,2) NOT NULL DEFAULT 0,
  refund jsonb,
  reason text NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX IF NOT EXISTS room_early_exit_one_open ON public.room_early_exit_requests(reservation_id, room_type_id, unit_idx) WHERE status = 'pending';
ALTER TABLE public.room_early_exit_requests ENABLE ROW LEVEL SECURITY;

-- حساب الخروج المبكر لغرفة: الليالي اللي اتستخدمت واللي اتخصمت وسعرها (للعميل وللفندق)
CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_quote(_reservation uuid, _room_type uuid, _unit int, _new_out date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE b public.hotel_bookings; st public.reservation_stays; c public.reservation_stay_costs; rm public.reservation_stay_rooms; n int; used int; cut int;
        unit_sell numeric; unit_cost numeric; m record;
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id;
  IF st.id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM public.reservation_stay_costs WHERE stay_id = st.id;
  SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = st.id AND room_type_id = _room_type;
  IF rm.id IS NULL OR _unit < 0 OR _unit >= rm.qty THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  n := greatest(st.check_out - st.check_in, 1);
  used := _new_out - st.check_in; cut := st.check_out - _new_out;
  IF used < 1 OR cut < 1 THEN RAISE EXCEPTION 'يوم الخروج لازم يكون بعد الدخول وقبل الخروج الأصلي' USING ERRCODE = '22023'; END IF;
  unit_sell := round(rm.sell_total / greatest(rm.qty, 1), 2);
  unit_cost := CASE WHEN c.room_cost_totals ? rm.room_type_code THEN round((c.room_cost_totals->>rm.room_type_code)::numeric / greatest(rm.qty, 1), 2) END;
  SELECT * INTO m FROM ops_private.hb_money(_reservation);
  RETURN jsonb_build_object('currency', st.currency, 'nights', n, 'nights_used', used, 'nights_cut', cut, 'old_out', st.check_out,
    'unit_sell', unit_sell, 'cut_sell', round(unit_sell / n * cut, 2),
    'unit_cost', unit_cost, 'cut_cost', CASE WHEN unit_cost IS NOT NULL THEN round(unit_cost / n * cut, 2) END,
    'paid', coalesce(m.paid, 0), 'due', coalesce(m.due, 0));
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_request(_reservation uuid, _room_type uuid, _unit int, _new_out date, _hotel_fee numeric,
        _customer_fee numeric, _reason text, _refund jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE q jsonb; hf numeric := round(coalesce(_hotel_fee, 0), 2); cf numeric := round(coalesce(_customer_fee, 0), 2); back numeric; rid uuid; b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.stage NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN RAISE EXCEPTION 'الحجز ده مش في مرحلة تسمح بخروج مبكر' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in') THEN
    RAISE EXCEPTION 'الخروج المبكر للغرف اللي اتسكنت بس' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الخروج المبكر' USING ERRCODE = '23514'; END IF;
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  q := ops_private.hb_early_exit_quote(_reservation, _room_type, _unit, _new_out);
  IF cf > (q->>'cut_sell')::numeric THEN RAISE EXCEPTION 'غرامة العميل أكبر من سعر الليالي اللي اتخصمت' USING ERRCODE = '23514'; END IF;
  back := greatest(round((q->>'paid')::numeric - ((q->>'due')::numeric - (q->>'cut_sell')::numeric + cf), 2), 0);
  IF back > 0 THEN
    IF _refund IS NULL OR jsonb_typeof(_refund) <> 'object' THEN RAISE EXCEPTION 'اختار حساب رد العميل' USING ERRCODE = '23514'; END IF;
    IF coalesce(_refund->>'pledge', '') <> 'true' THEN RAISE EXCEPTION 'لازم تتعهد بصحة بيانات حساب العميل' USING ERRCODE = '23514'; END IF;
  END IF;
  INSERT INTO public.room_early_exit_requests(reservation_id, room_type_id, unit_idx, old_out, new_out, nights_used, nights_cut, currency, cut_sell, cut_cost,
         hotel_fee, customer_fee, paid, refund_amount, refund, reason)
  VALUES (_reservation, _room_type, _unit, (q->>'old_out')::date, _new_out, (q->>'nights_used')::int, (q->>'nights_cut')::int, q->>'currency',
          (q->>'cut_sell')::numeric, nullif(q->>'cut_cost', '')::numeric, hf, cf, (q->>'paid')::numeric, back, CASE WHEN back > 0 THEN _refund END, btrim(_reason))
  RETURNING id INTO rid;
  PERFORM ops_private.res_event(_reservation, 'early_exit_requested', NULL, NULL, btrim(_reason),
    jsonb_build_object('request', rid, 'room_type', _room_type, 'unit', _unit, 'new_out', _new_out, 'hotel_fee', hf, 'customer_fee', cf, 'refund', back));
  RETURN jsonb_build_object('id', rid, 'refund_amount', back);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE q public.room_early_exit_requests; r public.reservations; b public.hotel_bookings; st public.reservation_stays; hf numeric; cf numeric; m record; back numeric; ref jsonb;
        why text;
BEGIN
  PERFORM ops_private.hb_require();
  IF NOT ops_private.cancel_can_decide() THEN RAISE EXCEPTION 'القرار للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.room_early_exit_requests WHERE id = _request FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT coalesce(_approve, false) THEN
    UPDATE public.room_early_exit_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')) WHERE id = q.id;
    PERFORM ops_private.res_event(q.reservation_id, 'early_exit_rejected', NULL, NULL, btrim(coalesce(_note, '')), jsonb_build_object('request', q.id));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;
  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2); cf := round(coalesce(_customer_fee, q.customer_fee), 2);
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > q.cut_sell THEN RAISE EXCEPTION 'غرامة العميل أكبر من سعر الليالي اللي اتخصمت' USING ERRCODE = '23514'; END IF;
  why := 'خروج مبكر: ' || q.reason;
  SELECT * INTO r FROM public.reservations WHERE id = q.reservation_id;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = q.reservation_id FOR UPDATE;
  SELECT * INTO st FROM public.reservation_stays WHERE id = b.stay_id FOR UPDATE;
  -- البيع: ناقص الليالي اللي اتخصمت وزائد غرامة العميل. التكلفة: ناقص تكلفة الليالي وزائد غرامة الفندق
  UPDATE public.reservation_stays SET sell_adjustment = sell_adjustment - q.cut_sell + cf,
         adjustment_reason = left(btrim(adjustment_reason || ' خروج مبكر: ' || q.reason), 500) WHERE id = st.id;
  IF q.cut_cost IS NOT NULL OR hf > 0 THEN
    UPDATE public.reservation_stay_costs SET cost_adjustment = cost_adjustment - coalesce(q.cut_cost, 0) + hf,
           cost_note = btrim(cost_note || ' خروج مبكر: ' || q.reason) WHERE stay_id = st.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'مفيش تكلفة مسجلة للحجز' USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT * INTO m FROM ops_private.hb_money(q.reservation_id);
  back := greatest(round(coalesce(m.paid, 0) - coalesce(m.due, 0), 2), 0);
  IF back > 0.005 THEN
    IF q.refund IS NULL THEN
      RAISE EXCEPTION 'المبلغ الراجع للعميل (%) زاد بعد تعديلك؛ ارفض الطلب عشان الموظف يبعته بحساب الرد', back USING ERRCODE = '23514';
    END IF;
    ref := ops_private.hb_amend_refund(q.reservation_id, back, q.currency, q.refund, why);
  END IF;
  UPDATE public.room_early_exit_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')),
         hotel_fee = hf, customer_fee = cf, refund_amount = coalesce((ref->>'amount')::numeric, 0) WHERE id = q.id;
  PERFORM ops_private.res_event(q.reservation_id, 'early_exit_approved', NULL, NULL, btrim(coalesce(_note, '')),
    jsonb_build_object('request', q.id, 'hotel_fee', hf, 'customer_fee', cf, 'cut_sell', q.cut_sell, 'refund', ref));
  RETURN jsonb_build_object('status', 'approved', 'refund', ref);
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_list(_status text DEFAULT 'pending', _reservation uuid DEFAULT NULL) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  PERFORM ops_private.hb_require();
  IF _reservation IS NULL AND NOT ops_private.cancel_can_decide() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(to_jsonb(q) || jsonb_build_object('ref', r.ref, 'customer', p.name, 'hotel', a.name, 'room', t.name_ar,
             'check_in', s.check_in, 'by', coalesce(nullif(btrim(u.full_name), ''), u.email)) ORDER BY q.created_at DESC)
      FROM public.room_early_exit_requests q
      JOIN public.reservations r ON r.id = q.reservation_id
      LEFT JOIN public.parties p ON p.id = r.customer_party_id
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
      LEFT JOIN public.room_types t ON t.id = q.room_type_id
      LEFT JOIN public.profiles u ON u.id = q.created_by
     WHERE (_reservation IS NULL AND q.status = coalesce(nullif(_status, ''), 'pending')) OR q.reservation_id = _reservation), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.hotel_early_exit_quote(_reservation uuid, _room_type uuid, _unit int, _new_out date) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_early_exit_quote(_reservation, _room_type, _unit, _new_out) $f$;
CREATE OR REPLACE FUNCTION public.hotel_early_exit_request(_reservation uuid, _room_type uuid, _unit int, _new_out date, _hotel_fee numeric, _customer_fee numeric, _reason text, _refund jsonb)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_early_exit_request(_reservation, _room_type, _unit, _new_out, _hotel_fee, _customer_fee, _reason, _refund) $f$;
CREATE OR REPLACE FUNCTION public.hotel_early_exit_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text) RETURNS jsonb
 LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_early_exit_decide(_request, _approve, _hotel_fee, _customer_fee, _note) $f$;
CREATE OR REPLACE FUNCTION public.hotel_early_exit_list(_status text DEFAULT 'pending', _reservation uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_early_exit_list(_status, _reservation) $f$;
REVOKE ALL ON FUNCTION public.hotel_early_exit_quote(uuid, uuid, int, date), public.hotel_early_exit_request(uuid, uuid, int, date, numeric, numeric, text, jsonb),
  public.hotel_early_exit_decide(uuid, boolean, numeric, numeric, text), public.hotel_early_exit_list(text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_early_exit_quote(uuid, uuid, int, date), public.hotel_early_exit_request(uuid, uuid, int, date, numeric, numeric, text, jsonb),
  public.hotel_early_exit_decide(uuid, boolean, numeric, numeric, text), public.hotel_early_exit_list(text, uuid) TO authenticated;

-- مكتب المدير العام: طلبات الخروج المبكر في قسم «الإلغاء»
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.gm_inbox'::regproc);
  d2 := replace(d, E'    out := out || jsonb_build_object(''rooms'', ops_private.hb_room_noshow_list(''pending''));',
    E'    out := out || jsonb_build_object(''rooms'', ops_private.hb_room_noshow_list(''pending''));\n    out := out || jsonb_build_object(''early_exits'', ops_private.hb_early_exit_list(''pending'', NULL));');
  IF d2 = d THEN RAISE EXCEPTION 'gm_inbox patch did not match'; END IF;
  EXECUTE d2;
END $m$;
