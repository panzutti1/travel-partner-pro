-- Other income («إيرادات أخرى») and selling a fixed asset («بيع أصل»).
--
-- Business rules (owner's decisions):
-- • Finance (other_income.manage: finance, GM, admin) records money that comes in from outside bookings — bank
--   interest, a supplier's commission, selling an asset… — on a revenue account: 4900 «إيرادات أخرى» by default, or
--   any revenue account that the system does not post to by itself. A new document kind `other_income` (money in,
--   no party); reversing it is the usual fin_reverse.
-- • Selling an asset: depreciation runs through the month of the sale; the price comes in as an `other_income`
--   document on 4920 «أرباح بيع أصول»; the asset leaves the books (Dr 1590 accumulated, Cr cost) and its book value
--   is taken from the price — what is left is the gain on 4920, a shortfall is a loss on 6850. A sale's money can't
--   be reversed on its own.
-- The document-kind CHECK constraints are dropped and re-added with the new kind (owner approved; no data touched).

ALTER TABLE public.fin_documents DROP CONSTRAINT fin_documents_kind_check;
ALTER TABLE public.fin_documents ADD CONSTRAINT fin_documents_kind_check CHECK (kind = ANY (ARRAY['receipt', 'customer_refund',
  'supplier_payment', 'supplier_refund', 'direct_payment', 'account_transfer', 'opening_balance', 'reversal', 'expense', 'other_income']));
ALTER TABLE public.fin_documents DROP CONSTRAINT fin_documents_shape;
ALTER TABLE public.fin_documents ADD CONSTRAINT fin_documents_shape CHECK (
CASE kind
    WHEN 'receipt' THEN ((party_id IS NOT NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL) AND (supplier_party_id IS NULL))
    WHEN 'customer_refund' THEN ((party_id IS NOT NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL) AND (supplier_party_id IS NULL))
    WHEN 'supplier_payment' THEN ((party_id IS NOT NULL) AND ((status = 'draft') OR (cash_account_id IS NOT NULL)) AND (to_cash_account_id IS NULL) AND (supplier_party_id IS NULL))
    WHEN 'supplier_refund' THEN ((party_id IS NOT NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL) AND (supplier_party_id IS NULL))
    WHEN 'direct_payment' THEN ((party_id IS NOT NULL) AND (supplier_party_id IS NOT NULL) AND (cash_account_id IS NULL) AND (to_cash_account_id IS NULL))
    WHEN 'account_transfer' THEN ((party_id IS NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NOT NULL) AND (cash_account_id <> to_cash_account_id))
    WHEN 'opening_balance' THEN ((party_id IS NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL))
    WHEN 'expense' THEN ((party_id IS NULL) AND (supplier_party_id IS NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL))
    WHEN 'other_income' THEN ((party_id IS NULL) AND (supplier_party_id IS NULL) AND (cash_account_id IS NOT NULL) AND (to_cash_account_id IS NULL) AND (expense_account_id IS NOT NULL))
    WHEN 'reversal' THEN ((reversal_of IS NOT NULL) AND (status = 'posted'))
    ELSE NULL::boolean
END);

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','other_income.manage'), ('general_manager','other_income.manage'), ('system_administrator','other_income.manage')
ON CONFLICT DO NOTHING;

UPDATE public.ledger_accounts SET system_key = 'other_income' WHERE code = '4900' AND system_key IS NULL;
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, notes)
SELECT '4920', 'أرباح بيع أصول', 'revenue', id, false, 'asset_gain', 'الفرق بين سعر بيع الأصل وقيمته الدفترية'
FROM public.ledger_accounts WHERE code = '4' AND NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = '4920');

ALTER TABLE public.fixed_assets ADD COLUMN sale_document_id uuid REFERENCES public.fin_documents(id);
ALTER TABLE public.fixed_assets ADD COLUMN sale_price numeric(14,2);

