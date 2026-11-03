-- The books («الدفاتر»): chart of accounts, journal entries and the statements built on them.
--
-- Every entry is written by the system from what already happens in the app, so nobody re-types it:
--   • each posted money document (receipt, refund, supplier payment, expense, transfer between
--     accounts, opening balance, reversal) → one entry, once;
--   • every booking line (hotel stay / transfer / service) → revenue and cost are recognised on the
--     service date (check-in / service date), or the cancellation fee on the cancel date. When the
--     line changes later (amendment, cancellation, new cost) the difference is posted as an
--     adjustment entry — entries are never edited or deleted.
--   • manual entries (salaries, rent, capital, depreciation…) by finance (ledger.manage).
-- Customers and suppliers are one control account each with the party on every line, so a credit
-- customer balance is an advance and a debit supplier balance is a prepayment (split on the balance
-- sheet). Amounts stay in their own currency; every report is per currency.
-- «إقفال الفترة»: nothing is posted on or before the lock date; late changes land on the first open day.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','ledger.manage'), ('general_manager','ledger.manage'), ('system_administrator','ledger.manage')
ON CONFLICT DO NOTHING;

-- ───────────────────────── tables ─────────────────────────
CREATE TABLE public.ledger_accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (code ~ '^[0-9]{1,8}$'),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 120),
  type text NOT NULL CHECK (type IN ('asset','liability','equity','revenue','cost','expense')),
  parent_id uuid REFERENCES public.ledger_accounts(id),
  is_group boolean NOT NULL DEFAULT false,
  system_key text UNIQUE,
  cash_account_id uuid UNIQUE REFERENCES public.cash_accounts(id),
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

CREATE SEQUENCE public.ledger_entry_seq;

CREATE TABLE public.ledger_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  entry_date date NOT NULL,
  source text NOT NULL CHECK (source IN ('document','recognition','manual')),
  document_id uuid REFERENCES public.fin_documents(id),
  line_id uuid,
  reservation_id uuid REFERENCES public.reservations(id),
  memo text NOT NULL DEFAULT '' CHECK (length(memo) <= 500),
  reversal_of uuid REFERENCES public.ledger_entries(id),
  reversed_by uuid REFERENCES public.ledger_entries(id),
  idempotency_key uuid UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CHECK ((source = 'document') = (document_id IS NOT NULL))
);
CREATE UNIQUE INDEX ledger_entries_document ON public.ledger_entries(document_id) WHERE source = 'document';
CREATE INDEX ledger_entries_line ON public.ledger_entries(line_id) WHERE line_id IS NOT NULL;
CREATE INDEX ledger_entries_date ON public.ledger_entries(entry_date);

CREATE TABLE public.ledger_lines (
  id bigserial PRIMARY KEY,
  entry_id uuid NOT NULL REFERENCES public.ledger_entries(id),
  account_id uuid NOT NULL REFERENCES public.ledger_accounts(id),
  party_id uuid REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  line_id uuid,
  currency char(3) NOT NULL,
  debit numeric(14,2) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit numeric(14,2) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  memo text NOT NULL DEFAULT '' CHECK (length(memo) <= 300),
  CHECK (debit = 0 OR credit = 0),
  CHECK (debit + credit > 0)
);
CREATE INDEX ledger_lines_entry ON public.ledger_lines(entry_id);
CREATE INDEX ledger_lines_account ON public.ledger_lines(account_id);
CREATE INDEX ledger_lines_line ON public.ledger_lines(line_id) WHERE line_id IS NOT NULL;
CREATE INDEX ledger_lines_party ON public.ledger_lines(party_id) WHERE party_id IS NOT NULL;

CREATE TABLE public.ledger_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  lock_date date,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.ledger_settings(id) VALUES (true);

