-- Fixed assets and depreciation («الأصول الثابتة والإهلاك»).
--
-- Business rules (decided by the general manager):
-- • Straight-line depreciation, monthly, full month: an asset depreciates from the month it enters service
--   through the month it is disposed of. Default lives: computers & equipment 3 years, furniture 5,
--   vehicles 5 (per category, editable per asset). Salvage value optional (default 0).
-- • The month's depreciation is posted automatically once the month is over (dated its last day):
--   Dr 6800 «إهلاك» / Cr 1590 «مجمع الإهلاك». No button; the books catch up on every ledger read.
-- • Assets owned before the system are registered with their purchase date and cost; the depreciation up
--   to the end of last month is computed (or typed) and posted once against 3200 «أرصدة افتتاحية».
-- • A purchase is an expense document on a 15xx account (from «المصروفات» or from the assets page) linked
--   to one asset. If that payment is cancelled, the asset is cancelled and its depreciation reversed.
-- • Scrapping («استبعاد») posts Dr 1590 accumulated / Dr 6850 loss (book value) / Cr asset cost.
--   Selling an asset for money needs an «other income» receipt that doesn't exist yet — later.
-- • Changing an asset's life or salvage value re-spreads what is left from the next posted month.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','assets.manage'), ('general_manager','assets.manage'), ('system_administrator','assets.manage')
ON CONFLICT DO NOTHING;

UPDATE public.ledger_accounts SET system_key = 'accum_depr' WHERE code = '1590' AND system_key IS NULL;
UPDATE public.ledger_accounts SET system_key = 'depreciation' WHERE code = '6800' AND system_key IS NULL;
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, notes)
SELECT '6850', 'خسائر استبعاد أصول', 'expense', id, false, 'asset_loss', 'القيمة الدفترية للأصول اللي اتكهنت أو اتشالت'
FROM public.ledger_accounts WHERE code = '6' AND NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = '6850');

-- ───────────────────────── tables ─────────────────────────
-- default life per asset category (= a leaf account under 15)
CREATE TABLE public.fixed_asset_classes (
  account_id uuid PRIMARY KEY REFERENCES public.ledger_accounts(id),
  life_months int NOT NULL CHECK (life_months BETWEEN 1 AND 600),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.fixed_asset_classes(account_id, life_months)
SELECT id, CASE code WHEN '1510' THEN 36 ELSE 60 END FROM public.ledger_accounts WHERE code IN ('1510', '1520', '1530')
ON CONFLICT DO NOTHING;

CREATE SEQUENCE public.fixed_asset_seq START 1;

CREATE TABLE public.fixed_assets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE DEFAULT ('FA-' || lpad(nextval('public.fixed_asset_seq')::text, 4, '0')),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 200),
  account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  cost numeric(14,2) NOT NULL CHECK (cost > 0),
  salvage numeric(14,2) NOT NULL DEFAULT 0 CHECK (salvage >= 0),
  life_months int NOT NULL CHECK (life_months BETWEEN 1 AND 600),
  in_service date NOT NULL,
  source text NOT NULL CHECK (source IN ('purchase', 'opening')),
  document_id uuid UNIQUE REFERENCES public.fin_documents(id),
  opening_accum numeric(14,2) NOT NULL DEFAULT 0 CHECK (opening_accum >= 0),
  opening_as_of date,
  opening_entry_id uuid REFERENCES public.ledger_entries(id),
  serial text NOT NULL DEFAULT '' CHECK (length(serial) <= 120),
  location text NOT NULL DEFAULT '' CHECK (length(location) <= 120),
  custodian_id uuid REFERENCES public.profiles(id),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'disposed', 'cancelled')),
  disposed_on date,
  disposal_reason text NOT NULL DEFAULT '' CHECK (length(disposal_reason) <= 500),
  disposal_entry_id uuid REFERENCES public.ledger_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (salvage < cost),
  CHECK (opening_accum <= cost - salvage),
  CHECK ((source = 'purchase') = (document_id IS NOT NULL)),
  CHECK ((source = 'opening') = (opening_as_of IS NOT NULL)),
  CHECK ((status = 'disposed') = (disposed_on IS NOT NULL))
);

