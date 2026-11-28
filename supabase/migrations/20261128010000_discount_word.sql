-- The GM's discount reads «خصم» only on statements and booking payments (owner 2026-11-28: «لا يظهر خصم بس»),
-- not «خصم من المدير العام». Text only: the payment method's Arabic name and the running statement's line
-- (both sides). Money, allocations and the books are unchanged (the books' internal note keeps the long name).
UPDATE public.payment_methods SET name_ar = 'خصم' WHERE code = 'gm_discount';
DO $mig$
DECLARE def text := pg_get_functiondef('fin_private.statement_entries_base'::regproc);
BEGIN
  IF position('THEN ''خصم من المدير العام'' ELSE' IN def) = 0 THEN
    RAISE EXCEPTION 'statement_entries_base changed — check the discount word by hand';
  END IF;
  EXECUTE replace(def, 'THEN ''خصم من المدير العام'' ELSE', 'THEN ''خصم'' ELSE');
END $mig$;