-- read for finance; writes only through the functions below
ALTER TABLE public.ledger_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY ledger_accounts_read ON public.ledger_accounts FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY ledger_entries_read ON public.ledger_entries FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY ledger_lines_read ON public.ledger_lines FOR SELECT TO authenticated USING (public.access_can('finance.view'));
CREATE POLICY ledger_settings_read ON public.ledger_settings FOR SELECT TO authenticated USING (public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE ON public.ledger_accounts, public.ledger_entries, public.ledger_lines, public.ledger_settings FROM anon, authenticated;

-- entries are permanent: lines never change, an entry only gets its «reversed_by» mark
CREATE FUNCTION ops_private.ledger_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'ledger_entries' AND TG_OP = 'UPDATE'
     AND OLD.reversed_by IS NULL AND NEW.reversed_by IS NOT NULL
     AND (to_jsonb(NEW) - 'reversed_by') = (to_jsonb(OLD) - 'reversed_by') THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'القيود لا تُعدّل ولا تُحذف — اعمل قيد عكسي' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER ledger_entries_immutable BEFORE UPDATE OR DELETE ON public.ledger_entries
  FOR EACH ROW EXECUTE FUNCTION ops_private.ledger_immutable();
CREATE TRIGGER ledger_lines_immutable BEFORE UPDATE OR DELETE ON public.ledger_lines
  FOR EACH ROW EXECUTE FUNCTION ops_private.ledger_immutable();

-- every entry balances (per currency) at commit
CREATE FUNCTION ops_private.ledger_balanced() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE bad text;
BEGIN
  SELECT string_agg(currency || ' ' || (sum_d - sum_c)::text, ', ') INTO bad FROM (
    SELECT currency, sum(debit) sum_d, sum(credit) sum_c FROM public.ledger_lines
    WHERE entry_id = NEW.entry_id GROUP BY currency) x
  WHERE sum_d <> sum_c;
  IF bad IS NOT NULL THEN
    RAISE EXCEPTION 'القيد مش متوازن: المدين لازم يساوي الدائن (%)', bad USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER ledger_lines_balanced AFTER INSERT ON public.ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.ledger_balanced();

-- ───────────────────────── chart of accounts ─────────────────────────
-- A ready chart for an Egyptian travel company. Finance can add accounts under any group.
WITH a(code, name, type, parent, grp, skey) AS (VALUES
  ('1',    'الأصول',                       'asset',     NULL,  true,  'assets'),
  ('11',   'النقدية والبنوك',              'asset',     '1',   true,  'cash'),
  ('1110', 'الخزن',                         'asset',     '11',  true,  'cash_cashbox'),
  ('1120', 'البنوك',                        'asset',     '11',  true,  'cash_bank'),
  ('1130', 'محافظ وحسابات أخرى',           'asset',     '11',  true,  'cash_other'),
  ('12',   'العملاء والمدينون',             'asset',     '1',   true,  NULL),
  ('1200', 'العملاء',                       'asset',     '12',  false, 'customers'),
  ('1250', 'سلف وعهد الموظفين',            'asset',     '12',  false, 'staff_advances'),
  ('1290', 'مدينون آخرون',                  'asset',     '12',  false, NULL),
  ('15',   'الأصول الثابتة',               'asset',     '1',   true,  NULL),
  ('1510', 'أجهزة كمبيوتر ومعدات',          'asset',     '15',  false, NULL),
  ('1520', 'أثاث وتجهيزات',                 'asset',     '15',  false, NULL),
  ('1530', 'سيارات',                         'asset',     '15',  false, NULL),
  ('1590', 'مجمع الإهلاك',                   'asset',     '15',  false, NULL),
  ('2',    'الالتزامات',                    'liability', NULL,  true,  'liabilities'),
  ('2100', 'الموردين',                       'liability', '2',   false, 'suppliers'),
  ('2200', 'ضرائب مستحقة',                  'liability', '2',   false, NULL),
  ('2300', 'مرتبات مستحقة',                 'liability', '2',   false, NULL),
  ('2400', 'تأمينات اجتماعية مستحقة',       'liability', '2',   false, NULL),
  ('2900', 'دائنون آخرون',                  'liability', '2',   false, NULL),
  ('3',    'حقوق الملكية',                  'equity',    NULL,  true,  'equity'),
  ('3100', 'رأس المال',                      'equity',    '3',   false, NULL),
  ('3200', 'أرصدة افتتاحية',               'equity',    '3',   false, 'opening'),
  ('3300', 'أرباح مرحّلة',                  'equity',    '3',   false, 'retained'),
  ('3400', 'جاري الشركاء',                  'equity',    '3',   false, NULL),
  ('4',    'الإيرادات',                     'revenue',   NULL,  true,  'revenue'),
  ('4100', 'إيرادات الفنادق',               'revenue',   '4',   false, 'rev_stay'),
  ('4200', 'إيرادات النقل',                 'revenue',   '4',   false, 'rev_transfer'),
  ('4300', 'إيرادات الخدمات والرحلات',      'revenue',   '4',   false, 'rev_extra'),
  ('4800', 'إيرادات رسوم الإلغاء',          'revenue',   '4',   false, 'rev_cancel'),
  ('4900', 'إيرادات أخرى',                   'revenue',   '4',   false, NULL),
  ('5',    'تكلفة المبيعات',                'cost',      NULL,  true,  'cost'),
  ('5100', 'تكلفة الفنادق',                 'cost',      '5',   false, 'cost_stay'),
  ('5200', 'تكلفة النقل',                   'cost',      '5',   false, 'cost_transfer'),
  ('5300', 'تكلفة الخدمات والرحلات',        'cost',      '5',   false, 'cost_extra'),
  ('5800', 'تكلفة الإلغاء',                  'cost',      '5',   false, 'cost_cancel'),
  ('6',    'المصروفات',                      'expense',   NULL,  true,  'expenses'),
  ('6100', 'مرتبات وعمولات',                'expense',   '6',   false, NULL),
  ('6200', 'إيجار ومرافق',                  'expense',   '6',   false, NULL),
  ('6300', 'تسويق وإعلانات',               'expense',   '6',   false, NULL),
  ('6400', 'مأموريات وانتقالات',           'expense',   '6',   false, 'exp_mission'),
  ('6500', 'مشتريات ومستلزمات',            'expense',   '6',   false, 'exp_purchase'),
  ('6600', 'برامج واشتراكات',               'expense',   '6',   false, NULL),
  ('6700', 'مصاريف بنكية',                   'expense',   '6',   false, NULL),
  ('6800', 'إهلاك',                           'expense',   '6',   false, NULL),
  ('6900', 'مصروفات أخرى',                   'expense',   '6',   false, 'exp_other')
)
INSERT INTO public.ledger_accounts(code, name, type, is_group, system_key)
SELECT code, name, type, grp, skey FROM a;

UPDATE public.ledger_accounts c SET parent_id = p.id
FROM (VALUES ('11','1'),('1110','11'),('1120','11'),('1130','11'),('12','1'),('1200','12'),('1250','12'),('1290','12'),
             ('15','1'),('1510','15'),('1520','15'),('1530','15'),('1590','15'),
             ('2100','2'),('2200','2'),('2300','2'),('2400','2'),('2900','2'),
             ('3100','3'),('3200','3'),('3300','3'),('3400','3'),
             ('4100','4'),('4200','4'),('4300','4'),('4800','4'),('4900','4'),
             ('5100','5'),('5200','5'),('5300','5'),('5800','5'),
             ('6100','6'),('6200','6'),('6300','6'),('6400','6'),('6500','6'),('6600','6'),('6700','6'),('6800','6'),('6900','6')) m(c, p)
JOIN public.ledger_accounts p ON p.code = m.p
WHERE c.code = m.c;

-- ───────────────────────── helpers ─────────────────────────
CREATE FUNCTION ops_private.ledger_today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE 'Africa/Cairo')::date $$;

CREATE FUNCTION ops_private.ledger_key(_key text) RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
$$ SELECT id FROM public.ledger_accounts WHERE system_key = _key $$;

-- first day the books are open
CREATE FUNCTION ops_private.ledger_open_from() RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
$$ SELECT coalesce((SELECT lock_date + 1 FROM public.ledger_settings), '-infinity'::date) $$;