-- one row per asset and month once that month is posted (or a reversal of it for a cancelled purchase)
CREATE TABLE public.fixed_asset_depreciation (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  asset_id uuid NOT NULL REFERENCES public.fixed_assets(id),
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  amount numeric(14,2) NOT NULL,
  entry_id uuid REFERENCES public.ledger_entries(id),
  kind text NOT NULL DEFAULT 'month' CHECK (kind IN ('month', 'reversal')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX fixed_asset_depreciation_month ON public.fixed_asset_depreciation(asset_id, month) WHERE kind = 'month';

ALTER TABLE public.fixed_asset_classes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fixed_asset_depreciation ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixed_asset_classes_read ON public.fixed_asset_classes FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY fixed_assets_read ON public.fixed_assets FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY fixed_asset_depreciation_read ON public.fixed_asset_depreciation FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.fixed_asset_classes, public.fixed_assets, public.fixed_asset_depreciation FROM anon, authenticated;

-- ───────────────────────── helpers ─────────────────────────
CREATE FUNCTION ops_private.fa_require() RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('assets.manage') THEN
    RAISE EXCEPTION 'الأصول الثابتة للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
END $$;

-- a category = an active leaf account under 15 (not the accumulated depreciation)
CREATE FUNCTION ops_private.fa_class(_account uuid) RETURNS public.ledger_accounts
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.ledger_accounts;
BEGIN
  SELECT a2.* INTO a FROM public.ledger_accounts a2 JOIN public.ledger_accounts p ON p.id = a2.parent_id
  WHERE a2.id = _account AND p.code = '15' AND NOT a2.is_group AND a2.is_active AND a2.system_key IS DISTINCT FROM 'accum_depr';
  IF NOT FOUND THEN RAISE EXCEPTION 'اختار نوع الأصل' USING ERRCODE = '22023'; END IF;
  RETURN a;
END $$;

CREATE FUNCTION ops_private.fa_months(_from date, _to date) RETURNS int LANGUAGE sql IMMUTABLE AS $$
  SELECT ((extract(year FROM _to)::int - extract(year FROM _from)::int) * 12
          + extract(month FROM _to)::int - extract(month FROM _from)::int)
$$;

-- first depreciated month, accumulated before it, and the months left to spread over
CREATE FUNCTION ops_private.fa_base(a public.fixed_assets, OUT first_month date, OUT accum0 numeric, OUT months_left int)
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN a.source = 'opening' THEN (date_trunc('month', a.opening_as_of) + interval '1 month')::date
              ELSE date_trunc('month', a.in_service)::date END,
         CASE WHEN a.source = 'opening' THEN a.opening_accum ELSE 0 END,
         CASE WHEN a.source = 'opening'
              THEN greatest(a.life_months - greatest(ops_private.fa_months(a.in_service, a.opening_as_of) + 1, 0), 0)
              ELSE a.life_months END
$$;

-- straight line: what the accumulated depreciation should be at the end of _month
CREATE FUNCTION ops_private.fa_target(a public.fixed_assets, _month date) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE b record; k int; dep numeric := a.cost - a.salvage;
BEGIN
  SELECT * INTO b FROM ops_private.fa_base(a);
  k := ops_private.fa_months(b.first_month, _month) + 1;
  IF k <= 0 THEN RETURN b.accum0; END IF;
  IF b.months_left <= 0 THEN RETURN b.accum0; END IF;
  RETURN round(b.accum0 + (dep - b.accum0) * least(1, k::numeric / b.months_left), 2);
END $$;

-- straight-line accumulated depreciation for an old asset up to the end of _as_of (form preview / default)
CREATE FUNCTION ops_private.fa_auto_accum(_cost numeric, _salvage numeric, _life int, _in_service date, _as_of date) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT round((_cost - _salvage) * least(1, greatest(ops_private.fa_months(_in_service, _as_of) + 1, 0)::numeric / _life), 2)
$$;

CREATE FUNCTION ops_private.fa_posted(_asset uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(amount), 0) FROM public.fixed_asset_depreciation WHERE asset_id = _asset
$$;

-- last month whose depreciation may be posted: the month before today's, or the disposal month
CREATE FUNCTION ops_private.fa_last_month(a public.fixed_assets) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN a.status = 'disposed' THEN date_trunc('month', a.disposed_on)::date
              ELSE (date_trunc('month', ops_private.ledger_today()) - interval '1 month')::date END
$$;

-- Posts every month that is over and not posted yet (one entry per month for all assets), and reverses the
-- depreciation of assets whose purchase payment was cancelled. Called by ledger_sync.
CREATE FUNCTION ops_private.fa_depreciate(_only uuid DEFAULT NULL, _upto date DEFAULT NULL) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.fixed_assets; b record; m date; last date; amt numeric; n int := 0; r record; eid uuid; s numeric; due jsonb := '[]';
BEGIN
  -- purchase cancelled → asset cancelled, its depreciation reversed
  FOR a IN SELECT f.* FROM public.fixed_assets f JOIN public.fin_documents d ON d.id = f.document_id
           WHERE f.status = 'active' AND d.status <> 'posted' AND (_only IS NULL OR f.id = _only) FOR UPDATE OF f LOOP
    s := ops_private.fa_posted(a.id);
    IF s <> 0 THEN
      eid := ops_private.ledger_insert(ops_private.ledger_today(), 'manual', NULL, NULL, NULL,
               'عكس إهلاك ' || a.code || ' — الشراء اتلغى',
               jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('depreciation'), -s, 'EGP', NULL, NULL, NULL, a.code || ' ' || a.name),
                                 ops_private.ledger_line(ops_private.ledger_key('accum_depr'), s, 'EGP', NULL, NULL, NULL, a.code || ' ' || a.name)));
      INSERT INTO public.fixed_asset_depreciation(asset_id, month, amount, entry_id, kind)
      VALUES (a.id, date_trunc('month', ops_private.ledger_today())::date, -s, eid, 'reversal');
    END IF;
    UPDATE public.fixed_assets SET status = 'cancelled', updated_at = now() WHERE id = a.id;
  END LOOP;

  FOR a IN SELECT f.* FROM public.fixed_assets f
           WHERE f.status IN ('active', 'disposed') AND (_only IS NULL OR f.id = _only)
             AND (f.document_id IS NULL OR EXISTS (SELECT 1 FROM public.fin_documents d WHERE d.id = f.document_id AND d.status = 'posted'))
           ORDER BY f.code LOOP
    SELECT * INTO b FROM ops_private.fa_base(a);
    last := least(ops_private.fa_last_month(a), coalesce(_upto, ops_private.fa_last_month(a)));
    s := ops_private.fa_posted(a.id);
    m := greatest(b.first_month, coalesce((SELECT (max(month) + interval '1 month')::date FROM public.fixed_asset_depreciation
                                          WHERE asset_id = a.id AND kind = 'month'), b.first_month));
    WHILE m <= last LOOP
      amt := greatest(ops_private.fa_target(a, m) - b.accum0 - s, 0);
      due := due || jsonb_build_array(jsonb_build_object('asset_id', a.id, 'month', m, 'amount', amt));
      s := s + amt;
      m := (m + interval '1 month')::date;
    END LOOP;
  END LOOP;

  FOR r IN SELECT x.month, sum(x.amount) AS total FROM jsonb_to_recordset(due) AS x(asset_id uuid, month date, amount numeric)
           GROUP BY x.month ORDER BY x.month LOOP
    eid := NULL;
    IF r.total >= 0.005 THEN
      eid := ops_private.ledger_insert((r.month + interval '1 month - 1 day')::date, 'manual', NULL, NULL, NULL,
               'إهلاك الأصول الثابتة — ' || to_char(r.month, 'YYYY-MM'),
               jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('depreciation'), r.total, 'EGP', NULL, NULL, NULL, 'إهلاك الشهر'),
                                 ops_private.ledger_line(ops_private.ledger_key('accum_depr'), -r.total, 'EGP', NULL, NULL, NULL, 'إهلاك الشهر')));
      n := n + 1;
    END IF;
    INSERT INTO public.fixed_asset_depreciation(asset_id, month, amount, entry_id)
    SELECT x.asset_id, x.month, x.amount, eid FROM jsonb_to_recordset(due) AS x(asset_id uuid, month date, amount numeric)
    WHERE x.month = r.month;
  END LOOP;
  RETURN n;
