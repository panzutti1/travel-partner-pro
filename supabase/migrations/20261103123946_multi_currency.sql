-- Foreign currencies («العملات وأسعار الصرف»).
--
-- The company keeps its books in Egyptian pounds; bookings, cash accounts and payments may be in any
-- active currency.
-- • Exchange rates: one rate per currency per day (EGP for 1 unit), fetched automatically every day from
--   open.er-api.com (exchangerate-api.com, free) — finance may type the rate instead; a typed rate is never
--   overwritten by the automatic one. A day without a rate uses the last rate before it.
-- • Every ledger line keeps its own amount and currency plus its value in pounds (base_debit/base_credit)
--   at the rate of the entry date, so the trial balance, income statement and balance sheet can be read
--   «كل العملات بالجنيه». Each entry balances per currency and in pounds.
-- • A customer may pay a booking in another currency (e.g. pounds for a dollar booking) at the day's
--   rate: the receipt is in the booking's currency, the cash moves in the account's currency, and the books
--   pass the money through «تحويل العملات» (3500); any rounding/spread goes to «فروق العملة» (4950).
-- • Currency exchange between two cash accounts of different currencies (buy/sell dollars).
-- • Revaluation («إعادة تقييم العملات»): foreign balances of cash/bank accounts, customers and suppliers are
--   re-valued at a date's rate; the difference goes to «فروق العملة» (realised and unrealised together).

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','fx.manage'), ('general_manager','fx.manage'), ('system_administrator','fx.manage')
ON CONFLICT DO NOTHING;

INSERT INTO public.currencies(code, name_ar, symbol, decimals, is_active, sort_order) VALUES
  ('SAR', 'ريال سعودي', 'ر.س', 2, true, 3),
  ('EUR', 'يورو', '€', 2, true, 4)
ON CONFLICT (code) DO NOTHING;

-- ───────────────────────── rates ─────────────────────────
CREATE TABLE public.fx_rates (
  currency text NOT NULL REFERENCES public.currencies(code),
  rate_date date NOT NULL,
  rate numeric(14,6) NOT NULL CHECK (rate > 0),
  source text NOT NULL CHECK (source IN ('auto','manual')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  PRIMARY KEY (currency, rate_date),
  CHECK (currency <> 'EGP')
);
ALTER TABLE public.fx_rates ENABLE ROW LEVEL SECURITY;
CREATE POLICY fx_rates_read ON public.fx_rates FOR SELECT TO authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE ON public.fx_rates FROM anon, authenticated;

CREATE TABLE public.fx_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  last_fetch_at timestamptz,
  last_fetch_ok boolean,
  last_message text NOT NULL DEFAULT '',
  provider_time text NOT NULL DEFAULT ''
);
INSERT INTO public.fx_settings(id) VALUES (true);
ALTER TABLE public.fx_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY fx_settings_read ON public.fx_settings FOR SELECT TO authenticated USING (true);
REVOKE INSERT, UPDATE, DELETE ON public.fx_settings FROM anon, authenticated;

-- pounds for one unit of _cur on _on (the last rate on or before the day, else the first one we have)
CREATE FUNCTION ops_private.fx_rate(_cur text, _on date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN _cur = 'EGP' THEN 1::numeric ELSE coalesce(
    (SELECT r.rate FROM public.fx_rates r WHERE r.currency = _cur AND r.rate_date <= _on ORDER BY r.rate_date DESC LIMIT 1),
    (SELECT r.rate FROM public.fx_rates r WHERE r.currency = _cur ORDER BY r.rate_date LIMIT 1)) END
$$;

-- units of _to for one unit of _from
CREATE FUNCTION ops_private.fx_cross(_from text, _to text, _on date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN _from = _to THEN 1::numeric
              ELSE round(ops_private.fx_rate(_from, _on) / nullif(ops_private.fx_rate(_to, _on), 0), 8) END
$$;

CREATE FUNCTION ops_private.fx_known(_cur text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _cur = 'EGP' OR EXISTS (SELECT 1 FROM public.fx_rates WHERE currency = _cur)
$$;

-- today's rates from the internet (USD based: pounds per unit = EGP / currency)
CREATE FUNCTION ops_private.fx_fetch() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st int; body text; j jsonb; egp numeric; c record; n int := 0; d date := ops_private.ledger_today(); msg text;
BEGIN
  BEGIN
    PERFORM extensions.http_set_curlopt('CURLOPT_TIMEOUT', '10');
    SELECT h.status, h.content INTO st, body FROM extensions.http_get('https://open.er-api.com/v6/latest/USD') h;
    IF st <> 200 THEN RAISE EXCEPTION 'HTTP %', st; END IF;
    j := body::jsonb;
    IF coalesce(j->>'result', '') <> 'success' THEN RAISE EXCEPTION '%', coalesce(j->>'error-type', 'error'); END IF;
    egp := (j->'rates'->>'EGP')::numeric;
    IF egp IS NULL OR egp <= 0 THEN RAISE EXCEPTION 'no EGP rate'; END IF;
    FOR c IN SELECT code FROM public.currencies WHERE is_active AND code <> 'EGP' LOOP
      CONTINUE WHEN nullif(j->'rates'->>c.code, '') IS NULL OR (j->'rates'->>c.code)::numeric <= 0;
      INSERT INTO public.fx_rates(currency, rate_date, rate, source, updated_at)
      VALUES (c.code, d, round(egp / (j->'rates'->>c.code)::numeric, 4), 'auto', now())
      ON CONFLICT (currency, rate_date) DO UPDATE SET rate = EXCLUDED.rate, updated_at = now(), updated_by = NULL
        WHERE public.fx_rates.source = 'auto';
      n := n + 1;
    END LOOP;
    UPDATE public.fx_settings SET last_fetch_at = now(), last_fetch_ok = true, last_message = '',
      provider_time = coalesce(j->>'time_last_update_utc', '');
  EXCEPTION WHEN OTHERS THEN
    msg := SQLERRM;
    UPDATE public.fx_settings SET last_fetch_at = now(), last_fetch_ok = false, last_message = left(msg, 300);
    RETURN jsonb_build_object('ok', false, 'message', msg);
  END;
  RETURN jsonb_build_object('ok', true, 'currencies', n);
END $$;

CREATE FUNCTION ops_private.fx_overview(_days int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d date := ops_private.ledger_today(); s public.fx_settings;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.fx_settings;
  -- nothing fetched today and the last try is old → try once more now
  IF EXISTS (SELECT 1 FROM public.currencies c WHERE c.is_active AND c.code <> 'EGP'
             AND NOT EXISTS (SELECT 1 FROM public.fx_rates r WHERE r.currency = c.code AND r.rate_date = d))
     AND (s.last_fetch_at IS NULL OR s.last_fetch_at < now() - interval '1 hour') THEN
    PERFORM ops_private.fx_fetch();
    SELECT * INTO s FROM public.fx_settings;
  END IF;
  RETURN jsonb_build_object(
    'today', d,
    'can_manage', public.access_can('fx.manage'),
    'fetch', jsonb_build_object('at', s.last_fetch_at, 'ok', s.last_fetch_ok, 'message', s.last_message, 'provider_time', s.provider_time),
    'currencies', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'code', c.code, 'name', c.name_ar, 'symbol', c.symbol,
               'rate', lr.rate, 'rate_date', lr.rate_date, 'source', lr.source, 'updated_at', lr.updated_at,
               'updated_by_name', pr.full_name,
               'previous', (SELECT r2.rate FROM public.fx_rates r2 WHERE r2.currency = c.code AND r2.rate_date < coalesce(lr.rate_date, d)
                            ORDER BY r2.rate_date DESC LIMIT 1))
             ORDER BY c.sort_order, c.code)
      FROM public.currencies c
      LEFT JOIN LATERAL (SELECT r.* FROM public.fx_rates r WHERE r.currency = c.code AND r.rate_date <= d
                         ORDER BY r.rate_date DESC LIMIT 1) lr ON true
      LEFT JOIN public.profiles pr ON pr.id = lr.updated_by
      WHERE c.is_active AND c.code <> 'EGP'), '[]'::jsonb),
    'history', coalesce((
      SELECT jsonb_agg(jsonb_build_object('currency', r.currency, 'date', r.rate_date, 'rate', r.rate, 'source', r.source)
             ORDER BY r.rate_date DESC, r.currency)
      FROM public.fx_rates r WHERE r.rate_date > d - greatest(coalesce(_days, 60), 1)), '[]'::jsonb),
    'last_reval', (SELECT max(e.entry_date) FROM public.ledger_entries e
                   WHERE EXISTS (SELECT 1 FROM public.ledger_lines l WHERE l.entry_id = e.id AND l.fx_currency IS NOT NULL)
                     AND e.reversed_by IS NULL)
  );
