-- «الخصم تحت حساب الضريبة» (withholding tax, نموذج 41) on what we pay suppliers — owner's decisions 2026-11-30:
--   * never forced: the employee ticks «اخصم 3%» on a supplier transfer request (default = the supplier's setting),
--     or finance / the GM applies it from the supplier page on a period's bookings;
--   * prices are VAT-inclusive by default: base = gross ÷ 1.14, tax = base × rate, the piasters cut (not rounded):
--     8,600 → 7,543.86 → 226.31;
--   * the request keeps the gross (it settles the booking); finance transfers gross − tax; the tax is booked as owed to
--     the tax authority (ledger 2210) and settles the rest of the booking. On a period, what is already paid becomes
--     «رصيدنا عنده» and comes off the next transfers;
--   * a notice («إشعار خصم») per booking or for a period; anyone who books may issue / print it; the piasters cut;
--     signed by hand; numbered YYYY/0001.
-- Owner's explicit authorization (2026-11-30, «تلقائي — أعدّل طلب التحويل») to change ops_private.tr_execute_fx.
-- Money path (no change to the posting rules): a pair on the internal account NET-WHT-<CUR> (excluded from cash lists
-- like every NET-% account, balance always 0): other_income credit 2210 + supplier_payment (method «خصم تحت حساب
-- الضريبة») debit suppliers — the same pattern as the GM discount.

-- 1. ledger account, payment method -----------------------------------------------------------------------------
INSERT INTO public.ledger_accounts(code, name, type, parent_id, system_key, is_active, notes)
SELECT '2210', 'ضرائب خصم تحت حساب الضريبة مستحقة (نموذج 41)', 'liability', a.parent_id, 'wht_payable', true,
       'الخصم 1% / 3% / 5% من مدفوعات الموردين — بيتورد لمصلحة الضرائب كل ربع سنة'
FROM public.ledger_accounts a
WHERE a.code = '2200' AND NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'wht_payable');
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'wht_payable') THEN
    RAISE EXCEPTION 'ledger account 2200 missing — 2210 was not created';
  END IF;
END $$;

INSERT INTO public.payment_methods(code, kind, name_ar, is_active, sort_order)
-- inactive = never offered in a payment form (like «رصيد افتتاحي»); only wht_book uses it
SELECT 'wht', 'other', 'خصم تحت حساب الضريبة', false, 97
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'wht');

CREATE OR REPLACE FUNCTION fin_private.wht_method() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT id FROM public.payment_methods WHERE code = 'wht'
$$;

-- 2. tables -------------------------------------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.party_wht (
  party_id uuid PRIMARY KEY REFERENCES public.parties(id) ON DELETE CASCADE,
  apply_default boolean NOT NULL DEFAULT false,
  rate numeric(4,2) NOT NULL DEFAULT 3 CHECK (rate IN (1, 3, 5)),
  vat_inclusive boolean NOT NULL DEFAULT true,
  notice_mode text NOT NULL DEFAULT 'booking' CHECK (notice_mode IN ('booking', 'period')),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
ALTER TABLE public.party_wht ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_wht FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.wht_notices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  no text NOT NULL UNIQUE,
  year int NOT NULL,
  seq int NOT NULL,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  scope text NOT NULL CHECK (scope IN ('booking', 'period')),
  reservation_id uuid REFERENCES public.reservations(id),
  date_from date,
  date_to date,
  currency text NOT NULL,
  gross numeric(14,2) NOT NULL,
  base numeric(14,2) NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  rate numeric(4,2),
  supplier_name text NOT NULL,
  supplier_tax_id text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'final' CHECK (status IN ('final', 'void')),
  void_reason text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  issued_by uuid,
  voided_at timestamptz,
  voided_by uuid,
  UNIQUE (year, seq)
);
ALTER TABLE public.wht_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wht_notices FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS public.wht_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  currency text NOT NULL,
  gross numeric(14,2) NOT NULL CHECK (gross > 0),
  base numeric(14,2) NOT NULL,
  rate numeric(4,2) NOT NULL CHECK (rate IN (1, 3, 5)),
  vat_inclusive boolean NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  pair_document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  request_id uuid REFERENCES public.transfer_requests(id),
  source text NOT NULL CHECK (source IN ('transfer', 'period')),
  doc_date date NOT NULL,
  -- the booking's service start: notices «عن عام / شهر / الفترة» are chosen by the dealings, not the payment day
  service_date date,
  notice_id uuid REFERENCES public.wht_notices(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);
CREATE INDEX IF NOT EXISTS wht_entries_party ON public.wht_entries(party_id, doc_date);
CREATE INDEX IF NOT EXISTS wht_entries_res ON public.wht_entries(reservation_id);
ALTER TABLE public.wht_entries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wht_entries FROM PUBLIC, anon, authenticated;

ALTER TABLE public.transfer_requests
  ADD COLUMN IF NOT EXISTS wht_rate numeric(4,2),
  ADD COLUMN IF NOT EXISTS wht_vat_inclusive boolean,
  ADD COLUMN IF NOT EXISTS wht_amount numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS wht_document_id uuid REFERENCES public.fin_documents(id);
DO $$ BEGIN
  ALTER TABLE public.transfer_requests ADD CONSTRAINT transfer_requests_wht_ok
    CHECK (wht_amount >= 0 AND wht_amount < amount AND (wht_amount = 0 OR wht_rate IN (1, 3, 5)));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 3. maths ---------------------------------------------------------------------------------------------------------
-- base = gross ÷ 1.14 (VAT-inclusive) rounded to the piaster; tax = base × rate with the piasters cut (owner).
CREATE OR REPLACE FUNCTION ops_private.wht_base(_gross numeric, _vat boolean) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT round(coalesce(_gross, 0) / CASE WHEN coalesce(_vat, true) THEN 1.14 ELSE 1 END, 2)
$$;
CREATE OR REPLACE FUNCTION ops_private.wht_calc(_gross numeric, _rate numeric, _vat boolean) RETURNS numeric
LANGUAGE sql IMMUTABLE AS $$
  SELECT trunc(ops_private.wht_base(_gross, _vat) * coalesce(_rate, 0) / 100, 2)
