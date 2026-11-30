-- Customers who withhold 3% from US (owner 2026-11-30): the customer transfers 97.37 instead of 100 and gives the
-- tax authority 2.63 for us. Owner's choices: recorded from the booking's payment form (a tick «العميل خصم 3%») AND a
-- button on the booking; counted at once (the booking closes in full); the booking team may record it too; the
-- customer page shows the total only.
-- Booked like the GM discount, through the internal NET-WHT-<CUR> account whose balance stays 0:
--   receipt (method cust_wht) allocated to the booking  → Dr NET / Cr 1200 customers
--   expense on 1270 «ضرائب خصمها العملاء لصالحنا»       → Dr 1270 / Cr NET
--   = Dr 1270 (an asset: tax already paid for us, it comes off our own tax later) / Cr 1200. Not an expense.
-- Additions only: no existing function is changed.

INSERT INTO public.payment_methods(code, name_ar, kind, is_active, sort_order)
SELECT 'cust_wht', 'خصم 3% من العميل (تحت حساب الضريبة)', 'other', false, 97
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'cust_wht');

INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, is_active, notes)
SELECT '1270', 'ضرائب خصم تحت حساب الضريبة خصمها العملاء لصالحنا', 'asset', (SELECT id FROM public.ledger_accounts WHERE code = '12'),
       false, 'wht_receivable', true, 'الـ 3% اللي العميل بيخصمها ويوردها للضرائب لحسابنا — رصيد لينا عند مصلحة الضرائب'
WHERE NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'wht_receivable');

CREATE TABLE IF NOT EXISTS public.cust_wht_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  currency text NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
  gross numeric(14,2) NOT NULL CHECK (gross > 0),
  base numeric(14,2) NOT NULL CHECK (base > 0),
  rate numeric(5,2) NOT NULL CHECK (rate IN (1, 3, 5)),
  vat_inclusive boolean NOT NULL DEFAULT true,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  pair_document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  doc_date date NOT NULL,
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.cust_wht_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cust_wht_entries FROM anon, authenticated;
CREATE INDEX IF NOT EXISTS cust_wht_entries_party_idx ON public.cust_wht_entries(party_id, doc_date);
CREATE INDEX IF NOT EXISTS cust_wht_entries_res_idx ON public.cust_wht_entries(reservation_id);

CREATE OR REPLACE FUNCTION fin_private.cust_wht_method() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT id FROM public.payment_methods WHERE code = 'cust_wht'
$$;

CREATE OR REPLACE FUNCTION ops_private.cust_wht_can() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')
$$;

-- what the booking still owes in EGP and what the customer already withheld on it
CREATE OR REPLACE FUNCTION ops_private.cust_wht_state(_reservation uuid, OUT due numeric, OUT paid numeric, OUT withheld numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT m.due FROM ops_private.hb_money(_reservation) m WHERE m.currency = 'EGP' LIMIT 1), 0),
         coalesce((SELECT m.paid FROM ops_private.hb_money(_reservation) m WHERE m.currency = 'EGP' LIMIT 1), 0),
         coalesce((SELECT sum(e.gross) FROM public.cust_wht_entries e WHERE e.reservation_id = _reservation), 0)
$$;