END $$;

CREATE FUNCTION ops_private.fx_rate_set(_currency text, _date date, _rate numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d date := coalesce(_date, ops_private.ledger_today());
BEGIN
  IF NOT public.access_can('fx.manage') THEN RAISE EXCEPTION 'سعر الصرف بتسجله الحسابات' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = _currency AND is_active AND code <> 'EGP') THEN
    RAISE EXCEPTION 'اختار العملة' USING ERRCODE = '22023';
  END IF;
  IF _rate IS NULL OR _rate <= 0 OR _rate > 100000 THEN RAISE EXCEPTION 'اكتب السعر بالجنيه' USING ERRCODE = '22023'; END IF;
  IF d > ops_private.ledger_today() THEN RAISE EXCEPTION 'مينفعش تسجّل سعر ليوم لسه ماجاش' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.fx_rates(currency, rate_date, rate, source, updated_at, updated_by)
  VALUES (_currency, d, round(_rate, 6), 'manual', now(), auth.uid())
  ON CONFLICT (currency, rate_date) DO UPDATE SET rate = EXCLUDED.rate, source = 'manual', updated_at = now(), updated_by = auth.uid();
  RETURN jsonb_build_object('currency', _currency, 'date', d, 'rate', round(_rate, 6));
END $$;

CREATE FUNCTION ops_private.fx_refresh() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('fx.manage') THEN RAISE EXCEPTION 'تحديث الأسعار للحسابات' USING ERRCODE = '42501'; END IF;
  RETURN ops_private.fx_fetch();
END $$;

CREATE FUNCTION ops_private.fx_quote(_from text, _to text, _on date) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  RETURN ops_private.fx_cross(_from, _to, coalesce(_on, ops_private.ledger_today()));
END $$;

-- ───────────────────────── money documents in two currencies ─────────────────────────
-- units of the cash account's currency for one unit of the document's currency (null = same currency)
ALTER TABLE public.fin_documents ADD COLUMN fx_rate numeric(18,8) CHECK (fx_rate > 0);

CREATE FUNCTION fin_private.insert_doc_fx(_key uuid, _kind text, _status text, _party uuid, _supplier uuid, _account uuid,
  _to_account uuid, _method uuid, _currency text, _amount numeric, _date date, _transfer_ref text, _counterparty text,
  _notes text, _reason text, _planned jsonb, _reversal_of uuid, _fx numeric)
RETURNS public.fin_documents LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents;
BEGIN
  INSERT INTO public.fin_documents(ref, kind, status, party_id, supplier_party_id, cash_account_id, to_cash_account_id, payment_method_id,
    currency, amount, doc_date, transfer_ref, counterparty_name, notes, reason, planned_allocations, reversal_of, idempotency_key,
    posted_at, posted_by, fx_rate)
  VALUES (fin_private.next_ref(CASE _kind WHEN 'receipt' THEN 'RC' WHEN 'customer_refund' THEN 'CR' WHEN 'supplier_payment' THEN 'PY'
            WHEN 'supplier_refund' THEN 'SR' WHEN 'direct_payment' THEN 'DP' WHEN 'account_transfer' THEN 'TR'
            WHEN 'opening_balance' THEN 'OB' WHEN 'expense' THEN 'EX' ELSE 'RV' END),
          _kind, _status, _party, _supplier, _account, _to_account, _method, _currency, fin_private.check_amount(_amount),
          fin_private.check_date(_date), btrim(coalesce(_transfer_ref,'')), btrim(coalesce(_counterparty,'')), btrim(coalesce(_notes,'')),
          btrim(coalesce(_reason,'')), coalesce(_planned,'[]'::jsonb), _reversal_of, _key,
          CASE WHEN _status = 'posted' THEN now() END, CASE WHEN _status = 'posted' THEN auth.uid() END, _fx)
  RETURNING * INTO d;
  RETURN d;
