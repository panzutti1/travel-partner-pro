-- «كشف الوصول» internal export (owner, 2026-11-14): whether the customer is a company or a person, and how
-- the rest is paid (reservations.customer_pay_way) with its date.
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.booking_manifest'::regproc);
  out := replace(src, $o$'customer_mode', pa.payment_mode,$o$,
    $n$'customer_mode', pa.payment_mode, 'customer_individual', pa.is_individual,
      'pay_way', r.customer_pay_way, 'pay_date', r.customer_due_date,$n$);
  IF out = src THEN RAISE EXCEPTION 'booking_manifest: pattern not found'; END IF;
  EXECUTE out;
END $mig$;
