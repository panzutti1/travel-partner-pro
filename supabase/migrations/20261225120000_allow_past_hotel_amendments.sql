-- A corrected arrival can precede today. Keep stay length, stage and permission checks.
DO $migration$
DECLARE
  target regprocedure;
  original text;
  updated text;
  guard text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure,
    'ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    guard := CASE WHEN target = 'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure THEN
$guard$  IF ci <> st.check_in AND ci < ops_private.hb_today() THEN
    RAISE EXCEPTION 'تاريخ الوصول الجديد فات' USING ERRCODE = '22023';
  END IF;$guard$
    ELSE
$guard$  IF ci <> e.service_date AND ci < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الوصول الجديد فات' USING ERRCODE = '22023'; END IF;$guard$
    END;
    updated := replace(original, guard, '');
    IF updated = original OR position('تاريخ الوصول الجديد فات' IN updated) > 0 THEN
      RAISE EXCEPTION 'Unexpected arrival date check in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;
END $migration$;
