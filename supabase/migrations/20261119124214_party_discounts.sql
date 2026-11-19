-- «خصم من المدير العام» on a customer's or a supplier's whole account (owner 2026-11-19): only the general manager,
-- with a reason, up to what is owed. A separate line — booking prices, profits per booking and commissions stay as
-- they are. Booked like the customer/supplier netting, through the internal NET-<CUR> account whose balance stays 0:
--   customer: receipt (method gm_discount) allocated to his owing bookings, oldest trip first
--             + expense on 6950 «خصومات مسموح بها للعملاء»  → Dr discounts allowed / Cr customers
--   supplier: supplier payment (method gm_discount) allocated to what we owe him, oldest booking first
--             + other income on 4930 «خصومات مكتسبة من الموردين» → Dr suppliers / Cr discounts received
-- Every discount is kept in party_discounts (no edits; the app has no write grants). Additions only.

INSERT INTO public.payment_methods(code, name_ar, kind, is_active, sort_order)
SELECT 'gm_discount', 'خصم من المدير العام', 'other', true, 95
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'gm_discount');

INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, is_active, notes)
SELECT '6950', 'خصومات مسموح بها للعملاء', 'expense', (SELECT id FROM public.ledger_accounts WHERE code = '6'), false,
       'disc_allowed', true, 'خصم المدير العام على حساب العميل'
WHERE NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'disc_allowed');
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, is_active, notes)
SELECT '4930', 'خصومات مكتسبة من الموردين', 'revenue', (SELECT id FROM public.ledger_accounts WHERE code = '4'), false,
       'disc_received', true, 'خصم المدير العام على حساب المورد'
WHERE NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'disc_received');

CREATE TABLE IF NOT EXISTS public.party_discounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  side text NOT NULL CHECK (side IN ('customer', 'supplier')),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  pair_document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  items jsonb NOT NULL DEFAULT '[]',
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.party_discounts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_discounts FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS party_discounts_party_idx ON public.party_discounts(party_id, side, created_at);

CREATE OR REPLACE FUNCTION ops_private.party_discounts_guard() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'خصومات المدير العام مابتتعدلش' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER party_discounts_guard BEFORE UPDATE ON public.party_discounts
  FOR EACH ROW EXECUTE FUNCTION ops_private.party_discounts_guard();

CREATE OR REPLACE FUNCTION fin_private.gm_discount_method() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT id FROM public.payment_methods WHERE code = 'gm_discount'
$$;

