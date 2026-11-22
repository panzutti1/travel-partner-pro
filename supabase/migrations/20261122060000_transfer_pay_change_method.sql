-- تنفيذ طلب التحويل: اللي بينفذ (الحسابات / المدير العام) يقدر يغيّر الوسيلة والحساب:
-- من تحويل بنكي لخزينة أو العكس. نوع الصرف بيتحدد من الحساب المختار، والتغيير بيتسجل في بيان السند.
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.tr_execute_fx(uuid,uuid,uuid,uuid,text,text,date,text,text,numeric,numeric)'::regprocedure);
  d2 := d;
  d2 := replace(d2, E'acur text; fee text;', E'acur text; fee text; sk text;');
  d2 := replace(d2, 'acc := coalesce(q.approved_account_id, q.source_account_id, _account);', 'acc := coalesce(_account, q.approved_account_id, q.source_account_id);');
  d2 := replace(d2, E'  IF _account IS NOT NULL AND _account <> acc THEN\n    RAISE EXCEPTION ''الحساب محدد في الطلب ولا يمكن تغييره'' USING ERRCODE = ''23514'';\n  END IF;\n  SELECT currency INTO acur FROM public.cash_accounts WHERE id = acc;\n  PERFORM ops_private.tr_check_account(acc, coalesce(acur, q.currency), q.source_kind);',
    E'  SELECT currency, CASE WHEN kind = ''cashbox'' THEN ''cashbox'' ELSE ''bank'' END INTO acur, sk FROM public.cash_accounts WHERE id = acc;\n  sk := coalesce(sk, ''bank'');\n  PERFORM ops_private.tr_check_account(acc, coalesce(acur, q.currency), sk);');
  d2 := replace(d2, E'  IF q.source_kind = ''cashbox'' THEN\n    IF m.kind <> ''cash''', E'  IF sk = ''cashbox'' THEN\n    IF m.kind <> ''cash''');
  d2 := replace(d2, 'CASE WHEN q.source_kind = ''cashbox'' THEN rcv ELSE q.payee_name END', 'CASE WHEN sk = ''cashbox'' THEN rcv ELSE q.payee_name END');
  d2 := replace(d2, '''طلب تحويل '' || q.ref || '' — '' ||', '''طلب تحويل '' || q.ref || CASE WHEN sk <> q.source_kind THEN '' (نُفذ من '' || CASE sk WHEN ''cashbox'' THEN ''الخزينة'' ELSE ''البنك'' END || '' بدل '' || CASE q.source_kind WHEN ''cashbox'' THEN ''الخزينة'' ELSE ''البنك'' END || '')'' ELSE '''' END || '' — '' ||');
  d2 := replace(d2, E'UPDATE public.transfer_requests SET status = ''executed'',', E'UPDATE public.transfer_requests SET source_kind = sk, source_account_id = acc,\n         approved_account_id = CASE WHEN approved_account_id IS NULL THEN NULL ELSE acc END, status = ''executed'',');
  IF d2 = d OR position('sk text' in d2) = 0 OR position('coalesce(_account, q.approved' in d2) = 0 OR position('IF sk = ''cashbox''' in d2) = 0
     OR position('نُفذ من' in d2) = 0 OR position('source_kind = sk' in d2) = 0 OR position('لا يمكن تغييره' in d2) > 0 THEN
    RAISE EXCEPTION 'tr_execute_fx patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
