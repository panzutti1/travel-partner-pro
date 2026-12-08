-- «إنشاء حجز» → «العميل هيدفع دلوقتي» (owner 2026-12-08: «ممكن يدفع دلوقتي عادي للمورد … يسجل الدفع عليه دلوقتي … وممكن
-- في أي حالة … يدفع زيادة … بتروح رصيد»; his answers: paid at the supplier is recorded as PAID at once and the booking
-- goes to the supplier at once; paying more than the booking at creation = the customer's balance, with a notice).
--   1) `reservation_payment_plans.hotel_paid_now`: what the customer paid the supplier while the booking was made and is
--      not recorded yet. The client sends each line's part as `payment.hotel` (the plan, at most the line's price) and
--      `payment.supplier_now` (everything he paid there, the extra included).
--   2) `ops_private.ub_create_now` = `ub_create_late` + for every line with `supplier_now`: keep it on the plan and record
--      it right away (a part he will still pay at the supplier later stays planned there, open) when the booking was sent (every booking is sent at creation unless the GM must approve its price)
--      through the unchanged `supplier_collect_record` (what is left recorded, the extra → `overpay_at_supplier` = his
--      balance, the supplier owes it to us). Booking staff may record it there without «تأكيد تحصيل الكاش عند المورد»
--      only on this path (`vx.supplier_now`).
--   3) A booking held for the GM: trigger `supplier_now_on_send` records it the moment the booking leaves «awaiting»;
--      `hb_payment_block` counts it as a payment.
--   4) `ub_pay`: a transfer / cash above what the booking asks for is no longer refused — the extra is one more receipt on
--      the last booking, kept unallocated = the customer's balance (`hb_record_payment`, event `overpaid_to_balance`).
-- Additions + guarded text replaces (they fail if the live functions changed). Owner's authorization required.

ALTER TABLE public.reservation_payment_plans
  ADD COLUMN IF NOT EXISTS hotel_paid_now numeric NOT NULL DEFAULT 0;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reservation_payment_plans_hotel_paid_now_check') THEN
    ALTER TABLE public.reservation_payment_plans
      ADD CONSTRAINT reservation_payment_plans_hotel_paid_now_check CHECK (hotel_paid_now >= 0);
  END IF;
END $c$;

