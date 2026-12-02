-- «مسؤول الخزنة / الحساب» (owner 2026-12-02): the general manager names ONE employee responsible for a cashbox OR a bank
-- account, any time after it exists. That employee sees only his account(s) — balance, movements, the money waiting for
-- confirmation — on «خزنتي», cancels / edits nothing, and confirms the money coming into his account. On an account with
-- a responsible employee only he and the general manager confirm (finance no longer does there); accounts without one
-- keep the old rule (`transfers.verify`). Owner's answers: one per account · the GM only names him · confirm = him + GM ·
-- see and confirm only.
-- Money logic is unchanged: confirming still runs ops_private.hb_verify_transfer as before (the gate below only decides
-- who may call it, through the existing `vx.cashbox_ok` switch the cashbox custodian already used). Additions / gates only.

-- 1) naming him: the general manager only, cashbox or bank, never an internal NET account; audited
CREATE OR REPLACE FUNCTION ops_private.cash_account_set_custodian(_account uuid, _user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.cash_accounts;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'تعيين مسؤول الخزنة أو الحساب للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account FOR UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الخزنة أو الحساب مش موجود' USING ERRCODE = '23503'; END IF;
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'ده حساب داخلي للسيستم ومالوش مسؤول' USING ERRCODE = '23514'; END IF;
  IF a.kind NOT IN ('cashbox', 'bank', 'wallet') THEN
    RAISE EXCEPTION 'المسؤول بيتعيّن على خزنة أو حساب بنكي أو محفظة بس' USING ERRCODE = '23514';
  END IF;
  IF _user IS NOT NULL AND NOT EXISTS (
       SELECT 1 FROM public.profiles p
        WHERE p.id = _user AND coalesce(p.is_active, true) AND NOT coalesce(p.is_demo, false)
          AND EXISTS (SELECT 1 FROM public.access_assignments x WHERE x.user_id = p.id)) THEN
    RAISE EXCEPTION 'الموظف مش موجود أو موقوف' USING ERRCODE = '23503';
  END IF;
  IF a.custodian_id IS NOT DISTINCT FROM _user THEN RETURN; END IF;
  PERFORM set_config('vx.custodian_ok', '1', true);
  UPDATE public.cash_accounts SET custodian_id = _user WHERE id = _account;
  PERFORM set_config('vx.custodian_ok', '', true);
  INSERT INTO public.audit_log (actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'cash_account_custodian', 'cash_accounts', _account,
          jsonb_build_object('code', a.code, 'name', a.name, 'from', a.custodian_id, 'to', _user,
                             'from_name', (SELECT full_name FROM public.profiles WHERE id = a.custodian_id),
                             'to_name', (SELECT full_name FROM public.profiles WHERE id = _user)));
END $$;

-- the staff list for that choice: the GM may read it too
CREATE OR REPLACE FUNCTION ops_private.staff_pick()
RETURNS TABLE(id uuid, full_name text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('cash_accounts.manage') OR public.access_can('users.view')
          OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.full_name FROM public.profiles p
    WHERE EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id) AND NOT coalesce(p.is_demo, false)
      AND coalesce(p.is_active, true)
    ORDER BY p.full_name;
END $$;

-- 2) who confirms money coming into an account
CREATE OR REPLACE FUNCTION ops_private.doc_custodian(_doc uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.custodian_id FROM public.fin_documents d JOIN public.cash_accounts a ON a.id = d.cash_account_id WHERE d.id = _doc
$$;

-- who may confirm money on an account: no custodian = the old rule; a custodian = him or the general manager.
-- Also feeds the «تأكيد» buttons of the arrivals board and the payment plan.
CREATE OR REPLACE FUNCTION ops_private.can_confirm_on(_account uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN a.custodian_id IS NULL THEN public.access_can('transfers.verify')
              ELSE a.custodian_id = auth.uid() OR public.access_can('transfer_requests.approve') END
  FROM public.cash_accounts a WHERE a.id = _account
$$;

CREATE OR REPLACE FUNCTION ops_private.verify_with_custodian(_doc uuid, _received boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cust uuid := ops_private.doc_custodian(_doc); prev text;
BEGIN
  IF cust IS NULL THEN
    -- no responsible employee: the old rule (finance / GM via transfers.verify, checked inside)
    PERFORM ops_private.hb_verify_transfer(_doc, _received, _note);
    RETURN;
  END IF;
  IF NOT (cust = auth.uid() OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'تأكيد الفلوس على الحساب ده لمسؤوله (%) أو المدير العام بس',
      coalesce((SELECT full_name FROM public.profiles WHERE id = cust), '—') USING ERRCODE = '42501';
  END IF;
  prev := coalesce(current_setting('vx.cashbox_ok', true), '');
  PERFORM set_config('vx.cashbox_ok', 'on', true);
  PERFORM ops_private.hb_verify_transfer(_doc, _received, _note);
  PERFORM set_config('vx.cashbox_ok', prev, true);
END $$;

CREATE OR REPLACE FUNCTION public.transfer_verify(_doc uuid, _received boolean, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.verify_with_custodian(_doc, _received, _note) $$;

CREATE OR REPLACE FUNCTION ops_private.cashbox_confirm(_doc uuid, _received boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.fin_transfer_checks;
BEGIN
  SELECT * INTO t FROM public.fin_transfer_checks WHERE document_id = _doc;
  IF t.document_id IS NULL OR t.kind <> 'cashbox' THEN RAISE EXCEPTION 'ده مش تحصيل خزنة' USING ERRCODE = '23503'; END IF;
  PERFORM ops_private.verify_with_custodian(_doc, _received, _note);
END $$;

-- 3) «خزنتي»: what the responsible employee reads (his accounts only)
CREATE OR REPLACE FUNCTION ops_private.my_account_check(_account uuid)
RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = _account AND custodian_id = auth.uid()) THEN
    RAISE EXCEPTION 'الحساب ده مش من الحسابات اللي إنت مسؤول عنها' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.my_cash_accounts()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'code', a.code, 'name', a.name, 'kind', a.kind, 'currency', a.currency, 'bank_name', a.bank_name,
    'account_number', a.account_number, 'iban', a.iban, 'holder_name', a.holder_name, 'is_active', a.is_active,
    'balance', coalesce((SELECT sum(m.direction * m.amount) FROM public.fin_cash_movements m
                          WHERE m.cash_account_id = a.id AND NOT fin_private.mv_pending(m.document_id)), 0),
    'inflow', coalesce((SELECT sum(m.amount) FROM public.fin_cash_movements m
                         WHERE m.cash_account_id = a.id AND m.direction = 1 AND NOT fin_private.mv_pending(m.document_id)), 0),
    'outflow', coalesce((SELECT sum(m.amount) FROM public.fin_cash_movements m
                          WHERE m.cash_account_id = a.id AND m.direction = -1 AND NOT fin_private.mv_pending(m.document_id)), 0),
    'last_movement', (SELECT max(m.movement_date) FROM public.fin_cash_movements m WHERE m.cash_account_id = a.id),
    'pending_amount', coalesce((SELECT sum(m.direction * m.amount) FROM public.fin_cash_movements m
                                 WHERE m.cash_account_id = a.id AND fin_private.mv_pending(m.document_id)), 0),
    'pending_count', (SELECT count(DISTINCT t.document_id) FROM public.fin_transfer_checks t
                        JOIN public.fin_documents d ON d.id = t.document_id
                       WHERE d.cash_account_id = a.id AND t.status = 'pending' AND d.status = 'posted')
  ) ORDER BY a.is_active DESC, a.name), '[]'::jsonb)
  FROM public.cash_accounts a
  WHERE a.custodian_id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION ops_private.my_cash_movements(_account uuid, _from date, _to date, _limit integer, _offset integer)
RETURNS TABLE(id uuid, movement_date date, document_id uuid, ref text, kind text, party_name text, description text,
              direction smallint, amount numeric, balance numeric, created_at timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.my_account_check(_account);
  -- same rows and running balance as fin_private.account_movements
  RETURN QUERY
  WITH m AS (
    SELECT mv.id, mv.movement_date, mv.document_id, d.ref, d.kind, coalesce(p.name, ta.name) party_name,
           concat_ws(' — ', CASE WHEN fin_private.mv_pending(mv.document_id) THEN 'مستني التأكيد (مش محسوب في الرصيد)' END,
                     nullif(d.counterparty_name,''), nullif(d.transfer_ref,''), nullif(d.notes,'')) descr,
           mv.direction, mv.amount,
           sum(CASE WHEN fin_private.mv_pending(mv.document_id) THEN 0 ELSE mv.direction * mv.amount END)
             OVER (ORDER BY mv.movement_date, mv.created_at, mv.id ROWS UNBOUNDED PRECEDING) bal,
           mv.created_at
    FROM public.fin_cash_movements mv JOIN public.fin_documents d ON d.id = mv.document_id
    LEFT JOIN public.parties p ON p.id = d.party_id
    LEFT JOIN public.cash_accounts ta ON ta.id = CASE WHEN d.cash_account_id = _account THEN d.to_cash_account_id ELSE d.cash_account_id END
                                     AND d.kind IN ('account_transfer','reversal')
    WHERE mv.cash_account_id = _account
  )
  SELECT m.id, m.movement_date, m.document_id, m.ref, m.kind, m.party_name, m.descr, m.direction, m.amount, m.bal, m.created_at, count(*) OVER ()
  FROM m WHERE (_from IS NULL OR m.movement_date >= _from) AND (_to IS NULL OR m.movement_date <= _to)
  ORDER BY m.movement_date DESC, m.created_at DESC, m.id DESC
  LIMIT least(greatest(coalesce(_limit,50),1),200) OFFSET greatest(coalesce(_offset,0),0);
END $$;

-- money coming into his account: transfers and cash, waiting / confirmed / rejected (same columns as transfer_checks)
CREATE OR REPLACE FUNCTION ops_private.my_cash_checks(_account uuid, _status text)
RETURNS TABLE(document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
              account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
              reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
              check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.my_account_check(_account);
  RETURN QUERY
  SELECT d.id, d.ref, d.doc_date, d.amount, d.currency::text, ca.name, ca.bank_name, ca.account_number, pm.name_ar, d.transfer_ref,
         pr.full_name, d.created_at, d.created_by = auth.uid(),
         r.id, r.ref, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         coalesce(h.name, e.description), h.cover_path, coalesce(s.check_in, e.service_date), coalesce(s.check_out, e.service_date),
         CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END,
         rp.full_name, t.reviewed_at, t.note, rv.ref
  FROM public.fin_transfer_checks t
  JOIN public.fin_documents d ON d.id = t.document_id
  LEFT JOIN public.reservations r ON r.id = t.reservation_id
  LEFT JOIN public.parties pa ON pa.id = coalesce(r.customer_party_id, t.party_id, d.party_id)
  LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
  LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
  LEFT JOIN public.profiles pr ON pr.id = d.created_by
  LEFT JOIN public.profiles rp ON rp.id = t.reviewed_by
  LEFT JOIN public.fin_documents rv ON rv.id = t.reversal_document_id
  WHERE d.cash_account_id = _account
    AND (_status IS NULL OR _status = '' OR
         (CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END) = _status)
  ORDER BY (t.status = 'pending' AND d.status = 'posted') DESC, d.created_at DESC
  LIMIT 500;
END $$;

-- who is responsible for what (finance / GM screens mark those transfers)
CREATE OR REPLACE FUNCTION ops_private.cash_account_custodians()
RETURNS TABLE(account_id uuid, account_name text, custodian_id uuid, custodian_name text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('cash_accounts.view') OR public.access_can('transfers.verify')
          OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT a.id, a.name, a.custodian_id, p.full_name
    FROM public.cash_accounts a LEFT JOIN public.profiles p ON p.id = a.custodian_id
   WHERE a.custodian_id IS NOT NULL;
END $$;

CREATE OR REPLACE FUNCTION public.my_cash_accounts() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT ops_private.my_cash_accounts() $$;
CREATE OR REPLACE FUNCTION public.my_cash_movements(_account uuid, _from date DEFAULT NULL, _to date DEFAULT NULL,
                                                    _limit integer DEFAULT 50, _offset integer DEFAULT 0)
RETURNS TABLE(id uuid, movement_date date, document_id uuid, ref text, kind text, party_name text, description text,
              direction smallint, amount numeric, balance numeric, created_at timestamptz, total_count bigint)
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT * FROM ops_private.my_cash_movements(_account, _from, _to, _limit, _offset) $$;
CREATE OR REPLACE FUNCTION public.my_cash_checks(_account uuid, _status text DEFAULT NULL)
RETURNS TABLE(document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
              account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
              reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
              check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT * FROM ops_private.my_cash_checks(_account, _status) $$;
CREATE OR REPLACE FUNCTION public.cash_account_custodians()
RETURNS TABLE(account_id uuid, account_name text, custodian_id uuid, custodian_name text)
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT * FROM ops_private.cash_account_custodians() $$;

-- 4) nobody changes the custodian except through cash_account_set_custodian (the table's own update rights belong to
-- finance: `cash_accounts.manage`); a new account starts without one
CREATE OR REPLACE FUNCTION md_private.cash_account_custodian_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW.custodian_id IS NOT NULL THEN
      RAISE EXCEPTION 'المسؤول بيتعيّن بعد ما الحساب يتعمل، من المدير العام' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.custodian_id IS DISTINCT FROM OLD.custodian_id
        AND coalesce(current_setting('vx.custodian_ok', true), '') <> '1' THEN
    RAISE EXCEPTION 'تعيين مسؤول الخزنة أو الحساب للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER cash_account_custodian_guard BEFORE INSERT OR UPDATE ON public.cash_accounts
  FOR EACH ROW EXECUTE FUNCTION md_private.cash_account_custodian_guard();

-- 5) the «تأكيد» buttons on «كشف الوصول» and the payment plan follow the same rule (guarded text replaces)
DO $do$
DECLARE f regprocedure; src text; a text; b text;
BEGIN
  FOR f, a, b IN VALUES
    ('ops_private.arrivals_board'::regproc::regprocedure,
     $x$'can_confirm', a.custodian_id = auth.uid() OR public.access_can('transfers.verify'),$x$,
     $x$'can_confirm', coalesce(ops_private.can_confirm_on(a.id), false),$x$),
    ('ops_private.pay_plan_json'::regproc::regprocedure,
     $x$'can_confirm', a.id IS NOT NULL AND (a.custodian_id = auth.uid() OR public.access_can('transfers.verify')));$x$,
     $x$'can_confirm', a.id IS NOT NULL AND coalesce(ops_private.can_confirm_on(a.id), false));$x$)
  LOOP
    src := pg_get_functiondef(f);
    IF position(a IN src) = 0 THEN RAISE EXCEPTION 'can_confirm text not found in %', f; END IF;
    EXECUTE replace(src, a, b);
  END LOOP;
END $do$;

-- 6) grants: confirming goes only through the gate; the new helpers stay internal
REVOKE EXECUTE ON FUNCTION ops_private.hb_verify_transfer(uuid, boolean, text) FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION ops_private.my_account_check(uuid), ops_private.doc_custodian(uuid), ops_private.can_confirm_on(uuid),
  ops_private.verify_with_custodian(uuid, boolean, text), ops_private.my_cash_accounts(),
  ops_private.my_cash_movements(uuid, date, date, integer, integer), ops_private.my_cash_checks(uuid, text),
  ops_private.cash_account_custodians(), ops_private.cash_account_set_custodian(uuid, uuid) FROM PUBLIC, anon;
REVOKE EXECUTE ON FUNCTION ops_private.my_account_check(uuid), ops_private.doc_custodian(uuid), ops_private.can_confirm_on(uuid)
  FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.my_cash_accounts(), public.my_cash_movements(uuid, date, date, integer, integer),
  public.my_cash_checks(uuid, text), public.cash_account_custodians() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_cash_accounts(), public.my_cash_movements(uuid, date, date, integer, integer),
  public.my_cash_checks(uuid, text), public.cash_account_custodians() TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.verify_with_custodian(uuid, boolean, text), ops_private.my_cash_accounts(),
  ops_private.my_cash_movements(uuid, date, date, integer, integer), ops_private.my_cash_checks(uuid, text),
  ops_private.cash_account_custodians(), ops_private.cash_account_set_custodian(uuid, uuid) TO authenticated;
