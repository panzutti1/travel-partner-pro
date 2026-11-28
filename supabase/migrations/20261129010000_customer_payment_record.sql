-- «تسجيل دفع» on the customer page (owner 2026-11-29, replaces «اشحن رصيده»: «يقول مبلغ وتحويل فين … تسجيل دفع إيه:
-- … دفع مديونية … وما تتسمعش غير بتأكيد إن التحويل واصل»; no customer insurance — «مفيش تأمين»).
--  • every customer payment waits for confirmation before it counts: a transfer for finance («تأكيد التحويلات»), and now
--    cash into a cashbox too (a `cashbox` check: the cashbox custodian or finance confirms; it shows on «تأكيد
--    التحويلات» beside the transfers). Nothing is spent before that.
--  • what it is: `balance` = stays as his balance (spent only when someone chooses), `debt` = once confirmed it pays his
--    open bookings, earliest service first (owner's choice).
CREATE TABLE IF NOT EXISTS public.customer_payment_purpose (
  document_id uuid PRIMARY KEY REFERENCES public.fin_documents(id),
  purpose text NOT NULL CHECK (purpose IN ('balance', 'debt')),
  applied_at timestamptz,
  applied_amount numeric(14,2),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.customer_payment_purpose ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_payment_purpose FROM anon, authenticated;

-- cash into a cashbox waits for its custodian / finance like a transfer; the note says what it is
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.customer_deposit'::regproc); n text;
BEGIN
  n := replace(s, $x$  IF a.kind <> 'cashbox' THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id) VALUES (d.id, NULL, p.id);
  ELSE
    PERFORM ops_private.apply_customer_balance(p.id, a.currency);
  END IF;$x$, $x$  INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id, kind)
  VALUES (d.id, NULL, p.id, CASE WHEN a.kind = 'cashbox' THEN 'cashbox' ELSE 'transfer' END);$x$);
  n := replace(n, $x$btrim('شحن رصيد — ' || coalesce(_notes, ''))$x$,
    $x$btrim(CASE coalesce(current_setting('vx.deposit_purpose', true), '') WHEN 'debt' THEN 'سداد مديونية — '
                 WHEN 'balance' THEN 'دفعة رصيد — ' ELSE 'شحن رصيد — ' END || coalesce(_notes, ''))$x$);
  IF n = s OR position('vx.deposit_purpose' in n) = 0 OR position($y$'cashbox' ELSE 'transfer'$y$ in n) = 0 THEN
    RAISE EXCEPTION 'customer_deposit not patched';
  END IF;
  EXECUTE n;
END $do$;

-- a confirmed «سداد مديونية» pays his open bookings, earliest first (up to its own amount and his confirmed balance)
CREATE OR REPLACE FUNCTION ops_private.deposit_pay_debts(_doc uuid)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d public.fin_documents; pp public.customer_payment_purpose; o record; left_ numeric; got numeric; used numeric := 0;
BEGIN
  SELECT * INTO pp FROM public.customer_payment_purpose WHERE document_id = _doc FOR UPDATE;
  IF pp.document_id IS NULL OR pp.purpose <> 'debt' OR pp.applied_at IS NOT NULL THEN RETURN 0; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.status <> 'posted' THEN RETURN 0; END IF;
  left_ := least(d.amount, fin_private.confirmed_credit(d.party_id, d.currency));
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR o IN SELECT * FROM ops_private.customer_open_dues(d.party_id, d.currency) LOOP
    EXIT WHEN left_ <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, o.owed));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'سداد مديونية — ' || d.ref,
              jsonb_build_object('amount', got, 'currency', d.currency, 'document', d.ref), auth.uid());
    END IF;
  END LOOP;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.customer_payment_purpose SET applied_at = now(), applied_amount = round(used, 2) WHERE document_id = _doc;
  RETURN used;
END $function$;

DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_verify_transfer'::regproc); n text;
BEGIN
  n := replace(s, $x$    ELSE
      PERFORM ops_private.apply_customer_balance(d.party_id, d.currency);
    END IF;
    RETURN;$x$, $x$    ELSE
      PERFORM ops_private.apply_customer_balance(d.party_id, d.currency);
      PERFORM ops_private.deposit_pay_debts(d.id);
    END IF;
    RETURN;$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_verify_transfer not patched'; END IF;
  EXECUTE n;
END $do$;

-- «تأكيد التحويلات» also lists customer cash payments waiting for the cashbox (no booking)
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_transfers'::regproc); n text;
BEGIN
  n := replace(s, $x$WHERE t.kind = 'transfer' AND$x$,
    $x$WHERE (t.kind = 'transfer' OR (t.kind = 'cashbox' AND t.reservation_id IS NULL)) AND$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_transfers not patched'; END IF;
  EXECUTE n;
END $do$;

-- the button's call
CREATE OR REPLACE FUNCTION ops_private.customer_payment_record(_key uuid, _party uuid, _amount numeric, _account uuid,
  _method uuid, _transfer_ref text, _receiver text, _doc_date date, _notes text, _purpose text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE r jsonb; doc uuid;
BEGIN
  IF coalesce(_purpose, '') NOT IN ('balance', 'debt') THEN
    RAISE EXCEPTION 'اختار الدفع ده إيه: رصيد ولا سداد مديونية' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('vx.deposit_purpose', _purpose, true);
  r := ops_private.customer_deposit(_key, _party, _amount, _account, _method, _transfer_ref, _receiver, _doc_date, _notes);
  PERFORM set_config('vx.deposit_purpose', '', true);
  SELECT id INTO doc FROM public.fin_documents WHERE idempotency_key = _key AND kind = 'receipt';
  IF doc IS NOT NULL THEN
    INSERT INTO public.customer_payment_purpose(document_id, purpose) VALUES (doc, _purpose)
    ON CONFLICT (document_id) DO NOTHING;
  END IF;
  RETURN r;
END $function$;

REVOKE ALL ON FUNCTION ops_private.deposit_pay_debts(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.customer_payment_record(uuid, uuid, numeric, uuid, uuid, text, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_payment_record(uuid, uuid, numeric, uuid, uuid, text, text, date, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_payment_record(_key uuid, _party uuid, _amount numeric, _account uuid,
  _method uuid, _transfer_ref text, _receiver text, _doc_date date, _notes text, _purpose text)
 RETURNS jsonb
 LANGUAGE sql
 SET search_path TO 'public'
AS $function$
  SELECT ops_private.customer_payment_record(_key, _party, _amount, _account, _method, _transfer_ref, _receiver, _doc_date, _notes, _purpose)
$function$;
REVOKE ALL ON FUNCTION public.customer_payment_record(uuid, uuid, numeric, uuid, uuid, text, text, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_payment_record(uuid, uuid, numeric, uuid, uuid, text, text, date, text, text) TO authenticated;