END $$;

-- a booking paid in another currency: the receipt is in the booking's currency at the day's rate
DO $do$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.hb_record_payment(uuid, uuid, numeric, uuid, uuid, text, text, date, text)'::regprocedure);
  fixed := replace(def, '        cur text;', '        cur text; fx numeric; amt numeric; rem numeric;');
  fixed := replace(fixed, 'a := fin_private.active_account(_account, cur);', 'a := fin_private.active_account(_account, NULL);');
  fixed := replace(fixed,
$a$  d := fin_private.insert_doc(_key, 'receipt', 'posted', r.customer_party_id, NULL, a.id, NULL, m.id, a.currency, _amount,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _receiver,
                              btrim(coalesce(_notes, '') || ' — حجز ' || r.ref), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);$a$,
$b$  IF a.currency = cur THEN
    amt := _amount; fx := NULL;
  ELSE
    fx := ops_private.fx_cross(cur, a.currency, coalesce(_doc_date, ops_private.hb_today()));
    IF fx IS NULL THEN
      RAISE EXCEPTION 'مفيش سعر صرف بين % و % — سجّله من «أسعار الصرف»', cur, a.currency USING ERRCODE = '23514';
    END IF;
    amt := round(fin_private.check_amount(_amount) / fx, 2);
    rem := fin_private.cust_due(r.id, cur) - fin_private.cust_paid(r.id, cur);
    IF amt > rem AND amt - rem <= 0.05 THEN amt := rem; END IF;
  END IF;
  d := fin_private.insert_doc_fx(_key, 'receipt', 'posted', r.customer_party_id, NULL, a.id, NULL, m.id, cur, amt,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _receiver,
                              btrim(coalesce(_notes, '') || ' — حجز ' || r.ref
                                    || CASE WHEN fx IS NULL THEN '' ELSE ' (' || _amount || ' ' || a.currency || ' بسعر ' || round(fx, 4) || ')' END),
                              '', '[]', NULL, fx);
  PERFORM fin_private.move(d.id, a, 1::smallint, _amount, d.doc_date);$b$);
  IF fixed = def OR position('insert_doc_fx' in fixed) = 0 OR position('active_account(_account, NULL)' in fixed) = 0
     OR position('fx numeric; amt numeric' in fixed) = 0 THEN
    RAISE EXCEPTION 'hb_record_payment patch failed';
  END IF;
  EXECUTE fixed;

  -- «حجز جديد»: a payment in another currency is spread over the bookings at the day's rate
  def := pg_get_functiondef('ops_private.ub_pay(uuid[], jsonb, jsonb)'::regprocedure);
  fixed := replace(def, 'n int := 0; cur text;', 'n int := 0; cur text; fx numeric;');
  fixed := replace(fixed, '        CONTINUE WHEN mon.currency <> a.currency;',
$c$        fx := CASE WHEN mon.currency = a.currency THEN 1 ELSE ops_private.fx_cross(mon.currency, a.currency, ops_private.hb_today()) END;
        CONTINUE WHEN fx IS NULL;$c$);
  fixed := replace(fixed,
$c$        amt := least(left_amt, cap);
        CONTINUE WHEN amt <= 0;$c$,
$c$        amt := least(round(left_amt / fx, 2), cap);
        CONTINUE WHEN amt <= 0;
        amt := CASE WHEN amt = round(left_amt / fx, 2) THEN left_amt ELSE round(amt * fx, 2) END;$c$);
  IF position('fx numeric;' in fixed) = 0 OR position('CONTINUE WHEN fx IS NULL' in fixed) = 0
     OR position('round(amt * fx, 2)' in fixed) = 0 THEN
    RAISE EXCEPTION 'ub_pay patch failed';
  END IF;
  EXECUTE fixed;

  -- a reversal keeps the rate of what it reverses
  def := pg_get_functiondef('fin_private.reverse(uuid, uuid, text)'::regprocedure);
  fixed := replace(def, 'rv := fin_private.insert_doc(_key, ''reversal''', 'rv := fin_private.insert_doc_fx(_key, ''reversal''');
  fixed := replace(fixed, '''عكس '' || d.ref, _reason, ''[]'', d.id);', '''عكس '' || d.ref, _reason, ''[]'', d.id, d.fx_rate);');
  IF position('insert_doc_fx' in fixed) = 0 OR position('d.id, d.fx_rate)' in fixed) = 0 THEN
    RAISE EXCEPTION 'reverse patch failed';
  END IF;
  EXECUTE fixed;

  -- the money checks compare a two-currency document by its movements, not by its amount
  def := pg_get_functiondef('fin_private.reconcile'::regproc);
  fixed := replace(def, $r$WHERE d.status IN ('posted','reversed') AND d.kind <> 'reversal'$r$,
                        $r$WHERE d.status IN ('posted','reversed') AND d.kind <> 'reversal' AND d.fx_rate IS NULL$r$);
  fixed := replace(fixed, 'FROM public.fin_cash_movements mv GROUP BY 1, 2',
                   'FROM public.fin_cash_movements mv JOIN public.fin_documents fx0 ON fx0.id = mv.document_id AND fx0.fx_rate IS NULL GROUP BY 1, 2');
  fixed := replace(fixed, 'WHERE m.currency <> ca.currency OR m.currency <> fd.currency',
                   'WHERE m.currency <> ca.currency OR (m.currency <> fd.currency AND fd.fx_rate IS NULL)');
  IF (length(fixed) - length(replace(fixed, 'fx_rate IS NULL', ''))) / length('fx_rate IS NULL') <> 3 THEN
    RAISE EXCEPTION 'reconcile patch failed';
  END IF;
  EXECUTE fixed;
END $do$;