$$;

CREATE OR REPLACE FUNCTION ops_private.wht_settings(_party uuid) RETURNS public.party_wht
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT w FROM public.party_wht w WHERE w.party_id = _party),
                  ROW(_party, false, 3, true, 'booking', now(), NULL)::public.party_wht)
$$;

-- a booking's service start (hotel check-in / service day)
CREATE OR REPLACE FUNCTION ops_private.wht_start(_reservation uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT min(coalesce(s.check_in, e.service_date))
  FROM public.hotel_bookings hb
  LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
  LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
  WHERE hb.reservation_id = _reservation
$$;
-- what open supplier requests (pending / approved) still ask on a booking: all of it, and the ticked part
CREATE OR REPLACE FUNCTION ops_private.wht_open_requests(_reservation uuid, _except uuid DEFAULT NULL)
RETURNS TABLE(asked numeric, ticked numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(q.amount), 0), coalesce(sum(q.amount) FILTER (WHERE q.wht_amount > 0), 0)
  FROM public.transfer_requests q
  WHERE q.reservation_id = _reservation AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')
    AND q.id IS DISTINCT FROM _except
$$;

-- 4. booking the tax (internal pair) --------------------------------------------------------------------------------
-- Returns the supplier_payment document (unallocated); the caller allocates it. Idempotent by key.
CREATE OR REPLACE FUNCTION ops_private.wht_book(_key uuid, _party uuid, _currency text, _amount numeric, _date date, _note text)
RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE acc public.cash_accounts; d public.fin_documents; pair public.fin_documents; p public.parties;
        cur text := upper(btrim(coalesce(_currency, ''))); amt numeric := round(coalesce(_amount, 0), 2);
        pkey uuid := md5(_key::text || ':wht-pair')::uuid;
BEGIN
  d := fin_private.existing(_key, 'supplier_payment');
  IF d.id IS NOT NULL THEN RETURN d; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'مبلغ الخصم غير صالح' USING ERRCODE = '23514'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-WHT-' || cur;
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-WHT-' || cur, 'خصم تحت حساب الضريبة (' || cur || ') — حساب داخلي', 'bank', cur,
            'حساب داخلي للخصم تحت حساب الضريبة من مدفوعات الموردين؛ رصيده صفر دائمًا — المستحق للضرائب في حساب 2210')
    RETURNING * INTO acc;
  END IF;
  acc := fin_private.lock_account(acc.id);
  pair := ops_private.other_income_insert(pkey, acc, ops_private.ledger_key('wht_payable'), NULL, amt, _date, p.name,
            'خصم تحت حساب الضريبة من المورد ' || p.name || ' — ' || left(coalesce(_note, ''), 900), '',
            'خصم تحت حساب الضريبة (مستحق لمصلحة الضرائب)');
  d := fin_private.insert_doc(_key, 'supplier_payment', 'posted', _party, NULL, acc.id, NULL, fin_private.wht_method(), cur, amt,
                              _date, '', 'مصلحة الضرائب', left(coalesce(_note, ''), 2000), 'خصم تحت حساب الضريبة', '[]', NULL);
  PERFORM fin_private.move(d.id, acc, (-1)::smallint, amt, d.doc_date);
  RETURN d;
END $$;

-- 5. transfer request: the tick «اخصم 3%» ----------------------------------------------------------------------------
-- What the form shows before / after sending (any active employee, like the deposit preview: rate and amounts only).
CREATE OR REPLACE FUNCTION ops_private.wht_quote(_party uuid, _currency text, _gross numeric) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w public.party_wht := ops_private.wht_settings(_party); t numeric;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  t := ops_private.wht_calc(_gross, w.rate, w.vat_inclusive);
  RETURN jsonb_build_object('party_id', _party, 'allowed', upper(coalesce(_currency, '')) = 'EGP',
    'apply_default', w.apply_default, 'rate', w.rate, 'vat_inclusive', w.vat_inclusive,
    'gross', round(coalesce(_gross, 0), 2), 'base', ops_private.wht_base(_gross, w.vat_inclusive), 'amount', t,
    'net', round(coalesce(_gross, 0), 2) - t);
END $$;

