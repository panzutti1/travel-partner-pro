-- Paying LESS than the booking (owner 2026-12-16: «حجز 10,000 ممكن نحط إنه يدفع أقل 8,000 … الـ 2,000 هتبقى مديونية
-- على العميل … من غير ما نرجع للمدير العام»; the supplier is not concerned, his cost stays). The part of what is left
-- that the customer is NOT expected to pay on a date is kept on the plan as `debt_planned`: it needs no date and no
-- way, it stays owed (the booking keeps its price, «المتبقي» / statements / receivables already count it), and the
-- date / schedule covers only the rest. Additions + guarded text replaces.

ALTER TABLE public.reservation_payment_plans
  ADD COLUMN IF NOT EXISTS debt_planned numeric NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS debt_set_at timestamptz;
DO $c$ BEGIN
  ALTER TABLE public.reservation_payment_plans ADD CONSTRAINT reservation_payment_plans_debt_ok CHECK (debt_planned >= 0);
EXCEPTION WHEN duplicate_object THEN NULL; END $c$;

-- what the services of these bookings still owe, unscheduled (capped by what is still owed)
CREATE OR REPLACE FUNCTION ops_private.plan_debt_of(_rids uuid[])
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT least(
    coalesce((SELECT sum(p.debt_planned) FROM public.reservation_payment_plans p WHERE p.reservation_id = ANY(_rids)), 0),
    ops_private.inst_outstanding(_rids))
$$;
REVOKE ALL ON FUNCTION ops_private.plan_debt_of(uuid[]) FROM PUBLIC, anon, authenticated;