END $$;

-- ledger_sync posts depreciation too; expenses can't go to 1590; payroll/asset entries reverse only from their pages
DO $$
DECLARE src text; ok text;
BEGIN
  src := pg_get_functiondef('ops_private.ledger_sync()'::regprocedure);
  ok := replace(src, '  PERFORM ops_private.ledger_cash_account(id) FROM public.cash_accounts;',
                     '  PERFORM ops_private.ledger_cash_account(id) FROM public.cash_accounts;' || E'\n' || '  n := n + ops_private.fa_depreciate();');
  IF ok = src THEN RAISE EXCEPTION 'ledger_sync patch failed'; END IF;
  EXECUTE ok;

  src := pg_get_functiondef('ops_private.expense_account_ok(uuid)'::regprocedure);
  ok := replace(src, 'IF a.is_group OR NOT a.is_active OR', 'IF a.is_group OR NOT a.is_active OR a.system_key IS NOT DISTINCT FROM ''accum_depr'' OR');
  IF ok = src THEN RAISE EXCEPTION 'expense_account_ok patch failed'; END IF;
  EXECUTE ok;

  src := pg_get_functiondef('ops_private.ledger_reverse(uuid,date,text)'::regprocedure);
  ok := replace(src, '  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN',
    '  IF (EXISTS (SELECT 1 FROM public.fixed_asset_depreciation x WHERE x.entry_id = e.id)
      OR EXISTS (SELECT 1 FROM public.fixed_assets x WHERE e.id IN (x.opening_entry_id, x.disposal_entry_id)))
     AND coalesce(current_setting(''vx.assets'', true), '''') <> ''on'' THEN
    RAISE EXCEPTION ''ده قيد أصول ثابتة — اتعامل معاه من شاشة «الأصول الثابتة»'' USING ERRCODE = ''22023'';
  END IF;
  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN');
  IF ok = src THEN RAISE EXCEPTION 'ledger_reverse patch failed'; END IF;
  EXECUTE ok;
END $$;

-- ───────────────────────── writes ─────────────────────────
CREATE FUNCTION ops_private.fa_clean(_life int, _salvage numeric, _cost numeric) RETURNS void
LANGUAGE plpgsql IMMUTABLE AS $$
BEGIN
  IF _life IS NULL OR _life < 1 OR _life > 600 THEN RAISE EXCEPTION 'العمر بالشهور من 1 لـ 600' USING ERRCODE = '22023'; END IF;
  IF coalesce(_salvage, 0) < 0 OR coalesce(_salvage, 0) >= _cost THEN
    RAISE EXCEPTION 'قيمة الخردة لازم تكون أقل من التكلفة' USING ERRCODE = '22023';
  END IF;
END $$;

-- buy: the payment (an expense document on the category account) and the asset in one step
CREATE FUNCTION ops_private.fixed_asset_buy(_key uuid, _cash uuid, _account uuid, _name text, _amount numeric, _date date,
    _life int, _salvage numeric, _payee text, _notes text, _receipt_path text, _cost_center uuid,
    _serial text, _location text, _custodian uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.ledger_accounts; r jsonb; f public.fixed_assets;
BEGIN
  PERFORM ops_private.fa_require();
  c := ops_private.fa_class(_account);
  PERFORM ops_private.fa_clean(_life, _salvage, _amount);
  IF length(btrim(coalesce(_name, ''))) = 0 THEN RAISE EXCEPTION 'اكتب اسم الأصل' USING ERRCODE = '22023'; END IF;
  r := ops_private.expense_record(_key, _cash, c.id, _cost_center, _amount, _date, _payee,
                                  coalesce(nullif(btrim(_notes), ''), 'شراء أصل: ' || btrim(_name)), _receipt_path, NULL);
  SELECT * INTO f FROM public.fixed_assets WHERE document_id = (r->>'id')::uuid;
  IF NOT FOUND THEN
    INSERT INTO public.fixed_assets(name, account_id, cost, salvage, life_months, in_service, source, document_id,
                                    serial, location, custodian_id, notes, created_by)
    SELECT btrim(_name), c.id, d.amount, coalesce(_salvage, 0), _life, d.doc_date, 'purchase', d.id,
           btrim(coalesce(_serial, '')), btrim(coalesce(_location, '')), _custodian, btrim(coalesce(_notes, '')), auth.uid()
    FROM public.fin_documents d WHERE d.id = (r->>'id')::uuid
    RETURNING * INTO f;
  END IF;
  RETURN jsonb_build_object('id', f.id, 'code', f.code, 'document_ref', r->>'ref');
END $$;

-- register a purchase already recorded in «المصروفات» on a 15xx account
CREATE FUNCTION ops_private.fixed_asset_from_expense(_doc uuid, _name text, _life int, _salvage numeric,
    _serial text, _location text, _custodian uuid, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; c public.ledger_accounts; f public.fixed_assets;
BEGIN
  PERFORM ops_private.fa_require();
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  IF NOT FOUND OR d.kind <> 'expense' OR d.status <> 'posted' OR d.currency <> 'EGP' THEN
    RAISE EXCEPTION 'المصروف ده مينفعش يتسجل أصل' USING ERRCODE = '22023';
  END IF;
  c := ops_private.fa_class(d.expense_account_id);
  IF EXISTS (SELECT 1 FROM public.fixed_assets WHERE document_id = d.id) THEN
    RAISE EXCEPTION 'المصروف ده متسجل أصل قبل كده' USING ERRCODE = '22023';
  END IF;
  PERFORM ops_private.fa_clean(_life, _salvage, d.amount);
  IF length(btrim(coalesce(_name, ''))) = 0 THEN RAISE EXCEPTION 'اكتب اسم الأصل' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.fixed_assets(name, account_id, cost, salvage, life_months, in_service, source, document_id,
                                  serial, location, custodian_id, notes, created_by)
  VALUES (btrim(_name), c.id, d.amount, coalesce(_salvage, 0), _life, d.doc_date, 'purchase', d.id,
          btrim(coalesce(_serial, '')), btrim(coalesce(_location, '')), _custodian, btrim(coalesce(_notes, '')), auth.uid())
  RETURNING * INTO f;
  RETURN jsonb_build_object('id', f.id, 'code', f.code);
END $$;

-- an asset owned before the system: cost and depreciation so far (end of last month) against opening balances
CREATE FUNCTION ops_private.fixed_asset_opening(_key uuid, _account uuid, _name text, _cost numeric, _in_service date,
    _life int, _salvage numeric, _accum numeric, _serial text, _location text, _custodian uuid, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.ledger_accounts; f public.fixed_assets; asof date; acc numeric; eid uuid; t date := ops_private.ledger_today();
BEGIN
  PERFORM ops_private.fa_require();
  SELECT * INTO f FROM public.fixed_assets WHERE id = _key;
  IF FOUND THEN RETURN jsonb_build_object('id', f.id, 'code', f.code, 'duplicate', true); END IF;
  c := ops_private.fa_class(_account);
  IF coalesce(_cost, 0) <= 0 THEN RAISE EXCEPTION 'اكتب تكلفة الشراء' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.fa_clean(_life, _salvage, _cost);
  IF length(btrim(coalesce(_name, ''))) = 0 THEN RAISE EXCEPTION 'اكتب اسم الأصل' USING ERRCODE = '22023'; END IF;
  IF _in_service IS NULL OR _in_service > t THEN RAISE EXCEPTION 'تاريخ الشراء لازم يكون النهارده أو قبل كده' USING ERRCODE = '22023'; END IF;
  -- depreciation so far = through the end of last month (or nothing if it was bought this month)
  asof := greatest((date_trunc('month', t) - interval '1 day')::date, (date_trunc('month', _in_service) - interval '1 day')::date);
  acc := CASE WHEN asof < _in_service THEN 0
              ELSE coalesce(_accum, ops_private.fa_auto_accum(_cost, coalesce(_salvage, 0), _life, _in_service, asof)) END;
  IF acc < 0 OR acc > _cost - coalesce(_salvage, 0) THEN
    RAISE EXCEPTION 'الإهلاك لحد دلوقتي لازم يكون بين صفر و% ', _cost - coalesce(_salvage, 0) USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.fixed_assets(id, name, account_id, cost, salvage, life_months, in_service, source, opening_accum, opening_as_of,
                                  serial, location, custodian_id, notes, created_by)
  VALUES (_key, btrim(_name), c.id, round(_cost, 2), coalesce(_salvage, 0), _life, _in_service, 'opening', acc, asof,
          btrim(coalesce(_serial, '')), btrim(coalesce(_location, '')), _custodian, btrim(coalesce(_notes, '')), auth.uid())
  RETURNING * INTO f;
  eid := ops_private.ledger_insert(CASE WHEN asof < _in_service THEN _in_service ELSE asof END, 'manual', NULL, NULL, NULL, 'رصيد افتتاحي — أصل ' || f.code || ' ' || f.name,
           jsonb_build_array(ops_private.ledger_line(c.id, f.cost, 'EGP', NULL, NULL, NULL, f.code || ' تكلفة'),
                             ops_private.ledger_line(ops_private.ledger_key('accum_depr'), -acc, 'EGP', NULL, NULL, NULL, f.code || ' إهلاك سابق'),
                             ops_private.ledger_line(ops_private.ledger_key('opening'), -(f.cost - acc), 'EGP', NULL, NULL, NULL, f.code)),
           f.id);
  UPDATE public.fixed_assets SET opening_entry_id = eid WHERE id = f.id;
  RETURN jsonb_build_object('id', f.id, 'code', f.code, 'duplicate', false);
END $$;

-- details any time; life / salvage re-spread what is left from the next month posted
CREATE FUNCTION ops_private.fixed_asset_update(_id uuid, _name text, _life int, _salvage numeric,
    _serial text, _location text, _custodian uuid, _notes text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.fixed_assets;
BEGIN
  PERFORM ops_private.fa_require();
  SELECT * INTO f FROM public.fixed_assets WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الأصل غير موجود'; END IF;
  IF f.status <> 'active' THEN RAISE EXCEPTION 'الأصل ده مش شغال' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.fa_clean(_life, _salvage, f.cost);
  IF length(btrim(coalesce(_name, ''))) = 0 THEN RAISE EXCEPTION 'اكتب اسم الأصل' USING ERRCODE = '22023'; END IF;
  IF f.cost - coalesce(_salvage, 0) < f.opening_accum + ops_private.fa_posted(f.id) THEN
    RAISE EXCEPTION 'قيمة الخردة أكبر من اللي فاضل يتهلك' USING ERRCODE = '22023';
  END IF;
  UPDATE public.fixed_assets SET name = btrim(_name), life_months = _life, salvage = coalesce(_salvage, 0),
         serial = btrim(coalesce(_serial, '')), location = btrim(coalesce(_location, '')), custodian_id = _custodian,
         notes = btrim(coalesce(_notes, '')), updated_at = now()
  WHERE id = f.id;
END $$;

-- scrap: depreciation through the disposal month, then the book value is a loss
CREATE FUNCTION ops_private.fixed_asset_dispose(_id uuid, _date date, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.fixed_assets; acc numeric; nbv numeric; eid uuid; lastm date; t date := ops_private.ledger_today();
BEGIN
  PERFORM ops_private.fa_require();
  PERFORM ops_private.ledger_sync();
  SELECT * INTO f FROM public.fixed_assets WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الأصل غير موجود'; END IF;
  IF f.status <> 'active' THEN RAISE EXCEPTION 'الأصل ده مش شغال' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  IF _date IS NULL OR _date > t OR _date < f.in_service THEN
    RAISE EXCEPTION 'تاريخ الاستبعاد بين تاريخ الشراء والنهارده' USING ERRCODE = '22023';
  END IF;
  SELECT max(month) INTO lastm FROM public.fixed_asset_depreciation WHERE asset_id = f.id AND kind = 'month';
  IF lastm IS NOT NULL AND date_trunc('month', _date) < lastm THEN
    RAISE EXCEPTION 'إهلاك % اتسجل خلاص — تاريخ الاستبعاد من أول الشهر ده', to_char(lastm, 'YYYY-MM') USING ERRCODE = '22023';
  END IF;
  IF _date < ops_private.ledger_open_from() THEN RAISE EXCEPTION 'الفترة دي مقفولة' USING ERRCODE = '22023'; END IF;
  UPDATE public.fixed_assets SET status = 'disposed', disposed_on = _date, disposal_reason = btrim(_reason), updated_at = now()
  WHERE id = f.id RETURNING * INTO f;
  PERFORM ops_private.fa_depreciate(f.id);
  acc := f.opening_accum + ops_private.fa_posted(f.id);
  nbv := f.cost - acc;
  eid := ops_private.ledger_insert(_date, 'manual', NULL, NULL, NULL, 'استبعاد أصل ' || f.code || ' ' || f.name || ' — ' || btrim(_reason),
           jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('accum_depr'), acc, 'EGP', NULL, NULL, NULL, f.code),
                             ops_private.ledger_line(ops_private.ledger_key('asset_loss'), nbv, 'EGP', NULL, NULL, NULL, f.code || ' القيمة الدفترية'),
                             ops_private.ledger_line(f.account_id, -f.cost, 'EGP', NULL, NULL, NULL, f.code)));
  UPDATE public.fixed_assets SET disposal_entry_id = eid WHERE id = f.id;
  RETURN jsonb_build_object('id', f.id, 'book_value', nbv);
END $$;

CREATE FUNCTION ops_private.fixed_asset_class_save(_account uuid, _life int) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.ledger_accounts;
BEGIN
  PERFORM ops_private.fa_require();
  c := ops_private.fa_class(_account);
  PERFORM ops_private.fa_clean(_life, 0, 1);
  INSERT INTO public.fixed_asset_classes(account_id, life_months, updated_by) VALUES (c.id, _life, auth.uid())
  ON CONFLICT (account_id) DO UPDATE SET life_months = EXCLUDED.life_months, updated_at = now(), updated_by = auth.uid();
END $$;

-- ───────────────────────── reads ─────────────────────────
CREATE FUNCTION ops_private.fa_row(f public.fixed_assets) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'id', f.id, 'code', f.code, 'name', f.name, 'account_id', f.account_id, 'category', a.name, 'account_code', a.code,
    'cost', f.cost, 'salvage', f.salvage, 'life_months', f.life_months, 'in_service', f.in_service, 'source', f.source,
    'document_ref', d.ref, 'document_status', d.status, 'opening_accum', f.opening_accum, 'opening_as_of', f.opening_as_of,
    'accum', f.opening_accum + ops_private.fa_posted(f.id),
    'book_value', CASE WHEN f.status = 'active' THEN f.cost - f.opening_accum - ops_private.fa_posted(f.id) ELSE 0 END,
    'last_month', (SELECT max(month) FROM public.fixed_asset_depreciation x WHERE x.asset_id = f.id AND x.kind = 'month'),
    'next_amount', CASE WHEN f.status = 'active' THEN greatest(
        ops_private.fa_target(f, coalesce((SELECT (max(month) + interval '1 month')::date FROM public.fixed_asset_depreciation x
                                           WHERE x.asset_id = f.id AND x.kind = 'month'), (ops_private.fa_base(f)).first_month))
        - f.opening_accum - ops_private.fa_posted(f.id), 0) ELSE 0 END,
    'ends_on', ((ops_private.fa_base(f)).first_month + make_interval(months => greatest((ops_private.fa_base(f)).months_left, 1)) - interval '1 day')::date,
    'serial', f.serial, 'location', f.location, 'custodian_id', f.custodian_id, 'custodian', p.full_name, 'notes', f.notes,
    'status', f.status, 'disposed_on', f.disposed_on, 'disposal_reason', f.disposal_reason, 'created_at', f.created_at)
  FROM public.ledger_accounts a
  LEFT JOIN public.fin_documents d ON d.id = f.document_id
  LEFT JOIN public.profiles p ON p.id = f.custodian_id
  WHERE a.id = f.account_id
$$;

CREATE FUNCTION ops_private.fixed_assets_overview() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  PERFORM ops_private.ledger_sync();
  RETURN jsonb_build_object(
    'today', ops_private.ledger_today(),
    'can_manage', public.access_can('assets.manage'),
    'assets', coalesce((SELECT jsonb_agg(ops_private.fa_row(f) ORDER BY f.status, f.code) FROM public.fixed_assets f), '[]'),
    'classes', coalesce((SELECT jsonb_agg(jsonb_build_object('account_id', a.id, 'code', a.code, 'name', a.name,
                                                               'life_months', coalesce(c.life_months, 60)) ORDER BY a.code)
                         FROM public.ledger_accounts a JOIN public.ledger_accounts p ON p.id = a.parent_id AND p.code = '15'
                         LEFT JOIN public.fixed_asset_classes c ON c.account_id = a.id
                         WHERE NOT a.is_group AND a.is_active AND a.system_key IS DISTINCT FROM 'accum_depr'), '[]'),
    'unregistered', coalesce((SELECT jsonb_agg(jsonb_build_object('id', d.id, 'ref', d.ref, 'date', d.doc_date, 'amount', d.amount,
                                                                   'account_id', d.expense_account_id, 'category', a.name,
                                                                   'payee', d.counterparty_name, 'notes', d.notes) ORDER BY d.doc_date DESC)
                              FROM public.fin_documents d JOIN public.ledger_accounts a ON a.id = d.expense_account_id
                              JOIN public.ledger_accounts p ON p.id = a.parent_id AND p.code = '15'
                              WHERE d.kind = 'expense' AND d.status = 'posted' AND d.currency = 'EGP'
                                AND NOT EXISTS (SELECT 1 FROM public.fixed_assets f WHERE f.document_id = d.id)), '[]'),
    'months', coalesce((SELECT jsonb_agg(x ORDER BY x->>'month' DESC) FROM (
        SELECT jsonb_build_object('month', dp.month, 'amount', sum(dp.amount), 'assets', count(*) FILTER (WHERE dp.amount <> 0),
                                  'entry_ref', min(e.ref)) x
        FROM public.fixed_asset_depreciation dp LEFT JOIN public.ledger_entries e ON e.id = dp.entry_id
        WHERE dp.kind = 'month' GROUP BY dp.month ORDER BY dp.month DESC LIMIT 24) s), '[]'),
    'staff', coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY p.full_name)
                       FROM public.profiles p WHERE p.is_active AND NOT p.is_demo), '[]'));
END $$;

-- the month-by-month plan of one asset: posted months and the ones to come
CREATE FUNCTION ops_private.fixed_asset_schedule(_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.fixed_assets; b record; m date; acc numeric; amt numeric; res jsonb := '[]'; lastm date; endm date; i int := 0;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  SELECT * INTO f FROM public.fixed_assets WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'الأصل غير موجود'; END IF;
  SELECT * INTO b FROM ops_private.fa_base(f);
  acc := b.accum0;
  res := res || (SELECT coalesce(jsonb_agg(jsonb_build_object('month', dp.month, 'amount', dp.amount, 'posted', true,
                                                              'entry_ref', e.ref, 'kind', dp.kind) ORDER BY dp.created_at), '[]')
                 FROM public.fixed_asset_depreciation dp LEFT JOIN public.ledger_entries e ON e.id = dp.entry_id WHERE dp.asset_id = f.id);
  IF f.status = 'active' THEN
    acc := acc + ops_private.fa_posted(f.id);
    SELECT max(month) INTO lastm FROM public.fixed_asset_depreciation WHERE asset_id = f.id AND kind = 'month';
    m := coalesce((lastm + interval '1 month')::date, b.first_month);
    endm := (b.first_month + make_interval(months => greatest(b.months_left, 1) - 1))::date;
    WHILE m <= endm AND i < 600 LOOP
      EXIT WHEN acc >= f.cost - f.salvage - 0.005;
      amt := greatest(ops_private.fa_target(f, m) - acc, 0);
      res := res || jsonb_build_array(jsonb_build_object('month', m, 'amount', amt, 'posted', false, 'entry_ref', NULL, 'kind', 'month'));
      acc := acc + amt;
      m := (m + interval '1 month')::date;
      i := i + 1;
    END LOOP;
  END IF;
  RETURN jsonb_build_object('asset', ops_private.fa_row(f), 'rows', res);
END $$;

-- form preview: the straight-line depreciation of an old asset up to the end of last month
CREATE FUNCTION ops_private.fixed_asset_opening_preview(_cost numeric, _salvage numeric, _life int, _in_service date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t date := ops_private.ledger_today(); asof date;
BEGIN
  asof := (date_trunc('month', t) - interval '1 day')::date;
  IF _in_service IS NULL OR _in_service > asof OR coalesce(_cost, 0) <= 0 OR coalesce(_life, 0) < 1 THEN
    RETURN jsonb_build_object('as_of', asof, 'accum', 0);
  END IF;
  RETURN jsonb_build_object('as_of', asof, 'accum', ops_private.fa_auto_accum(_cost, coalesce(_salvage, 0), _life, _in_service, asof));
END $$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.fixed_assets_overview() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_assets_overview() $$;
CREATE FUNCTION public.fixed_asset_schedule(_id uuid) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_schedule(_id) $$;
CREATE FUNCTION public.fixed_asset_opening_preview(_cost numeric, _salvage numeric, _life int, _in_service date) RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_opening_preview(_cost, _salvage, _life, _in_service) $$;
CREATE FUNCTION public.fixed_asset_buy(_key uuid, _cash uuid, _account uuid, _name text, _amount numeric, _date date,
    _life int, _salvage numeric DEFAULT 0, _payee text DEFAULT '', _notes text DEFAULT '', _receipt_path text DEFAULT '',
    _cost_center uuid DEFAULT NULL, _serial text DEFAULT '', _location text DEFAULT '', _custodian uuid DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_buy(_key, _cash, _account, _name, _amount, _date, _life, _salvage, _payee, _notes,
                                           _receipt_path, _cost_center, _serial, _location, _custodian) $$;
CREATE FUNCTION public.fixed_asset_from_expense(_doc uuid, _name text, _life int, _salvage numeric DEFAULT 0,
    _serial text DEFAULT '', _location text DEFAULT '', _custodian uuid DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_from_expense(_doc, _name, _life, _salvage, _serial, _location, _custodian, _notes) $$;
CREATE FUNCTION public.fixed_asset_opening(_key uuid, _account uuid, _name text, _cost numeric, _in_service date, _life int,
    _salvage numeric DEFAULT 0, _accum numeric DEFAULT NULL, _serial text DEFAULT '', _location text DEFAULT '',
    _custodian uuid DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_opening(_key, _account, _name, _cost, _in_service, _life, _salvage, _accum,
                                               _serial, _location, _custodian, _notes) $$;
CREATE FUNCTION public.fixed_asset_update(_id uuid, _name text, _life int, _salvage numeric, _serial text DEFAULT '',
    _location text DEFAULT '', _custodian uuid DEFAULT NULL, _notes text DEFAULT '') RETURNS void
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_update(_id, _name, _life, _salvage, _serial, _location, _custodian, _notes) $$;
CREATE FUNCTION public.fixed_asset_dispose(_id uuid, _date date, _reason text) RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fixed_asset_dispose(_id, _date, _reason) $$;
CREATE FUNCTION public.fixed_asset_class_save(_account uuid, _life int) RETURNS void
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fixed_asset_class_save(_account, _life) $$;

REVOKE ALL ON FUNCTION ops_private.fa_require(), ops_private.fa_class(uuid), ops_private.fa_months(date, date),
  ops_private.fa_base(public.fixed_assets), ops_private.fa_target(public.fixed_assets, date),
  ops_private.fa_auto_accum(numeric, numeric, int, date, date), ops_private.fa_posted(uuid),
  ops_private.fa_last_month(public.fixed_assets), ops_private.fa_depreciate(uuid, date), ops_private.fa_clean(int, numeric, numeric),
  ops_private.fa_row(public.fixed_assets)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  ops_private.fixed_assets_overview(), ops_private.fixed_asset_schedule(uuid), ops_private.fixed_asset_opening_preview(numeric, numeric, int, date),
  ops_private.fixed_asset_buy(uuid, uuid, uuid, text, numeric, date, int, numeric, text, text, text, uuid, text, text, uuid),
  ops_private.fixed_asset_from_expense(uuid, text, int, numeric, text, text, uuid, text),
  ops_private.fixed_asset_opening(uuid, uuid, text, numeric, date, int, numeric, numeric, text, text, uuid, text),
  ops_private.fixed_asset_update(uuid, text, int, numeric, text, text, uuid, text),
  ops_private.fixed_asset_dispose(uuid, date, text), ops_private.fixed_asset_class_save(uuid, int),
  public.fixed_assets_overview(), public.fixed_asset_schedule(uuid), public.fixed_asset_opening_preview(numeric, numeric, int, date),
  public.fixed_asset_buy(uuid, uuid, uuid, text, numeric, date, int, numeric, text, text, text, uuid, text, text, uuid),
  public.fixed_asset_from_expense(uuid, text, int, numeric, text, text, uuid, text),
  public.fixed_asset_opening(uuid, uuid, text, numeric, date, int, numeric, numeric, text, text, uuid, text),
  public.fixed_asset_update(uuid, text, int, numeric, text, text, uuid, text),
  public.fixed_asset_dispose(uuid, date, text), public.fixed_asset_class_save(uuid, int)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.fixed_assets_overview(), ops_private.fixed_asset_schedule(uuid), ops_private.fixed_asset_opening_preview(numeric, numeric, int, date),
  ops_private.fixed_asset_buy(uuid, uuid, uuid, text, numeric, date, int, numeric, text, text, text, uuid, text, text, uuid),
  ops_private.fixed_asset_from_expense(uuid, text, int, numeric, text, text, uuid, text),
  ops_private.fixed_asset_opening(uuid, uuid, text, numeric, date, int, numeric, numeric, text, text, uuid, text),
  ops_private.fixed_asset_update(uuid, text, int, numeric, text, text, uuid, text),
  ops_private.fixed_asset_dispose(uuid, date, text), ops_private.fixed_asset_class_save(uuid, int),
  public.fixed_assets_overview(), public.fixed_asset_schedule(uuid), public.fixed_asset_opening_preview(numeric, numeric, int, date),
  public.fixed_asset_buy(uuid, uuid, uuid, text, numeric, date, int, numeric, text, text, text, uuid, text, text, uuid),
  public.fixed_asset_from_expense(uuid, text, int, numeric, text, text, uuid, text),
  public.fixed_asset_opening(uuid, uuid, text, numeric, date, int, numeric, numeric, text, text, uuid, text),
  public.fixed_asset_update(uuid, text, int, numeric, text, text, uuid, text),
  public.fixed_asset_dispose(uuid, date, text), public.fixed_asset_class_save(uuid, int)
TO authenticated;
