-- «اعمله مورد كمان» → «وسيط فنادق» only, on a party that is a customer (owner 2026-12-01, ماركيز محسن زكريا:
-- «البيانات المدخلة غير صالحة»): `supplier_company_save` set `is_supplier = true` on an existing party before adding
-- the `agency` type, and `parties_supplier_has_type` refused the row. The same UPDATE now adds the type (this branch
-- is reached only for a hotel agent with no services). One expression added, nothing else changes.
DO $mig$
DECLARE
  def text := pg_get_functiondef('ops_private.supplier_company_save(uuid, jsonb)'::regprocedure);
  pat constant text := 'is_supplier = true,(\s+)is_customer = is_customer OR cust';
  n int;
BEGIN
  SELECT count(*) INTO n FROM regexp_matches(def, pat, 'g');
  IF n <> 1 THEN
    RAISE EXCEPTION 'supplier_company_save changed — expected the text once, found %', n;
  END IF;
  EXECUTE regexp_replace(def, pat,
    'is_supplier = true, supplier_types = CASE WHEN ''agency'' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY[''agency''] END,\1is_customer = is_customer OR cust');
END $mig$;