CREATE OR REPLACE FUNCTION ops_private.tr_wht_set(_id uuid, _apply boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.transfer_requests; w public.party_wht; t numeric := 0;
BEGIN
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  -- only while the request waits for the GM (the GM approves the net that finance will wire): the employee who
  -- asked, the GM or finance. After approval it is fixed (review: the wired amount must match what was approved).
  IF NOT (q.requested_by = auth.uid() OR public.access_can('transfer_requests.approve') OR public.access_can('transfer_requests.execute')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  IF q.status <> 'pending' THEN
    RAISE EXCEPTION 'الخصم بيتعلّم قبل موافقة المدير العام بس — ارفض الطلب واعمل واحد جديد لو محتاج تغيّره' USING ERRCODE = '23514';
  END IF;
  IF coalesce(_apply, false) THEN
    IF q.purpose <> 'supplier_deposit' THEN RAISE EXCEPTION 'الخصم تحت حساب الضريبة على تحويلات الحجوزات للموردين بس' USING ERRCODE = '23514'; END IF;
    IF q.currency <> 'EGP' THEN RAISE EXCEPTION 'الخصم تحت حساب الضريبة بالجنيه المصري بس' USING ERRCODE = '23514'; END IF;
    -- never twice on the same money: what a period / an earlier transfer already withheld on this booking
    -- (over the whole booking group, like the transfer itself)
    IF q.amount > (SELECT coalesce(sum(coalesce(fin_private.sup_due(g.id, q.party_id, 'EGP'), 0)
                                       - coalesce((SELECT sum(we.gross) FROM public.wht_entries we WHERE we.reservation_id = g.id AND we.party_id = q.party_id), 0)
                                       - (SELECT o.ticked FROM ops_private.wht_open_requests(g.id, q.id) o)), 0)
                   FROM public.reservations g
                   WHERE coalesce(g.group_id, g.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = q.reservation_id)
                     AND coalesce(ops_private.cancel_state(g.id), 'approved') = 'approved') + 0.005 THEN
      RAISE EXCEPTION 'الخصم اتعمل قبل كده على جزء من تكلفة الحجز ده — المبلغ أكبر من اللي لسه ما اتخصمش عليه' USING ERRCODE = '23514';
    END IF;
    w := ops_private.wht_settings(q.party_id);
    t := ops_private.wht_calc(q.amount, w.rate, w.vat_inclusive);
    IF t <= 0 THEN RAISE EXCEPTION 'المبلغ صغير على الخصم' USING ERRCODE = '23514'; END IF;
    UPDATE public.transfer_requests SET wht_rate = w.rate, wht_vat_inclusive = w.vat_inclusive, wht_amount = t WHERE id = q.id;
  ELSE
    UPDATE public.transfer_requests SET wht_rate = NULL, wht_vat_inclusive = NULL, wht_amount = 0 WHERE id = q.id;
  END IF;
  IF coalesce(q.wht_amount, 0) <> t THEN
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'transfer_wht', 'transfer_requests', q.id,
            jsonb_build_object('ref', q.ref, 'from', q.wht_amount, 'to', t, 'rate', w.rate));
  END IF;
  RETURN jsonb_build_object('id', q.id, 'rate', CASE WHEN t > 0 THEN w.rate END, 'amount', t, 'net', q.amount - t);
END $$;

-- the overlay the request screens read (same visibility as the list)
CREATE OR REPLACE FUNCTION ops_private.tr_wht(_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'rate', q.wht_rate, 'amount', q.wht_amount,
           'net', q.amount - q.wht_amount, 'document', d.ref,
           'can_set', q.status = 'pending' AND q.purpose = 'supplier_deposit' AND q.currency = 'EGP'
                      AND (q.requested_by = auth.uid() OR public.access_can('transfer_requests.approve')
                           OR public.access_can('transfer_requests.execute')))), '[]')
  FROM public.transfer_requests q LEFT JOIN public.fin_documents d ON d.id = q.wht_document_id
  WHERE q.id = ANY (_ids) AND auth.uid() IS NOT NULL AND (ops_private.tr_manager() OR q.requested_by = auth.uid())
$$;