-- ───────────────────────── patches ─────────────────────────
DO $$
DECLARE src text; ok text;
BEGIN
  -- the books: the other side of an other_income document is its revenue account (same path as expenses)
  src := pg_get_functiondef('ops_private.ledger_post_document(uuid)'::regprocedure);
  ok := replace(src, '  ELSIF k = ''expense'' THEN', '  ELSIF k IN (''expense'', ''other_income'') THEN');
  ok := replace(ok, '    WHEN ''expense'' THEN ''مصروف''', '    WHEN ''expense'' THEN ''مصروف''' || E'\n' || '    WHEN ''other_income'' THEN ''إيراد آخر''');
  IF ok = src OR position('''other_income'') THEN' in ok) = 0 OR position('''إيراد آخر''' in ok) = 0 THEN
    RAISE EXCEPTION 'ledger_post_document patch failed';
  END IF;
  EXECUTE ok;

  -- money checks: other income comes in, expenses go out
  src := pg_get_functiondef('fin_private.reconcile()'::regprocedure);
  ok := replace(src, 'WHEN base.kind IN (''receipt'',''supplier_refund'',''opening_balance'') THEN base.amount',
                     'WHEN base.kind IN (''receipt'',''supplier_refund'',''opening_balance'',''other_income'') THEN base.amount');
  ok := replace(ok, 'WHEN base.kind IN (''customer_refund'',''supplier_payment'',''account_transfer'') THEN -base.amount',
                    'WHEN base.kind IN (''customer_refund'',''supplier_payment'',''account_transfer'',''expense'') THEN -base.amount');
  IF ok = src OR position('''other_income'') THEN base.amount' in ok) = 0 THEN RAISE EXCEPTION 'reconcile patch failed'; END IF;
  EXECUTE ok;

  -- the money of an asset sale is not reversed on its own
  src := pg_get_functiondef('fin_private.reverse(uuid,uuid,text)'::regprocedure);
  ok := replace(src, '  IF d.kind = ''reversal'' THEN RAISE EXCEPTION',
    '  IF EXISTS (SELECT 1 FROM public.fixed_assets fa WHERE fa.sale_document_id = d.id) THEN
    RAISE EXCEPTION ''ده فلوس بيع أصل — مينفعش تتلغي لوحدها'' USING ERRCODE = ''23514'';
  END IF;
  IF d.kind = ''reversal'' THEN RAISE EXCEPTION');
  IF ok = src THEN RAISE EXCEPTION 'reverse patch failed'; END IF;
  EXECUTE ok;
END $$;

-- ───────────────────────── other income ─────────────────────────
CREATE FUNCTION ops_private.income_account_ok(_account uuid) RETURNS public.ledger_accounts
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.ledger_accounts;
BEGIN
  SELECT * INTO a FROM public.ledger_accounts WHERE id = _account;
  IF NOT FOUND THEN RAISE EXCEPTION 'اختار بند الإيراد' USING ERRCODE = '22023'; END IF;
  IF a.is_group OR NOT a.is_active OR a.type <> 'revenue'
     OR (a.system_key IS NOT NULL AND a.system_key NOT IN ('other_income', 'asset_gain')) THEN
    RAISE EXCEPTION '«%» مش بند إيراد يتسجل عليه يدوي', a.name USING ERRCODE = '22023';
  END IF;
  RETURN a;
END $$;

CREATE FUNCTION ops_private.other_income_insert(_key uuid, _cash public.cash_accounts, _account uuid, _cost_center uuid, _amount numeric,
    _date date, _payer text, _notes text, _receipt_path text, _reason text) RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents;
BEGIN
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by,
                                   expense_account_id, cost_center_id, receipt_path)
  VALUES (fin_private.next_ref('OI'), 'other_income', 'posted', _cash.id, _cash.currency, fin_private.check_amount(_amount),
          fin_private.check_date(_date), '', left(btrim(coalesce(_payer, '')), 200), left(btrim(coalesce(_notes, '')), 2000),
          left(_reason, 1000), '[]', _key, now(), auth.uid(), _account, _cost_center, coalesce(_receipt_path, ''))
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, _cash, (1)::smallint, d.amount, d.doc_date);
  RETURN d;
END $$;

CREATE FUNCTION ops_private.other_income_record(_key uuid, _cash uuid, _account uuid, _cost_center uuid, _amount numeric, _date date,
    _payer text, _notes text, _receipt_path text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; a public.cash_accounts; e public.ledger_accounts; path text := btrim(coalesce(_receipt_path, ''));
BEGIN
  IF NOT public.access_can('other_income.manage') THEN RAISE EXCEPTION 'تسجيل الإيرادات للحسابات' USING ERRCODE = '42501'; END IF;
  d := fin_private.existing(_key, 'other_income');
  IF d.id IS NOT NULL THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
  e := ops_private.income_account_ok(coalesce(_account, ops_private.ledger_key('other_income')));
  IF e.system_key = 'asset_gain' THEN RAISE EXCEPTION 'بيع الأصول بيتسجل من شاشة «الأصول الثابتة»' USING ERRCODE = '22023'; END IF;
  IF _cost_center IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.cost_centers WHERE id = _cost_center AND is_active) THEN
    RAISE EXCEPTION 'مركز التكلفة موقوف' USING ERRCODE = '22023';
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> 'income' THEN RAISE EXCEPTION 'مسار الإيصال غير صالح' USING ERRCODE = '22023'; END IF;
  a := fin_private.active_account(_cash, NULL);
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر حساب الشركة أو الخزينة' USING ERRCODE = '23514'; END IF;
  d := ops_private.other_income_insert(_key, a, e.id, _cost_center, _amount, _date, _payer, _notes, path, 'إيراد — ' || e.name);
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false);
END $$;

