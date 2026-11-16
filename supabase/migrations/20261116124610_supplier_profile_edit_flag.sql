-- «تعديل» on the supplier profile only for suppliers.edit; statements link flag.
DO $do$
DECLARE src text := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure); out text;
BEGIN
  out := replace(src, $a$'edit', public.access_can('suppliers.edit') OR public.access_can('customers.edit'),$a$,
                      $a$'edit', public.access_can('suppliers.edit'), 'statements', public.access_can('statements.view') OR public.access_can('finance.view'),$a$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile patch failed'; END IF;
  EXECUTE out;
END $do$;