/** What the customer still owes us, booking by booking (oldest trip first). */
CREATE OR REPLACE FUNCTION ops_private.customer_open_dues(_party uuid, _currency text)
RETURNS TABLE(reservation_id uuid, ref text, owed numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT b.reservation_id, r.ref, m.due - m.paid
  FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
  CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
  WHERE r.customer_party_id = _party AND m.currency = _currency AND b.stage <> 'cancelled' AND r.status <> 'draft'
    AND m.due - m.paid > 0
  ORDER BY ops_private.hb_start(b.reservation_id), r.created_at
$$;

CREATE OR REPLACE FUNCTION ops_private.party_discount_add(_key uuid, _party uuid, _side text, _currency text,
                                                          _amount numeric, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; acc public.cash_accounts; m uuid := fin_private.gm_discount_method(); cur text := upper(btrim(coalesce(_currency, '')));
        why text := btrim(coalesce(_reason, '')); amt numeric := round(coalesce(_amount, 0), 2); owed numeric; left_amt numeric; x numeric;
        d public.fin_documents; pair public.fin_documents; due record; items jsonb := '[]'; ex public.party_discounts;
        pkey uuid := md5(_key::text || ':pair')::uuid;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الخصم على حساب العميل أو المورد للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.party_discounts WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  IF _side NOT IN ('customer', 'supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الخصم' USING ERRCODE = '23514'; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب مبلغ الخصم' USING ERRCODE = '23514'; END IF;
  IF cur !~ '^[A-Z]{3}$' THEN RAISE EXCEPTION 'العملة غير صالحة' USING ERRCODE = '22023'; END IF;
  p := fin_private.lock_party(_party, NULL);
  IF _side = 'customer' THEN
    SELECT coalesce(sum(o.owed), 0) INTO owed FROM ops_private.customer_open_dues(p.id, cur) o;
  ELSE
    SELECT coalesce(sum(o.owed), 0) INTO owed FROM ops_private.supplier_open_dues(p.id, cur) o;
  END IF;
  IF owed <= 0 THEN
    RAISE EXCEPTION '%', CASE _side WHEN 'customer' THEN 'العميل مش عليه فلوس بالعملة دي' ELSE 'مفيش علينا فلوس للمورد ده بالعملة دي' END
      USING ERRCODE = '23514';
  END IF;
  IF amt > owed THEN
    RAISE EXCEPTION 'الخصم (% %) أكبر من المستحق (% %)', amt, cur, owed, cur USING ERRCODE = '23514';
  END IF;

  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-' || cur;
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-' || cur, 'حساب المقاصة الداخلي (' || cur || ')', 'bank', cur, 'حساب داخلي للمقاصة بين العميل والمورد؛ رصيده صفر دائمًا')
    RETURNING * INTO acc;
  END IF;
  acc := fin_private.lock_account(acc.id);
  PERFORM set_config('vx.sys_alloc', 'on', true);
  left_amt := amt;

  IF _side = 'customer' THEN
    d := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, acc.id, NULL, m, cur, amt, ops_private.hb_today(),
                                '', '', why, '', '[]', NULL);
    PERFORM fin_private.move(d.id, acc, 1::smallint, amt, d.doc_date);
    INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                     notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
    VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, cur, amt, d.doc_date, '', left(p.name, 200),
            'خصم من المدير العام للعميل ' || p.name || ' (' || d.ref || '): ' || why, 'خصم مسموح به', '[]', pkey, now(), auth.uid(),
            ops_private.ledger_key('disc_allowed'), '')
    RETURNING * INTO pair;
    PERFORM fin_private.move(pair.id, acc, (-1)::smallint, amt, pair.doc_date);
    FOR due IN SELECT * FROM ops_private.customer_open_dues(p.id, cur) LOOP
      EXIT WHEN left_amt <= 0;
      x := least(left_amt, due.owed);
      PERFORM fin_private.alloc(d, due.reservation_id, x, 'خصم من المدير العام');
      items := items || jsonb_build_object('reservation_id', due.reservation_id, 'ref', due.ref, 'amount', x);
      left_amt := left_amt - x;
    END LOOP;
  ELSE
    -- money «in» first (other income), then «out» to the supplier: the internal account never goes below 0
    pair := ops_private.other_income_insert(pkey, acc, ops_private.ledger_key('disc_received'), NULL, amt, ops_private.hb_today(), p.name,
              'خصم من المدير العام من المورد ' || p.name || ': ' || why, '', 'خصم مكتسب من مورد');
    d := fin_private.insert_doc(_key, 'supplier_payment', 'posted', p.id, NULL, acc.id, NULL, m, cur, amt, ops_private.hb_today(),
                                '', '', why, '', '[]', NULL);
    PERFORM fin_private.move(d.id, acc, (-1)::smallint, amt, d.doc_date);
    FOR due IN SELECT * FROM ops_private.supplier_open_dues(p.id, cur) LOOP
      EXIT WHEN left_amt <= 0;
      x := least(left_amt, due.owed);
      PERFORM fin_private.alloc(d, due.reservation_id, x, 'خصم من المدير العام');
      items := items || jsonb_build_object('reservation_id', due.reservation_id, 'ref', due.ref, 'amount', x);
      left_amt := left_amt - x;
    END LOOP;
  END IF;

  INSERT INTO public.party_discounts(idempotency_key, party_id, side, currency, amount, reason, document_id, pair_document_id, items)
  VALUES (_key, p.id, _side, cur, amt, why, d.id, pair.id, items) RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_discount', 'parties', p.id,
          jsonb_build_object('side', _side, 'amount', amt, 'currency', cur, 'reason', why, 'document', d.ref, 'items', items));
  RETURN to_jsonb(ex) || jsonb_build_object('duplicate', false, 'ref', d.ref);