-- the ledger account of a cash/bank account (created on first use under its group)
CREATE FUNCTION ops_private.ledger_cash_account(_cash uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE acc uuid; c record; grp public.ledger_accounts; n int;
BEGIN
  SELECT id INTO acc FROM public.ledger_accounts WHERE cash_account_id = _cash;
  IF acc IS NOT NULL THEN RETURN acc; END IF;
  SELECT * INTO c FROM public.cash_accounts WHERE id = _cash;
  IF NOT FOUND THEN RAISE EXCEPTION 'الخزنة/الحساب غير موجود'; END IF;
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
END $$;

-- writes one entry from signed lines [{account, amount (+debit/−credit), currency, party?, reservation?, line?, memo?}]
CREATE FUNCTION ops_private.ledger_insert(_date date, _source text, _doc uuid, _line uuid, _res uuid,
                                          _memo text, _lines jsonb, _key uuid DEFAULT NULL, _reversal_of uuid DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE eid uuid; d date;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_lines) l WHERE abs((l->>'amount')::numeric) >= 0.005) THEN
    RETURN NULL;
  END IF;
  d := greatest(_date, ops_private.ledger_open_from());
  INSERT INTO public.ledger_entries(ref, entry_date, source, document_id, line_id, reservation_id, memo,
                                    idempotency_key, reversal_of, created_by)
  VALUES ('JE' || to_char(d, 'YY') || '-' || lpad(nextval('public.ledger_entry_seq')::text, 5, '0'),
          d, _source, _doc, _line, _res, left(coalesce(_memo, ''), 500), _key, _reversal_of, auth.uid())
  RETURNING id INTO eid;
  INSERT INTO public.ledger_lines(entry_id, account_id, party_id, reservation_id, line_id, currency, debit, credit, memo)
  SELECT eid, (l->>'account')::uuid, nullif(l->>'party', '')::uuid, nullif(l->>'reservation', '')::uuid,
         nullif(l->>'line', '')::uuid, l->>'currency',
         greatest(round((l->>'amount')::numeric, 2), 0), greatest(-round((l->>'amount')::numeric, 2), 0),
         left(coalesce(l->>'memo', ''), 300)
  FROM jsonb_array_elements(_lines) l
  WHERE abs(round((l->>'amount')::numeric, 2)) > 0;
  RETURN eid;
END $$;

CREATE FUNCTION ops_private.ledger_line(_account uuid, _amount numeric, _currency text,
                                        _party uuid DEFAULT NULL, _res uuid DEFAULT NULL, _line uuid DEFAULT NULL, _memo text DEFAULT '')
RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
  SELECT jsonb_strip_nulls(jsonb_build_object('account', _account, 'amount', _amount, 'currency', _currency,
         'party', _party, 'reservation', _res, 'line', _line, 'memo', _memo))
$$;

-- ───────────────────────── money documents → entries ─────────────────────────
CREATE FUNCTION ops_private.ledger_post_document(_doc uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; o public.fin_documents; k text; sgn int; net numeric := 0;
        lines jsonb := '[]'; m record; acc uuid; cat text; memo text; eid uuid;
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

  -- the cash side is exactly what moved in the cash accounts
  FOR m IN SELECT cash_account_id, direction * amount AS amt, currency FROM public.fin_cash_movements WHERE document_id = d.id LOOP
    lines := lines || ops_private.ledger_line(ops_private.ledger_cash_account(m.cash_account_id), m.amt, m.currency);
    net := net + m.amt;
  END LOOP;

  IF k IN ('receipt', 'customer_refund') THEN
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('customers'), -net, d.currency, o.party_id);
  ELSIF k IN ('supplier_payment', 'supplier_refund') THEN
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('suppliers'), -net, d.currency, o.party_id);
  ELSIF k = 'opening_balance' THEN
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('opening'), -net, d.currency);
  ELSIF k = 'expense' THEN
    SELECT category INTO cat FROM public.transfer_requests WHERE document_id = o.id LIMIT 1;
    acc := ops_private.ledger_key(CASE cat WHEN 'mission' THEN 'exp_mission' WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END);
    lines := lines || ops_private.ledger_line(acc, -net, d.currency);
  ELSIF k = 'direct_payment' THEN
    -- the customer paid the supplier directly: what we owe the supplier and what the customer owes us both drop
    lines := lines || ops_private.ledger_line(ops_private.ledger_key('suppliers'), sgn * o.amount, d.currency, o.supplier_party_id)
                   || ops_private.ledger_line(ops_private.ledger_key('customers'), -sgn * o.amount, d.currency, o.party_id);
  END IF;

  memo := CASE k
    WHEN 'receipt' THEN 'تحصيل من عميل'
    WHEN 'customer_refund' THEN 'رد لعميل'
    WHEN 'supplier_payment' THEN 'دفع لمورد'
    WHEN 'supplier_refund' THEN 'مرتجع من مورد'
    WHEN 'direct_payment' THEN 'دفع مباشر من العميل للمورد'
    WHEN 'account_transfer' THEN 'تحويل بين الحسابات'
    WHEN 'opening_balance' THEN 'رصيد افتتاحي'
    WHEN 'expense' THEN 'مصروف'
    ELSE k END;
  IF d.kind = 'reversal' THEN memo := 'إلغاء: ' || memo || ' ' || o.ref; END IF;
  memo := memo || ' — ' || d.ref
          || CASE WHEN coalesce(d.counterparty_name, '') <> '' THEN ' · ' || d.counterparty_name ELSE '' END
          || CASE WHEN coalesce(d.notes, '') <> '' THEN ' · ' || d.notes ELSE '' END;

  RETURN ops_private.ledger_insert(d.doc_date, 'document', d.id, NULL, NULL, memo, lines);
END $$;

