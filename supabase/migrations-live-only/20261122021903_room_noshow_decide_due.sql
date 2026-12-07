DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_noshow_decide(uuid,boolean,numeric,numeric,text,date)'::regprocedure);
  d2 := replace(d, 'jsonb_build_object(''use_balance'', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE ''{}''::jsonb END))',
                   'jsonb_build_object(''use_balance'', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE ''{}''::jsonb END, ''due_date'', coalesce(_pay_date, q.pay_date), ''rest_way'', q.pay_way))');
  IF d2 = d THEN RAISE EXCEPTION 'decide patch did not match'; END IF;
  EXECUTE d2;
  d := pg_get_functiondef('ops_private.hb_room_noshow_request(uuid,numeric,numeric,jsonb,text,text,date)'::regprocedure);
  d2 := replace(d, '  IF back > 0 THEN
    IF _refund IS NULL', '  IF owes > 0 AND _pay_date IS NULL THEN
    RAISE EXCEPTION ''حدد العميل هيدفع المتبقي (%) إمتى'', owes USING ERRCODE = ''23514'';
  END IF;
  IF back > 0 THEN
    IF _refund IS NULL');
  IF d2 = d THEN RAISE EXCEPTION 'request patch did not match'; END IF;
  EXECUTE d2;
END $m$;