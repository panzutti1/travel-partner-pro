-- «مين باع ومين جاب الحجز» (owner 2026-11-29: «ما تلزمش دي إجباري، ولو ما كتبش اسم … يتحسب للموظف اللي عمل إنشاء
-- الحجز» then «شيل الجاب الحجز ويكون الشخص اللي عمل إنشاء الحجز هو اللي جاب الحجز»): the seller is optional (empty =
-- the employee creating the booking); who brought it is always the employee creating it (not asked any more).
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.ub_people(uuid[],jsonb,public.reservations)'::regprocedure); n text;
BEGIN
  n := replace(s, $x$    IF s IS NULL THEN RAISE EXCEPTION 'اختار مين من المبيعات باع الحجز' USING ERRCODE = '23514'; END IF;
    IF b IS NULL THEN RAISE EXCEPTION 'اختار مين جاب الحجز' USING ERRCODE = '23514'; END IF;$x$,
  $x$    s := coalesce(s, auth.uid());
    b := coalesce(auth.uid(), b);
    IF s IS NULL OR b IS NULL THEN RAISE EXCEPTION 'مين عمل الحجز؟' USING ERRCODE = '23514'; END IF;$x$);
  IF n = s THEN RAISE EXCEPTION 'ub_people not patched'; END IF;
  EXECUTE n;
END $do$;
