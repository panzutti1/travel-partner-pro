-- A cash payment's typed name (`counterparty_name`) is who RECEIVED the cash at our side, not who paid: the receipt
-- now reads «استلمنا من <the customer>», and that name goes to «استلمه» (owner 2026-11-19: «طالع باسم غريب»).
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.cash_receipts'::regproc); n text;
BEGIN
  n := replace(s, $x$'payer', coalesce(nullif(btrim(d.counterparty_name), ''), p.name, ''),$x$,
                  $x$'payer', coalesce(p.name, nullif(btrim(d.counterparty_name), ''), ''),
        'receiver', CASE WHEN p.id IS NOT NULL THEN nullif(btrim(d.counterparty_name), '') END,$x$);
  IF n = s THEN RAISE EXCEPTION 'cash_receipts not patched'; END IF;
  EXECUTE n;
END $do$;