END $$;

CREATE OR REPLACE FUNCTION ops_private.party_discounts_list(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_add', public.access_can('transfer_requests.approve'),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'side', x.side, 'currency', x.currency, 'amount', x.amount,
                       'reason', x.reason, 'ref', d.ref, 'items', x.items, 'created_at', x.created_at,
                       'by', (SELECT full_name FROM public.profiles WHERE id = x.created_by)) ORDER BY x.created_at DESC), '[]')
              FROM public.party_discounts x JOIN public.fin_documents d ON d.id = x.document_id WHERE x.party_id = _party),
    'owed', (SELECT coalesce(jsonb_agg(jsonb_build_object('side', s.side, 'currency', s.currency, 'owed', s.owed)), '[]') FROM (
              SELECT 'customer' side, c.currency, sum(o.owed) owed
                FROM (SELECT DISTINCT t.currency FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                       WHERE r.customer_party_id = _party) c
                CROSS JOIN LATERAL ops_private.customer_open_dues(_party, c.currency) o GROUP BY c.currency
              UNION ALL
              SELECT 'supplier', c.currency, sum(o.owed)
                FROM (SELECT DISTINCT t.currency FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party) c
                CROSS JOIN LATERAL ops_private.supplier_open_dues(_party, c.currency) o
               WHERE public.access_can('supplier_costs.view') GROUP BY c.currency) s));
END $$;

CREATE OR REPLACE FUNCTION public.party_discount_add(_key uuid, _party uuid, _side text, _currency text, _amount numeric, _reason text)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.party_discount_add(_key, _party, _side, _currency, _amount, _reason) $$;
CREATE OR REPLACE FUNCTION public.party_discounts_list(_party uuid)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.party_discounts_list(_party) $$;
REVOKE ALL ON FUNCTION ops_private.party_discount_add(uuid, uuid, text, text, numeric, text), ops_private.party_discounts_list(uuid),
  public.party_discount_add(uuid, uuid, text, text, numeric, text), public.party_discounts_list(uuid),
  ops_private.customer_open_dues(uuid, text), fin_private.gm_discount_method() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_discount_add(uuid, uuid, text, text, numeric, text), ops_private.party_discounts_list(uuid),
  public.party_discount_add(uuid, uuid, text, text, numeric, text), public.party_discounts_list(uuid) TO authenticated;

-- the running statement names it «خصم من المدير العام» instead of «سند قبض / سند صرف»
DO $do$
DECLARE s text := pg_get_functiondef('fin_private.statement_entries'::regproc); n text;
BEGIN
  n := replace(s, $x$concat_ws(' — ', CASE d.kind WHEN 'receipt' THEN 'سند قبض'$x$,
                  $x$concat_ws(' — ', CASE WHEN d.payment_method_id = fin_private.gm_discount_method() THEN 'خصم من المدير العام' ELSE CASE d.kind WHEN 'receipt' THEN 'سند قبض'$x$);
  n := replace(n, $x$concat_ws(' — ', CASE d.kind WHEN 'supplier_payment' THEN 'سند صرف'$x$,
                  $x$concat_ws(' — ', CASE WHEN d.payment_method_id = fin_private.gm_discount_method() THEN 'خصم من المدير العام' ELSE CASE d.kind WHEN 'supplier_payment' THEN 'سند صرف'$x$);
  IF (length(n) - length(replace(n, 'gm_discount_method()', ''))) / length('gm_discount_method()') <> 2 THEN
    RAISE EXCEPTION 'statement_entries labels';
  END IF;
  n := replace(n, $x$ELSE 'عكس ' || o.ref END,
                   nullif(d.transfer_ref,'')$x$, $x$ELSE 'عكس ' || o.ref END END,
                   nullif(d.transfer_ref,'')$x$);
  IF (length(n) - length(replace(n, 'o.ref END END', ''))) / length('o.ref END END') <> 2 THEN
    RAISE EXCEPTION 'statement_entries ends';
  END IF;
  EXECUTE n;
END $do$;
