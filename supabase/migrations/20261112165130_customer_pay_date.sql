-- «الدفع» in «إنشاء حجز» (owner's decision 2026-11-12):
--  * the booking team never has to take a fixed share first: any amount now (even 100), or nothing now;
--    the hotel's minimum prepayment no longer limits what may be left for arrival / the hotel
--    (pay_plan_set keeps the other terms: arrival only with an arrival cashbox, hotel part ≤ the
--    hotel's max % and ≤ its cost). How and when WE pay the hotel (supplier schedule) is unchanged.
--  * nothing now → the date the customer will pay; part now → how the rest is paid
--    (transfer / cash / on arrival / at the hotel) and its date. Kept on every booking of the group:
--    reservations.customer_due_date / customer_pay_way. ub_create refuses money still owed to us
--    without a date. hotel_booking_detail returns them; booking_set_customer_due changes them later.

ALTER TABLE public.reservations
  ADD COLUMN IF NOT EXISTS customer_due_date date,
  ADD COLUMN IF NOT EXISTS customer_pay_way text NOT NULL DEFAULT '';
DO $c$ BEGIN
  ALTER TABLE public.reservations ADD CONSTRAINT reservations_customer_pay_way_check
    CHECK (customer_pay_way IN ('', 'transfer', 'cash', 'arrival', 'hotel'));
EXCEPTION WHEN duplicate_object THEN NULL; END $c$;

DO $mig$
DECLARE src text; out text;
BEGIN
  -- 1. no minimum prepayment for what is left for arrival / the hotel
  src := pg_get_functiondef('ops_private.pay_plan_set'::regproc);
  out := replace(src,
    $o$  later := round(mon.due * (100 - t.min_prepay_pct) / 100, 2);
  IF arr + htl > later THEN
    RAISE EXCEPTION 'لازم يتدفع لينا مقدم % %% على الأقل في الحجز %؛ أقصى مبلغ بعدين % %', t.min_prepay_pct, ref, later, mon.currency
      USING ERRCODE = '23514';
  END IF;$o$,
    $n$  IF arr + htl > mon.due THEN
    RAISE EXCEPTION 'اللي يتدفع عند الوصول وفي الفندق أكبر من سعر الحجز %', ref USING ERRCODE = '23514';
  END IF;$n$);
  out := replace(out, $o$round(mon.due * t.min_prepay_pct / 100, 2)$o$, $n$0::numeric$n$);
  out := replace(out, $o$VALUES (_reservation, mon.currency, mon.due, t.min_prepay_pct,$o$,
                      $n$VALUES (_reservation, mon.currency, mon.due, 0,$n$);
  IF out = src OR position('min_prepay_pct' in out) > 0 THEN RAISE EXCEPTION 'pay_plan_set: pattern not found'; END IF;
  EXECUTE out;

  -- 2. the customer's payment date and how the rest is paid
  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := replace(src,
    $o$  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$o$,
    $n$  PERFORM ops_private.ub_customer_due(rids, coalesce(_p->'payment', '{}'));
  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$n$);
  IF out = src THEN RAISE EXCEPTION 'ub_create: pattern not found'; END IF;
  -- the function it calls must exist first
  CREATE OR REPLACE FUNCTION ops_private.ub_customer_due(_rids uuid[], _pay jsonb)
  RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $f$
  DECLARE d date; w text := coalesce(nullif(_pay->>'rest_way', ''), ''); owed numeric;
  BEGIN
    BEGIN d := nullif(_pay->>'due_date', '')::date; EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'تاريخ دفع العميل مش مظبوط' USING ERRCODE = '22023';
    END;
    IF w NOT IN ('', 'transfer', 'cash', 'arrival', 'hotel') THEN
      RAISE EXCEPTION 'طريقة دفع الباقي غير معروفة' USING ERRCODE = '22023';
    END IF;
    -- still owed to us (not counting what is planned on arrival / at the hotel)
    SELECT coalesce(sum(greatest(0, m.due - m.paid - coalesce(p.arrival_amount, 0) - coalesce(p.hotel_amount, 0))), 0)
      INTO owed
      FROM unnest(_rids) x
      CROSS JOIN LATERAL ops_private.hb_money(x) m
      LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x;
    IF d IS NULL AND owed > 0 THEN
      RAISE EXCEPTION 'حدد العميل هيدفع الباقي إمتى (فاضل %)', owed USING ERRCODE = '23514';
    END IF;
    IF d IS NOT NULL AND d < ops_private.hb_today() THEN
      RAISE EXCEPTION 'تاريخ دفع العميل لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
    END IF;
    UPDATE public.reservations SET customer_due_date = d, customer_pay_way = w WHERE id = ANY(_rids);
  END $f$;
  REVOKE ALL ON FUNCTION ops_private.ub_customer_due(uuid[], jsonb) FROM PUBLIC, anon, authenticated;
  EXECUTE out;

  -- 3. the booking file sees them
  src := pg_get_functiondef('ops_private.hb_detail'::regproc);
  out := replace(src,
    $o$    'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,$o$,
    $n$    'customer_due', jsonb_build_object('date', r.customer_due_date, 'way', r.customer_pay_way),
    'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,$n$);
  IF out = src THEN RAISE EXCEPTION 'hb_detail: pattern not found'; END IF;
  EXECUTE out;
END $mig$;

-- change the date / way later from the booking file (booking team or finance)
CREATE OR REPLACE FUNCTION ops_private.booking_set_customer_due(_reservation uuid, _date date, _way text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w text := coalesce(_way, '');
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز أو الحسابات' USING ERRCODE = '42501';
  END IF;
  IF w NOT IN ('', 'transfer', 'cash', 'arrival', 'hotel') THEN
    RAISE EXCEPTION 'طريقة دفع الباقي غير معروفة' USING ERRCODE = '22023';
  END IF;
  IF _date IS NOT NULL AND _date < ops_private.hb_today() THEN
    RAISE EXCEPTION 'التاريخ لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservations SET customer_due_date = _date, customer_pay_way = w WHERE id = _reservation;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM ops_private.res_event(_reservation, 'customer_due_set', NULL, NULL, '',
    jsonb_build_object('date', _date, 'way', w));
END $$;
REVOKE ALL ON FUNCTION ops_private.booking_set_customer_due(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_set_customer_due(uuid, date, text) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.booking_set_customer_due(_reservation uuid, _date date, _way text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.booking_set_customer_due(_reservation, _date, _way) $$;
REVOKE ALL ON FUNCTION public.booking_set_customer_due(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_set_customer_due(uuid, date, text) TO authenticated, service_role;