-- ───────────────────────── booking lines → revenue & cost ─────────────────────────
-- what the books should show for every booking line today (signed: + debit / − credit)
CREATE FUNCTION ops_private.ledger_targets()
RETURNS TABLE(line_id uuid, reservation_id uuid, account_id uuid, party_id uuid, currency text, amount numeric, rdate date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH l AS (
    SELECT t.line_id, t.line_kind, t.reservation_id, t.currency::text AS cur, t.status, t.supplier_party_id AS sup,
           r.customer_party_id AS cust, r.status AS rstatus,
           coalesce(t.sell_total, 0) AS sell, coalesce(t.cost_total, 0) AS cost,
           coalesce(s.check_in, tr.service_date, e.service_date) AS sdate,
           (coalesce(s.cancelled_at, tr.cancelled_at, e.cancelled_at, r.cancelled_at) AT TIME ZONE 'Africa/Cairo')::date AS cdate
    FROM public.reservation_line_totals t
    JOIN public.reservations r ON r.id = t.reservation_id
    LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
    LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
    LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
  ), d AS (
    SELECT l.*,
           CASE WHEN l.status = 'cancelled' THEN coalesce(l.cdate, l.sdate) ELSE l.sdate END AS rd,
           CASE WHEN l.rstatus = 'draft' THEN false
                WHEN l.status = 'cancelled' THEN coalesce(l.cdate, l.sdate) <= ops_private.ledger_today()
                ELSE l.sdate <= ops_private.ledger_today() END AS on_books,
           CASE WHEN l.status = 'cancelled' THEN 'cancel' ELSE l.line_kind END AS k
    FROM l
  )
  SELECT d.line_id, d.reservation_id, x.acc, x.party, d.cur, CASE WHEN d.on_books THEN x.amt ELSE 0 END, d.rd
  FROM d
  CROSS JOIN LATERAL (VALUES
    (ops_private.ledger_key('customers'), d.cust, d.sell),
    (ops_private.ledger_key('rev_' || d.k), NULL::uuid, -d.sell),
    (ops_private.ledger_key('cost_' || d.k), NULL::uuid, d.cost),
    (ops_private.ledger_key('suppliers'), d.sup, -d.cost)
  ) x(acc, party, amt)
$$;

-- brings the books up to date: posts new money documents and booking-line differences. Safe to call any time.
CREATE FUNCTION ops_private.ledger_sync() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n int := 0; r record; ln record; lines jsonb; res uuid; rref text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('ops_private.ledger_sync'));

  PERFORM ops_private.ledger_cash_account(id) FROM public.cash_accounts;

  FOR r IN SELECT d.id FROM public.fin_documents d
           WHERE d.status IN ('posted', 'reversed')
             AND NOT EXISTS (SELECT 1 FROM public.ledger_entries e WHERE e.source = 'document' AND e.document_id = d.id)
           ORDER BY d.doc_date, d.created_at LOOP
    IF ops_private.ledger_post_document(r.id) IS NOT NULL THEN n := n + 1; END IF;
  END LOOP;

  FOR ln IN
    WITH want AS (
      SELECT t.line_id, t.reservation_id, t.account_id, t.party_id, t.currency, t.amount, t.rdate FROM ops_private.ledger_targets() t
    ), have AS (
      SELECT l.line_id, l.account_id, l.party_id, l.currency::text AS currency, sum(l.debit - l.credit) AS amount
      FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
      WHERE e.source = 'recognition'
      GROUP BY 1, 2, 3, 4
    ), diff AS (
      SELECT coalesce(w.line_id, h.line_id) AS line_id, coalesce(w.account_id, h.account_id) AS account_id,
             coalesce(w.party_id, h.party_id) AS party_id, coalesce(w.currency, h.currency) AS currency,
             coalesce(w.amount, 0) - coalesce(h.amount, 0) AS amount
      FROM want w
      FULL JOIN have h ON h.line_id = w.line_id AND h.account_id = w.account_id
                      AND coalesce(h.party_id, '00000000-0000-0000-0000-000000000000'::uuid) = coalesce(w.party_id, '00000000-0000-0000-0000-000000000000'::uuid)
                      AND h.currency = w.currency
    )
    SELECT diff.line_id,
           jsonb_agg(ops_private.ledger_line(diff.account_id, diff.amount, diff.currency, diff.party_id, NULL, diff.line_id)) AS lines,
           (SELECT max(w.rdate) FROM want w WHERE w.line_id = diff.line_id) AS rdate,
           EXISTS (SELECT 1 FROM want w WHERE w.line_id = diff.line_id AND w.amount <> 0) AS on_books,
           EXISTS (SELECT 1 FROM have h WHERE h.line_id = diff.line_id) AS had
    FROM diff
    WHERE abs(diff.amount) >= 0.005
    GROUP BY diff.line_id
  LOOP
    SELECT t.reservation_id INTO res FROM public.reservation_line_totals t WHERE t.line_id = ln.line_id LIMIT 1;
    IF res IS NULL THEN
      SELECT l.reservation_id INTO res FROM public.ledger_lines l WHERE l.line_id = ln.line_id AND l.reservation_id IS NOT NULL LIMIT 1;
    END IF;
    SELECT r2.ref INTO rref FROM public.reservations r2 WHERE r2.id = res;
    -- tag every line with its booking, so statements can show it
    SELECT jsonb_agg(x || CASE WHEN res IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('reservation', res) END)
      INTO lines FROM jsonb_array_elements(ln.lines) x;
    IF ops_private.ledger_insert(
         CASE WHEN ln.on_books THEN coalesce(ln.rdate, ops_private.ledger_today()) ELSE ops_private.ledger_today() END,
         'recognition', NULL, ln.line_id, res,
         CASE WHEN ln.had THEN 'تسوية إيراد/تكلفة حجز ' ELSE 'إيراد وتكلفة حجز ' END || coalesce(rref, ''),
         lines) IS NOT NULL THEN
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- ───────────────────────── chart of accounts: list & save ─────────────────────────
CREATE FUNCTION ops_private.ledger_require(_manage boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _manage AND NOT public.access_can('ledger.manage') THEN
    RAISE EXCEPTION 'تعديل الدفاتر للحسابات بس' USING ERRCODE = '42501';
  END IF;
  IF NOT public.access_can('finance.view') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الدفاتر' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION ops_private.ledger_accounts_list(_to date, _currency text)
RETURNS TABLE(id uuid, code text, name text, type text, parent_id uuid, is_group boolean, system_key text,
              is_cash boolean, is_active boolean, notes text, balance numeric, lines integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT a.id, a.code, a.name, a.type, a.parent_id, a.is_group, a.system_key, a.cash_account_id IS NOT NULL,
         a.is_active, a.notes,
         coalesce(sum(l.debit - l.credit), 0)::numeric, count(l.id)::int
  FROM public.ledger_accounts a
  LEFT JOIN (public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id AND e.entry_date <= coalesce(_to, 'infinity'::date))
         ON l.account_id = a.id AND l.currency = coalesce(_currency, 'EGP')
  GROUP BY a.id
  ORDER BY a.code;
END $$;

CREATE FUNCTION ops_private.ledger_account_save(p jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a public.ledger_accounts; par public.ledger_accounts; nid uuid; bal numeric;
        _name text := btrim(coalesce(p->>'name', '')); _code text := btrim(coalesce(p->>'code', ''));
BEGIN
  PERFORM ops_private.ledger_require(true);
  IF _name = '' THEN RAISE EXCEPTION 'اكتب اسم الحساب' USING ERRCODE = '22023'; END IF;
  IF _code !~ '^[0-9]{1,8}$' THEN RAISE EXCEPTION 'كود الحساب أرقام بس (لحد 8 أرقام)' USING ERRCODE = '22023'; END IF;

  IF p ? 'id' AND nullif(p->>'id', '') IS NOT NULL THEN
    SELECT * INTO a FROM public.ledger_accounts WHERE id = (p->>'id')::uuid FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'الحساب غير موجود'; END IF;
    IF a.cash_account_id IS NOT NULL AND _name <> a.name THEN
      RAISE EXCEPTION 'اسم حساب الخزنة/البنك بيتغير من «الخزن والحسابات البنكية»' USING ERRCODE = '22023';
    END IF;
    IF a.system_key IS NOT NULL AND _code <> a.code THEN
      RAISE EXCEPTION 'ده حساب أساسي في السيستم: ممكن تغيّر اسمه بس' USING ERRCODE = '22023';
    END IF;
    IF coalesce((p->>'is_active')::boolean, true) = false AND a.is_active THEN
      IF a.system_key IS NOT NULL OR a.cash_account_id IS NOT NULL THEN
        RAISE EXCEPTION 'الحساب ده أساسي ومينفعش يتوقف' USING ERRCODE = '22023';
      END IF;
      SELECT coalesce(sum(debit - credit), 0) INTO bal FROM public.ledger_lines WHERE account_id = a.id;
      IF bal <> 0 THEN RAISE EXCEPTION 'الحساب عليه رصيد % — صفّره بقيد الأول', bal USING ERRCODE = '22023'; END IF;
      IF EXISTS (SELECT 1 FROM public.ledger_accounts c WHERE c.parent_id = a.id AND c.is_active) THEN
        RAISE EXCEPTION 'وقّف الحسابات اللي تحته الأول' USING ERRCODE = '22023';
      END IF;
    END IF;
    UPDATE public.ledger_accounts SET name = _name, code = _code,
      notes = left(coalesce(p->>'notes', a.notes), 500),
      is_active = coalesce((p->>'is_active')::boolean, a.is_active)
    WHERE id = a.id;
    RETURN a.id;
  END IF;

  SELECT * INTO par FROM public.ledger_accounts WHERE id = nullif(p->>'parent_id', '')::uuid;
  IF NOT FOUND OR NOT par.is_group THEN RAISE EXCEPTION 'اختار المجموعة اللي الحساب تحتها' USING ERRCODE = '22023'; END IF;
  IF par.system_key IN ('cash', 'cash_cashbox', 'cash_bank', 'cash_other') THEN
    RAISE EXCEPTION 'الخزن والبنوك بتتضاف من «الخزن والحسابات البنكية» وبتظهر هنا لوحدها' USING ERRCODE = '22023';
  END IF;
  IF NOT starts_with(_code, regexp_replace(par.code, '0+$', '')) THEN
    RAISE EXCEPTION 'كود الحساب لازم يبدأ بكود المجموعة (%)', par.code USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = _code) THEN
    RAISE EXCEPTION 'الكود % مستخدم', _code USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, notes, created_by)
  VALUES (_code, _name, par.type, par.id, coalesce((p->>'is_group')::boolean, false),
          left(coalesce(p->>'notes', ''), 500), auth.uid())
  RETURNING id INTO nid;
  RETURN nid;
END $$;

-- ───────────────────────── manual entries ─────────────────────────
-- _lines: [{account, debit, credit, party?, memo?}]
CREATE FUNCTION ops_private.ledger_manual_entry(_key uuid, _date date, _memo text, _currency text, _lines jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE eid uuid; bad text; dsum numeric; csum numeric; x jsonb := '[]'; l jsonb; a public.ledger_accounts;
BEGIN
  PERFORM ops_private.ledger_require(true);
  SELECT id INTO eid FROM public.ledger_entries WHERE idempotency_key = _key;
  IF eid IS NOT NULL THEN RETURN eid; END IF;
  IF _date IS NULL THEN RAISE EXCEPTION 'اختار تاريخ القيد' USING ERRCODE = '22023'; END IF;
  IF _date < ops_private.ledger_open_from() THEN
    RAISE EXCEPTION 'الفترة دي مقفولة لحد %', ops_private.ledger_open_from() - 1 USING ERRCODE = '22023';
  END IF;
  IF _date > ops_private.ledger_today() + 31 THEN RAISE EXCEPTION 'تاريخ القيد بعيد قوي' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(_memo, ''))) = 0 THEN RAISE EXCEPTION 'اكتب بيان القيد' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) < 2 THEN
    RAISE EXCEPTION 'القيد محتاج سطرين على الأقل' USING ERRCODE = '22023';
  END IF;
  FOR l IN SELECT * FROM jsonb_array_elements(_lines) LOOP
    SELECT * INTO a FROM public.ledger_accounts WHERE id = nullif(l->>'account', '')::uuid;
    IF NOT FOUND THEN RAISE EXCEPTION 'اختار حساب لكل سطر' USING ERRCODE = '22023'; END IF;
    IF a.is_group THEN RAISE EXCEPTION '«%» مجموعة — اختار حساب تحتها', a.name USING ERRCODE = '22023'; END IF;
    IF NOT a.is_active THEN RAISE EXCEPTION '«%» متوقف', a.name USING ERRCODE = '22023'; END IF;
    IF a.cash_account_id IS NOT NULL THEN
      RAISE EXCEPTION 'حركة «%» بتتسجل بسند قبض/صرف أو تحويل عشان رصيد الخزنة يفضل مظبوط', a.name USING ERRCODE = '22023';
    END IF;
    IF coalesce((l->>'debit')::numeric, 0) < 0 OR coalesce((l->>'credit')::numeric, 0) < 0
       OR (coalesce((l->>'debit')::numeric, 0) > 0 AND coalesce((l->>'credit')::numeric, 0) > 0) THEN
      RAISE EXCEPTION 'كل سطر يا مدين يا دائن' USING ERRCODE = '22023';
    END IF;
    IF a.system_key IN ('customers', 'suppliers') AND nullif(l->>'party', '') IS NULL THEN
      RAISE EXCEPTION 'اختار العميل/المورد في سطر «%»', a.name USING ERRCODE = '22023';
    END IF;
    x := x || ops_private.ledger_line(a.id, coalesce((l->>'debit')::numeric, 0) - coalesce((l->>'credit')::numeric, 0),
                                      coalesce(_currency, 'EGP'), nullif(l->>'party', '')::uuid, NULL, NULL, coalesce(l->>'memo', ''));
  END LOOP;
  SELECT sum(coalesce((l->>'debit')::numeric, 0)), sum(coalesce((l->>'credit')::numeric, 0))
    INTO dsum, csum FROM jsonb_array_elements(_lines) l;
  IF round(dsum, 2) <> round(csum, 2) THEN
    RAISE EXCEPTION 'القيد مش متوازن: مدين % ≠ دائن %', dsum, csum USING ERRCODE = '22023';
  END IF;
  IF dsum = 0 THEN RAISE EXCEPTION 'القيد فاضي' USING ERRCODE = '22023'; END IF;
  RETURN ops_private.ledger_insert(_date, 'manual', NULL, NULL, NULL, btrim(_memo), x, _key);
