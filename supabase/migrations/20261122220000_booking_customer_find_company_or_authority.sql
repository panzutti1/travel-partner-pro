-- «إنشاء حجز»: البحث عن «شركة» أو «هيئة» بيدوّر في الاتنين (الفرق بينهم تصنيف بس، وكل العملاء المسجلين متصنفين شركة)،
-- و«فرد» لوحده.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.booking_customer_find(text,text)'::regprocedure);
  d2 := replace(d, $a$        AND ops_private.customer_kind(p) = _kind$a$,
    $a$        AND (CASE WHEN _kind = 'individual' THEN ops_private.customer_kind(p) = 'individual'
                  ELSE ops_private.customer_kind(p) IN ('company', 'authority') END)$a$);
  IF d2 = d THEN RAISE EXCEPTION 'booking_customer_find patch did not match'; END IF;
  EXECUTE d2;
END $m$;
