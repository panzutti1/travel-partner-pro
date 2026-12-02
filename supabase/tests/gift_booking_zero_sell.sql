-- run inside a transaction after the migration; ends with R:<results> and rolls back

DO $t$
DECLARE r text := ''; ok boolean; e text;
BEGIN
  PERFORM set_config('vx.below_reason', '', true); PERFORM set_config('vx.below_hit', '', true);
  -- 1 gift without a reason: held for the GM
  BEGIN PERFORM ops_private.svc_validate('hotel', '{}', 14350, 0); r := r || '1:FAIL '; 
  EXCEPTION WHEN others THEN e := SQLERRM; r := r || CASE WHEN e LIKE 'سعر البيع أقل من التكلفة — محتاج موافقة%' THEN '1:ok ' ELSE '1:FAIL('||e||') ' END; END;
  -- 2 gift with a reason: passes and is flagged for approval
  PERFORM set_config('vx.below_reason', 'هدية', true);
  PERFORM ops_private.svc_validate('hotel', '{}', 14350, 0);
  r := r || CASE WHEN current_setting('vx.below_hit', true) LIKE '%أقل من التكلفة%' THEN '2:ok ' ELSE '2:FAIL ' END;
  PERFORM set_config('vx.below_reason', '', true); PERFORM set_config('vx.below_hit', '', true);
  -- 3 zero / zero needs approval too
  BEGIN PERFORM ops_private.svc_validate('other', '{}', 0, 0); r := r || '3:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'سعر البيع صفر%' THEN '3:ok ' ELSE '3:FAIL('||SQLERRM||') ' END; END;
  -- 4 negative refused even with a reason
  PERFORM set_config('vx.below_reason', 'x', true);
  BEGIN PERFORM ops_private.svc_validate('hotel', '{}', 100, -1); r := r || '4:FAIL ';
  EXCEPTION WHEN others THEN r := r || CASE WHEN SQLERRM LIKE 'اكتب سعر البيع%' THEN '4:ok ' ELSE '4:FAIL ' END; END;
  PERFORM set_config('vx.below_reason', '', true);
  -- 5 normal sale untouched
  PERFORM ops_private.svc_validate('hotel', '{}', 100, 150); r := r || '5:ok ';
  -- 6 patched sources
  r := r || CASE WHEN pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure) LIKE '%IF sell < 0 THEN RAISE EXCEPTION ''خصم العميل أكبر%'
              AND pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure) NOT LIKE '%sell <= 0%' THEN '6:ok ' ELSE '6:FAIL ' END;
  r := r || CASE WHEN pg_get_functiondef('ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure) LIKE '%IF sell < 0 THEN RAISE EXCEPTION ''خصم العميل أكبر%'
              AND pg_get_functiondef('ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure) NOT LIKE '%sell <= 0 THEN%' THEN '7:ok ' ELSE '7:FAIL ' END;
  RAISE EXCEPTION 'R:%', r;
END $t$;