-- 6. paying a request: transfer gross − tax, book the tax (owner's authorization above) ------------------------------
CREATE OR REPLACE FUNCTION ops_private.tr_execute_fx(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text, _doc_date date, _receipt_path text, _notes text, _paid numeric, _fee numeric)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE q public.transfer_requests; a public.cash_accounts; m public.payment_methods; d public.fin_documents; l record;
        acc uuid; avail numeric; room numeric; k text; ref text := btrim(coalesce(_transfer_ref, '')); rcv text := btrim(coalesce(_receiver, ''));
        path text := btrim(coalesce(_receipt_path, '')); fx numeric; acur text; fee text; sk text;
        tax numeric; net numeric; wd public.fin_documents; wkey uuid := md5(_key::text || ':wht')::uuid;
        wused jsonb; wpair uuid; wx record; wleft_g numeric; wn int; wi int := 0; wg numeric;
BEGIN
  IF NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'تنفيذ طلبات التحويل للحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF q.status = 'executed' THEN
    SELECT * INTO d FROM public.fin_documents WHERE id = q.document_id;
    IF d.idempotency_key = _key THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
    RAISE EXCEPTION 'تم تنفيذ الطلب من قبل' USING ERRCODE = '23514';
  END IF;
  IF q.status <> 'approved' THEN RAISE EXCEPTION 'الطلب لم يوافق عليه المدير العام' USING ERRCODE = '23514'; END IF;
  -- withholding tax: transfer the net, book the tax (2026-12 «الخصم تحت حساب الضريبة»)
  tax := coalesce(q.wht_amount, 0);
  IF tax > 0 AND (q.purpose <> 'supplier_deposit' OR q.currency <> 'EGP') THEN
    RAISE EXCEPTION 'الخصم تحت حساب الضريبة على تحويلات الحجوزات للموردين بالجنيه بس' USING ERRCODE = '23514';
  END IF;
  net := q.amount - tax;

  acc := coalesce(_account, q.approved_account_id, q.source_account_id);
  IF acc IS NULL THEN RAISE EXCEPTION 'اختر الحساب الذي يُحوَّل منه' USING ERRCODE = '23514'; END IF;
  SELECT currency, CASE WHEN kind = 'cashbox' THEN 'cashbox' ELSE 'bank' END INTO acur, sk FROM public.cash_accounts WHERE id = acc;
  sk := coalesce(sk, 'bank');
  PERFORM ops_private.tr_check_account(acc, coalesce(acur, q.currency), sk);
  m := fin_private.check_method(_method, ref, false);
  IF sk = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الصرف من الخزينة نقدًا' USING ERRCODE = '23514'; END IF;
    IF rcv = '' THEN RAISE EXCEPTION 'اكتب اسم مستلم المبلغ' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل' USING ERRCODE = '23514'; END IF;
    IF ref = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
    IF path = '' THEN RAISE EXCEPTION 'ارفع صورة إيصال التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> q.id::text THEN RAISE EXCEPTION 'مسار الإيصال غير صالح' USING ERRCODE = '22023'; END IF;

  k := CASE q.purpose WHEN 'customer_withdrawal' THEN 'customer_refund' WHEN 'supplier_deposit' THEN 'supplier_payment'
                         WHEN 'supplier_insurance' THEN 'supplier_payment' WHEN 'supplier_balance' THEN 'supplier_payment' ELSE 'expense' END;
  d := fin_private.existing(_key, k);
  IF d.id IS NOT NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مستخدم' USING ERRCODE = '23505'; END IF;

  -- lock order: party → reservation → account
  IF q.purpose = 'customer_withdrawal' THEN
    PERFORM fin_private.lock_party(q.party_id, 'customer');
    avail := fin_private.confirmed_credit(q.party_id, q.currency);
    IF q.amount > avail THEN
      RAISE EXCEPTION 'رصيد العميل المتاح الآن (% %) أقل من المطلوب', greatest(avail, 0), q.currency USING ERRCODE = '23514';
    END IF;
  ELSIF q.purpose IN ('supplier_insurance', 'supplier_balance') THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');
  ELSIF q.purpose = 'supplier_deposit' THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');
    PERFORM 1 FROM public.reservations rr
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = q.reservation_id)
     ORDER BY rr.id FOR UPDATE;
    SELECT * INTO l FROM ops_private.tr_booking_line(q.reservation_id);
    IF l.stage = 'cancelled' THEN RAISE EXCEPTION 'الحجز % ملغى؛ لا يمكن تحويل الجدية', l.ref USING ERRCODE = '23514'; END IF;
    room := ops_private.tr_deposit_room(q.reservation_id, q.id);
    IF room IS NULL OR q.amount > room THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي للمورد على الحجز % وفتراته — بعد اللي اتدفع واللي هيتحصّل في الفندق والطلبات المفتوحة (% %)', l.ref, greatest(coalesce(room, 0), 0), q.currency USING ERRCODE = '23514';
    END IF;
  END IF;
  a := fin_private.active_account(acc, NULL);
  fx := ops_private.fx_paid(q.currency, net, a, _paid, coalesce(_doc_date, (now() AT TIME ZONE 'Africa/Cairo')::date));

  d := fin_private.insert_doc_fx(_key, k, 'posted', CASE WHEN k = 'expense' THEN NULL ELSE q.party_id END, NULL, a.id, NULL, m.id,
         q.currency, net, coalesce(_doc_date, (now() AT TIME ZONE 'Africa/Cairo')::date), ref,
         CASE WHEN sk = 'cashbox' THEN rcv ELSE q.payee_name END,
         left(btrim(coalesce(_notes, '')), 2000), 'طلب تحويل ' || q.ref || CASE WHEN sk <> q.source_kind THEN ' (نُفذ من ' || CASE sk WHEN 'cashbox' THEN 'الخزينة' ELSE 'البنك' END || ' بدل ' || CASE q.source_kind WHEN 'cashbox' THEN 'الخزينة' ELSE 'البنك' END || ')' ELSE '' END || ' — ' || left(q.description, 900) || CASE WHEN fx IS NULL THEN '' ELSE ' (' || round(_paid, 2) || ' ' || a.currency || ')' END
         || CASE WHEN tax > 0 THEN ' (المطلوب ' || q.amount || ' − خصم تحت حساب الضريبة ' || tax || ')' ELSE '' END, '[]', NULL, fx);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, CASE WHEN fx IS NULL THEN d.amount ELSE round(_paid, 2) END, d.doc_date);
  fee := ops_private.fx_fee(_key, a.id, _fee, d.doc_date, q.ref);
  IF q.purpose = 'supplier_deposit' THEN
    PERFORM ops_private.sup_group_spread(d.id, q.reservation_id, q.party_id, q.currency::text, net, 'جدية حجز — ' || q.ref);
    IF tax > 0 THEN
      wd := ops_private.wht_book(wkey, q.party_id, q.currency, tax, d.doc_date,
              'طلب تحويل ' || q.ref || ' — ' || q.wht_rate || '% من ' || q.amount);
      wused := ops_private.sup_group_spread(wd.id, q.reservation_id, q.party_id, q.currency::text, tax,
              'خصم تحت حساب الضريبة — ' || q.ref);
      SELECT id INTO wpair FROM public.fin_documents WHERE idempotency_key = md5(wkey::text || ':wht-pair')::uuid;
      -- one entry per booking of the group the tax landed on, its share of the gross in proportion (the last takes the rest)
      wleft_g := q.amount;
      wn := jsonb_array_length(wused);
      FOR wx IN SELECT r.id AS rid, (u->>'amount')::numeric AS amt
                FROM jsonb_array_elements(wused) WITH ORDINALITY AS t(u, ord)
                JOIN public.reservations r ON r.ref = u->>'ref' ORDER BY ord LOOP
        wi := wi + 1;
        wg := CASE WHEN wi = wn THEN wleft_g ELSE round(q.amount * wx.amt / tax, 2) END;
        wleft_g := wleft_g - wg;
        INSERT INTO public.wht_entries(party_id, reservation_id, currency, gross, base, rate, vat_inclusive, amount, document_id,
                                       pair_document_id, request_id, source, doc_date, service_date, created_by)
        VALUES (q.party_id, wx.rid, q.currency, wg, ops_private.wht_base(wg, q.wht_vat_inclusive), q.wht_rate,
                coalesce(q.wht_vat_inclusive, true), wx.amt, wd.id, wpair, q.id, 'transfer', d.doc_date,
                ops_private.wht_start(wx.rid), auth.uid());
      END LOOP;
    END IF;
    PERFORM ops_private.res_event(q.reservation_id, 'deposit_paid', NULL, NULL, '',
      jsonb_build_object('request', q.ref, 'document', d.ref, 'amount', q.amount, 'currency', q.currency)
      || CASE WHEN tax > 0 THEN jsonb_build_object('wht', tax, 'transferred', net) ELSE '{}'::jsonb END);
  END IF;
  UPDATE public.transfer_requests SET source_kind = sk, source_account_id = CASE WHEN sk = 'cashbox' THEN acc ELSE NULL END,
         approved_account_id = CASE WHEN sk = 'cashbox' THEN NULL ELSE acc END, status = 'executed', executed_by = auth.uid(), executed_at = now(), document_id = d.id,
         receipt_path = path, wht_document_id = wd.id WHERE id = q.id;
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false, 'fee_ref', fee, 'wht', tax, 'wht_ref', wd.ref, 'transferred', net);
END $function$;

-- 7. supplier page: settings, a period, entries, notices -------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops_private.wht_can_see() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('hotel_bookings.manage') OR public.access_can('supplier_costs.view') OR public.access_can('finance.view')
      OR public.access_can('suppliers.edit')
$$;

