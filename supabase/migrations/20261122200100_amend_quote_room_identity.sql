-- عرض سعر التعديل بيرجّع room_type_id واسم الغرفة مع كل غرفة (عشان الشيت يعرف أنهي غرفة مالهاش سعر بيع).
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend_quote(uuid,jsonb)'::regprocedure);
  d2 := replace(d, 'jsonb_build_object(''complete'', v->''complete'', ''total'', v->''total'',',
                   'jsonb_build_object(''room_type_id'', v->''room_type_id'', ''name'', v->''name'', ''complete'', v->''complete'', ''total'', v->''total'',');
  IF d2 = d THEN RAISE EXCEPTION 'hb_amend_quote patch did not match'; END IF;
  EXECUTE d2;
END $m$;
