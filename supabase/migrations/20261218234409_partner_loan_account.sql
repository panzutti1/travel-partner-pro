-- «حساب تمويل الشريك» (owner 2026-12-19): عاطف بيسلّف الشركة من جيبه.
-- Owner's answers: always a debt (never capital) · one account, Atef only · EGP only · only the general managers
-- pay from it or pay him back · nothing comes into it except the company paying him back · an opening debt is allowed.
--
-- Design: a cash account flagged `partner_loan`. Its book account sits under «الالتزامات» (not the cash assets), so
-- every existing payment path (expense, payroll, supplier payment, transfer request …) that pays from it posts
-- Dr <what was paid> / Cr «قرض من الشريك» — the debt grows by itself. Paying him back = «تحويل بين الحسابات» from a
-- company account into it: Dr loan / Cr bank. Its balance is ≤ 0 (minus = what the company owes him).
-- Additive: one column, new functions, CREATE OR REPLACE of fin_private.move and ops_private.ledger_cash_account,
-- and guarded text replaces that keep it out of the company's cash totals / customer payment accounts.

ALTER TABLE public.cash_accounts ADD COLUMN IF NOT EXISTS partner_loan boolean NOT NULL DEFAULT false;
COMMENT ON COLUMN public.cash_accounts.partner_loan IS
  'حساب تمويل شريك: فلوس الشريك الشخصية اللي بيصرف منها للشركة. رصيده ≤ 0 = دين على الشركة للشريك. مش من فلوس الشركة.';

-- the flag is set once, by partner_loan_account_create, and never changes
CREATE OR REPLACE FUNCTION md_private.cash_account_partner_loan_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.partner_loan AND coalesce(current_setting('vx.partner_loan_create', true), '') <> '1' THEN
      RAISE EXCEPTION 'حساب تمويل الشريك يتعمل من «حساب تمويل الشريك» بس' USING ERRCODE = '42501';
    END IF;
  ELSIF NEW.partner_loan IS DISTINCT FROM OLD.partner_loan THEN
    RAISE EXCEPTION 'نوع الحساب (تمويل شريك) ما بيتغيرش بعد الإنشاء' USING ERRCODE = '23514';
  ELSIF NEW.partner_loan AND NEW.currency IS DISTINCT FROM OLD.currency THEN
    RAISE EXCEPTION 'حساب تمويل الشريك بالجنيه بس' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS cash_account_partner_loan_guard ON public.cash_accounts;
CREATE TRIGGER cash_account_partner_loan_guard BEFORE INSERT OR UPDATE ON public.cash_accounts
  FOR EACH ROW EXECUTE FUNCTION md_private.cash_account_partner_loan_guard();

-- book account: a partner-loan account is a LIABILITY under «الالتزامات» (2), code 25xx
CREATE OR REPLACE FUNCTION ops_private.ledger_cash_account(_cash uuid)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE acc uuid; c record; grp public.ledger_accounts; n int; pre text;
BEGIN
  SELECT id INTO acc FROM public.ledger_accounts WHERE cash_account_id = _cash;
  IF acc IS NOT NULL THEN RETURN acc; END IF;
  SELECT * INTO c FROM public.cash_accounts WHERE id = _cash;
  IF NOT FOUND THEN RAISE EXCEPTION 'الخزنة/الحساب غير موجود'; END IF;
  IF c.partner_loan THEN
    SELECT * INTO grp FROM public.ledger_accounts WHERE system_key = 'liabilities';
    pre := grp.code || '5';
    n := 1;
    LOOP
      EXIT WHEN NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = pre || lpad(n::text, 2, '0'));
      n := n + 1;
    END LOOP;
    INSERT INTO public.ledger_accounts(code, name, type, parent_id, cash_account_id, is_active)
    VALUES (pre || lpad(n::text, 2, '0'), 'قرض من الشريك — ' || c.name, 'liability', grp.id, _cash, c.is_active)
    RETURNING id INTO acc;
    RETURN acc;
  END IF;
  SELECT * INTO grp FROM public.ledger_accounts
   WHERE system_key = CASE c.kind WHEN 'cashbox' THEN 'cash_cashbox' WHEN 'bank' THEN 'cash_bank' ELSE 'cash_other' END;
  SELECT count(*) + 1 INTO n FROM public.ledger_accounts WHERE parent_id = grp.id;
  LOOP
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = grp.code || lpad(n::text, 2, '0'));
    n := n + 1;
  END LOOP;
  INSERT INTO public.ledger_accounts(code, name, type, parent_id, cash_account_id, is_active)
  VALUES (grp.code || lpad(n::text, 2, '0'), c.name, 'asset', grp.id, _cash, c.is_active)
  RETURNING id INTO acc;
  RETURN acc;
END $function$;