CREATE OR REPLACE FUNCTION ops_private.wht_settings_save(_party uuid, _apply boolean, _rate numeric, _vat boolean, _mode text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE old jsonb;
BEGIN
  IF NOT (public.access_can('suppliers.edit') OR public.access_can('supplier_payments.create')) THEN
    RAISE EXCEPTION 'إعدادات الخصم للتعاقدات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party AND is_supplier) THEN
    RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503';
  END IF;
  IF _rate NOT IN (1, 3, 5) THEN RAISE EXCEPTION 'النسبة 1 أو 3 أو 5%%' USING ERRCODE = '22023'; END IF;
  IF _mode NOT IN ('booking', 'period') THEN RAISE EXCEPTION 'طريقة الإشعار غير صالحة' USING ERRCODE = '22023'; END IF;
  SELECT to_jsonb(w) INTO old FROM public.party_wht w WHERE party_id = _party;
  INSERT INTO public.party_wht(party_id, apply_default, rate, vat_inclusive, notice_mode, updated_at, updated_by)
  VALUES (_party, coalesce(_apply, false), _rate, coalesce(_vat, true), _mode, now(), auth.uid())
  ON CONFLICT (party_id) DO UPDATE SET apply_default = EXCLUDED.apply_default, rate = EXCLUDED.rate,
    vat_inclusive = EXCLUDED.vat_inclusive, notice_mode = EXCLUDED.notice_mode, updated_at = now(), updated_by = auth.uid();
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'supplier_wht_settings', 'parties', _party,
          jsonb_build_object('old', old, 'apply', _apply, 'rate', _rate, 'vat_inclusive', _vat, 'mode', _mode));
  RETURN to_jsonb(ops_private.wht_settings(_party));
END $$;

-- bookings of a supplier whose service starts in the period (EGP), with what is already withheld on them
CREATE OR REPLACE FUNCTION ops_private.wht_period_rows(_party uuid, _from date, _to date)
RETURNS TABLE(reservation_id uuid, ref text, start_date date, title text, gross numeric, withheld_gross numeric,
              open_gross numeric, paid numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT x.rid, r.ref, x.sd, x.title, x.due,
         coalesce((SELECT sum(we.gross) FROM public.wht_entries we WHERE we.reservation_id = x.rid AND we.party_id = _party), 0),
         greatest(x.due - coalesce((SELECT sum(we.gross) FROM public.wht_entries we WHERE we.reservation_id = x.rid AND we.party_id = _party), 0)
                  - (SELECT o.ticked FROM ops_private.wht_open_requests(x.rid) o), 0),
         fin_private.sup_paid(x.rid, _party, 'EGP')
  FROM (
    SELECT t.reservation_id AS rid, fin_private.sup_due(t.reservation_id, _party, 'EGP') AS due,
           min(coalesce(s.check_in, e.service_date)) AS sd,
           min(coalesce(a.name, nullif(e.details->>'hotel_name', ''), e.description, '')) AS title
    FROM public.reservation_line_totals t
    LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = t.reservation_id
    LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
    LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
    LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
    WHERE t.supplier_party_id = _party AND t.currency = 'EGP' AND coalesce(hb.stage, '') <> 'awaiting'
    GROUP BY t.reservation_id
  ) x
  JOIN public.reservations r ON r.id = x.rid
  WHERE x.due IS NOT NULL AND x.due > 0 AND r.status <> 'draft'
    AND coalesce(ops_private.cancel_state(x.rid), 'approved') = 'approved'
    AND x.sd BETWEEN _from AND _to
  ORDER BY x.sd, r.ref
$$;

CREATE OR REPLACE FUNCTION ops_private.wht_period_preview(_party uuid, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w public.party_wht := ops_private.wht_settings(_party);
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'الخصم على فترة للحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'اختر الفترة' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('rate', w.rate, 'vat_inclusive', w.vat_inclusive,
    'rows', coalesce((SELECT jsonb_agg(to_jsonb(x)) FROM ops_private.wht_period_rows(_party, _from, _to) x), '[]'));
END $$;

-- _items: [{reservation_id, gross}] — gross ≤ what is not withheld yet on that booking
CREATE OR REPLACE FUNCTION ops_private.wht_period_apply(_key uuid, _party uuid, _from date, _to date, _items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE w public.party_wht := ops_private.wht_settings(_party); it record; rw record; d public.fin_documents;
        tot_gross numeric := 0; tot numeric; give numeric; room numeric; left_tax numeric; n int := 0; big uuid; bigg numeric := -1;
        lines jsonb := '[]'; pair uuid; day date := ops_private.hb_today(); x jsonb; acc_left numeric;
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'الخصم على فترة للحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'supplier_payment');
  IF d.id IS NOT NULL THEN
    RETURN jsonb_build_object('ref', d.ref, 'amount', d.amount, 'duplicate', true,
      'bookings', (SELECT count(*) FROM public.wht_entries WHERE document_id = d.id),
      'gross', (SELECT sum(gross) FROM public.wht_entries WHERE document_id = d.id),
      'balance', d.amount - fin_private.doc_allocated(d.id));
  END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'اختر الفترة' USING ERRCODE = '22023'; END IF;
  PERFORM fin_private.lock_party(_party, 'supplier');
  FOR it IN SELECT (e->>'reservation_id')::uuid AS rid, round(sum((e->>'gross')::numeric), 2) AS g
            FROM jsonb_array_elements(coalesce(_items, '[]')) e GROUP BY 1 LOOP
    SELECT * INTO rw FROM ops_private.wht_period_rows(_party, _from, _to) r WHERE r.reservation_id = it.rid;
    IF rw.reservation_id IS NULL THEN RAISE EXCEPTION 'حجز مش من حجوزات المورد في الفترة دي' USING ERRCODE = '23514'; END IF;
    IF it.g IS NULL OR it.g <= 0 OR it.g > rw.open_gross THEN
      RAISE EXCEPTION 'المبلغ على الحجز % أكبر من اللي لسه ماتخصمش عليه (% جنيه)', rw.ref, rw.open_gross USING ERRCODE = '23514';
    END IF;
    lines := lines || jsonb_build_object('rid', it.rid, 'ref', rw.ref, 'gross', it.g, 'start', rw.start_date);
    tot_gross := tot_gross + it.g;
    IF it.g > bigg THEN bigg := it.g; big := it.rid; END IF;
  END LOOP;
  IF jsonb_array_length(lines) = 0 THEN RAISE EXCEPTION 'اختر حجز واحد على الأقل' USING ERRCODE = '23514'; END IF;
  tot := ops_private.wht_calc(tot_gross, w.rate, w.vat_inclusive);
  IF tot <= 0 THEN RAISE EXCEPTION 'المبلغ صغير على الخصم' USING ERRCODE = '23514'; END IF;

  d := ops_private.wht_book(_key, _party, 'EGP', tot, day,
         'خصم ' || w.rate || '% على حجوزات الفترة ' || to_char(_from, 'YYYY-MM-DD') || ' → ' || to_char(_to, 'YYYY-MM-DD'));
  SELECT id INTO pair FROM public.fin_documents WHERE idempotency_key = md5(_key::text || ':wht-pair')::uuid;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  left_tax := tot;
  FOR x IN SELECT value FROM jsonb_array_elements(lines) ORDER BY (value->>'rid')::uuid = big, value->>'ref' LOOP
    -- each booking's share (the piasters cut); the biggest booking takes what is left so the shares add up to the total
    give := CASE WHEN (x->>'rid')::uuid = big THEN left_tax ELSE ops_private.wht_calc((x->>'gross')::numeric, w.rate, w.vat_inclusive) END;
    give := least(give, left_tax);
    CONTINUE WHEN give <= 0;
    left_tax := left_tax - give;
    -- what the booking still owes, after the transfers already asked (their room stays theirs)
    room := fin_private.sup_due((x->>'rid')::uuid, _party, 'EGP') - fin_private.sup_paid((x->>'rid')::uuid, _party, 'EGP')
            - (SELECT o.asked FROM ops_private.wht_open_requests((x->>'rid')::uuid) o);
    -- what the booking still owes is settled; the rest stays our balance with him (comes off the next transfers)
    IF least(give, greatest(room, 0)) > 0 THEN
      PERFORM fin_private.alloc(d, (x->>'rid')::uuid, least(give, greatest(room, 0)), 'خصم تحت حساب الضريبة');
    END IF;
    INSERT INTO public.wht_entries(party_id, reservation_id, currency, gross, base, rate, vat_inclusive, amount, document_id,
                                   pair_document_id, source, doc_date, service_date, created_by)
    VALUES (_party, (x->>'rid')::uuid, 'EGP', (x->>'gross')::numeric, ops_private.wht_base((x->>'gross')::numeric, w.vat_inclusive),
            w.rate, w.vat_inclusive, give, d.id, pair, 'period', day, (x->>'start')::date, auth.uid());
    n := n + 1;
  END LOOP;
  acc_left := d.amount - fin_private.doc_allocated(d.id);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'supplier_wht_period', 'parties', _party,
          jsonb_build_object('document', d.ref, 'from', _from, 'to', _to, 'gross', tot_gross, 'amount', tot, 'rate', w.rate,
                             'bookings', n, 'balance', acc_left));
  RETURN jsonb_build_object('ref', d.ref, 'amount', tot, 'gross', tot_gross, 'bookings', n, 'balance', acc_left, 'duplicate', false);
END $$;

-- notices ---------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION ops_private.wht_notice_json(_n public.wht_notices) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT to_jsonb(_n) || jsonb_build_object(
    'issued_by_name', (SELECT full_name FROM public.profiles WHERE id = _n.issued_by),
    'reservation_ref', (SELECT ref FROM public.reservations WHERE id = _n.reservation_id),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('ref', r.ref, 'date', we.doc_date, 'gross', we.gross, 'base', we.base,
                 'rate', we.rate, 'amount', we.amount, 'document', d.ref) ORDER BY we.doc_date, r.ref)
               FROM public.wht_entries we LEFT JOIN public.reservations r ON r.id = we.reservation_id
               JOIN public.fin_documents d ON d.id = we.document_id
               WHERE we.notice_id = _n.id), '[]'),
    'company', (SELECT jsonb_build_object('name', c.name, 'legal_name', c.legal_name, 'name_en', c.name_en, 'tax_id', c.tax_id,
                  'commercial_registration', c.commercial_registration, 'address', c.address, 'phone', c.phone,
                  'email', c.email, 'website', c.website, 'logo_path', c.logo_path) FROM public.company_profile c LIMIT 1))