CREATE OR REPLACE FUNCTION ops_private.booking_cust_wht_apply(_key uuid, _reservation uuid, _rate numeric, _vat boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; p public.parties; st record; gross numeric; tax numeric; rt numeric := coalesce(_rate, 3);
        vat boolean := coalesce(_vat, true); acc public.cash_accounts; d public.fin_documents; pair public.fin_documents;
        ex public.cust_wht_entries; owed numeric; pkey uuid := md5(_key::text || ':cwht-pair')::uuid;
BEGIN
  IF NOT ops_private.cust_wht_can() THEN
    RAISE EXCEPTION 'تسجيل خصم العميل لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.cust_wht_entries WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN
    RETURN jsonb_build_object('ref', (SELECT ref FROM public.fin_documents WHERE id = ex.document_id), 'amount', ex.amount,
                              'gross', ex.gross, 'net', ex.gross - ex.amount, 'rate', ex.rate, 'duplicate', true);
  END IF;
  IF rt NOT IN (1, 3, 5) THEN RAISE EXCEPTION 'النسبة 1 أو 3 أو 5%%' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF r.status = 'draft' THEN RAISE EXCEPTION 'الحجز لسه مسودة' USING ERRCODE = '23514'; END IF;
  IF r.customer_party_id IS NULL THEN RAISE EXCEPTION 'الحجز مالوش عميل' USING ERRCODE = '23514'; END IF;
  IF coalesce(ops_private.cancel_state(r.id), 'approved') <> 'approved' THEN
    RAISE EXCEPTION 'الحجز عليه إلغاء لسه ما اتقفلش' USING ERRCODE = '23514';
  END IF;
  -- lock order: party → reservation
  p := fin_private.lock_party(r.customer_party_id, NULL);
  PERFORM 1 FROM public.reservations WHERE id = r.id FOR UPDATE;
  SELECT * INTO st FROM ops_private.cust_wht_state(r.id);
  IF st.due <= 0 THEN RAISE EXCEPTION 'الحجز مالوش سعر بيع بالجنيه — الخصم بالجنيه بس' USING ERRCODE = '23514'; END IF;
  gross := st.due - st.withheld;
  IF gross <= 0 THEN RAISE EXCEPTION 'خصم العميل اتسجل قبل كده على الحجز ده' USING ERRCODE = '23514'; END IF;
  tax := ops_private.wht_calc(gross, rt, vat);
  IF tax <= 0 THEN RAISE EXCEPTION 'المبلغ صغير على الخصم' USING ERRCODE = '23514'; END IF;
  owed := st.due - st.paid;
  IF owed < tax THEN
    RAISE EXCEPTION 'الباقي على الحجز (% ج) أقل من الخصم (% ج) — العميل دافع أكتر من الصافي', owed, tax USING ERRCODE = '23514';
  END IF;

  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-WHT-EGP', 'خصم تحت حساب الضريبة (EGP) — حساب داخلي', 'bank', 'EGP',
            'حساب داخلي للخصم تحت حساب الضريبة؛ رصيده صفر دائمًا')
    RETURNING * INTO acc;
  END IF;
  acc := fin_private.lock_account(acc.id);
  PERFORM set_config('vx.sys_alloc', 'on', true);
  -- money «in» first (the receipt), then «out» (the asset): the internal account never goes below 0
  d := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, acc.id, NULL, fin_private.cust_wht_method(), 'EGP', tax,
                              ops_private.hb_today(), '', 'مصلحة الضرائب',
                              'حجز ' || r.ref || ' — العميل خصم ' || rt || '% من ' || gross || ' تحت حساب الضريبة', '', '[]', NULL);
  PERFORM fin_private.move(d.id, acc, 1::smallint, tax, d.doc_date);
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, 'EGP', tax, d.doc_date, '', 'مصلحة الضرائب',
          'خصم تحت حساب الضريبة خصمه العميل ' || p.name || ' لصالحنا (' || d.ref || ' — حجز ' || r.ref || ')',
          'ضريبة خصم لينا عند مصلحة الضرائب', '[]', pkey, now(), auth.uid(), ops_private.ledger_key('wht_receivable'), '')
  RETURNING * INTO pair;
  PERFORM fin_private.move(pair.id, acc, (-1)::smallint, tax, pair.doc_date);
  PERFORM fin_private.alloc(d, r.id, tax, 'العميل خصم تحت حساب الضريبة');
  INSERT INTO public.cust_wht_entries(idempotency_key, party_id, reservation_id, gross, base, rate, vat_inclusive, amount,
                                      document_id, pair_document_id, doc_date)
  VALUES (_key, p.id, r.id, gross, ops_private.wht_base(gross, vat), rt, vat, tax, d.id, pair.id, d.doc_date);
  PERFORM ops_private.res_event(r.id, 'cust_wht_applied', NULL, NULL, '',
    jsonb_build_object('document', d.ref, 'amount', tax, 'gross', gross, 'rate', rt));
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'booking_cust_wht_apply', 'reservations', r.id,
          jsonb_build_object('document', d.ref, 'pair', pair.ref, 'amount', tax, 'gross', gross, 'rate', rt, 'customer', p.id));
  RETURN jsonb_build_object('ref', d.ref, 'amount', tax, 'gross', gross, 'net', gross - tax, 'rate', rt, 'duplicate', false);
