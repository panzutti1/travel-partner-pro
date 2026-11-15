-- Travellers are optional in «إنشاء حجز» (owner, 2026-11-15): a booking may carry no traveller list
-- (rooms then have no receiver yet; flights / visas / programs still name each ticket in seat_names).
DO $do$
DECLARE d text := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
        old text := $o$IF jsonb_typeof(pax) <> 'array' OR jsonb_array_length(pax) = 0 THEN
    RAISE EXCEPTION 'اكتب اسم مسافر واحد على الأقل' USING ERRCODE = '22023';
  END IF;$o$;
        new text := $n$IF jsonb_typeof(pax) <> 'array' THEN
    RAISE EXCEPTION 'قائمة المسافرين غير صالحة' USING ERRCODE = '22023';
  END IF;$n$;
BEGIN
  IF strpos(d, old) = 0 THEN RAISE EXCEPTION 'ub_create: traveller check not found'; END IF;
  EXECUTE replace(d, old, new);
END $do$;