$$;

CREATE OR REPLACE FUNCTION ops_private.wht_notice_issue(_party uuid, _scope text, _reservation uuid, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; n public.wht_notices; yr int; s int; ids uuid[]; g numeric; b numeric; t numeric; rates numeric[];
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party AND is_supplier;
  IF p.id IS NULL THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
  IF _scope NOT IN ('booking', 'period') THEN RAISE EXCEPTION 'نوع الإشعار غير صالح' USING ERRCODE = '22023'; END IF;
  IF _scope = 'booking' AND _reservation IS NULL THEN RAISE EXCEPTION 'اختر الحجز' USING ERRCODE = '22023'; END IF;
  IF _scope = 'period' AND (_from IS NULL OR _to IS NULL OR _to < _from) THEN RAISE EXCEPTION 'اختر الفترة' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('wht_notice_issue'));
  SELECT array_agg(we.id), sum(we.gross), sum(we.base), sum(we.amount), array_agg(DISTINCT we.rate)
    INTO ids, g, b, t, rates
  FROM public.wht_entries we
  WHERE we.party_id = _party AND we.notice_id IS NULL
    AND CASE WHEN _scope = 'booking' THEN we.reservation_id = _reservation
             ELSE coalesce(we.service_date, we.doc_date) BETWEEN _from AND _to END;
  IF ids IS NULL THEN
    RAISE EXCEPTION '%', CASE WHEN _scope = 'booking' THEN 'مفيش خصم اتسجل على الحجز ده لسه من غير إشعار — اطبع الإشعار المبدئي'
                              ELSE 'مفيش خصم اتسجل في الفترة دي لسه من غير إشعار' END USING ERRCODE = '23514';
  END IF;
  yr := extract(year FROM ops_private.hb_today())::int;
  SELECT coalesce(max(seq), 0) + 1 INTO s FROM public.wht_notices WHERE year = yr;
  INSERT INTO public.wht_notices(no, year, seq, party_id, scope, reservation_id, date_from, date_to, currency, gross, base, amount, rate,
                                 supplier_name, supplier_tax_id, issued_by)
  VALUES (yr || '/' || lpad(s::text, 4, '0'), yr, s, _party, _scope, CASE WHEN _scope = 'booking' THEN _reservation END,
          CASE WHEN _scope = 'period' THEN _from END, CASE WHEN _scope = 'period' THEN _to END, 'EGP', g, b, t,
          CASE WHEN cardinality(rates) = 1 THEN rates[1] END,
          coalesce(nullif(btrim(p.legal_name), ''), p.name), coalesce(btrim(p.tax_id), ''), auth.uid())
  RETURNING * INTO n;
  UPDATE public.wht_entries SET notice_id = n.id WHERE id = ANY (ids);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'wht_notice_issue', 'parties', _party, jsonb_build_object('no', n.no, 'amount', t, 'gross', g, 'scope', _scope));
  RETURN ops_private.wht_notice_json(n);