-- the bookings made together with this one (not cancelled)
CREATE OR REPLACE FUNCTION ops_private.plan_group_rids(_reservation uuid)
RETURNS uuid[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(array_agg(r.id ORDER BY r.created_at, r.id), ARRAY[_reservation])
    FROM public.reservations r
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
    JOIN public.reservations me ON me.id = _reservation
   WHERE coalesce(r.group_id, r.id) = coalesce(me.group_id, me.id)
     AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
$$;
REVOKE ALL ON FUNCTION ops_private.plan_group_rids(uuid) FROM PUBLIC, anon, authenticated;

-- what the booking (and the ones made with it) still owe, unscheduled
CREATE OR REPLACE FUNCTION ops_private.plan_debt_left(_reservation uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT round(ops_private.plan_debt_of(ops_private.plan_group_rids(_reservation)), 2)
$$;
REVOKE ALL ON FUNCTION ops_private.plan_debt_left(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.plan_debt_put(_reservation uuid, _amount numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE amt numeric := round(greatest(coalesce(_amount, 0), 0), 2); pl public.reservation_payment_plans; mon record; ref text;
BEGIN
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  IF ref IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF coalesce(pl.debt_planned, 0) = amt THEN RETURN; END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  IF pl.reservation_id IS NULL THEN
    IF amt <= 0 THEN RETURN; END IF;
    INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, hotel_amount)
    VALUES (_reservation, mon.currency, mon.due, 0, 0, 0, 0);
  END IF;
  UPDATE public.reservation_payment_plans
     SET debt_planned = amt, debt_set_at = CASE WHEN amt > 0 THEN now() END
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'plan_debt_set', NULL, NULL,
    CASE WHEN amt > 0 THEN amt || ' ' || mon.currency || ' مديونية على العميل من غير ميعاد' ELSE '' END,
    jsonb_build_object('amount', amt, 'before', coalesce(pl.debt_planned, 0), 'currency', mon.currency));
END $$;
REVOKE ALL ON FUNCTION ops_private.plan_debt_put(uuid, numeric) FROM PUBLIC, anon, authenticated;

-- «العميل هيدفع» in the booking file: the unscheduled part goes on the last booking of the group, the others lose theirs
CREATE OR REPLACE FUNCTION ops_private.plan_debt_change(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text; rids uuid[]; owed numeric; amt numeric := round(coalesce(_amount, 0), 2); x uuid;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT b.stage INTO st FROM public.hotel_bookings b WHERE b.reservation_id = _reservation FOR UPDATE;
  IF coalesce(st, '') = 'cancelled' THEN RAISE EXCEPTION 'الحجز ده ملغي' USING ERRCODE = '23514'; END IF;
  IF amt < 0 THEN RAISE EXCEPTION 'المبلغ لازم يكون موجب' USING ERRCODE = '23514'; END IF;
  rids := ops_private.plan_group_rids(_reservation);
  owed := ops_private.inst_outstanding(rids);
  IF amt > owed + 0.005 THEN
    RAISE EXCEPTION 'المديونية أكبر من اللي باقي على العميل (%)', owed USING ERRCODE = '23514';
  END IF;
  FOREACH x IN ARRAY rids LOOP
    PERFORM ops_private.plan_debt_put(x, CASE WHEN x = rids[cardinality(rids)] THEN amt ELSE 0 END);
  END LOOP;
  RETURN ops_private.pay_plan_json(_reservation);
END $$;
REVOKE ALL ON FUNCTION ops_private.plan_debt_change(uuid, numeric) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.plan_debt_change(uuid, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_plan_debt_set(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.plan_debt_change(_reservation, _amount) $$;
REVOKE ALL ON FUNCTION public.booking_plan_debt_set(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_plan_debt_set(uuid, numeric) TO authenticated;

DO $patch$
DECLARE src text; out text;
BEGIN
  -- «إنشاء حجز»: payment.debt_planned = the part of the rest with no date (on the last booking)
  src := pg_get_functiondef('ops_private.ub_customer_due(uuid[],jsonb)'::regprocedure);
  out := replace(src, $a$  DECLARE d date;$a$, $a$  DECLARE debt numeric := 0; d date;$a$);
  IF out = src THEN RAISE EXCEPTION 'ub_customer_due changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  BEGIN
    IF jsonb_typeof(_pay->'installments') = 'array'$a$, $b$  BEGIN
    BEGIN debt := round(greatest(coalesce(nullif(_pay->>'debt_planned', '')::numeric, 0), 0), 2);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'المديونية مش رقم' USING ERRCODE = '22023'; END;
    IF debt > 0 THEN  -- planned_debt
      debt := least(debt, ops_private.inst_outstanding(_rids));
      PERFORM ops_private.plan_debt_put(_rids[cardinality(_rids)], debt);
    END IF;
    IF jsonb_typeof(_pay->'installments') = 'array'$b$);
  IF out = src THEN RAISE EXCEPTION 'ub_customer_due changed (debt)'; END IF;
  src := out;
  out := replace(src, $a$      PERFORM ops_private.inst_write(ops_private.inst_anchor(_rids[1]), _rids, items, owed, arr, hot, 0);$a$,
                      $a$      PERFORM ops_private.inst_write(ops_private.inst_anchor(_rids[1]), _rids, items, greatest(owed - debt, 0), arr, hot, debt);$a$);
  IF out = src THEN RAISE EXCEPTION 'ub_customer_due changed (inst)'; END IF;
  src := out;
  out := replace(src, $a$    IF d IS NULL AND owed > 0 THEN$a$, $a$    IF d IS NULL AND owed - debt > 0.005 THEN$a$);
  IF out = src THEN RAISE EXCEPTION 'ub_customer_due changed (date)'; END IF;
  EXECUTE out;

  -- the schedule in the booking file covers what is left minus the unscheduled debt
  src := pg_get_functiondef('ops_private.booking_set_customer_installments(uuid,jsonb,text)'::regprocedure);
  out := replace(src, $a$DECLARE ex numeric := 0;$a$, $a$DECLARE debt numeric := 0; ex numeric := 0;$a$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  IF jsonb_array_length(items) > 0 THEN  -- planned_extra
    SELECT t.items, t.extra, t.way INTO items, ex, ex_way
      FROM ops_private.inst_trim_extra(items, ops_private.inst_outstanding(rids)) t;$a$,
  $b$  debt := ops_private.plan_debt_of(rids);  -- planned_debt
  IF jsonb_array_length(items) > 0 THEN  -- planned_extra
    SELECT t.items, t.extra, t.way INTO items, ex, ex_way
      FROM ops_private.inst_trim_extra(items, ops_private.inst_outstanding(rids) - debt) t;$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (trim)'; END IF;
  src := out;
  out := replace(src, $a$    PERFORM ops_private.inst_write(a, rids, items, NULL, arr, hot, 0);$a$,
                      $a$    PERFORM ops_private.inst_write(a, rids, items, NULL, arr, hot, debt);$a$);
  IF out = src THEN RAISE EXCEPTION 'booking_set_customer_installments changed (write)'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('ops_private.pay_plan_json(uuid)'::regprocedure);
  out := replace(src, $a$    'extra_planned', pl.extra_planned,$a$,
    $b$    'debt_planned', pl.debt_planned, 'debt_left', ops_private.plan_debt_left(_reservation),
    'extra_planned', pl.extra_planned,$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_plan_json changed'; END IF;
  EXECUTE out;
END $patch$;
