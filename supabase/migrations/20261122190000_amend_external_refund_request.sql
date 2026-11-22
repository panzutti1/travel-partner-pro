-- تعديل فندق خارجي بيرجّع فلوس للعميل: نفس طلب الرد للمدير العام اللي في تعديل الفندق المتعاقد
-- (ops_private.hb_amend_refund: حساب العميل + تعهد الموظف في نفس لحظة الحفظ). الطلب بيجي في _ln->'refund'.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure);
  d2 := d;
  d2 := replace(d2, 'room_s numeric; room_k numeric; wk int[]; ox jsonb; xc jsonb;', 'room_s numeric; room_k numeric; wk int[]; ox jsonb; xc jsonb; rf jsonb;');
  d2 := replace(d2, E'  rel := ops_private.hb_release_over(_reservation, why);\n',
    E'  rel := ops_private.hb_release_over(_reservation, why);\n' ||
    E'  IF coalesce((rel->>''back_to_customer'')::numeric, 0) > 0.005 AND coalesce(current_setting(''vx.skip_refund'', true), '''') <> ''on'' THEN\n' ||
    E'    rf := ops_private.hb_amend_refund(_reservation, (rel->>''back_to_customer'')::numeric, rel->>''currency'', _ln->''refund'', why);\n' ||
    E'  END IF;\n');
  d2 := replace(d2, '''back_to_customer'', rel->''back_to_customer'', ''currency'', rel->''currency'');',
                    '''back_to_customer'', rel->''back_to_customer'', ''currency'', rel->''currency'', ''refund_request'', rf->>''ref'', ''refund_amount'', rf->''amount'');');
  IF d2 = d OR position('rf jsonb' in d2) = 0 OR position('hb_amend_refund' in d2) = 0 OR position('refund_request' in d2) = 0 THEN
    RAISE EXCEPTION 'hb_amend_external patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
