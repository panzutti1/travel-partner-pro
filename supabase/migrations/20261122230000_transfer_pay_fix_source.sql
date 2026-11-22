-- إصلاح: تنفيذ التحويل من حساب بنكي كان بيفشل بـ«البيانات المدخلة غير صالحة» لأن التنفيذ كان بيكتب الحساب في source_account_id
-- حتى للبنك، والقيد transfer_requests_source بيسمح بيه للخزينة بس. للبنك الحساب يتسجل في approved_account_id.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.tr_execute_fx'::regproc);
  d2 := replace(d, E'SET source_kind = sk, source_account_id = acc,\n         approved_account_id = CASE WHEN approved_account_id IS NULL THEN NULL ELSE acc END,',
                   E'SET source_kind = sk, source_account_id = CASE WHEN sk = ''cashbox'' THEN acc ELSE NULL END,\n         approved_account_id = CASE WHEN sk = ''cashbox'' THEN NULL ELSE acc END,');
  IF d2 = d THEN RAISE EXCEPTION 'tr_execute_fx patch did not match'; END IF;
  EXECUTE d2;
END $m$;