CREATE FUNCTION ops_private.other_income_list(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'غير مسموح' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'can_manage', public.access_can('other_income.manage'),
    'rows', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', d.id, 'ref', d.ref, 'date', d.doc_date, 'amount', d.amount, 'currency', d.currency, 'status', d.status,
        'account_id', d.expense_account_id, 'account', a.name, 'cash', c.name, 'cost_center', cc.name, 'payer', d.counterparty_name,
        'notes', d.notes, 'receipt_path', d.receipt_path, 'asset', fa.code) ORDER BY d.doc_date DESC, d.created_at DESC)
      FROM public.fin_documents d JOIN public.ledger_accounts a ON a.id = d.expense_account_id
      JOIN public.cash_accounts c ON c.id = d.cash_account_id
      LEFT JOIN public.cost_centers cc ON cc.id = d.cost_center_id
      LEFT JOIN public.fixed_assets fa ON fa.sale_document_id = d.id
      WHERE d.kind = 'other_income' AND d.doc_date BETWEEN coalesce(_from, '-infinity') AND coalesce(_to, 'infinity')), '[]'),
    'accounts', coalesce((SELECT jsonb_agg(jsonb_build_object('id', a.id, 'code', a.code, 'name', a.name) ORDER BY a.code)
      FROM public.ledger_accounts a WHERE a.type = 'revenue' AND NOT a.is_group AND a.is_active
        AND (a.system_key IS NULL OR a.system_key = 'other_income')), '[]'),
    'cost_centers', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'name', name) ORDER BY name)
      FROM public.cost_centers WHERE is_active), '[]'));
END $$;

-- ───────────────────────── selling an asset ─────────────────────────
CREATE FUNCTION ops_private.fixed_asset_sell(_key uuid, _id uuid, _date date, _price numeric, _cash uuid, _buyer text, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f public.fixed_assets; d public.fin_documents; a public.cash_accounts; acc numeric; nbv numeric; eid uuid; lastm date;
        t date := ops_private.ledger_today(); lines jsonb;
BEGIN
  PERFORM ops_private.fa_require();
  IF NOT public.access_can('other_income.manage') THEN RAISE EXCEPTION 'تسجيل الإيرادات للحسابات' USING ERRCODE = '42501'; END IF;
  d := fin_private.existing(_key, 'other_income');
  IF d.id IS NOT NULL THEN
    SELECT * INTO f FROM public.fixed_assets WHERE sale_document_id = d.id;
    RETURN jsonb_build_object('id', f.id, 'document_ref', d.ref, 'duplicate', true);
  END IF;
  PERFORM ops_private.ledger_sync();
  SELECT * INTO f FROM public.fixed_assets WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'الأصل غير موجود'; END IF;
  IF f.status <> 'active' THEN RAISE EXCEPTION 'الأصل ده مش شغال' USING ERRCODE = '22023'; END IF;
  IF coalesce(_price, 0) <= 0 THEN RAISE EXCEPTION 'اكتب سعر البيع (لو من غير فلوس استخدم «استبعاد»)' USING ERRCODE = '22023'; END IF;
  IF _date IS NULL OR _date > t OR _date < f.in_service THEN
    RAISE EXCEPTION 'تاريخ البيع بين تاريخ الشراء والنهارده' USING ERRCODE = '22023';
  END IF;
  SELECT max(month) INTO lastm FROM public.fixed_asset_depreciation WHERE asset_id = f.id AND kind = 'month';
  IF lastm IS NOT NULL AND date_trunc('month', _date) < lastm THEN
    RAISE EXCEPTION 'إهلاك % اتسجل خلاص — تاريخ البيع من أول الشهر ده', to_char(lastm, 'YYYY-MM') USING ERRCODE = '22023';
  END IF;
  IF _date < ops_private.ledger_open_from() THEN RAISE EXCEPTION 'الفترة دي مقفولة' USING ERRCODE = '22023'; END IF;
  a := fin_private.active_account(_cash, 'EGP');
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر حساب الشركة أو الخزينة' USING ERRCODE = '23514'; END IF;

  UPDATE public.fixed_assets SET status = 'disposed', disposed_on = _date,
         disposal_reason = left('بيع' || CASE WHEN btrim(coalesce(_buyer, '')) <> '' THEN ' لـ ' || btrim(_buyer) ELSE '' END
                                 || CASE WHEN btrim(coalesce(_notes, '')) <> '' THEN ' — ' || btrim(_notes) ELSE '' END, 500),
         updated_at = now()
  WHERE id = f.id RETURNING * INTO f;
  PERFORM ops_private.fa_depreciate(f.id);
  acc := f.opening_accum + ops_private.fa_posted(f.id);
  nbv := f.cost - acc;

  d := ops_private.other_income_insert(_key, a, ops_private.ledger_key('asset_gain'), NULL, _price, _date, _buyer, _notes, '',
                                       'بيع أصل ' || f.code || ' ' || f.name);
  lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('accum_depr'), acc, 'EGP', NULL, NULL, NULL, f.code),
                             ops_private.ledger_line(f.account_id, -f.cost, 'EGP', NULL, NULL, NULL, f.code),
                             ops_private.ledger_line(ops_private.ledger_key('asset_gain'), least(_price, nbv), 'EGP', NULL, NULL, NULL, f.code || ' القيمة الدفترية من السعر'));
  IF nbv > _price THEN
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('asset_loss'), nbv - _price, 'EGP', NULL, NULL, NULL, f.code || ' خسارة البيع');
  END IF;
  eid := ops_private.ledger_insert(_date, 'manual', NULL, NULL, NULL, 'بيع أصل ' || f.code || ' ' || f.name || ' — ' || d.ref, lines);
  UPDATE public.fixed_assets SET disposal_entry_id = eid, sale_document_id = d.id, sale_price = d.amount WHERE id = f.id;
  RETURN jsonb_build_object('id', f.id, 'document_ref', d.ref, 'book_value', nbv, 'gain', d.amount - nbv, 'duplicate', false);
