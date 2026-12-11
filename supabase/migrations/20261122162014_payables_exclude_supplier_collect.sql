-- «مستحقات الدفع للموردين» must not ask finance to pay what the customer pays the supplier directly (owner 2026-11-22,
-- R26-00757 / 00758 / 00759 were listed as 18,000 / 32,000 / 24,000 to pay while the customer pays the hotel).
-- The planned part (ops_private.sup_collect_planned, not recorded yet) comes off the remaining in supplier_payables
-- and off the room for a supplier deposit request (tr_deposit_room). Recorded at check-in it is a real payment anyway.

CREATE OR REPLACE FUNCTION ops_private.tr_deposit_room(_reservation uuid, _except uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l record; due numeric; left_ numeric;
BEGIN
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.supplier IS NULL THEN RETURN NULL; END IF;
  due := fin_private.sup_due(_reservation, l.supplier, l.currency);
  IF due IS NULL THEN RETURN NULL; END IF;
  left_ := due - fin_private.sup_paid(_reservation, l.supplier, l.currency);
  -- the customer pays him this part directly
  left_ := left_ - least(ops_private.sup_collect_planned(_reservation), greatest(left_, 0));
  RETURN left_
       - coalesce((SELECT sum(q.amount) FROM public.transfer_requests q
                   WHERE q.reservation_id = _reservation AND q.status IN ('pending','approved') AND q.id IS DISTINCT FROM _except), 0);
END $$;

DO $$
DECLARE src text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_payables()'::regprocedure);
  IF position('sup_collect_planned' IN src) = 0 THEN
    IF position('fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid,' IN src) = 0
       OR position('y.cur, y.ctot, y.spaid, y.sreq, y.ctot - y.spaid,' IN src) = 0
       OR position('WHERE y.ctot - y.spaid > 0.005' IN src) = 0 THEN
      RAISE EXCEPTION 'supplier_payables changed — update this migration';
    END IF;
    src := replace(src, 'fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid,',
      'fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid, ops_private.sup_collect_planned(x.rid) AS splan,');
    src := replace(src, 'y.cur, y.ctot, y.spaid, y.sreq, y.ctot - y.spaid,',
      'y.cur, y.ctot, y.spaid, y.sreq, y.ctot - y.spaid - least(y.splan, greatest(y.ctot - y.spaid, 0)),');
    src := replace(src, 'WHERE y.ctot - y.spaid > 0.005',
      'WHERE y.ctot - y.spaid - least(y.splan, greatest(y.ctot - y.spaid, 0)) > 0.005');
    EXECUTE src;
  END IF;
END $$;
