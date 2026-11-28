-- Paying the supplier after the booking is done (owner 2026-11-28: «لو حجز اكتمل واحنا لسه مادفعناش للمورد
-- مش بيرضى يعمل تحويل»). A supplier deposit request was refused at every step once the booking was checked in
-- («الحجز ملغى أو منفذ»): creating it (tr_create), the GM's approval (tr_decide), finance's payment (tr_execute_fx)
-- and the bookings offered in the request form (tr_bookings). What we still owe the supplier is owed whether the
-- guests stayed or not («مستحقات الدفع» already lists checked-in bookings), so only cancelled bookings keep their
-- old rules. The amount stays capped by `tr_deposit_room` (cost − paid − collected at the hotel − open requests).
-- Each function is rewritten from its live definition with only that condition changed (asserted).
DO $mig$
DECLARE d text; n text;
BEGIN
  -- 1) creating the request
  d := pg_get_functiondef('ops_private.tr_create(text,text,text,uuid,uuid,text,numeric,text,text,uuid,text,text,text)'::regprocedure);
  n := replace(d, $a$IF l.stage = 'checked_in' OR (l.stage = 'cancelled' AND NOT EXISTS ($a$, $a$IF (l.stage = 'cancelled' AND NOT EXISTS ($a$);
  n := replace(n, $a$'الحجز % ملغى أو منفذ؛ لا يمكن طلب جدية له'$a$, $a$'الحجز % ملغى؛ لا يمكن طلب جدية له'$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_create: condition not found'; END IF;
  EXECUTE n;

  -- 2) the GM's approval
  d := pg_get_functiondef('ops_private.tr_decide(uuid,boolean,uuid,text)'::regprocedure);
  n := replace(d, $a$WHERE reservation_id = q.reservation_id) IN ('cancelled','checked_in') THEN
      RAISE EXCEPTION 'الحجز ملغى أو منفذ؛ ارفض الطلب'$a$, $a$WHERE reservation_id = q.reservation_id) = 'cancelled' THEN
      RAISE EXCEPTION 'الحجز ملغى؛ ارفض الطلب'$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_decide: condition not found'; END IF;
  EXECUTE n;

  -- 3) finance pays it
  d := pg_get_functiondef('ops_private.tr_execute_fx(uuid,uuid,uuid,uuid,text,text,date,text,text,numeric,numeric)'::regprocedure);
  n := replace(d, $a$IF l.stage IN ('cancelled','checked_in') THEN RAISE EXCEPTION 'الحجز % ملغى أو منفذ؛ لا يمكن تحويل الجدية'$a$,
                  $a$IF l.stage = 'cancelled' THEN RAISE EXCEPTION 'الحجز % ملغى؛ لا يمكن تحويل الجدية'$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_execute_fx: condition not found'; END IF;
  EXECUTE n;

  -- 4) the bookings offered in the form: a checked-in one only while something is still owed to its supplier
  d := pg_get_functiondef('ops_private.tr_bookings(text)'::regprocedure);
  n := replace(d, $a$WHERE b.stage NOT IN ('cancelled','checked_in')$a$,
                  $a$WHERE b.stage <> 'cancelled'
    AND (b.stage <> 'checked_in' OR coalesce(ops_private.tr_deposit_room(b.reservation_id, NULL), 0) > 0)$a$);
  IF n = d THEN RAISE EXCEPTION 'tr_bookings: condition not found'; END IF;
  EXECUTE n;
END $mig$;