-- buy / sell currency between two cash accounts
CREATE FUNCTION ops_private.fx_exchange(_key uuid, _from uuid, _to uuid, _amount numeric, _to_amount numeric,
                                        _date date, _ref text, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; a public.cash_accounts; b public.cash_accounts;
BEGIN
  PERFORM fin_private.require('cash_accounts.manage', 'تحويل العملة بين الخزن يحتاج صلاحية إدارة الخزائن');
  d := fin_private.existing(_key, 'account_transfer');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  IF _from IS NULL OR _to IS NULL OR _from = _to THEN RAISE EXCEPTION 'اختر حسابين مختلفين' USING ERRCODE = '23514'; END IF;
  IF _from < _to THEN a := fin_private.active_account(_from, NULL); b := fin_private.active_account(_to, NULL);
  ELSE b := fin_private.active_account(_to, NULL); a := fin_private.active_account(_from, NULL); END IF;
  IF a.currency = b.currency THEN RAISE EXCEPTION 'الحسابين بنفس العملة — استخدم التحويل العادي' USING ERRCODE = '23514'; END IF;
  IF a.code LIKE 'NET-%' OR b.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر حساب الشركة أو الخزينة' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.check_amount(_to_amount);
  d := fin_private.insert_doc_fx(_key, 'account_transfer', 'posted', NULL, NULL, a.id, b.id, NULL, a.currency, _amount, _date,
                                 _ref, '', btrim(coalesce(_notes, '') || ' — تحويل ' || _amount || ' ' || a.currency || ' إلى '
                                                 || _to_amount || ' ' || b.currency),
                                 '', '[]', NULL, round(_to_amount / fin_private.check_amount(_amount), 8));
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  PERFORM fin_private.move(d.id, b, 1::smallint, round(_to_amount, 2), d.doc_date);
  RETURN fin_private.result(d, false);
END $$;

-- ───────────────────────── the books in pounds ─────────────────────────
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, notes)
SELECT '3500', 'تحويل العملات (وسيط)', 'equity', id, false, 'fx_position',
       'بيعدّي عليه أي مبلغ اتحول من عملة لعملة؛ رصيده بالجنيه بيفضل صفر' FROM public.ledger_accounts WHERE code = '3';
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, notes)
SELECT '4950', 'فروق العملة', 'revenue', id, false, 'fx_diff',
       'ربح (دائن) أو خسارة (مدين) من تغيّر سعر الصرف' FROM public.ledger_accounts WHERE code = '4';

ALTER TABLE public.ledger_lines
  ADD COLUMN base_debit numeric(16,2),
  ADD COLUMN base_credit numeric(16,2),
  ADD COLUMN fx_rate numeric(14,6),
  ADD COLUMN fx_currency text;
COMMENT ON COLUMN public.ledger_lines.fx_currency IS 'set on revaluation lines (in EGP): the foreign currency whose balance they re-value';

ALTER TABLE public.ledger_lines DISABLE TRIGGER ledger_lines_immutable;
UPDATE public.ledger_lines l SET fx_rate = r.rt, base_debit = round(l.debit * r.rt, 2), base_credit = round(l.credit * r.rt, 2)
FROM (SELECT l2.id, ops_private.fx_rate(l2.currency, e.entry_date) AS rt
      FROM public.ledger_lines l2 JOIN public.ledger_entries e ON e.id = l2.entry_id) r
WHERE r.id = l.id;
ALTER TABLE public.ledger_lines ENABLE TRIGGER ledger_lines_immutable;

-- safety net for any line written without a value in pounds
CREATE FUNCTION ops_private.ledger_line_base() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rt numeric;
BEGIN
  IF NEW.base_debit IS NULL AND NEW.base_credit IS NULL THEN
    rt := ops_private.fx_rate(NEW.currency, (SELECT entry_date FROM public.ledger_entries WHERE id = NEW.entry_id));
    IF rt IS NULL THEN
      RAISE EXCEPTION 'مفيش سعر صرف لـ % — سجّله من «أسعار الصرف»', NEW.currency USING ERRCODE = '22023';
    END IF;
    NEW.fx_rate := rt;
    NEW.base_debit := round(NEW.debit * rt, 2);
    NEW.base_credit := round(NEW.credit * rt, 2);
  END IF;
  NEW.base_debit := coalesce(NEW.base_debit, 0);
  NEW.base_credit := coalesce(NEW.base_credit, 0);
  RETURN NEW;
END $$;
CREATE TRIGGER ledger_lines_base BEFORE INSERT ON public.ledger_lines FOR EACH ROW EXECUTE FUNCTION ops_private.ledger_line_base();

-- every entry balances per currency and in pounds
CREATE OR REPLACE FUNCTION ops_private.ledger_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bad text; bb numeric;
BEGIN
  SELECT string_agg(currency || ' ' || (sum_d - sum_c)::text, ', ') INTO bad FROM (
    SELECT currency, sum(debit) sum_d, sum(credit) sum_c FROM public.ledger_lines
    WHERE entry_id = NEW.entry_id GROUP BY currency) x
  WHERE sum_d <> sum_c;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'القيد مش متوازن: المدين لازم يساوي الدائن (%)', bad USING ERRCODE = '23514';
  END IF;
  SELECT sum(base_debit - base_credit) INTO bb FROM public.ledger_lines WHERE entry_id = NEW.entry_id;
  IF coalesce(bb, 0) <> 0 THEN
    RAISE EXCEPTION 'القيد مش متوازن بالجنيه (%)', bb USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;