END $$;

CREATE OR REPLACE FUNCTION ops_private.wht_notice_get(_id uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n public.wht_notices;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO n FROM public.wht_notices WHERE id = _id;
  IF n.id IS NULL THEN RAISE EXCEPTION 'الإشعار غير موجود' USING ERRCODE = '23503'; END IF;
  RETURN ops_private.wht_notice_json(n);
END $$;

CREATE OR REPLACE FUNCTION ops_private.wht_notice_void(_id uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n public.wht_notices;
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN RAISE EXCEPTION 'إلغاء الإشعار للحسابات أو المدير العام' USING ERRCODE = '42501'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  SELECT * INTO n FROM public.wht_notices WHERE id = _id FOR UPDATE;
  IF n.id IS NULL OR n.status <> 'final' THEN RAISE EXCEPTION 'الإشعار غير موجود أو ملغى' USING ERRCODE = '23514'; END IF;
  UPDATE public.wht_entries SET notice_id = NULL WHERE notice_id = n.id;
  UPDATE public.wht_notices SET status = 'void', void_reason = btrim(_reason), voided_at = now(), voided_by = auth.uid()
   WHERE id = n.id RETURNING * INTO n;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'wht_notice_void', 'parties', n.party_id, jsonb_build_object('no', n.no, 'reason', btrim(_reason)));
  RETURN ops_private.wht_notice_json(n);
END $$;

-- everything the supplier page shows
CREATE OR REPLACE FUNCTION ops_private.supplier_wht(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
  RETURN jsonb_build_object(
    'settings', to_jsonb(ops_private.wht_settings(_party)),
    'tax_id', coalesce(p.tax_id, ''), 'legal_name', coalesce(nullif(btrim(p.legal_name), ''), p.name),
    'can_settings', public.access_can('suppliers.edit') OR public.access_can('supplier_payments.create'),
    'can_apply', public.access_can('supplier_payments.create'),
    'can_void', public.access_can('supplier_payments.create'),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('id', we.id, 'date', we.doc_date,
                 'service_date', coalesce(we.service_date, we.doc_date), 'ref', r.ref, 'reservation_id', we.reservation_id,
                 'gross', we.gross, 'base', we.base, 'rate', we.rate, 'amount', we.amount, 'source', we.source,
                 'request', q.ref, 'document', d.ref, 'notice', n.no, 'notice_id', we.notice_id) ORDER BY we.doc_date DESC, we.created_at DESC)
               FROM public.wht_entries we LEFT JOIN public.reservations r ON r.id = we.reservation_id
               LEFT JOIN public.transfer_requests q ON q.id = we.request_id
               JOIN public.fin_documents d ON d.id = we.document_id
               LEFT JOIN public.wht_notices n ON n.id = we.notice_id
               WHERE we.party_id = _party), '[]'),
    'notices', coalesce((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'no', n.no, 'scope', n.scope, 'reservation_ref', r.ref,
                 'date_from', n.date_from, 'date_to', n.date_to, 'gross', n.gross, 'amount', n.amount, 'status', n.status,
                 'issued_at', n.issued_at, 'void_reason', n.void_reason) ORDER BY n.issued_at DESC)
               FROM public.wht_notices n LEFT JOIN public.reservations r ON r.id = n.reservation_id
               WHERE n.party_id = _party), '[]'));
END $$;

-- the booking page: what is withheld already + a preliminary figure for what is not
CREATE OR REPLACE FUNCTION ops_private.booking_wht(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE sup uuid; p public.parties; w public.party_wht; due numeric; done numeric; r public.reservations;
BEGIN
  IF NOT ops_private.wht_can_see() THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  sup := ops_private.pay_supplier(_reservation);
  IF sup IS NULL THEN RETURN jsonb_build_object('supplier_id', NULL); END IF;
  SELECT * INTO p FROM public.parties WHERE id = sup;
  w := ops_private.wht_settings(sup);
  due := fin_private.sup_due(_reservation, sup, 'EGP');
  SELECT coalesce(sum(gross), 0) INTO done FROM public.wht_entries WHERE reservation_id = _reservation AND party_id = sup;
  RETURN jsonb_build_object('supplier_id', sup, 'supplier', coalesce(nullif(btrim(p.legal_name), ''), p.name),
    'tax_id', coalesce(p.tax_id, ''), 'ref', r.ref, 'settings', to_jsonb(w),
    'can_cost', public.access_can('supplier_costs.view') OR public.access_can('finance.view'),
    'cost', due, 'withheld_gross', done,
    'preliminary', CASE WHEN coalesce(due, 0) - done > 0 THEN jsonb_build_object('gross', due - done,
        'base', ops_private.wht_base(due - done, w.vat_inclusive), 'amount', ops_private.wht_calc(due - done, w.rate, w.vat_inclusive),
        'rate', w.rate) END,
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('date', we.doc_date, 'gross', we.gross, 'amount', we.amount, 'rate', we.rate,
                 'notice', n.no, 'notice_id', we.notice_id) ORDER BY we.doc_date)
               FROM public.wht_entries we LEFT JOIN public.wht_notices n ON n.id = we.notice_id
               WHERE we.reservation_id = _reservation AND we.party_id = sup), '[]'),
    'notices', coalesce((SELECT jsonb_agg(jsonb_build_object('id', n.id, 'no', n.no, 'amount', n.amount, 'status', n.status) ORDER BY n.issued_at)
               FROM public.wht_notices n WHERE n.party_id = sup
                 AND (n.reservation_id = _reservation OR n.id IN (SELECT notice_id FROM public.wht_entries WHERE reservation_id = _reservation))
                 ), '[]'),
    'company', (SELECT jsonb_build_object('name', c.name, 'legal_name', c.legal_name, 'name_en', c.name_en, 'tax_id', c.tax_id,
                  'commercial_registration', c.commercial_registration, 'address', c.address, 'phone', c.phone,
                  'email', c.email, 'website', c.website, 'logo_path', c.logo_path) FROM public.company_profile c LIMIT 1));
