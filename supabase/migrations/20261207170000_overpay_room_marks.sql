-- «توزيع الغرف» → «سكن» with «العميل دفع عند الفندق؟ دفع كام هناك؟» (owner 2026-12-07, R26-00029: «المبلغ أكبر من الباقي على
-- العميل في الحجز»). `ops_private.pay_hotel_amount` (behind `hotel_room_mark_collect`) still refused more than what is left.
-- Now what is left is recorded as before and the extra goes to the customer's balance through
-- `ops_private.overpay_at_supplier` (the supplier owes it to us); its result carries `to_balance`. `checkin_marks_preview`
-- also returns `owed` (what is left on the booking) so the confirm dialog can say «فيه X زيادة — هتتحط رصيد…».
-- Guarded text replaces. Owner's authorization required («tab2»).
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.pay_hotel_amount(uuid,numeric,jsonb,text)'::regprocedure);
  out := replace(src, $a$used jsonb := '[]'; rec numeric; memo text;$a$, $b$used jsonb := '[]'; rec numeric; memo text; over_ numeric := 0;$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_hotel_amount changed (declare)'; END IF;
  src := out;
  out := replace(src, $a$  IF amt > owed + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', r.ref, greatest(owed, 0), pl.currency USING ERRCODE = '23514';
  END IF;
  amt := least(amt, owed);$a$, $b$  IF amt > greatest(owed, 0) + 0.005 THEN
    -- more than what is left (owner 2026-12-07): the extra is the customer's balance, the supplier owes it to us
    over_ := round(amt - greatest(owed, 0), 2);
    PERFORM ops_private.overpay_at_supplier(_reservation, over_, _note);
  END IF;
  amt := least(amt, greatest(owed, 0));
  IF amt <= 0.005 THEN
    RETURN jsonb_build_object('amount', 0, 'cost_part', 0, 'extra', 0, 'to_balance', over_,
                              'recorded', ops_private.sup_collect_recorded(_reservation), 'left', 0);
  END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_hotel_amount changed (owed check)'; END IF;
  src := out;
  out := replace(src, $a$  RETURN jsonb_build_object('amount', amt, 'cost_part', direct, 'extra', extra, 'recorded', rec,$a$,
                      $b$  RETURN jsonb_build_object('amount', amt, 'cost_part', direct, 'extra', extra, 'recorded', rec, 'to_balance', over_,$b$);
  IF out = src THEN RAISE EXCEPTION 'pay_hotel_amount changed (result)'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('public.checkin_marks_preview(uuid,jsonb)'::regprocedure);
  out := replace(src, $a$    'can_record', public.access_can('checkin.supplier_cash_confirm'));$a$,
    $b$    'can_record', public.access_can('checkin.supplier_cash_confirm'),
    'owed', round(fin_private.cust_due(_reservation, cur) - fin_private.cust_paid(_reservation, cur), 2));$b$);
  IF out = src THEN RAISE EXCEPTION 'checkin_marks_preview changed'; END IF;
  EXECUTE out;
END $patch$;
