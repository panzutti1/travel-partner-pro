-- A PLANNED amount above what the booking asks for (owner 2026-12-15: «لو 3ميل 7asab 1k … momkan 27ot 2n 3ameil
-- haydf3 ba3den akter men 1k maslan 1200 w 200 deh ya7sal feha nafs al bay7sl le flos zayda»). The same rule as money
-- actually paid above the booking (20261207120000_overpay_to_credit): nothing refuses it, the booking keeps its price and
-- the extra becomes the customer's balance — but only once the money really comes in. Until then the extra is only
-- EXPECTED: it is kept apart on the plan (`extra_planned`, `extra_way`), never in `arrival_amount` / `hotel_amount`
-- (those stay «the part of the booking's price paid that way», so every existing rule — what is left to us, payables,
-- receivables, the financial position — is unchanged). It is shown, and it pre-fills the amount to collect.
--   * «إنشاء حجز»: `payment.extra_planned` / `extra_way` / `extra_currency` in the payload → `ub_create_now` puts it on
--     the last booking of that currency;
--   * the booking page: `booking_payment_plan_set` (arrival / at the supplier) and `booking_supplier_collect_set` keep
--     what fits in the booking and put the rest as the planned extra; `booking_set_customer_installments` trims a
--     schedule that adds up to more than what is left (latest payment first) and keeps the trimmed part as the extra;
--     `booking_plan_extra_set(reservation, amount, way)` sets it directly (one date «تاريخ الدفع» with an amount);
--   * `extra_left` = planned − what was paid above the booking since it was planned (`overpaid_to_balance` events of
--     the booking group). Additions + guarded text replaces (they fail if the live functions changed).

ALTER TABLE public.reservation_payment_plans
  ADD COLUMN IF NOT EXISTS extra_planned numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS extra_way text,
  ADD COLUMN IF NOT EXISTS extra_set_at timestamptz;
ALTER TABLE public.reservation_payment_plans
  ADD CONSTRAINT reservation_payment_plans_extra_ok
  CHECK (extra_planned >= 0 AND (extra_way IS NULL OR extra_way IN ('transfer', 'cash', 'arrival', 'hotel')));

-- what is still expected of the planned extra
CREATE OR REPLACE FUNCTION ops_private.plan_extra_left(_reservation uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN coalesce(pl.extra_planned, 0) <= 0 THEN 0 ELSE greatest(0, round(pl.extra_planned - coalesce((
           SELECT sum((e.details->>'amount')::numeric)
             FROM public.reservation_events e JOIN public.reservations r2 ON r2.id = e.reservation_id
            WHERE coalesce(r2.group_id, r2.id) = coalesce(r.group_id, r.id) AND e.event = 'overpaid_to_balance'
              AND e.created_at >= pl.extra_set_at), 0), 2)) END
    FROM public.reservation_payment_plans pl JOIN public.reservations r ON r.id = pl.reservation_id
   WHERE pl.reservation_id = _reservation
$$;
REVOKE ALL ON FUNCTION ops_private.plan_extra_left(uuid) FROM PUBLIC, anon, authenticated;

-- write the planned extra (0 clears it); a plan row is made when there is none
CREATE OR REPLACE FUNCTION ops_private.plan_extra_put(_reservation uuid, _amount numeric, _way text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE amt numeric := round(greatest(coalesce(_amount, 0), 0), 2); w text := nullif(coalesce(_way, ''), '');
        pl public.reservation_payment_plans; mon record; ref text;
BEGIN
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  IF ref IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF amt > 0 AND (w IS NULL OR w NOT IN ('transfer', 'cash', 'arrival', 'hotel')) THEN
    RAISE EXCEPTION 'اختار الزيادة هتتدفع إزاي (الحجز %)', ref USING ERRCODE = '22023';
  END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF amt <= 0 THEN
    IF coalesce(pl.extra_planned, 0) > 0 THEN
      UPDATE public.reservation_payment_plans SET extra_planned = 0, extra_way = NULL, extra_set_at = NULL
       WHERE reservation_id = _reservation;
      PERFORM ops_private.res_event(_reservation, 'plan_extra_set', NULL, NULL, '',
        jsonb_build_object('amount', 0, 'before', pl.extra_planned, 'way', pl.extra_way));
    END IF;
    RETURN;
  END IF;
  IF w = 'arrival' AND coalesce(pl.arrival_account_id, nullif(current_setting('vx.arrival_box', true), '')::uuid) IS NULL THEN
    RAISE EXCEPTION 'اختار الخزنة اللي العميل هيدفع فيها عند الوصول (الحجز %)', ref USING ERRCODE = '23514';
  END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  IF pl.reservation_id IS NULL THEN
    INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount,
                                                 hotel_amount, arrival_account_id)
    VALUES (_reservation, mon.currency, mon.due, 0, 0, 0, 0,
            CASE WHEN w = 'arrival' THEN nullif(current_setting('vx.arrival_box', true), '')::uuid END);
  END IF;
  IF pl.extra_planned = amt AND pl.extra_way = w THEN RETURN; END IF;
  UPDATE public.reservation_payment_plans SET extra_planned = amt, extra_way = w, extra_set_at = now()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'plan_extra_set', NULL, NULL,
    'متوقع العميل يدفع ' || amt || ' ' || mon.currency || ' زيادة عن الحجز — هتتحط رصيد له لما يدفعها',
    jsonb_build_object('amount', amt, 'way', w, 'currency', mon.currency, 'before', coalesce(pl.extra_planned, 0)));
