-- Contracting sees costs but not «مستحقات الدفع»: the supplier pages only ask for payables when the
-- user may read them (finance, transfer execute / approve), instead of failing for everyone else.
CREATE OR REPLACE FUNCTION ops_private.can_payables()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('finance.view') OR public.access_can('transfer_requests.execute') OR public.access_can('transfer_requests.approve')
$$;
REVOKE ALL ON FUNCTION ops_private.can_payables() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.can_payables() TO authenticated;

DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_directory'::regproc);
  out := replace(src, $a$             WHERE money GROUP BY 1, 2 HAVING sum(remaining) > 0) x GROUP BY 1$a$,
                      $a$             WHERE money AND ops_private.can_payables() GROUP BY 1, 2 HAVING sum(remaining) > 0) x GROUP BY 1$a$);
  out := replace(out, $a$'owed', CASE WHEN money THEN$a$, $a$'owed', CASE WHEN money AND ops_private.can_payables() THEN$a$);
  IF out = src OR position('can_payables() THEN' in out) = 0 THEN RAISE EXCEPTION 'supplier_directory patch failed'; END IF;
  EXECUTE out;
  src := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure);
  out := replace(src, $a$'payables', CASE WHEN money THEN$a$, $a$'payables', CASE WHEN money AND ops_private.can_payables() THEN$a$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile patch failed'; END IF;
  EXECUTE out;
END $do$;
