-- «إلغاء الخزينة» (owner 2026-11-30: «في الخزن تزوّد إلغاء خزن … الحق اللي يعمل كده مدير عام بس»). Nothing is
-- deleted: a cancelled cashbox / account is stopped (is_active = false) with who, when and why, and its history stays in
-- every statement and report. Only the general manager stops or brings one back — the old «نشط» tick in the edit
-- form is refused for anyone else. A cashbox can't be cancelled while it still holds money or something is waiting on
-- it (transfers finance hasn't confirmed, open transfer requests from it, cheques on it, an open cheque book).
-- No DROP, no DELETE.

ALTER TABLE public.cash_accounts
  ADD COLUMN IF NOT EXISTS closed_at timestamptz,
  ADD COLUMN IF NOT EXISTS closed_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS close_reason text NOT NULL DEFAULT '';

-- the edit form may not stop / start an account: only the GM's buttons below (they set vx.cash_close)
CREATE OR REPLACE FUNCTION md_private.cash_account_rules()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'عملة الخزينة أو الحساب لا تتغير بعد الإنشاء؛ أنشئ حسابًا جديدًا بالعملة المطلوبة' USING ERRCODE = '23514';
  END IF;
  IF NEW.is_active IS DISTINCT FROM OLD.is_active AND auth.uid() IS NOT NULL
     AND coalesce(current_setting('vx.cash_close', true), '') <> '1' THEN
    RAISE EXCEPTION 'إلغاء الخزينة أو رجوعها للمدير العام بس (زرار «إلغاء الخزينة»)' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;

-- what still sits on the account (empty = it can be cancelled)
CREATE OR REPLACE FUNCTION ops_private.cash_account_blockers(_id uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT array_remove(ARRAY[
    CASE WHEN abs(fin_private.account_balance_all(_id)) > 0.004
         THEN 'فيها رصيد ' || to_char(fin_private.account_balance_all(_id), 'FM999,999,990.00') || ' — حوّله لخزينة تانية الأول' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.fin_transfer_checks k JOIN public.fin_cash_movements m ON m.document_id = k.document_id
                       WHERE k.status = 'pending' AND m.cash_account_id = _id)
         THEN 'فيه تحويلات عليها مستنية تأكيد الحسابات' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.status IN ('pending', 'approved')
                       AND (q.source_account_id = _id OR q.approved_account_id = _id))
         THEN 'فيه طلبات تحويل مفتوحة منها' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.supplier_cheques s WHERE s.account_id = _id AND s.status IN ('pending', 'issued', 'bounced'))
         THEN 'فيه شيكات لموردين منها لسه ما اتصرفتش' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.customer_cheques c WHERE c.deposit_account_id = _id AND c.status = 'deposited')
         THEN 'فيه شيكات عملاء متودعة فيها لسه ما اتصرفتش' END,
    CASE WHEN EXISTS (SELECT 1 FROM public.cheque_books b WHERE b.account_id = _id AND b.status = 'active')
         THEN 'عليها دفتر شيكات مفتوح — اقفله الأول' END
  ], NULL)
$$;

CREATE OR REPLACE FUNCTION ops_private.cash_account_close(_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a public.cash_accounts; why text[];
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'إلغاء الخزينة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '22023'; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = _id FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الخزينة مش موجودة' USING ERRCODE = '23503'; END IF;
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'ده حساب داخلي للسيستم وما ينفعش يتلغي' USING ERRCODE = '23514'; END IF;
  IF NOT a.is_active THEN RAISE EXCEPTION 'الخزينة دي ملغية بالفعل' USING ERRCODE = '23514'; END IF;
  why := ops_private.cash_account_blockers(_id);
  IF cardinality(why) > 0 THEN
    RAISE EXCEPTION 'مش هينفع تتلغي دلوقتي: %', array_to_string(why, '، ') USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('vx.cash_close', '1', true);
  UPDATE public.cash_accounts SET is_active = false, closed_at = now(), closed_by = auth.uid(),
         close_reason = left(btrim(_reason), 500)
   WHERE id = _id;
  PERFORM set_config('vx.cash_close', '', true);
  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'cash_account_close', 'cash_accounts', _id,
          jsonb_build_object('code', a.code, 'name', a.name, 'reason', btrim(_reason)));
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cash_account_reopen(_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a public.cash_accounts;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'رجوع الخزينة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = _id FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الخزينة مش موجودة' USING ERRCODE = '23503'; END IF;
  IF a.is_active THEN RAISE EXCEPTION 'الخزينة شغالة بالفعل' USING ERRCODE = '23514'; END IF;
  PERFORM set_config('vx.cash_close', '1', true);
  UPDATE public.cash_accounts SET is_active = true, closed_at = NULL, closed_by = NULL, close_reason = '' WHERE id = _id;
  PERFORM set_config('vx.cash_close', '', true);
  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'cash_account_reopen', 'cash_accounts', _id, jsonb_build_object('code', a.code, 'name', a.name));
END $function$;

-- for the screen: why it can't be cancelled yet (the GM sees it before typing a reason)
CREATE OR REPLACE FUNCTION public.cash_account_close_check(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $$ SELECT to_jsonb(ops_private.cash_account_blockers(_id)) WHERE public.access_can('transfer_requests.approve') $$;
CREATE OR REPLACE FUNCTION public.cash_account_close(_id uuid, _reason text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cash_account_close(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.cash_account_reopen(_id uuid)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cash_account_reopen(_id) $$;

REVOKE ALL ON FUNCTION ops_private.cash_account_blockers(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.cash_account_close(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.cash_account_reopen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cash_account_blockers(uuid), ops_private.cash_account_close(uuid, text),
  ops_private.cash_account_reopen(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.cash_account_close_check(uuid), public.cash_account_close(uuid, text),
  public.cash_account_reopen(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cash_account_close_check(uuid), public.cash_account_close(uuid, text),
  public.cash_account_reopen(uuid) TO authenticated;