-- lines: [{account, amount (+debit/−credit), currency, party?, reservation?, line?, memo?, cost_center?,
--          base? (signed pounds, else amount × the day's rate), rate?, fx_currency?}]
CREATE OR REPLACE FUNCTION ops_private.ledger_insert(_date date, _source text, _doc uuid, _line uuid, _res uuid,
                                                     _memo text, _lines jsonb, _key uuid DEFAULT NULL, _reversal_of uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE eid uuid; d date; x jsonb := '[]'; l jsonb; amt numeric; b numeric; rt numeric; tot numeric := 0;
        big int := -1; bigv numeric := -1; i int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) j WHERE abs((j->>'amount')::numeric) >= 0.005) THEN
    RETURN NULL;
  END IF;
  d := greatest(_date, ops_private.ledger_open_from());
  FOR l IN SELECT value FROM jsonb_array_elements(_lines) LOOP
    amt := round((l->>'amount')::numeric, 2);
    CONTINUE WHEN amt = 0;
    IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = l->>'currency') THEN
      RAISE EXCEPTION 'عملة غير معروفة (%)', l->>'currency' USING ERRCODE = '22023';
    END IF;
    IF nullif(l->>'base', '') IS NOT NULL THEN
      b := round((l->>'base')::numeric, 2);
      rt := coalesce(nullif(l->>'rate', '')::numeric, CASE WHEN l->>'currency' = 'EGP' THEN 1 END);
    ELSE
      rt := ops_private.fx_rate(l->>'currency', d);
      IF rt IS NULL THEN
        RAISE EXCEPTION 'مفيش سعر صرف لـ % — سجّله من «أسعار الصرف»', l->>'currency' USING ERRCODE = '22023';
      END IF;
      b := round(amt * rt, 2);
      IF abs(b) > bigv THEN bigv := abs(b); big := i; END IF;
    END IF;
    x := x || jsonb_build_array(l || jsonb_build_object('amount', amt, 'base', b, 'rate', rt));
    tot := tot + b;
    i := i + 1;
  END LOOP;
  -- rounding of the pound values lands on the biggest automatic line
  IF tot <> 0 AND big >= 0 AND abs(tot) <= 0.01 * i THEN
    x := jsonb_set(x, ARRAY[big::text, 'base'], to_jsonb((x->big->>'base')::numeric - tot));
  END IF;
  INSERT INTO public.ledger_entries(ref, entry_date, source, document_id, line_id, reservation_id, memo,
                                    idempotency_key, reversal_of, created_by)
  VALUES ('JE' || to_char(d, 'YY') || '-' || lpad(nextval('public.ledger_entry_seq')::text, 5, '0'),
          d, _source, _doc, _line, _res, left(coalesce(_memo, ''), 500), _key, _reversal_of, auth.uid())
  RETURNING id INTO eid;
  INSERT INTO public.ledger_lines(entry_id, account_id, party_id, reservation_id, line_id, currency, debit, credit, memo,
                                  cost_center_id, base_debit, base_credit, fx_rate, fx_currency)
  SELECT eid, (j->>'account')::uuid, nullif(j->>'party', '')::uuid, nullif(j->>'reservation', '')::uuid,
         nullif(j->>'line', '')::uuid, j->>'currency',
         greatest((j->>'amount')::numeric, 0), greatest(-(j->>'amount')::numeric, 0),
         left(coalesce(j->>'memo', ''), 300), nullif(j->>'cost_center', '')::uuid,
         greatest((j->>'base')::numeric, 0), greatest(-(j->>'base')::numeric, 0),
         nullif(j->>'rate', '')::numeric, nullif(j->>'fx_currency', '')
  FROM jsonb_array_elements(x) j;
  RETURN eid;
END $$;

-- money documents → entries; a document whose cash moved in another currency passes through «تحويل العملات»
CREATE OR REPLACE FUNCTION ops_private.ledger_post_document(_doc uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; o public.fin_documents; k text; sgn int; net numeric := 0;
        lines jsonb := '[]'; other jsonb := '[]'; m record; acc uuid; cat text; memo text; eid uuid;
        crossed boolean; dd date; b numeric; s numeric := 0; pm numeric := 0; conv numeric := 0; x jsonb; p numeric;
BEGIN
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF NOT FOUND OR d.status NOT IN ('posted', 'reversed') THEN RETURN NULL; END IF;
  SELECT id INTO eid FROM public.ledger_entries WHERE source = 'document' AND document_id = _doc;
  IF eid IS NOT NULL THEN RETURN eid; END IF;

  IF d.kind = 'reversal' THEN
    SELECT * INTO o FROM public.fin_documents WHERE id = d.reversal_of; sgn := -1;
  ELSE
    o := d; sgn := 1;
  END IF;
  k := o.kind;
  dd := greatest(d.doc_date, ops_private.ledger_open_from());
  crossed := EXISTS (SELECT 1 FROM public.fin_cash_movements WHERE document_id = d.id AND currency <> d.currency);

  -- the cash side is exactly what moved in the cash accounts
  FOR m IN SELECT cash_account_id, direction * amount AS amt, currency FROM public.fin_cash_movements
           WHERE document_id = d.id ORDER BY cash_account_id LOOP
    acc := ops_private.ledger_cash_account(m.cash_account_id);
    IF NOT crossed THEN
      lines := lines || ops_private.ledger_line(acc, m.amt, m.currency);
      net := net + m.amt;
    ELSE
      b := round(m.amt * ops_private.fx_rate(m.currency, dd), 2);
      lines := lines || (ops_private.ledger_line(acc, m.amt, m.currency) || jsonb_build_object('base', b));
      s := s + b;
      IF m.currency = d.currency THEN
        net := net + m.amt;
      ELSE
        lines := lines || (ops_private.ledger_line(ops_private.ledger_key('fx_position'), -m.amt, m.currency)
                           || jsonb_build_object('base', -b));
        s := s - b; pm := pm - b;
        conv := conv + sign(m.amt) * d.amount;
        net := net + sign(m.amt) * d.amount;
      END IF;
    END IF;
  END LOOP;

  IF k IN ('receipt', 'customer_refund') THEN
    other := other || ops_private.ledger_line(ops_private.ledger_key('customers'), -net, d.currency, o.party_id);
  ELSIF k IN ('supplier_payment', 'supplier_refund') THEN
    other := other || ops_private.ledger_line(ops_private.ledger_key('suppliers'), -net, d.currency, o.party_id);
  ELSIF k = 'opening_balance' THEN
    other := other || ops_private.ledger_line(ops_private.ledger_key('opening'), -net, d.currency);
  ELSIF k = 'expense' THEN
    IF o.expense_account_id IS NOT NULL THEN
      acc := o.expense_account_id;
    ELSE
      SELECT category INTO cat FROM public.transfer_requests WHERE document_id = o.id LIMIT 1;
      acc := ops_private.ledger_key(CASE cat WHEN 'mission' THEN 'exp_mission' WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END);
    END IF;
    other := other || (ops_private.ledger_line(acc, -net, d.currency)
                       || jsonb_strip_nulls(jsonb_build_object('cost_center', o.cost_center_id)));
  ELSIF k = 'direct_payment' THEN
    -- the customer paid the supplier directly: what we owe the supplier and what the customer owes us both drop
    other := other || ops_private.ledger_line(ops_private.ledger_key('suppliers'), sgn * o.amount, d.currency, o.supplier_party_id)
                   || ops_private.ledger_line(ops_private.ledger_key('customers'), -sgn * o.amount, d.currency, o.party_id);
  END IF;

  IF crossed THEN
    FOR x IN SELECT value FROM jsonb_array_elements(other) LOOP
      b := round((x->>'amount')::numeric * ops_private.fx_rate(d.currency, dd), 2);
      lines := lines || (x || jsonb_build_object('base', b));
      s := s + b;
    END LOOP;
    -- the other leg of the conversion carries whatever balances the entry in pounds
    lines := lines || (ops_private.ledger_line(ops_private.ledger_key('fx_position'), conv, d.currency) || jsonb_build_object('base', -s));
    pm := pm - s;
    -- what is left on «تحويل العملات» is the exchange gain / loss of this conversion
    p := round(pm, 2);
    IF abs(p) >= 0.01 THEN
      lines := lines || (ops_private.ledger_line(ops_private.ledger_key('fx_position'), -p, 'EGP') || jsonb_build_object('base', -p))
                     || (ops_private.ledger_line(ops_private.ledger_key('fx_diff'), p, 'EGP') || jsonb_build_object('base', p));
    END IF;
  ELSE
    lines := lines || other;
  END IF;

  memo := CASE k
    WHEN 'receipt' THEN 'تحصيل من عميل'
    WHEN 'customer_refund' THEN 'رد لعميل'
    WHEN 'supplier_payment' THEN 'دفع لمورد'
    WHEN 'supplier_refund' THEN 'مرتجع من مورد'
    WHEN 'direct_payment' THEN 'دفع مباشر من العميل للمورد'
    WHEN 'account_transfer' THEN CASE WHEN crossed THEN 'تحويل عملة' ELSE 'تحويل بين الحسابات' END
    WHEN 'opening_balance' THEN 'رصيد افتتاحي'
    WHEN 'expense' THEN 'مصروف'
    ELSE k END;
  IF d.kind = 'reversal' THEN memo := 'إلغاء: ' || memo || ' ' || o.ref; END IF;
  memo := memo || ' — ' || d.ref
          || CASE WHEN coalesce(d.counterparty_name, '') <> '' THEN ' · ' || d.counterparty_name ELSE '' END
          || CASE WHEN coalesce(d.notes, '') <> '' THEN ' · ' || d.notes ELSE '' END;

  RETURN ops_private.ledger_insert(d.doc_date, 'document', d.id, NULL, NULL, memo, lines);
END $$;

DO $do$
DECLARE def text; fixed text;
BEGIN
  -- the sync waits for a rate before posting anything in a currency that has none yet
  def := pg_get_functiondef('ops_private.ledger_sync()'::regprocedure);
  fixed := replace(def,
    $a$AND NOT EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.source = 'document' AND e.document_id = d.id)$a$,
    $a$AND NOT EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.source = 'document' AND e.document_id = d.id)
             AND ops_private.fx_known(d.currency)
             AND NOT EXISTS (SELECT 1 FROM public.fin_cash_movements mv WHERE mv.document_id = d.id AND NOT ops_private.fx_known(mv.currency))$a$);
  fixed := replace(fixed, 'WHERE abs(diff.amount) >= 0.005', 'WHERE abs(diff.amount) >= 0.005 AND ops_private.fx_known(diff.currency)');
  IF (length(fixed) - length(replace(fixed, 'fx_known', ''))) / length('fx_known') <> 3 THEN
    RAISE EXCEPTION 'ledger_sync patch failed';
  END IF;
  EXECUTE fixed;

  -- a reversed manual entry mirrors the pound values and cost centres too
  def := pg_get_functiondef('ops_private.ledger_reverse(uuid, date, text)'::regprocedure);
  fixed := replace(def,
    'jsonb_agg(ops_private.ledger_line(l.account_id, l.credit - l.debit, l.currency, l.party_id, l.reservation_id, l.line_id, l.memo))',
    $a$jsonb_agg(ops_private.ledger_line(l.account_id, l.credit - l.debit, l.currency, l.party_id, l.reservation_id, l.line_id, l.memo)
                     || jsonb_strip_nulls(jsonb_build_object('base', l.base_credit - l.base_debit, 'rate', l.fx_rate,
                                                             'fx_currency', l.fx_currency, 'cost_center', l.cost_center_id)))$a$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_reverse patch failed'; END IF;
  EXECUTE fixed;

  -- the journal shows the pound value of each line; the entry total is in pounds
  def := pg_get_functiondef('ops_private.ledger_entries_list(date, date, text, text, uuid, int)'::regprocedure);
  fixed := replace(def, $a$'debit', l.debit, 'credit', l.credit, 'memo', l.memo)$a$,
    $a$'debit', l.debit, 'credit', l.credit, 'memo', l.memo, 'base_debit', l.base_debit,
                       'base_credit', l.base_credit, 'fx_rate', l.fx_rate, 'fx_currency', l.fx_currency)$a$);
  fixed := replace(fixed, '(SELECT sum(l.debit) FROM public.ledger_lines l WHERE l.entry_id = e.id) AS total',
                          '(SELECT sum(l.base_debit) FROM public.ledger_lines l WHERE l.entry_id = e.id) AS total');
  IF position('base_credit' in fixed) = 0 OR position('sum(l.base_debit)' in fixed) = 0 THEN
    RAISE EXCEPTION 'ledger_entries_list patch failed';
  END IF;
  EXECUTE fixed;