END $$;
REVOKE ALL ON FUNCTION ops_private.plan_extra_put(uuid, numeric, text) FROM PUBLIC, anon, authenticated;

-- the screen's call (booking team or finance), on a live booking
CREATE OR REPLACE FUNCTION ops_private.plan_extra_change(_reservation uuid, _amount numeric, _way text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT b.stage INTO st FROM public.hotel_bookings b WHERE b.reservation_id = _reservation FOR UPDATE;
  IF coalesce(st, '') = 'cancelled' THEN RAISE EXCEPTION 'الحجز ده ملغي' USING ERRCODE = '23514'; END IF;
  IF coalesce(_amount, 0) < 0 THEN RAISE EXCEPTION 'المبلغ لازم يكون موجب' USING ERRCODE = '23514'; END IF;
  PERFORM ops_private.plan_extra_put(_reservation, _amount, _way);
  RETURN ops_private.pay_plan_json(_reservation);
END $$;
REVOKE ALL ON FUNCTION ops_private.plan_extra_change(uuid, numeric, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.booking_plan_extra_set(_reservation uuid, _amount numeric, _way text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.plan_extra_change(_reservation, _amount, _way) $$;
REVOKE ALL ON FUNCTION public.booking_plan_extra_set(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_plan_extra_set(uuid, numeric, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.plan_extra_change(uuid, numeric, text) TO authenticated;

-- a schedule above what is left: cut the latest payments down, the cut part is the planned extra
CREATE OR REPLACE FUNCTION ops_private.inst_trim_extra(_items jsonb, _owed numeric, OUT items jsonb, OUT extra numeric, OUT way text)
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE total numeric; rem numeric; it jsonb; a numeric; cut numeric; i int; arr jsonb[];
BEGIN
  items := coalesce(_items, '[]'); extra := 0; way := NULL;
  SELECT coalesce(sum((e->>'amount')::numeric), 0) INTO total FROM jsonb_array_elements(items) e;
  rem := round(total - greatest(coalesce(_owed, 0), 0), 2);
  IF rem <= 0.01 THEN RETURN; END IF;
  extra := rem;
  SELECT array_agg(e ORDER BY o) INTO arr FROM jsonb_array_elements(items) WITH ORDINALITY t(e, o);
  FOR i IN REVERSE cardinality(arr) .. 1 LOOP
    EXIT WHEN rem <= 0;
    a := (arr[i]->>'amount')::numeric;
    cut := least(rem, a);
    IF way IS NULL THEN way := arr[i]->>'way'; END IF;
    arr[i] := jsonb_set(arr[i], '{amount}', to_jsonb(round(a - cut, 2)));
    rem := round(rem - cut, 2);
  END LOOP;
  SELECT coalesce(jsonb_agg(e ORDER BY o), '[]') INTO items
    FROM unnest(arr) WITH ORDINALITY t(e, o) WHERE (e->>'amount')::numeric > 0;
END $$;
REVOKE ALL ON FUNCTION ops_private.inst_trim_extra(jsonb, numeric) FROM PUBLIC, anon, authenticated;

-- «إنشاء حجز»: the planned extra from the payload goes on the last booking of its currency
CREATE OR REPLACE FUNCTION ops_private.ub_extra_from_payload(_res jsonb, _payload jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE amt numeric; w text; cur text; i int; rid uuid; pick uuid;
BEGIN
  BEGIN amt := round(coalesce(nullif(_payload->'payment'->>'extra_planned', '')::numeric, 0), 2);
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'الزيادة المتوقعة مش رقم' USING ERRCODE = '22023'; END;
  IF amt <= 0 THEN RETURN; END IF;
  w := coalesce(_payload->'payment'->>'extra_way', '');
  cur := nullif(_payload->'payment'->>'extra_currency', '');
  IF jsonb_typeof(_res->'bookings') <> 'array' THEN RETURN; END IF;
  FOR i IN REVERSE jsonb_array_length(_res->'bookings') - 1 .. 0 LOOP
    rid := nullif(_res->'bookings'->i->>'id', '')::uuid;
    CONTINUE WHEN rid IS NULL;
    IF pick IS NULL THEN pick := rid; END IF;
    IF cur IS NULL OR (SELECT m.currency FROM ops_private.hb_money(rid) m) = cur THEN pick := rid; EXIT; END IF;
  END LOOP;
  IF pick IS NULL THEN RETURN; END IF;
  IF w = 'arrival' THEN
    PERFORM set_config('vx.arrival_box', coalesce(nullif(_payload->'payment'->>'extra_box', ''),
                       (SELECT p.arrival_account_id::text FROM public.reservation_payment_plans p WHERE p.reservation_id = pick), ''), true);
  END IF;
  PERFORM ops_private.plan_extra_put(pick, amt, w);
END $$;
REVOKE ALL ON FUNCTION ops_private.ub_extra_from_payload(jsonb, jsonb) FROM PUBLIC, anon, authenticated;

DO $patch$
DECLARE src text; out text;
BEGIN
  -- 1) «إنشاء حجز»
  src := pg_get_functiondef('ops_private.ub_create_now(jsonb)'::regprocedure);
  out := replace(src, $a$  RETURN res || jsonb_build_object('supplier_now', outj);$a$,
    $b$  PERFORM ops_private.ub_extra_from_payload(res, _payload);  -- planned_extra
  RETURN res || jsonb_build_object('supplier_now', outj);$b$);
  IF out = src THEN RAISE EXCEPTION 'ub_create_now changed'; END IF;
  EXECUTE out;

  -- 2) arrival / at-the-supplier plan above what is left
  src := pg_get_functiondef('ops_private.pay_plan_change(uuid,numeric,numeric)'::regprocedure);
  out := replace(src, $a$DECLARE r public.reservations; mon record;$a$,
                      $a$DECLARE ex numeric := 0; cut_h numeric := 0; ex_way text; r public.reservations; mon record;$a$);
  IF out = src THEN RAISE EXCEPTION 'pay_plan_change changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  IF arr + htl > round(mon.due - mon.paid, 2) THEN
    RAISE EXCEPTION 'عند الوصول + في الفندق أكبر من المتبقي على العميل (% %)', round(mon.due - mon.paid, 2), mon.currency
      USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.pay_plan_set(_reservation, arr, htl);$a$,
  $b$  -- more than what is left (owner 2026-12-15): what fits stays the plan, the rest is the planned extra
  ex := greatest(round(arr + htl - greatest(round(mon.due - mon.paid, 2), 0), 2), 0);
  IF ex > 0 THEN
    cut_h := least(htl, ex);
    htl := round(htl - cut_h, 2);
    arr := greatest(round(arr - (ex - cut_h), 2), 0);
    ex_way := CASE WHEN cut_h >= ex - cut_h THEN 'hotel' ELSE 'arrival' END;
  END IF;
  PERFORM ops_private.pay_plan_set(_reservation, arr, htl);
  IF ex > 0 THEN
    PERFORM ops_private.plan_extra_put(_reservation, ex, ex_way);
  ELSIF (SELECT p.extra_way FROM public.reservation_payment_plans p WHERE p.reservation_id = _reservation) IN ('arrival', 'hotel') THEN
    PERFORM ops_private.plan_extra_put(_reservation, 0, NULL);
  END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_plan_change changed (cap)'; END IF;
  EXECUTE out;

  -- 3) collection planned at the supplier above what is left
  src := pg_get_functiondef('ops_private.supplier_collect_set(uuid,numeric)'::regprocedure);
  out := replace(src, $a$DECLARE pl public.reservation_payment_plans;$a$, $a$DECLARE ex numeric := 0; pl public.reservation_payment_plans;$a$);
  IF out = src THEN RAISE EXCEPTION 'supplier_collect_set changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  IF amt - ops_private.sup_collect_recorded(_reservation) > left_ + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', ref, greatest(left_, 0), mon.currency USING ERRCODE = '23514';
  END IF;$a$, $b$  IF amt - ops_private.sup_collect_recorded(_reservation) > left_ + 0.005 THEN
    -- more than what is left (owner 2026-12-15): the rest is the planned extra at the supplier
    ex := round(amt - ops_private.sup_collect_recorded(_reservation) - greatest(left_, 0), 2);
    amt := round(amt - ex, 2);
  END IF;
  IF ex > 0.005 THEN
    PERFORM ops_private.plan_extra_put(_reservation, ex, 'hotel');
  ELSIF NOT (pg_trigger_depth() > 0 AND current_setting('vx.collect_sync', true) = 'on')
        AND (SELECT p.extra_way FROM public.reservation_payment_plans p WHERE p.reservation_id = _reservation) = 'hotel' THEN
    PERFORM ops_private.plan_extra_put(_reservation, 0, NULL);
  END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_collect_set changed (cap)'; END IF;
  EXECUTE out;

  -- 4) a schedule above what is left
  src := pg_get_functiondef('ops_private.booking_set_customer_installments(uuid,jsonb,text)'::regprocedure);
  out := replace(src, $a$DECLARE a uuid;$a$, $a$DECLARE ex numeric := 0; ex_way text; a uuid;$a$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  IF jsonb_array_length(items) = 1 THEN$a$, $b$  IF jsonb_array_length(items) > 0 THEN  -- planned_extra
    SELECT t.items, t.extra, t.way INTO items, ex, ex_way
      FROM ops_private.inst_trim_extra(items, ops_private.inst_outstanding(rids)) t;
    IF jsonb_array_length(items) = 1 AND ex > 0 THEN
      RAISE EXCEPTION 'من غير الزيادة (%) فاضل دفعة واحدة — اختار «دفعة واحدة» واكتب المبلغ', ex USING ERRCODE = '22023';
    END IF;
  END IF;
  IF jsonb_array_length(items) = 1 THEN$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (trim)'; END IF;
  src := out;
  out := replace(src, $a$  RETURN ops_private.inst_state(a);
END $function$$a$, $b$  PERFORM ops_private.plan_extra_put(x, 0, NULL) FROM unnest(rids) x
    WHERE (SELECT p.extra_planned FROM public.reservation_payment_plans p WHERE p.reservation_id = x) > 0;
  IF ex > 0 THEN PERFORM ops_private.plan_extra_put(rids[cardinality(rids)], ex, ex_way); END IF;
  RETURN ops_private.inst_state(a) || jsonb_build_object('extra', ex, 'extra_way', ex_way);
END $function$$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (return)'; END IF;
  EXECUTE out;

  -- 5) the plan shows it
  src := pg_get_functiondef('ops_private.pay_plan_json(uuid)'::regprocedure);
  out := replace(src, $a$    'hotel_amount', pl.hotel_amount,$a$, $b$    'extra_planned', pl.extra_planned, 'extra_way', pl.extra_way, 'extra_left', ops_private.plan_extra_left(_reservation),
    'hotel_amount', pl.hotel_amount,$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_plan_json changed'; END IF;
  EXECUTE out;

  -- 6) «التحصيل عند الوصول» shows the extra expected there
  src := pg_get_functiondef('ops_private.arrivals_board(uuid,text)'::regprocedure);
  out := replace(src, $a$        'arrival_amount', pl.arrival_amount, 'outstanding', mon.due - mon.paid,$a$,
    $b$        'arrival_amount', pl.arrival_amount, 'outstanding', mon.due - mon.paid,
        'extra', CASE WHEN pl.extra_way = 'arrival' THEN ops_private.plan_extra_left(r.id) ELSE 0 END,$b$);
  IF out = src THEN RAISE EXCEPTION 'arrivals_board changed'; END IF;
  EXECUTE out;
END $patch$;
