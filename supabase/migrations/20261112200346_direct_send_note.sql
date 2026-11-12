-- No «حجز مبدئي» wording anywhere (owner, 2026-11-12): the log note of a booking sent with its creation.
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_direct_send'::regproc);
  out := replace(src, $o$'حجز مباشر — من غير حجز مبدئي'$o$, $n$'اتبعت للمورد مع إنشاء الحجز'$n$);
  IF out = src THEN RAISE EXCEPTION 'hb_direct_send: pattern not found'; END IF;
  EXECUTE out;
END $mig$;