END $$;

CREATE FUNCTION ops_private.ledger_reverse(_entry uuid, _date date, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE e public.ledger_entries; x jsonb; nid uuid;
BEGIN
  PERFORM ops_private.ledger_require(true);
  SELECT * INTO e FROM public.ledger_entries WHERE id = _entry FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'القيد غير موجود'; END IF;
  IF e.source <> 'manual' THEN
    RAISE EXCEPTION 'القيد ده اتعمل لوحده من السيستم — اعكسه من مكانه (السند أو الحجز)' USING ERRCODE = '22023';
  END IF;
  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN
    RAISE EXCEPTION 'القيد ده معكوس قبل كده' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب سبب العكس' USING ERRCODE = '22023'; END IF;
  IF coalesce(_date, ops_private.ledger_today()) < ops_private.ledger_open_from() THEN
    RAISE EXCEPTION 'الفترة دي مقفولة' USING ERRCODE = '22023';
  END IF;
  SELECT jsonb_agg(ops_private.ledger_line(l.account_id, l.credit - l.debit, l.currency, l.party_id, l.reservation_id, l.line_id, l.memo))
    INTO x FROM public.ledger_lines l WHERE l.entry_id = e.id;
  nid := ops_private.ledger_insert(coalesce(_date, ops_private.ledger_today()), 'manual', NULL, NULL, NULL,
                                   'عكس القيد ' || e.ref || ' — ' || btrim(_reason), x, NULL, e.id);
  UPDATE public.ledger_entries SET reversed_by = nid WHERE id = e.id;
  RETURN nid;
END $$;

CREATE FUNCTION ops_private.ledger_lock(_date date) RETURNS date
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM ops_private.ledger_require(true);
  IF _date IS NOT NULL AND _date >= ops_private.ledger_today() THEN
    RAISE EXCEPTION 'تقدر تقفل لحد امبارح بس' USING ERRCODE = '22023';
  END IF;
  -- bring everything in before closing, so nothing that happened in the period is pushed after it
  PERFORM ops_private.ledger_sync();
  UPDATE public.ledger_settings SET lock_date = _date, updated_at = now(), updated_by = auth.uid();
  RETURN _date;
END $$;

-- ───────────────────────── reads ─────────────────────────
CREATE FUNCTION ops_private.ledger_entries_list(_from date, _to date, _q text, _source text, _account uuid, _limit int)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q text := nullif(btrim(coalesce(_q, '')), '');
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.entry_date DESC, z.ref DESC) FROM (
      SELECT e.id, e.ref, e.entry_date, e.source, e.memo, e.document_id, d.ref AS document_ref,
             e.reservation_id, r.ref AS reservation_ref, e.reversal_of, e.reversed_by, e.created_at,
             p.full_name AS created_by_name,
             (SELECT jsonb_agg(jsonb_build_object('account_id', l.account_id, 'code', a.code, 'name', a.name,
                       'party_id', l.party_id, 'party_name', pt.name, 'currency', l.currency,
                       'debit', l.debit, 'credit', l.credit, 'memo', l.memo) ORDER BY l.debit DESC, l.id)
                FROM public.ledger_lines l JOIN public.ledger_accounts a ON a.id = l.account_id
                LEFT JOIN public.parties pt ON pt.id = l.party_id WHERE l.entry_id = e.id) AS lines,
             (SELECT sum(l.debit) FROM public.ledger_lines l WHERE l.entry_id = e.id) AS total
      FROM public.ledger_entries e
      LEFT JOIN public.fin_documents d ON d.id = e.document_id
      LEFT JOIN public.reservations r ON r.id = e.reservation_id
      LEFT JOIN public.profiles p ON p.id = e.created_by
      WHERE e.entry_date BETWEEN coalesce(_from, '-infinity'::date) AND coalesce(_to, 'infinity'::date)
        AND (_source IS NULL OR _source = '' OR e.source = _source)
        AND (_account IS NULL OR EXISTS (SELECT 1 FROM public.ledger_lines l WHERE l.entry_id = e.id AND l.account_id = _account))
        AND (q IS NULL OR e.ref ILIKE '%' || q || '%' OR e.memo ILIKE '%' || q || '%' OR d.ref ILIKE '%' || q || '%'
             OR r.ref ILIKE '%' || q || '%'
             OR EXISTS (SELECT 1 FROM public.ledger_lines l JOIN public.parties pt ON pt.id = l.party_id
                        WHERE l.entry_id = e.id AND pt.name ILIKE '%' || q || '%'))
      ORDER BY e.entry_date DESC, e.ref DESC
      LIMIT least(coalesce(_limit, 300), 2000)
    ) z), '[]'::jsonb);