END $$;

-- the asset row shows its sale
DO $$
DECLARE src text; ok text;
BEGIN
  src := pg_get_functiondef('ops_private.fa_row(public.fixed_assets)'::regprocedure);
  ok := replace(src, '''status'', f.status, ''disposed_on'', f.disposed_on,',
                     '''status'', f.status, ''disposed_on'', f.disposed_on, ''sale_price'', f.sale_price,' ||
                     ' ''sale_ref'', (SELECT sd.ref FROM public.fin_documents sd WHERE sd.id = f.sale_document_id),');
  IF ok = src THEN RAISE EXCEPTION 'fa_row patch failed'; END IF;
  EXECUTE ok;
END $$;

CREATE FUNCTION public.other_income_record(_key uuid, _cash uuid, _account uuid, _cost_center uuid, _amount numeric, _date date,
    _payer text DEFAULT '', _notes text DEFAULT '', _receipt_path text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.other_income_record(_key, _cash, _account, _cost_center, _amount, _date, _payer, _notes, _receipt_path) $$;
CREATE FUNCTION public.other_income_list(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.other_income_list(_from, _to) $$;
CREATE FUNCTION public.fixed_asset_sell(_key uuid, _id uuid, _date date, _price numeric, _cash uuid, _buyer text DEFAULT '',
    _notes text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.fixed_asset_sell(_key, _id, _date, _price, _cash, _buyer, _notes) $$;

REVOKE ALL ON FUNCTION ops_private.income_account_ok(uuid),
  ops_private.other_income_insert(uuid, public.cash_accounts, uuid, uuid, numeric, date, text, text, text, text)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  ops_private.other_income_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text), ops_private.other_income_list(date, date),
  ops_private.fixed_asset_sell(uuid, uuid, date, numeric, uuid, text, text),
  public.other_income_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text), public.other_income_list(date, date),
  public.fixed_asset_sell(uuid, uuid, date, numeric, uuid, text, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.other_income_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text), ops_private.other_income_list(date, date),
  ops_private.fixed_asset_sell(uuid, uuid, date, numeric, uuid, text, text),
  public.other_income_record(uuid, uuid, uuid, uuid, numeric, date, text, text, text), public.other_income_list(date, date),
  public.fixed_asset_sell(uuid, uuid, date, numeric, uuid, text, text)
TO authenticated;