END $$;

-- what the payment form / the booking button shows
CREATE OR REPLACE FUNCTION ops_private.booking_cust_wht(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; st record; g numeric;
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('finance.view') OR public.access_can('statements.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO st FROM ops_private.cust_wht_state(r.id);
  g := st.due - st.withheld;
  RETURN jsonb_build_object('customer_id', r.customer_party_id, 'ref', r.ref, 'can_apply', ops_private.cust_wht_can(),
    'due', st.due, 'paid', st.paid, 'withheld_gross', st.withheld,
    'gross', greatest(g, 0),
    'quote', jsonb_build_object('1', ops_private.wht_calc(greatest(g, 0), 1, true), '3', ops_private.wht_calc(greatest(g, 0), 3, true),
                                '5', ops_private.wht_calc(greatest(g, 0), 5, true)),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('date', e.doc_date, 'gross', e.gross, 'amount', e.amount, 'rate', e.rate,
                 'document', d.ref) ORDER BY e.created_at)
               FROM public.cust_wht_entries e JOIN public.fin_documents d ON d.id = e.document_id
               WHERE e.reservation_id = r.id), '[]'));
END $$;

-- the customer page's tile: total only (owner)
CREATE OR REPLACE FUNCTION ops_private.customer_wht(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('finance.view') OR public.access_can('statements.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('total', coalesce(sum(e.amount), 0), 'gross', coalesce(sum(e.gross), 0), 'count', count(*),
                                    'bookings', count(DISTINCT e.reservation_id))
          FROM public.cust_wht_entries e WHERE e.party_id = _party);
END $$;

CREATE OR REPLACE FUNCTION public.booking_cust_wht_apply(_key uuid, _reservation uuid, _rate numeric DEFAULT 3, _vat boolean DEFAULT true)
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$
  SELECT ops_private.booking_cust_wht_apply(_key, _reservation, _rate, _vat) $$;
CREATE OR REPLACE FUNCTION public.booking_cust_wht(_reservation uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.booking_cust_wht(_reservation) $$;
CREATE OR REPLACE FUNCTION public.customer_wht(_party uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_wht(_party) $$;

REVOKE ALL ON FUNCTION ops_private.booking_cust_wht_apply(uuid, uuid, numeric, boolean), ops_private.booking_cust_wht(uuid),
  ops_private.customer_wht(uuid), public.booking_cust_wht_apply(uuid, uuid, numeric, boolean), public.booking_cust_wht(uuid),
  public.customer_wht(uuid), ops_private.cust_wht_state(uuid), ops_private.cust_wht_can(), fin_private.cust_wht_method()
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_cust_wht_apply(uuid, uuid, numeric, boolean), ops_private.booking_cust_wht(uuid),
  ops_private.customer_wht(uuid), public.booking_cust_wht_apply(uuid, uuid, numeric, boolean), public.booking_cust_wht(uuid),
  public.customer_wht(uuid) TO authenticated;
REVOKE ALL ON FUNCTION ops_private.cust_wht_state(uuid), ops_private.cust_wht_can(), fin_private.cust_wht_method() FROM authenticated;