CREATE OR REPLACE FUNCTION ops_private.supplier_now_flush(_res uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pl public.reservation_payment_plans; amt numeric; st text; out jsonb; planned numeric; rest numeric;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  amt := coalesce(pl.hotel_paid_now, 0);
  IF amt <= 0.005 THEN RETURN NULL; END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _res;
  IF st IS NULL OR st NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN RETURN NULL; END IF;
  -- the plan at the supplier = paid now + what he will still pay there later (owner 2026-12-08: «اعمل»):
  -- record only what was paid now, then keep the rest planned at the supplier, open
  planned := greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(_res), 0);
  rest := round(greatest(planned - amt, 0), 2);
  UPDATE public.reservation_payment_plans
     SET hotel_paid_now = 0, hotel_amount = ops_private.sup_collect_recorded(_res) + least(amt, planned)
   WHERE reservation_id = _res;
  PERFORM set_config('vx.supplier_now', 'on', true);
  out := ops_private.supplier_collect_record(_res, amt, 'العميل دفعه عند المورد وقت الحجز');
  PERFORM set_config('vx.supplier_now', '', true);
  IF rest > 0.005 THEN
    UPDATE public.reservation_payment_plans
       SET hotel_document_id = NULL, hotel_agreed = NULL, hotel_amount = ops_private.sup_collect_recorded(_res) + rest
     WHERE reservation_id = _res;
  END IF;
  RETURN out || jsonb_build_object('paid', amt, 'still_at_supplier', rest);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_now_flush(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.supplier_now_on_send_trg()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM ops_private.supplier_now_flush(NEW.reservation_id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_now_on_send_trg() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS supplier_now_on_send ON public.hotel_bookings;
CREATE TRIGGER supplier_now_on_send AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW WHEN (OLD.stage = 'awaiting' AND NEW.stage IN ('hotel_confirmation', 'confirmed', 'checked_in'))
  EXECUTE FUNCTION ops_private.supplier_now_on_send_trg();

CREATE OR REPLACE FUNCTION ops_private.ub_create_now(_payload jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE res jsonb; i int; n int; rid uuid; amt numeric; got jsonb; outj jsonb := '[]';
BEGIN
  n := CASE WHEN jsonb_typeof(_payload->'lines') = 'array' THEN jsonb_array_length(_payload->'lines') ELSE 0 END;
  FOR i IN 0 .. n - 1 LOOP
    amt := nullif(_payload->'lines'->i->'payment'->>'supplier_now', '')::numeric;
    IF amt < 0 THEN RAISE EXCEPTION 'المبلغ اللي اتدفع عند المورد لازم يكون موجب' USING ERRCODE = '23514'; END IF;
  END LOOP;

  res := ops_private.ub_create_late(_payload);
  IF coalesce((res->>'replayed')::boolean, false) THEN RETURN res; END IF;

  FOR i IN 0 .. n - 1 LOOP
    amt := round(coalesce(nullif(_payload->'lines'->i->'payment'->>'supplier_now', '')::numeric, 0), 2);
    CONTINUE WHEN amt <= 0.005;
    rid := nullif(res->'bookings'->i->>'id', '')::uuid;
    IF rid IS NULL OR NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans WHERE reservation_id = rid) THEN
      RAISE EXCEPTION 'الخدمة % مفيهاش جزء عند المورد يتسجل عليه اللي اتدفع', i + 1 USING ERRCODE = '23514';
    END IF;
    UPDATE public.reservation_payment_plans SET hotel_paid_now = amt WHERE reservation_id = rid;
    got := ops_private.supplier_now_flush(rid);
    outj := outj || jsonb_build_object('id', rid, 'amount', amt, 'recorded', got IS NOT NULL);
  END LOOP;
  RETURN res || jsonb_build_object('supplier_now', outj);
END $$;
REVOKE ALL ON FUNCTION ops_private.ub_create_now(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ub_create_now(jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.unified_booking_create(_payload jsonb)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.ub_create_now(_payload) $function$;

DO $patch$
DECLARE src text; out text;
BEGIN
  -- 1) recording at the supplier: booking staff, only through supplier_now_flush
  src := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
  out := replace(src, $a$  IF NOT public.access_can('checkin.supplier_cash_confirm') THEN$a$,
    $b$  IF NOT public.access_can('checkin.supplier_cash_confirm') AND coalesce(current_setting('vx.supplier_now', true), '') <> 'on' THEN$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_collect_record changed (permission check)'; END IF;
  EXECUTE out;

  -- 2) a booking held for the GM: paid at the supplier counts as a payment for sending it
  src := pg_get_functiondef('ops_private.hb_payment_block(uuid)'::regprocedure);
  out := replace(src, $a$  IF mon.paid <= 0 THEN RETURN 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق'; END IF;$a$,
    $b$  IF mon.paid <= 0 AND coalesce(pl.hotel_paid_now, 0) <= 0 THEN RETURN 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق'; END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'hb_payment_block changed (paid check)'; END IF;
  EXECUTE out;

  -- 3) paying more than the booking at creation: the extra = the customer's balance
  src := pg_get_functiondef('ops_private.ub_pay(uuid[],jsonb,jsonb)'::regprocedure);
  out := replace(src, $a$    IF left_amt > 0 THEN
      RAISE EXCEPTION 'الدفعة % أكبر من المطلوب على الحجز بـ % %', n, left_amt, a.currency USING ERRCODE = '23514';
    END IF;$a$, $b$    IF left_amt > 0 THEN
      -- more than the booking asks for (owner 2026-12-08): one more receipt on the last booking it can go on, kept
      -- unallocated = the customer's balance
      rid := NULL;
      FOR i IN REVERSE cardinality(_rids) .. 1 LOOP
        SELECT * INTO mon FROM ops_private.hb_money(_rids[i]);
        IF mon.currency = a.currency OR ops_private.fx_cross(mon.currency, a.currency, ops_private.hb_today()) IS NOT NULL THEN
          rid := _rids[i];
          EXIT;
        END IF;
      END LOOP;
      IF rid IS NULL THEN
        RAISE EXCEPTION 'الدفعة % أكبر من المطلوب على الحجز بـ % %', n, left_amt, a.currency USING ERRCODE = '23514';
      END IF;
      PERFORM set_config('vx.keep_planned', 'on', true);
      PERFORM ops_private.hb_record_payment(gen_random_uuid(), rid, left_amt, a.id, nullif(pay->>'method_id', '')::uuid,
                                            coalesce(pay->>'transfer_ref', ''), coalesce(pay->>'receiver', ''), NULL,
                                            'دفعة مع الحجز — زيادة رصيد للعميل');
      PERFORM set_config('vx.keep_planned', '', true);
    END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'ub_pay changed (overpay check)'; END IF;
  EXECUTE out;

  -- 4) that extra receipt never takes the part the customer pays at the supplier (only on the ub_pay path above)
  src := pg_get_functiondef('ops_private.hb_record_payment(uuid,uuid,numeric,uuid,uuid,text,text,date,text)'::regprocedure);
  out := replace(src, $a$  rem := greatest(round(fin_private.cust_due(r.id, cur) - fin_private.cust_paid(r.id, cur), 2), 0);
  IF least(d.amount, rem) > 0 THEN$a$, $b$  rem := greatest(round(fin_private.cust_due(r.id, cur) - fin_private.cust_paid(r.id, cur), 2), 0);
  IF coalesce(current_setting('vx.keep_planned', true), '') = 'on' THEN
    rem := greatest(rem - coalesce(ops_private.sup_collect_planned(r.id), 0), 0);
  END IF;
  IF least(d.amount, rem) > 0 THEN$b$);
  IF out = src THEN RAISE EXCEPTION 'hb_record_payment changed (allocation)'; END IF;
  EXECUTE out;
END $patch$;