-- every money movement passes here: the partner-loan rules
CREATE OR REPLACE FUNCTION fin_private.move(_doc uuid, _account cash_accounts, _direction smallint, _amount numeric, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE undo boolean; k text;
BEGIN
  IF _account.partner_loan THEN
    IF NOT public.access_can('transfer_requests.approve') THEN
      RAISE EXCEPTION 'حساب تمويل الشريك (%) للمدير العام بس', _account.name USING ERRCODE = '42501';
    END IF;
    IF _direction = 1 THEN
      SELECT kind INTO k FROM public.fin_documents WHERE id = _doc;
      IF k IS DISTINCT FROM 'account_transfer' AND k IS DISTINCT FROM 'reversal' THEN
        RAISE EXCEPTION 'مفيش فلوس بتدخل حساب تمويل الشريك (%) غير سداد من حساب الشركة («تحويل بين الحسابات»)', _account.name
          USING ERRCODE = '23514';
      END IF;
    END IF;
    INSERT INTO public.fin_cash_movements(document_id, cash_account_id, direction, amount, currency, movement_date)
    VALUES (_doc, _account.id, _direction, _amount, _account.currency, _date);
    IF _direction = 1 AND fin_private.account_balance_all(_account.id) > 0 THEN
      RAISE EXCEPTION 'السداد أكبر من الدين اللي للشريك في % (الدين دلوقتي %)', _account.name,
        to_char(-(fin_private.account_balance_all(_account.id) - _amount), 'FM999,999,999,990.00')
        USING ERRCODE = '23514';
    END IF;
    RETURN;  -- no «الرصيد غير كافٍ»: paying from it is the debt growing
  END IF;
  INSERT INTO public.fin_cash_movements(document_id, cash_account_id, direction, amount, currency, movement_date)
  VALUES (_doc, _account.id, _direction, _amount, _account.currency, _date);
  IF _direction = -1 THEN
    -- taking back a transfer that never counted (rejected / reversed while pending) only needs the recorded money
    undo := EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.id = _doc AND r.kind = 'reversal' AND fin_private.mv_pending(r.reversal_of));
    IF fin_private.account_balance_all(_account.id) < 0 OR (NOT undo AND fin_private.account_balance(_account.id) < 0) THEN
      RAISE EXCEPTION 'الرصيد غير كافٍ في % (التحويلات اللي مستنية تأكيد الحسابات مش محسوبة)', _account.name USING ERRCODE = '23514';
    END IF;
  END IF;
END $function$;

-- create the account (GM only; one per name)
CREATE OR REPLACE FUNCTION ops_private.partner_loan_account_create(_name text, _code text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE id uuid; nm text := btrim(coalesce(_name, '')); cd text := upper(btrim(coalesce(_code, '')));
BEGIN
  PERFORM fin_private.require('transfer_requests.approve', 'حساب تمويل الشريك يعمله المدير العام بس');
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم الحساب' USING ERRCODE = '23514'; END IF;
  IF cd = '' THEN cd := 'PL-' || to_char(now(), 'YYMMDDHH24MISS'); END IF;
  IF cd !~ '^PL-[A-Z0-9_-]{1,17}$' THEN
    RAISE EXCEPTION 'كود حساب تمويل الشريك يبدأ بـ PL- (حروف إنجليزي وأرقام)' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.cash_accounts c WHERE c.partner_loan AND c.is_active AND lower(btrim(c.name)) = lower(nm)) THEN
    RAISE EXCEPTION 'فيه حساب تمويل شريك بنفس الاسم' USING ERRCODE = '23505';
  END IF;
  PERFORM set_config('vx.partner_loan_create', '1', true);
  INSERT INTO public.cash_accounts(code, name, kind, currency, holder_name, notes, is_active, partner_loan)
  VALUES (cd, nm, 'wallet', 'EGP', nm, 'فلوس الشريك الشخصية — مش من فلوس الشركة', true, true)
  RETURNING cash_accounts.id INTO id;
  PERFORM set_config('vx.partner_loan_create', '', true);
  PERFORM ops_private.ledger_cash_account(id);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'partner_loan_account_create', 'cash_accounts', id, jsonb_build_object('name', nm, 'code', cd));
  RETURN id;
END $$;

