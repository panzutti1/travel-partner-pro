-- «مين باع ومين جاب الحجز» is optional (owner 2026-11-29: «ما تلزمش دي إجباري، ولو ما كتبش اسم في دول يتحسب الاتنين
-- للموظف اللي عمل إنشاء الحجز»): left empty = the employee who creates the booking, for each of the two.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.ub_people(uuid[],jsonb,public.reservations)'::regprocedure); n text;
BEGIN
  n := replace(s, $x$    IF s IS NULL THEN RAISE EXCEPTION 'اختار مين من المبيعات باع الحجز' USING ERRCODE = '23514'; END IF;
    IF b IS NULL THEN RAISE EXCEPTION 'اختار مين جاب الحجز' USING ERRCODE = '23514'; END IF;$x$,
  $x$    s := coalesce(s, auth.uid());
    b := coalesce(b, auth.uid());
    IF s IS NULL OR b IS NULL THEN RAISE EXCEPTION 'مين عمل الحجز؟' USING ERRCODE = '23514'; END IF;$x$);
  IF n = s THEN RAISE EXCEPTION 'ub_people not patched'; END IF;
  EXECUTE n;
END $do$;