END $$;

-- 8. public wrappers --------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.supplier_wht_quote(_party uuid, _currency text, _gross numeric) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_quote(_party, _currency, _gross) $$;
CREATE OR REPLACE FUNCTION public.transfer_request_wht_set(_id uuid, _apply boolean) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.tr_wht_set(_id, _apply) $$;
CREATE OR REPLACE FUNCTION public.transfer_requests_wht(_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.tr_wht(_ids) $$;
CREATE OR REPLACE FUNCTION public.supplier_wht(_party uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.supplier_wht(_party) $$;
CREATE OR REPLACE FUNCTION public.supplier_wht_settings_save(_party uuid, _apply boolean, _rate numeric, _vat boolean, _mode text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_settings_save(_party, _apply, _rate, _vat, _mode) $$;
CREATE OR REPLACE FUNCTION public.supplier_wht_period_preview(_party uuid, _from date, _to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_period_preview(_party, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.supplier_wht_period_apply(_key uuid, _party uuid, _from date, _to date, _items jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_period_apply(_key, _party, _from, _to, _items) $$;
CREATE OR REPLACE FUNCTION public.wht_notice_issue(_party uuid, _scope text, _reservation uuid, _from date, _to date) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_notice_issue(_party, _scope, _reservation, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.wht_notice_get(_id uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_notice_get(_id) $$;
CREATE OR REPLACE FUNCTION public.wht_notice_void(_id uuid, _reason text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_notice_void(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.booking_wht(_reservation uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.booking_wht(_reservation) $$;

REVOKE ALL ON FUNCTION
  fin_private.wht_method(), ops_private.wht_base(numeric, boolean), ops_private.wht_calc(numeric, numeric, boolean),
  ops_private.wht_settings(uuid), ops_private.wht_book(uuid, uuid, text, numeric, date, text),
  ops_private.wht_start(uuid), ops_private.wht_open_requests(uuid, uuid),
  ops_private.wht_quote(uuid, text, numeric), ops_private.tr_wht_set(uuid, boolean), ops_private.tr_wht(uuid[]),
  ops_private.wht_can_see(), ops_private.wht_settings_save(uuid, boolean, numeric, boolean, text),
  ops_private.wht_period_rows(uuid, date, date), ops_private.wht_period_preview(uuid, date, date),
  ops_private.wht_period_apply(uuid, uuid, date, date, jsonb), ops_private.wht_notice_json(public.wht_notices),
  ops_private.wht_notice_issue(uuid, text, uuid, date, date), ops_private.wht_notice_get(uuid), ops_private.wht_notice_void(uuid, text),
  ops_private.supplier_wht(uuid), ops_private.booking_wht(uuid),
  public.supplier_wht_quote(uuid, text, numeric), public.transfer_request_wht_set(uuid, boolean), public.transfer_requests_wht(uuid[]),
  public.supplier_wht(uuid), public.supplier_wht_settings_save(uuid, boolean, numeric, boolean, text),
  public.supplier_wht_period_preview(uuid, date, date), public.supplier_wht_period_apply(uuid, uuid, date, date, jsonb),
  public.wht_notice_issue(uuid, text, uuid, date, date), public.wht_notice_get(uuid), public.wht_notice_void(uuid, text),
  public.booking_wht(uuid)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.wht_quote(uuid, text, numeric), ops_private.tr_wht_set(uuid, boolean), ops_private.tr_wht(uuid[]),
  ops_private.wht_settings_save(uuid, boolean, numeric, boolean, text), ops_private.wht_period_preview(uuid, date, date),
  ops_private.wht_period_apply(uuid, uuid, date, date, jsonb), ops_private.wht_notice_issue(uuid, text, uuid, date, date),
  ops_private.wht_notice_get(uuid), ops_private.wht_notice_void(uuid, text), ops_private.supplier_wht(uuid), ops_private.booking_wht(uuid),
  public.supplier_wht_quote(uuid, text, numeric), public.transfer_request_wht_set(uuid, boolean), public.transfer_requests_wht(uuid[]),
  public.supplier_wht(uuid), public.supplier_wht_settings_save(uuid, boolean, numeric, boolean, text),
  public.supplier_wht_period_preview(uuid, date, date), public.supplier_wht_period_apply(uuid, uuid, date, date, jsonb),
  public.wht_notice_issue(uuid, text, uuid, date, date), public.wht_notice_get(uuid), public.wht_notice_void(uuid, text),
  public.booking_wht(uuid)
TO authenticated;

-- internal helpers: never callable from the app (only through the functions above)
REVOKE ALL ON FUNCTION ops_private.wht_book(uuid, uuid, text, numeric, date, text), ops_private.wht_period_rows(uuid, date, date),
  ops_private.wht_start(uuid), ops_private.wht_open_requests(uuid, uuid), ops_private.wht_settings(uuid),
  ops_private.wht_notice_json(public.wht_notices), fin_private.wht_method() FROM authenticated;