-- the debt he lent before the system: an opening, before any movement (Dr «أرصدة افتتاحية» / Cr the loan)
CREATE OR REPLACE FUNCTION ops_private.partner_loan_opening(_key uuid, _account uuid, _amount numeric, _date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; a public.cash_accounts;
BEGIN
  PERFORM fin_private.require('transfer_requests.approve', 'رصيد دين الشريك الافتتاحي للمدير العام بس');
  d := fin_private.existing(_key, 'opening_balance');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  a := fin_private.active_account(_account, NULL);
  IF NOT a.partner_loan THEN RAISE EXCEPTION 'ده مش حساب تمويل شريك' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.fin_cash_movements WHERE cash_account_id = a.id) THEN
    RAISE EXCEPTION 'الدين الافتتاحي يتسجل قبل أي حركة على الحساب' USING ERRCODE = '23514';
  END IF;
  d := fin_private.insert_doc(_key, 'opening_balance', 'posted', NULL, NULL, a.id, NULL, NULL, a.currency, _amount, _date,
                              '', '', coalesce(nullif(btrim(coalesce(_notes, '')), ''), 'دين افتتاحي للشريك (سلف قبل السيستم)'),
                              '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  RETURN fin_private.result(d, false);
END $$;

-- what the company owes each partner account (finance.view or GM)
CREATE OR REPLACE FUNCTION ops_private.partner_loans()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'code', c.code, 'name', c.name, 'currency', c.currency, 'is_active', c.is_active,
      'owed', -fin_private.account_balance_all(c.id),
      'lent', coalesce((SELECT sum(m.amount) FROM public.fin_cash_movements m WHERE m.cash_account_id = c.id AND m.direction = -1), 0),
      'repaid', coalesce((SELECT sum(m.amount) FROM public.fin_cash_movements m WHERE m.cash_account_id = c.id AND m.direction = 1), 0),
      'movements', (SELECT count(*) FROM public.fin_cash_movements m WHERE m.cash_account_id = c.id),
      'last_move', (SELECT max(m.movement_date) FROM public.fin_cash_movements m WHERE m.cash_account_id = c.id)
    ) ORDER BY c.name)
    FROM public.cash_accounts c WHERE c.partner_loan), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.partner_loan_account_create(_name text, _code text DEFAULT NULL)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.partner_loan_account_create(_name, _code) $$;
CREATE OR REPLACE FUNCTION public.partner_loan_opening(_key uuid, _account uuid, _amount numeric, _date date, _notes text DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.partner_loan_opening(_key, _account, _amount, _date, _notes) $$;
CREATE OR REPLACE FUNCTION public.partner_loans()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.partner_loans() $$;

REVOKE ALL ON FUNCTION ops_private.partner_loan_account_create(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.partner_loan_opening(uuid, uuid, numeric, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.partner_loans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.partner_loan_account_create(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.partner_loan_opening(uuid, uuid, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.partner_loans() TO authenticated;
REVOKE ALL ON FUNCTION public.partner_loan_account_create(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.partner_loan_opening(uuid, uuid, numeric, date, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.partner_loans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.partner_loan_account_create(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.partner_loan_opening(uuid, uuid, numeric, date, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.partner_loans() TO authenticated;

-- keep it out of the company's cash: customer payment accounts and every cash total (guarded text replaces)
DO $replace$
DECLARE r record; def text; cnt int;
BEGIN
  FOR r IN SELECT * FROM (VALUES
    ('ops_private.hb_accounts',
     $o$c.code NOT LIKE 'NET-%' ORDER BY$o$, $n$c.code NOT LIKE 'NET-%' AND NOT c.partner_loan ORDER BY$n$, 1),
    ('ops_private.company_dashboard',
     $o$a.is_active AND a.code NOT LIKE 'NET-%' AND (demo$o$, $n$a.is_active AND a.code NOT LIKE 'NET-%' AND NOT a.partner_loan AND (demo$n$, 1),
    ('ops_private.cash_forecast',
     $o$a.is_active AND a.code NOT LIKE 'NET-%' GROUP BY 1$o$, $n$a.is_active AND a.code NOT LIKE 'NET-%' AND NOT a.partner_loan GROUP BY 1$n$, 1),
    ('strat_private.explain',
     $o$a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%') z$o$, $n$a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%' AND NOT a.partner_loan) z$n$, 1),
    ('strat_private.measure',
     $o$a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%') x$o$, $n$a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%' AND NOT a.partner_loan) x$n$, 1),
    ('strat_private.measure',
     $o$WHERE is_active AND NOT is_demo AND code NOT LIKE 'NET-%'$o$, $n$WHERE is_active AND NOT is_demo AND code NOT LIKE 'NET-%' AND NOT partner_loan$n$, 1)
  ) v(fn, old, new, expect) LOOP
    SELECT pg_get_functiondef(p.oid) INTO def FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
     WHERE n.nspname || '.' || p.proname = r.fn;
    IF def IS NULL THEN RAISE EXCEPTION 'partner_loan: % not found', r.fn; END IF;
    cnt := (length(def) - length(replace(def, r.old, ''))) / length(r.old);
    IF cnt <> r.expect THEN RAISE EXCEPTION 'partner_loan: % has % matches of «%», expected %', r.fn, cnt, r.old, r.expect; END IF;
    EXECUTE replace(def, r.old, r.new);
  END LOOP;
END $replace$;
