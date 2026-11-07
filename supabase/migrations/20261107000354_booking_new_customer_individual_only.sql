-- «إنشاء حجز»: a customer added from the booking page is an individual only (owner's decision).
-- Companies are added from «العملاء والموردون» first, then picked. A booking with no picked customer
-- and a new customer that isn't an individual is refused.
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_customer(uuid,jsonb,text)'::regprocedure);
  nw := replace(src, $a$BEGIN
  IF _customer IS NOT NULL OR coalesce(_new->>'kind', '') <> 'individual' THEN$a$, $a$BEGIN
  IF _customer IS NULL AND jsonb_typeof(_new) = 'object' AND coalesce(_new->>'kind', '') <> 'individual' THEN
    RAISE EXCEPTION 'العميل الجديد من صفحة الحجز لازم يكون فرد؛ الشركات تتضاف من «العملاء والموردون» وبعدين تختارها'
      USING ERRCODE = '23514';
  END IF;
  IF _customer IS NOT NULL OR coalesce(_new->>'kind', '') <> 'individual' THEN$a$);
  IF nw = src THEN RAISE EXCEPTION 'ub_customer patch failed'; END IF;
  EXECUTE nw;
END $patch$;
