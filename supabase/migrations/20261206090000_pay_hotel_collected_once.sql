-- R26-00002 (owner 2026-12-06: «الدفعة 1 أكبر من الباقي على الحجز» after the booking moved from «دفع عند المورد» to a
-- bank transfer): 10,000 had already been collected at the hotel. That money is in the customer's paid
-- (fin_private.cust_paid) AND the plan's hotel_amount still says 10,000 (kept at what was recorded, by design), so
-- «سجّل دفعة» (booking_group_pay_base) subtracted it twice: due − hotel_amount − paid = 14,800 − 10,000 − 11,100 < 0,
-- and every payment was refused. Everywhere else the planned part at the hotel is hotel_amount − what was already
-- recorded there (sup_collect_recorded), and nothing once the plan is closed (hotel_document_id). Owner's explicit
-- authorization 2026-12-06 («صلّحها»): the same rule here. Guarded text replace of the two cap lines; nothing else
-- in the function changes.
-- The live function was rewritten outside this repo (single receipt per payment, `planned_for_rid`); its cap reads
-- `coalesce(pl.hotel_amount,0)` twice — exactly those two are replaced.
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.booking_group_pay_base(uuid,uuid,jsonb)'::regprocedure);
        a text := 'coalesce(pl.hotel_amount,0)';
        h text := '(CASE WHEN pl.hotel_document_id IS NULL THEN greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(rid), 0) ELSE 0 END)';
BEGIN
  IF (length(def) - length(replace(def, a, ''))) / length(a) <> 2
     OR position('cap := case pass' IN def) = 0 OR position('sup_collect_recorded' IN def) > 0 THEN
    RAISE EXCEPTION 'booking_group_pay_base changed — not patched';
  END IF;
  EXECUTE replace(def, a, h);
END $do$;