END $$;

-- one account's movements with the opening balance (party / booking on every line)
CREATE FUNCTION ops_private.ledger_account_lines(_account uuid, _from date, _to date, _currency text, _party uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ids uuid[]; opening numeric;
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  -- a group shows everything under it
  WITH RECURSIVE t AS (SELECT id FROM public.ledger_accounts WHERE id = _account
                       UNION ALL SELECT c.id FROM public.ledger_accounts c JOIN t ON c.parent_id = t.id)
  SELECT array_agg(id) INTO ids FROM t;
  SELECT coalesce(sum(l.debit - l.credit), 0) INTO opening
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  WHERE l.account_id = ANY(ids) AND l.currency = coalesce(_currency, 'EGP')
    AND (_party IS NULL OR l.party_id = _party) AND e.entry_date < coalesce(_from, '-infinity'::date);
  RETURN jsonb_build_object('opening', opening, 'lines', coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.entry_date, z.ref, z.id) FROM (
      SELECT l.id, e.id AS entry_id, e.ref, e.entry_date, e.source, e.memo AS entry_memo, l.memo,
             a.code, a.name AS account_name, l.party_id, pt.name AS party_name,
             l.reservation_id, r.ref AS reservation_ref, d.ref AS document_ref, l.debit, l.credit
      FROM public.ledger_lines l
      JOIN public.ledger_entries e ON e.id = l.entry_id
      JOIN public.ledger_accounts a ON a.id = l.account_id
      LEFT JOIN public.parties pt ON pt.id = l.party_id
      LEFT JOIN public.reservations r ON r.id = l.reservation_id
      LEFT JOIN public.fin_documents d ON d.id = e.document_id
      WHERE l.account_id = ANY(ids) AND l.currency = coalesce(_currency, 'EGP')
        AND (_party IS NULL OR l.party_id = _party)
        AND e.entry_date BETWEEN coalesce(_from, '-infinity'::date) AND coalesce(_to, 'infinity'::date)
      ORDER BY e.entry_date, e.ref, l.id
      LIMIT 5000
    ) z), '[]'::jsonb));