END $do$;

-- ───────────────────────── reports: one currency, or «ALL» = everything in pounds ─────────────────────────
-- In one currency a report shows that currency's own amounts (revaluation lines left out);
-- with _currency = 'ALL' every line counts at its value in pounds.
CREATE OR REPLACE FUNCTION ops_private.ledger_accounts_list(_to date, _currency text)
RETURNS TABLE(id uuid, code text, name text, type text, parent_id uuid, is_group boolean, system_key text,
              is_cash boolean, is_active boolean, notes text, balance numeric, lines integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.type, a.parent_id, a.is_group, a.system_key, a.cash_account_id IS NOT NULL,
         a.is_active, a.notes,
         coalesce(sum(CASE WHEN allc THEN l.base_debit - l.base_credit ELSE l.debit - l.credit END), 0)::numeric,
         count(l.id)::int
  FROM public.ledger_accounts a
  LEFT JOIN (public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id AND e.entry_date <= coalesce(_to, 'infinity'::date))
         ON l.account_id = a.id AND (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
  GROUP BY a.id
  ORDER BY a.code;
END $$;

CREATE OR REPLACE FUNCTION ops_private.ledger_account_lines(_account uuid, _from date, _to date, _currency text, _party uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ids uuid[]; opening numeric; allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  WITH RECURSIVE t AS (SELECT id FROM public.ledger_accounts WHERE id = _account
                       UNION ALL SELECT c.id FROM public.ledger_accounts c JOIN t ON c.parent_id = t.id)
  SELECT array_agg(id) INTO ids FROM t;
  SELECT coalesce(sum(CASE WHEN allc THEN l.base_debit - l.base_credit ELSE l.debit - l.credit END), 0) INTO opening
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  WHERE l.account_id = ANY(ids) AND (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
    AND (_party IS NULL OR l.party_id = _party) AND e.entry_date < coalesce(_from, '-infinity'::date);
  RETURN jsonb_build_object('opening', opening, 'lines', coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.entry_date, z.ref, z.id) FROM (
      SELECT l.id, e.id AS entry_id, e.ref, e.entry_date, e.source, e.memo AS entry_memo, l.memo,
             a.code, a.name AS account_name, l.party_id, pt.name AS party_name,
             l.reservation_id, r.ref AS reservation_ref, d.ref AS document_ref,
             CASE WHEN allc THEN l.base_debit ELSE l.debit END AS debit,
             CASE WHEN allc THEN l.base_credit ELSE l.credit END AS credit,
             l.currency, l.debit AS fx_debit, l.credit AS fx_credit, l.fx_rate, l.fx_currency
      FROM public.ledger_lines l
      JOIN public.ledger_entries e ON e.id = l.entry_id
      JOIN public.ledger_accounts a ON a.id = l.account_id
      LEFT JOIN public.parties pt ON pt.id = l.party_id
      LEFT JOIN public.reservations r ON r.id = l.reservation_id
      LEFT JOIN public.fin_documents d ON d.id = e.document_id
      WHERE l.account_id = ANY(ids) AND (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
        AND (_party IS NULL OR l.party_id = _party)
        AND e.entry_date BETWEEN coalesce(_from, '-infinity'::date) AND coalesce(_to, 'infinity'::date)
      ORDER BY e.entry_date, e.ref, l.id
      LIMIT 5000
    ) z), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION ops_private.ledger_trial_balance(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, opening numeric, debit numeric, credit numeric, closing numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT x.account_id,
         coalesce(sum(x.dr - x.cr) FILTER (WHERE x.d < coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(x.dr) FILTER (WHERE x.d >= coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(x.cr) FILTER (WHERE x.d >= coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(x.dr - x.cr), 0)::numeric
  FROM (SELECT l.account_id, e.entry_date AS d,
               CASE WHEN allc THEN l.base_debit ELSE l.debit END AS dr,
               CASE WHEN allc THEN l.base_credit ELSE l.credit END AS cr
        FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
        WHERE (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
          AND e.entry_date <= coalesce(_to, 'infinity'::date)) x
  GROUP BY x.account_id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.ledger_monthly(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, month date, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT l.account_id, date_trunc('month', e.entry_date)::date,
         sum(CASE WHEN allc THEN l.base_debit - l.base_credit ELSE l.debit - l.credit END)::numeric
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
    AND a.type IN ('revenue', 'cost', 'expense')
    AND e.entry_date BETWEEN _from AND _to
  GROUP BY 1, 2;
END $$;

CREATE OR REPLACE FUNCTION ops_private.ledger_party_split(_to date, _currency text)
RETURNS TABLE(account text, side text, parties integer, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  WITH b AS (
    SELECT a.system_key AS k, l.party_id,
           sum(CASE WHEN allc THEN l.base_debit - l.base_credit ELSE l.debit - l.credit END) AS bal
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
    JOIN public.ledger_accounts a ON a.id = l.account_id
    WHERE a.system_key IN ('customers', 'suppliers')
      AND (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
      AND e.entry_date <= coalesce(_to, 'infinity'::date)
    GROUP BY 1, 2
  )
  SELECT b.k, CASE WHEN b.bal > 0 THEN 'debit' ELSE 'credit' END, count(*)::int, sum(b.bal)::numeric
  FROM b WHERE abs(b.bal) >= 0.005 GROUP BY 1, 2;
END $$;

CREATE OR REPLACE FUNCTION ops_private.expense_report(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, cost_center_id uuid, month date, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
DECLARE allc boolean := coalesce(_currency, 'EGP') = 'ALL';
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT l.account_id, l.cost_center_id, date_trunc('month', e.entry_date)::date,
         sum(CASE WHEN allc THEN l.base_debit - l.base_credit ELSE l.debit - l.credit END)::numeric
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE a.type = 'expense' AND (allc OR (l.currency = coalesce(_currency, 'EGP') AND l.fx_currency IS NULL))
    AND e.entry_date BETWEEN _from AND _to
  GROUP BY 1, 2, 3;
END $$;

-- ───────────────────────── revaluation ─────────────────────────
-- foreign balances of cash/bank accounts, customers and suppliers whose value in pounds differs from
-- balance × the rate of _on
CREATE FUNCTION ops_private.fx_reval_rows(_on date)
RETURNS TABLE(account_id uuid, party_id uuid, currency text, balance numeric, base numeric, rate numeric, target numeric, diff numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH x AS (
    SELECT l.account_id, l.party_id, coalesce(l.fx_currency, l.currency)::text AS cur,
           sum(CASE WHEN l.fx_currency IS NULL THEN l.debit - l.credit ELSE 0 END) AS bal,
           sum(l.base_debit - l.base_credit) AS base
    FROM public.ledger_lines l
    JOIN public.ledger_entries e ON e.id = l.entry_id
    JOIN public.ledger_accounts a ON a.id = l.account_id
    WHERE e.entry_date <= _on AND coalesce(l.fx_currency, l.currency) <> 'EGP'
      AND (a.cash_account_id IS NOT NULL OR a.system_key IN ('customers', 'suppliers'))
    GROUP BY 1, 2, 3
  ), y AS (SELECT x.*, ops_private.fx_rate(x.cur, _on) AS rt FROM x)
  SELECT y.account_id, y.party_id, y.cur, y.bal, y.base, y.rt, round(y.bal * y.rt, 2), round(y.bal * y.rt, 2) - y.base
  FROM y
  WHERE y.rt IS NOT NULL AND abs(round(y.bal * y.rt, 2) - y.base) >= 0.01
$$;

CREATE FUNCTION ops_private.fx_revalue_preview(_on date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d date := coalesce(_on, ops_private.ledger_today());
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN jsonb_build_object('date', d, 'open_from', ops_private.ledger_open_from(), 'rows', coalesce((
    SELECT jsonb_agg(jsonb_build_object('account_id', r.account_id, 'code', a.code, 'account_name', a.name,
                                        'party_id', r.party_id, 'party_name', p.name, 'currency', r.currency,
                                        'balance', r.balance, 'base', r.base, 'rate', r.rate, 'target', r.target, 'diff', r.diff)
                     ORDER BY a.code, p.name, r.currency)
    FROM ops_private.fx_reval_rows(d) r
    JOIN public.ledger_accounts a ON a.id = r.account_id
    LEFT JOIN public.parties p ON p.id = r.party_id), '[]'::jsonb));
END $$;

CREATE FUNCTION ops_private.fx_revalue(_key uuid, _on date) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE eid uuid; r record; lines jsonb := '[]'; tot numeric := 0; n int := 0;
BEGIN
  PERFORM ops_private.ledger_require(true);
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مطلوب' USING ERRCODE = '22023'; END IF;
  SELECT id INTO eid FROM public.ledger_entries WHERE idempotency_key = _key;
  IF eid IS NOT NULL THEN RETURN eid; END IF;
  IF _on IS NULL OR _on > ops_private.ledger_today() THEN RAISE EXCEPTION 'اختار يوم النهارده أو قبله' USING ERRCODE = '22023'; END IF;
  IF _on < ops_private.ledger_open_from() THEN
    RAISE EXCEPTION 'الفترة دي مقفولة لحد %', ops_private.ledger_open_from() - 1 USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ops_private.fx_revalue'));
  PERFORM ops_private.ledger_sync();
  FOR r IN SELECT * FROM ops_private.fx_reval_rows(_on) LOOP
    lines := lines || (ops_private.ledger_line(r.account_id, r.diff, 'EGP', r.party_id, NULL, NULL,
                                               r.currency || ' ' || r.balance || ' × ' || r.rate)
                       || jsonb_build_object('fx_currency', r.currency));
    tot := tot + r.diff; n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'مفيش فروق عملة لليوم ده' USING ERRCODE = '22023'; END IF;
  IF tot <> 0 THEN
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('fx_diff'), -tot, 'EGP');
  END IF;
  RETURN ops_private.ledger_insert(_on, 'manual', NULL, NULL, NULL,
                                   'إعادة تقييم أرصدة العملات بسعر ' || to_char(_on, 'YYYY-MM-DD'), lines, _key);
END $$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.fx_overview(_days int DEFAULT 60) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_overview(_days) $$;
CREATE FUNCTION public.fx_rate_set(_currency text, _date date, _rate numeric) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_rate_set(_currency, _date, _rate) $$;
CREATE FUNCTION public.fx_refresh() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_refresh() $$;
CREATE FUNCTION public.fx_quote(_from text, _to text, _on date DEFAULT NULL) RETURNS numeric
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_quote(_from, _to, _on) $$;
CREATE FUNCTION public.fx_exchange(_key uuid, _from uuid, _to uuid, _amount numeric, _to_amount numeric,
                                   _date date DEFAULT NULL, _ref text DEFAULT '', _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.fx_exchange(_key, _from, _to, _amount, _to_amount, coalesce(_date, ops_private.ledger_today()), _ref, _notes) $$;
CREATE FUNCTION public.fx_revalue_preview(_on date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_revalue_preview(_on) $$;
CREATE FUNCTION public.fx_revalue(_key uuid, _on date) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_revalue(_key, _on) $$;

REVOKE ALL ON FUNCTION ops_private.fx_rate(text, date), ops_private.fx_cross(text, text, date), ops_private.fx_known(text),
  ops_private.fx_fetch(), ops_private.fx_reval_rows(date), ops_private.ledger_line_base(),
  fin_private.insert_doc_fx(uuid, text, text, uuid, uuid, uuid, uuid, uuid, text, numeric, date, text, text, text, text, jsonb, uuid, numeric)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  ops_private.fx_overview(int), ops_private.fx_rate_set(text, date, numeric), ops_private.fx_refresh(),
  ops_private.fx_quote(text, text, date), ops_private.fx_exchange(uuid, uuid, uuid, numeric, numeric, date, text, text),
  ops_private.fx_revalue_preview(date), ops_private.fx_revalue(uuid, date),
  public.fx_overview(int), public.fx_rate_set(text, date, numeric), public.fx_refresh(), public.fx_quote(text, text, date),
  public.fx_exchange(uuid, uuid, uuid, numeric, numeric, date, text, text), public.fx_revalue_preview(date), public.fx_revalue(uuid, date)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.fx_overview(int), ops_private.fx_rate_set(text, date, numeric), ops_private.fx_refresh(),
  ops_private.fx_quote(text, text, date), ops_private.fx_exchange(uuid, uuid, uuid, numeric, numeric, date, text, text),
  ops_private.fx_revalue_preview(date), ops_private.fx_revalue(uuid, date),
  public.fx_overview(int), public.fx_rate_set(text, date, numeric), public.fx_refresh(), public.fx_quote(text, text, date),
  public.fx_exchange(uuid, uuid, uuid, numeric, numeric, date, text, text), public.fx_revalue_preview(date), public.fx_revalue(uuid, date)
TO authenticated;

-- the http extension is for the rate fetch only
DO $do$
DECLARE f record;
BEGIN
  FOR f IN SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_depend dp ON dp.objid = p.oid AND dp.deptype = 'e'
           JOIN pg_extension x ON x.oid = dp.refobjid AND x.extname = 'http' LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f.sig);
  END LOOP;
END $do$;

-- every day after the provider's update (≈ 02:00 Cairo) and once more in the morning
SELECT cron.schedule('vx-fx-rates-night', '35 0 * * *', 'SELECT ops_private.fx_fetch()');
SELECT cron.schedule('vx-fx-rates-morning', '30 5 * * *', 'SELECT ops_private.fx_fetch()');

SELECT ops_private.fx_fetch();
