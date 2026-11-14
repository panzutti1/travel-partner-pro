-- «سجّل دفعة» on the booking's page (owner's decision 2026-11-14): whenever money is still owed, the team
-- records what the customer pays — any time, before or after the payment date — for the whole booking:
-- the customer's balance, a transfer and/or cash, spread over the booking's live services like
-- «إنشاء حجز» (what is due to us first, then the part planned on arrival; never the part paid at the hotel).
-- Idempotent by the form's key (booking_pay_keys); each receipt gets its own key derived from it.
CREATE TABLE IF NOT EXISTS public.booking_pay_keys (
  idem_key uuid PRIMARY KEY,
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  result jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.booking_pay_keys ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_pay_keys FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.booking_group_pay(_key uuid, _reservation uuid, _p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; rids uuid[]; done jsonb; pay jsonb; left_amt numeric; amt numeric; pass int;
        i int; rid uuid; mon record; pl public.reservation_payment_plans; a public.cash_accounts; cap numeric;
        fx numeric; n int := 0; cur text; bal numeric; used numeric; total numeric := 0;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تسجيل الدفع لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح الدفعة مفقود؛ أعد تحميل الصفحة' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(_key::text, 11));
  SELECT k.result INTO done FROM public.booking_pay_keys k WHERE k.idem_key = _key;
  IF done IS NOT NULL THEN RETURN done || jsonb_build_object('replayed', true); END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  -- the booking's live services, the earliest first
  SELECT array_agg(x.id ORDER BY x.start_d NULLS LAST, x.ref) INTO rids
  FROM (
    SELECT rr.id, rr.ref, coalesce(s.check_in, e.service_date) AS start_d
    FROM public.reservations rr
    JOIN public.hotel_bookings h ON h.reservation_id = rr.id
    LEFT JOIN public.reservation_stays s ON s.id = h.stay_id
    LEFT JOIN public.reservation_extras e ON e.id = h.extra_id
    WHERE (rr.id = r.id OR (r.group_id IS NOT NULL AND rr.group_id = r.group_id))
      AND h.stage IN ('awaiting', 'hotel_confirmation', 'confirmed', 'checked_in')
  ) x;
  IF rids IS NULL THEN RAISE EXCEPTION 'مفيش خدمة شغالة في الحجز ده' USING ERRCODE = '23514'; END IF;

  IF jsonb_typeof(_p->'use_balance') = 'object' THEN
    FOR cur, bal IN SELECT key, value::text::numeric FROM jsonb_each(_p->'use_balance') LOOP
      CONTINUE WHEN bal IS NULL OR bal <= 0;
      FOR i IN 1 .. cardinality(rids) LOOP
        EXIT WHEN bal <= 0;
        CONTINUE WHEN (ops_private.hb_money(rids[i])).currency <> cur;
        used := ops_private.pay_use_balance(rids[i], bal);
        bal := bal - used;
        total := total + used;
      END LOOP;
    END LOOP;
  END IF;

  FOR pay IN SELECT value FROM jsonb_array_elements(coalesce(_p->'payments', '[]')) LOOP
    left_amt := round(coalesce(nullif(pay->>'amount', '')::numeric, 0), 2);
    CONTINUE WHEN left_amt <= 0;
    n := n + 1;
    SELECT * INTO a FROM public.cash_accounts WHERE id = nullif(pay->>'account_id', '')::uuid;
    IF a.id IS NULL THEN RAISE EXCEPTION 'اختار الحساب أو الخزنة للدفعة %', n USING ERRCODE = '22023'; END IF;
    FOR pass IN 2 .. 3 LOOP
      FOR i IN 1 .. cardinality(rids) LOOP
        EXIT WHEN left_amt <= 0;
        rid := rids[i];
        SELECT * INTO mon FROM ops_private.hb_money(rid);
        fx := CASE WHEN mon.currency = a.currency THEN 1 ELSE ops_private.fx_cross(mon.currency, a.currency, ops_private.hb_today()) END;
        CONTINUE WHEN fx IS NULL;
        SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = rid;
        cap := CASE pass
                 WHEN 2 THEN mon.due - coalesce(pl.arrival_amount, 0) - coalesce(pl.hotel_amount, 0) - mon.paid
                 ELSE mon.due - coalesce(pl.hotel_amount, 0) - mon.paid END;
        amt := least(round(left_amt / fx, 2), cap);
        CONTINUE WHEN amt <= 0;
        amt := CASE WHEN amt = round(left_amt / fx, 2) THEN left_amt ELSE round(amt * fx, 2) END;
        PERFORM ops_private.hb_record_payment(md5(_key::text || ':' || n || ':' || rid)::uuid, rid, amt, a.id,
                                              nullif(pay->>'method_id', '')::uuid, coalesce(pay->>'transfer_ref', ''),
                                              coalesce(pay->>'receiver', ''), NULL, 'دفعة على الحجز');
        left_amt := left_amt - amt;
        total := total + amt;
      END LOOP;
    END LOOP;
    IF left_amt > 0 THEN
      RAISE EXCEPTION 'الدفعة % أكبر من الباقي على الحجز بـ % %', n, left_amt, a.currency USING ERRCODE = '23514';
    END IF;
  END LOOP;
  IF total <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي العميل دفعه' USING ERRCODE = '22023'; END IF;
  done := jsonb_build_object('reservation', r.id, 'services', cardinality(rids), 'payments', n);
  INSERT INTO public.booking_pay_keys(idem_key, reservation_id, result) VALUES (_key, r.id, done);
  RETURN done;
END $$;
REVOKE ALL ON FUNCTION ops_private.booking_group_pay(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_group_pay(uuid, uuid, jsonb) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.booking_group_pay(_key uuid, _reservation uuid, _payment jsonb)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.booking_group_pay(_key, _reservation, _payment) $$;
REVOKE ALL ON FUNCTION public.booking_group_pay(uuid, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_group_pay(uuid, uuid, jsonb) TO authenticated, service_role;
