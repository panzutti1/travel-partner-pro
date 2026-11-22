-- تعديل الفندق المتعاقد (وشيت التسكين اللي بيمر عليه):
-- (1) غرفة مالهاش سعر بيع في التواريخ دي: لو الموظف كتب سعر الليلة (rooms[].sell_unit) بيتحجز بيه (لازم يبقى فيه سعر تكلفة).
-- (2) أي سعر أقل من الحد الأدنى أو التكلفة (غرف / سعر متفق / إضافات وخصومات / إجمالي بعد التعديل) مابيرفضش التعديل:
--     لو الموظف كتب below_reason يتحفظ التعديل ويستنى موافقة المدير العام (نفس price_approvals بتاعة إنشاء الحجز)،
--     وبدونه الرفض بيقول «محتاج موافقة المدير العام: اكتب السبب».
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend(uuid,jsonb,text)'::regprocedure);
  d2 := d;
  -- بداية الدالة: سبب البيع بأقل من الحد الأدنى
  d2 := replace(d2, E'BEGIN\n  PERFORM ops_private.hb_require();',
    E'BEGIN\n  PERFORM set_config(''vx.below_reason'', left(btrim(coalesce(_p->>''below_reason'', '''')), 500), true);\n' ||
    E'  PERFORM set_config(''vx.below_hit'', '''', true);\n  PERFORM ops_private.hb_require();');
  -- (1) سعر ليلة يدوي لغرفة مالهاش سعر بيع
  d2 := replace(d2, E'  FOR v IN SELECT value FROM jsonb_each(pl->''rooms'') LOOP\n    IF NOT (v->>''complete'')::boolean THEN',
    E'  FOR v IN SELECT value FROM jsonb_each(pl->''rooms'') LOOP\n' ||
    E'    IF NOT (v->>''complete'')::boolean AND (v->>''cost_complete'')::boolean THEN\n' ||
    E'      SELECT value INTO item FROM jsonb_array_elements(_p->''rooms'') WHERE (value->>''room_type_id'')::uuid = (v->>''room_type_id'')::uuid LIMIT 1;\n' ||
    E'      IF item IS NOT NULL AND jsonb_typeof(item->''sell_unit'') = ''number'' AND (item->>''sell_unit'')::numeric > 0 THEN\n' ||
    E'        v := v || jsonb_build_object(''complete'', true, ''total'', round((item->>''sell_unit'')::numeric * n, 2),\n' ||
    E'                 ''min_total'', round((item->>''sell_unit'')::numeric * n, 2),\n' ||
    E'                 ''nights'', (SELECT coalesce(jsonb_agg(x || jsonb_build_object(''price'', (item->>''sell_unit'')::numeric)), ''[]''::jsonb) FROM jsonb_array_elements(v->''nights'') x));\n' ||
    E'        pl := jsonb_set(pl, ARRAY[''rooms'', v->>''code''], v);\n' ||
    E'      END IF;\n' ||
    E'    END IF;\n' ||
    E'    IF NOT (v->>''complete'')::boolean THEN');
  -- (2) الإجمالي بعد التعديل أقل من التكلفة: ينتظر المدير بدل الرفض
  d2 := replace(d2, E'  IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total AND NOT public.access_can(''discounts.approve'') THEN\n' ||
                    E'    RAISE EXCEPTION ''سعر البيع بعد التعديل (% %) أقل من التكلفة (%)؛ محتاج موافقة على الخصم'', t.sell_total, st.currency, t.cost_total\n' ||
                    E'      USING ERRCODE = ''23514'';\n  END IF;',
    E'  IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total THEN\n' ||
    E'    PERFORM ops_private.below_gate(format(''سعر البيع بعد التعديل (%s %s) أقل من التكلفة (%s)'', t.sell_total, st.currency, t.cost_total));\n  END IF;');
  -- قبل رد الفلوس: لو فيه سعر أقل من الحد الأدنى يتسجل طلب موافقة للمدير العام
  d2 := replace(d2, E'  rel := ops_private.hb_release_over(_reservation, why);\n',
    E'  IF coalesce(current_setting(''vx.below_hit'', true), '''') <> '''' THEN\n' ||
    E'    INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)\n' ||
    E'    VALUES (_reservation, r.group_id, current_setting(''vx.below_reason'', true), btrim(current_setting(''vx.below_hit'', true), E''\\n''),\n' ||
    E'            ops_private.price_snapshot(_reservation), ''{}''::jsonb);\n' ||
    E'    PERFORM ops_private.res_event(_reservation, ''price_approval_requested'', NULL, NULL, current_setting(''vx.below_reason'', true),\n' ||
    E'      jsonb_build_object(''issues'', btrim(current_setting(''vx.below_hit'', true), E''\\n''), ''via'', ''amend''));\n' ||
    E'    PERFORM set_config(''vx.below_hit'', '''', true);\n' ||
    E'  END IF;\n  PERFORM set_config(''vx.below_reason'', '''', true);\n' ||
    E'  rel := ops_private.hb_release_over(_reservation, why);\n');
  IF d2 = d OR position('vx.below_reason' in d2) = 0 OR position('sell_unit' in d2) = 0 OR position('price_approvals' in d2) = 0
     OR position('below_gate(format(''سعر البيع بعد التعديل' in d2) = 0 THEN
    RAISE EXCEPTION 'hb_amend patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