END $$;

-- trial balance per leaf account: opening (before _from), period debit/credit, closing
CREATE FUNCTION ops_private.ledger_trial_balance(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, opening numeric, debit numeric, credit numeric, closing numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT l.account_id,
         coalesce(sum(l.debit - l.credit) FILTER (WHERE e.entry_date < coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(l.debit) FILTER (WHERE e.entry_date >= coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(l.credit) FILTER (WHERE e.entry_date >= coalesce(_from, '-infinity'::date)), 0)::numeric,
         coalesce(sum(l.debit - l.credit), 0)::numeric
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  WHERE l.currency = coalesce(_currency, 'EGP') AND e.entry_date <= coalesce(_to, 'infinity'::date)
  GROUP BY l.account_id;
END $$;

-- net movement per account per month (income statement by month)
CREATE FUNCTION ops_private.ledger_monthly(_from date, _to date, _currency text)
RETURNS TABLE(account_id uuid, month date, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  SELECT l.account_id, date_trunc('month', e.entry_date)::date, sum(l.debit - l.credit)::numeric
  FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
  JOIN public.ledger_accounts a ON a.id = l.account_id
  WHERE l.currency = coalesce(_currency, 'EGP') AND a.type IN ('revenue', 'cost', 'expense')
    AND e.entry_date BETWEEN _from AND _to
  GROUP BY 1, 2;
END $$;

-- customers / suppliers split by direction at a date (owed to us vs advances)
CREATE FUNCTION ops_private.ledger_party_split(_to date, _currency text)
RETURNS TABLE(account text, side text, parties integer, amount numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  PERFORM ops_private.ledger_sync();
  RETURN QUERY
  WITH b AS (
    SELECT a.system_key AS k, l.party_id, sum(l.debit - l.credit) AS bal
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id
    JOIN public.ledger_accounts a ON a.id = l.account_id
    WHERE a.system_key IN ('customers', 'suppliers') AND l.currency = coalesce(_currency, 'EGP')
      AND e.entry_date <= coalesce(_to, 'infinity'::date)
    GROUP BY 1, 2
  )
  SELECT b.k, CASE WHEN b.bal > 0 THEN 'debit' ELSE 'credit' END, count(*)::int, sum(b.bal)::numeric
  FROM b WHERE abs(b.bal) >= 0.005 GROUP BY 1, 2;
END $$;

-- profit per booking (from the booking itself, so future trips show too)
CREATE FUNCTION ops_private.booking_profit(_from date, _to date)
RETURNS TABLE(reservation_id uuid, ref text, status text, customer_id uuid, customer_name text, created_by_name text,
              start_date date, end_date date, kinds text[], currency text, sell numeric, cost numeric,
              missing_cost integer, paid numeric, supplier_paid numeric, is_demo boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
#variable_conflict use_column
BEGIN
  PERFORM ops_private.ledger_require();
  RETURN QUERY
  WITH l AS (
    SELECT t.reservation_id AS rid, t.currency::text AS cur, t.line_kind, t.status AS lstatus, t.sell_total, t.cost_total,
           coalesce(s.check_in, tr.service_date, e.service_date) AS sdate,
           coalesce(s.check_out, tr.service_date, e.service_date) AS edate,
           CASE WHEN t.line_kind = 'extra' THEN coalesce(nullif(e.service_kind, ''), 'service') ELSE t.line_kind END AS k
    FROM public.reservation_line_totals t
    LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
    LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
    LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
  ), g AS (
    SELECT l.rid, l.cur, min(l.sdate) AS sd, max(l.edate) AS ed,
           array_agg(DISTINCT l.k) FILTER (WHERE l.lstatus <> 'cancelled') AS ks,
           sum(coalesce(l.sell_total, 0)) AS sell, sum(coalesce(l.cost_total, 0)) AS cost,
           count(*) FILTER (WHERE l.cost_total IS NULL AND coalesce(l.sell_total, 0) <> 0)::int AS miss
    FROM l GROUP BY l.rid, l.cur
  )
  SELECT r.id, r.ref, r.status, r.customer_party_id, cp.name, pr.full_name, g.sd, g.ed, coalesce(g.ks, '{}'), g.cur,
         g.sell, g.cost, g.miss,
         coalesce((SELECT sum(fa.amount) FROM public.fin_allocations fa WHERE fa.reservation_id = r.id AND fa.currency = g.cur
                     AND fa.status = 'active' AND fa.side IN ('customer', 'direct')), 0),
         coalesce((SELECT sum(fa.amount) FROM public.fin_allocations fa WHERE fa.reservation_id = r.id AND fa.currency = g.cur
                     AND fa.status = 'active' AND fa.side IN ('supplier', 'direct')), 0),
         coalesce(cp.is_demo, false)
  FROM g
  JOIN public.reservations r ON r.id = g.rid
  LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
  LEFT JOIN public.profiles pr ON pr.id = r.created_by
  WHERE r.status <> 'draft'
    AND g.sd BETWEEN coalesce(_from, '-infinity'::date) AND coalesce(_to, 'infinity'::date)
  ORDER BY g.sd DESC, r.ref DESC;
END $$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.ledger_accounts_list(_to date DEFAULT NULL, _currency text DEFAULT 'EGP')
RETURNS TABLE(id uuid, code text, name text, type text, parent_id uuid, is_group boolean, system_key text,
              is_cash boolean, is_active boolean, notes text, balance numeric, lines integer)
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT * FROM ops_private.ledger_accounts_list(_to, _currency) $$;

CREATE FUNCTION public.ledger_account_save(p jsonb) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.ledger_account_save(p) $$;

CREATE FUNCTION public.ledger_manual_entry(_key uuid, _date date, _memo text, _currency text, _lines jsonb) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.ledger_manual_entry(_key, _date, _memo, _currency, _lines) $$;

CREATE FUNCTION public.ledger_reverse(_entry uuid, _date date, _reason text) RETURNS uuid
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.ledger_reverse(_entry, _date, _reason) $$;

CREATE FUNCTION public.ledger_lock(_date date) RETURNS date
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.ledger_lock(_date) $$;

CREATE FUNCTION public.ledger_entries_list(_from date DEFAULT NULL, _to date DEFAULT NULL, _q text DEFAULT NULL,
                                           _source text DEFAULT NULL, _account uuid DEFAULT NULL, _limit int DEFAULT 300)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.ledger_entries_list(_from, _to, _q, _source, _account, _limit) $$;

CREATE FUNCTION public.ledger_account_lines(_account uuid, _from date DEFAULT NULL, _to date DEFAULT NULL,
                                            _currency text DEFAULT 'EGP', _party uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.ledger_account_lines(_account, _from, _to, _currency, _party) $$;

CREATE FUNCTION public.ledger_trial_balance(_from date DEFAULT NULL, _to date DEFAULT NULL, _currency text DEFAULT 'EGP')
RETURNS TABLE(account_id uuid, opening numeric, debit numeric, credit numeric, closing numeric)
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT * FROM ops_private.ledger_trial_balance(_from, _to, _currency) $$;

CREATE FUNCTION public.ledger_monthly(_from date, _to date, _currency text DEFAULT 'EGP')
RETURNS TABLE(account_id uuid, month date, amount numeric)
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT * FROM ops_private.ledger_monthly(_from, _to, _currency) $$;

CREATE FUNCTION public.ledger_party_split(_to date DEFAULT NULL, _currency text DEFAULT 'EGP')
RETURNS TABLE(account text, side text, parties integer, amount numeric)
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT * FROM ops_private.ledger_party_split(_to, _currency) $$;

CREATE FUNCTION public.booking_profit(_from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS TABLE(reservation_id uuid, ref text, status text, customer_id uuid, customer_name text, created_by_name text,
              start_date date, end_date date, kinds text[], currency text, sell numeric, cost numeric,
              missing_cost integer, paid numeric, supplier_paid numeric, is_demo boolean)
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT * FROM ops_private.booking_profit(_from, _to) $$;

CREATE FUNCTION public.ledger_settings_get() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT jsonb_build_object('lock_date', lock_date, 'updated_at', updated_at) FROM public.ledger_settings $$;

-- internal helpers: nobody calls them directly
REVOKE ALL ON FUNCTION ops_private.ledger_immutable(), ops_private.ledger_balanced(), ops_private.ledger_key(text),
  ops_private.ledger_open_from(), ops_private.ledger_cash_account(uuid),
  ops_private.ledger_insert(date, text, uuid, uuid, uuid, text, jsonb, uuid, uuid),
  ops_private.ledger_post_document(uuid), ops_private.ledger_targets(), ops_private.ledger_sync(),
  ops_private.ledger_require(boolean)
FROM PUBLIC, anon, authenticated;

-- entry points: the public wrappers and the private functions they call
REVOKE ALL ON FUNCTION
  ops_private.ledger_accounts_list(date, text), ops_private.ledger_account_save(jsonb),
  ops_private.ledger_manual_entry(uuid, date, text, text, jsonb), ops_private.ledger_reverse(uuid, date, text),
  ops_private.ledger_lock(date), ops_private.ledger_entries_list(date, date, text, text, uuid, int),
  ops_private.ledger_account_lines(uuid, date, date, text, uuid), ops_private.ledger_trial_balance(date, date, text),
  ops_private.ledger_monthly(date, date, text), ops_private.ledger_party_split(date, text), ops_private.booking_profit(date, date),
  public.ledger_accounts_list(date, text), public.ledger_account_save(jsonb),
  public.ledger_manual_entry(uuid, date, text, text, jsonb), public.ledger_reverse(uuid, date, text),
  public.ledger_lock(date), public.ledger_entries_list(date, date, text, text, uuid, int),
  public.ledger_account_lines(uuid, date, date, text, uuid), public.ledger_trial_balance(date, date, text),
  public.ledger_monthly(date, date, text), public.ledger_party_split(date, text), public.booking_profit(date, date),
  public.ledger_settings_get()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.ledger_accounts_list(date, text), ops_private.ledger_account_save(jsonb),
  ops_private.ledger_manual_entry(uuid, date, text, text, jsonb), ops_private.ledger_reverse(uuid, date, text),
  ops_private.ledger_lock(date), ops_private.ledger_entries_list(date, date, text, text, uuid, int),
  ops_private.ledger_account_lines(uuid, date, date, text, uuid), ops_private.ledger_trial_balance(date, date, text),
  ops_private.ledger_monthly(date, date, text), ops_private.ledger_party_split(date, text), ops_private.booking_profit(date, date),
  public.ledger_accounts_list(date, text), public.ledger_account_save(jsonb),
  public.ledger_manual_entry(uuid, date, text, text, jsonb), public.ledger_reverse(uuid, date, text),
  public.ledger_lock(date), public.ledger_entries_list(date, date, text, text, uuid, int),
  public.ledger_account_lines(uuid, date, date, text, uuid), public.ledger_trial_balance(date, date, text),
  public.ledger_monthly(date, date, text), public.ledger_party_split(date, text), public.booking_profit(date, date),
  public.ledger_settings_get()
TO authenticated;
