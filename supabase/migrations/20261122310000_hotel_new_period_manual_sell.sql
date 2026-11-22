-- فترة جديدة من شيت التسكين (أو أي حجز فندق متعاقد) على تواريخ مالهاش سعر بيع معتمد (owner 2026-11-22:
-- «يقولي فيه فترة مش متسعرة … وأنا هبيع بكام أكتب … وبعد كده أعمل حفظ»): الغرفة اللي مالهاش سعر بيع
-- وجاية بسعر بيع في الليلة (rooms[].sell_unit) بتتحجز بيه زي تعديل الفندق (20261122200000). التكلفة لازم
-- تبقى موجودة؛ أقل من التكلفة بيمر على below_gate (سبب + موافقة المدير العام) من hb_apply_units.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_create(uuid,date,date,text,text,jsonb,uuid,jsonb,text)'::regprocedure);
  d2 := replace(d, 'DECLARE cust uuid := _customer;',
    'DECLARE sp jsonb; clean2 jsonb; src jsonb; rcode text; manual_any boolean := false; cust uuid := _customer;');
  d2 := replace(d2, E'  IF lead = '''' THEN SELECT name INTO lead FROM public.parties WHERE id = cust; END IF;\n',
    E'  IF lead = '''' THEN SELECT name INTO lead FROM public.parties WHERE id = cust; END IF;\n' ||
    E'  -- rooms with no approved selling price on these dates keep the agent''s night price\n' ||
    E'  sp := ops_private.price_summary(''sell'', _hotel, NULL, cust, _meal_plan, _currency, _check_in, _check_out);\n' ||
    E'  clean2 := ''[]'';\n' ||
    E'  FOR item IN SELECT value FROM jsonb_array_elements(clean) LOOP\n' ||
    E'    SELECT value INTO src FROM jsonb_array_elements(_rooms) WHERE value->>''room_type_id'' = item->>''room_type_id'' LIMIT 1;\n' ||
    E'    SELECT code INTO rcode FROM public.room_types WHERE id = (item->>''room_type_id'')::uuid;\n' ||
    E'    IF NOT coalesce((sp->rcode->>''complete'')::boolean, false) AND jsonb_typeof(src->''sell_unit'') = ''number''\n' ||
    E'       AND (src->>''sell_unit'')::numeric > 0 THEN\n' ||
    E'      item := item || jsonb_build_object(''sell_unit'', src->''sell_unit'');\n' ||
    E'      manual_any := true;\n' ||
    E'    END IF;\n' ||
    E'    clean2 := clean2 || jsonb_build_array(item);\n' ||
    E'  END LOOP;\n' ||
    E'  clean := clean2;\n');
  d2 := replace(d2, E'  sid := ops_private.reservation_add_stay(',
    E'  PERFORM set_config(''vx.manual_sell'', CASE WHEN manual_any THEN ''on'' ELSE '''' END, true);\n  sid := ops_private.reservation_add_stay(');
  d2 := replace(d2, E'0, NULL, 0, 0, '''', '''', NULL, '''');',
    E'0, NULL, 0, 0, '''', CASE WHEN manual_any THEN ''سعر بيع يدوي — مفيش سعر بيع معتمد للفترة'' ELSE '''' END, NULL, '''');\n' ||
    E'  PERFORM set_config(''vx.manual_sell'', '''', true);');
  IF d2 = d OR position('manual_any := true' in d2) = 0 OR position('vx.manual_sell' in d2) = 0
     OR position('سعر بيع يدوي' in d2) = 0 THEN
    RAISE EXCEPTION 'hb_create patch did not match';
  END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.reservation_add_stay(uuid,uuid,uuid,date,date,text,text,jsonb,integer,numeric,numeric,numeric,text,text,jsonb,text)'::regprocedure);
  d2 := replace(d, E'  IF (manual OR below) AND NOT public.access_can(''discounts.approve'') THEN',
    E'  IF (manual OR below) AND NOT public.access_can(''discounts.approve'')\n' ||
    E'     AND coalesce(current_setting(''vx.manual_sell'', true), '''') <> ''on'' THEN');
  IF d2 = d THEN RAISE EXCEPTION 'reservation_add_stay patch did not match'; END IF;
  EXECUTE d2;
END $m$;
