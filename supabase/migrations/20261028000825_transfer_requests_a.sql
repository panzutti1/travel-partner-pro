-- Transfer requests («طلبات التحويل والصرف»).
--
-- * Any active employee can request money to leave the company, from «البنك» (no specific account) or from a
--   named cashbox, for one of three purposes:
--     customer_withdrawal — a customer takes money out of their balance (deducted only when finance pays it);
--     supplier_deposit    — a deposit (جدية حجز) to the hotel/supplier of one of our bookings;
--     other               — a mission, purchases or any other reason (posted as an expense document).
-- * Only the general manager (transfer_requests.approve) approves or rejects. On approval he may fix the exact
--   account, or leave it for finance to choose.
-- * Approved requests land in finance's «طلب تحويل عاجل» (transfer_requests.execute): finance picks the account
--   (when not fixed), records the transfer number (bank) or the receiver (cashbox) and the receipt image, and the
--   money actually leaves the account.
-- * A deposit whose booking is later cancelled becomes «مستحق على المورد»: finance claims it back and records the
--   refund (supplier_refund); it is never used for other bookings automatically.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','transfer_requests.approve'),
  ('finance','transfer_requests.execute'), ('general_manager','transfer_requests.execute'),
  ('system_administrator','transfer_requests.execute')
ON CONFLICT DO NOTHING;

-- ---------------------------------------------------------------- expense documents (other purposes)
ALTER TABLE public.fin_documents DROP CONSTRAINT fin_documents_kind_check;
ALTER TABLE public.fin_documents ADD CONSTRAINT fin_documents_kind_check CHECK (kind = ANY (ARRAY[
  'receipt','customer_refund','supplier_payment','supplier_refund','direct_payment','account_transfer',
  'opening_balance','reversal','expense']));
ALTER TABLE public.fin_documents DROP CONSTRAINT fin_documents_shape;
ALTER TABLE public.fin_documents ADD CONSTRAINT fin_documents_shape CHECK (CASE kind
    WHEN 'receipt'          THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'customer_refund'  THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'supplier_payment' THEN party_id IS NOT NULL AND (status = 'draft' OR cash_account_id IS NOT NULL) AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'supplier_refund'  THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'direct_payment'   THEN party_id IS NOT NULL AND supplier_party_id IS NOT NULL AND cash_account_id IS NULL AND to_cash_account_id IS NULL
    WHEN 'account_transfer' THEN party_id IS NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NOT NULL AND cash_account_id <> to_cash_account_id
    WHEN 'opening_balance'  THEN party_id IS NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL
    WHEN 'expense'          THEN party_id IS NULL AND supplier_party_id IS NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL
    WHEN 'reversal'         THEN reversal_of IS NOT NULL AND status = 'posted'
  END);

CREATE OR REPLACE FUNCTION fin_private.insert_doc(_key uuid, _kind text, _status text, _party uuid, _supplier uuid, _account uuid,
  _to_account uuid, _method uuid, _currency text, _amount numeric, _date date, _transfer_ref text, _counterparty text, _notes text,
  _reason text, _planned jsonb, _reversal_of uuid)
RETURNS fin_documents LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents;
BEGIN
  INSERT INTO public.fin_documents(ref, kind, status, party_id, supplier_party_id, cash_account_id, to_cash_account_id, payment_method_id,
    currency, amount, doc_date, transfer_ref, counterparty_name, notes, reason, planned_allocations, reversal_of, idempotency_key, posted_at, posted_by)
  VALUES (fin_private.next_ref(CASE _kind WHEN 'receipt' THEN 'RC' WHEN 'customer_refund' THEN 'CR' WHEN 'supplier_payment' THEN 'PY'
            WHEN 'supplier_refund' THEN 'SR' WHEN 'direct_payment' THEN 'DP' WHEN 'account_transfer' THEN 'TR'
            WHEN 'opening_balance' THEN 'OB' WHEN 'expense' THEN 'EX' ELSE 'RV' END),
          _kind, _status, _party, _supplier, _account, _to_account, _method, _currency, fin_private.check_amount(_amount),
          fin_private.check_date(_date), btrim(coalesce(_transfer_ref,'')), btrim(coalesce(_counterparty,'')), btrim(coalesce(_notes,'')),
          btrim(coalesce(_reason,'')), coalesce(_planned,'[]'::jsonb), _reversal_of, _key,
          CASE WHEN _status = 'posted' THEN now() END, CASE WHEN _status = 'posted' THEN auth.uid() END)
  RETURNING * INTO d;
  RETURN d;
END $$;

-- ---------------------------------------------------------------- requests
CREATE TABLE public.transfer_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  purpose text NOT NULL CHECK (purpose IN ('customer_withdrawal','supplier_deposit','other')),
  category text NOT NULL DEFAULT '' CHECK (category IN ('','mission','purchase','other')),
  department text NOT NULL DEFAULT '' CHECK (length(department) <= 80),
  party_id uuid REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 1 AND 1000),
  source_kind text NOT NULL CHECK (source_kind IN ('bank','cashbox')),
  source_account_id uuid REFERENCES public.cash_accounts(id),
  payee_name text NOT NULL DEFAULT '' CHECK (length(payee_name) <= 200),
  payee_bank text NOT NULL DEFAULT '' CHECK (length(payee_bank) <= 120),
  payee_account text NOT NULL DEFAULT '' CHECK (length(payee_account) <= 120),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','executed','cancelled')),
  requested_by uuid REFERENCES public.profiles(id),
  decided_by uuid REFERENCES public.profiles(id), decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 1000),
  approved_account_id uuid REFERENCES public.cash_accounts(id),
  executed_by uuid REFERENCES public.profiles(id), executed_at timestamptz,
  document_id uuid UNIQUE REFERENCES public.fin_documents(id),
  receipt_path text NOT NULL DEFAULT '' CHECK (length(receipt_path) <= 300),
  refund_document_id uuid UNIQUE REFERENCES public.fin_documents(id),
  refunded_by uuid REFERENCES public.profiles(id), refunded_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  CONSTRAINT transfer_requests_shape CHECK (CASE purpose
    WHEN 'customer_withdrawal' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'supplier_deposit'    THEN party_id IS NOT NULL AND reservation_id IS NOT NULL AND category = ''
    WHEN 'other'               THEN party_id IS NULL AND reservation_id IS NULL AND category <> ''
  END),
  CONSTRAINT transfer_requests_source CHECK (source_kind = 'cashbox' OR source_account_id IS NULL),
  CONSTRAINT transfer_requests_cashbox CHECK (source_kind = 'bank' OR source_account_id IS NOT NULL),
  CONSTRAINT transfer_requests_executed CHECK ((status = 'executed') = (document_id IS NOT NULL))
);
CREATE INDEX transfer_requests_status_idx ON public.transfer_requests(status, created_at DESC);
CREATE INDEX transfer_requests_requester_idx ON public.transfer_requests(requested_by, created_at DESC);
CREATE INDEX transfer_requests_reservation_idx ON public.transfer_requests(reservation_id) WHERE reservation_id IS NOT NULL;
ALTER TABLE public.transfer_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.transfer_requests FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.transfer_requests TO authenticated;
GRANT ALL ON public.transfer_requests TO service_role;
CREATE POLICY trq_read ON public.transfer_requests FOR SELECT TO authenticated
  USING (requested_by = auth.uid() OR public.access_can('transfer_requests.approve') OR public.access_can('transfer_requests.execute'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.transfer_requests FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
COMMENT ON TABLE public.transfer_requests IS 'طلبات التحويل/الصرف: موافقة المدير العام ثم تنفيذ الحسابات.';

-- ---------------------------------------------------------------- helpers
CREATE FUNCTION ops_private.tr_manager() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('transfer_requests.approve') OR public.access_can('transfer_requests.execute')
$$;

-- the booking line (stay or service) behind a hotel_bookings row, with its supplier and currency
CREATE FUNCTION ops_private.tr_booking_line(_reservation uuid, OUT supplier uuid, OUT currency text, OUT stage text, OUT ref text)
RETURNS record LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT t.supplier_party_id, t.currency::text, b.stage, r.ref
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.reservation_line_totals t ON t.reservation_id = b.reservation_id AND t.line_id = coalesce(b.stay_id, b.extra_id)
  WHERE b.reservation_id = _reservation
$$;

-- what is still owed to the booking's supplier, minus deposits already requested and not yet paid
CREATE FUNCTION ops_private.tr_deposit_room(_reservation uuid, _except uuid) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE l record; due numeric;
BEGIN
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.supplier IS NULL THEN RETURN NULL; END IF;
  due := fin_private.sup_due(_reservation, l.supplier, l.currency);
  IF due IS NULL THEN RETURN NULL; END IF;
  RETURN due - fin_private.sup_paid(_reservation, l.supplier, l.currency)
       - coalesce((SELECT sum(q.amount) FROM public.transfer_requests q
                   WHERE q.reservation_id = _reservation AND q.status IN ('pending','approved') AND q.id IS DISTINCT FROM _except), 0);
END $$;

CREATE FUNCTION ops_private.tr_check_account(_account uuid, _currency text, _source text) RETURNS public.cash_accounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.cash_accounts;
BEGIN
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account;
  IF a.id IS NULL OR NOT a.is_active OR a.code LIKE 'NET-%' OR a.kind = 'card_terminal' THEN
    RAISE EXCEPTION 'اختر حسابًا أو خزينة صالحة' USING ERRCODE = '23514';
  END IF;
  IF a.currency <> _currency THEN
    RAISE EXCEPTION 'عملة % (%) لا تطابق عملة الطلب (%)', a.name, a.currency, _currency USING ERRCODE = '23514';
  END IF;
  IF _source = 'cashbox' AND a.kind <> 'cashbox' THEN RAISE EXCEPTION 'الطلب من خزينة؛ اختر خزينة' USING ERRCODE = '23514'; END IF;
  IF _source = 'bank' AND a.kind = 'cashbox' THEN RAISE EXCEPTION 'الطلب من البنك؛ اختر حسابًا بنكيًا أو محفظة' USING ERRCODE = '23514'; END IF;
  RETURN a;
END $$;

-- ---------------------------------------------------------------- create / cancel
CREATE FUNCTION ops_private.tr_create(_purpose text, _category text, _department text, _party uuid, _reservation uuid,
  _currency text, _amount numeric, _description text, _source_kind text, _source_account uuid,
  _payee_name text, _payee_bank text, _payee_account text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; l record; room numeric; avail numeric; cur text := upper(btrim(coalesce(_currency, ''))); q public.transfer_requests;
        pname text := btrim(coalesce(_payee_name, '')); pbank text := btrim(coalesce(_payee_bank, '')); pacc text := btrim(coalesce(_payee_account, ''));
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  IF _purpose NOT IN ('customer_withdrawal','supplier_deposit','other') THEN RAISE EXCEPTION 'اختر سبب التحويل' USING ERRCODE = '22023'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_description, '')) = '' THEN RAISE EXCEPTION 'اكتب تفاصيل الطلب' USING ERRCODE = '23514'; END IF;
  IF _source_kind NOT IN ('bank','cashbox') THEN RAISE EXCEPTION 'اختر التحويل من البنك أو من خزينة' USING ERRCODE = '22023'; END IF;

  IF _purpose = 'customer_withdrawal' THEN
    p := fin_private.lock_party(_party, 'customer');
    IF cur = '' THEN cur := p.default_currency; END IF;
    avail := fin_private.confirmed_credit(p.id, cur);
    IF _amount > avail THEN
      RAISE EXCEPTION 'المبلغ أكبر من رصيد العميل المتاح (% %)', greatest(avail, 0), cur USING ERRCODE = '23514';
    END IF;
    IF pname = '' THEN pname := p.name; END IF;
  ELSIF _purpose = 'supplier_deposit' THEN
    SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
    IF l.ref IS NULL THEN RAISE EXCEPTION 'اختر الحجز' USING ERRCODE = '23503'; END IF;
    IF l.stage IN ('cancelled','checked_in') THEN RAISE EXCEPTION 'الحجز % ملغى أو منفذ؛ لا يمكن طلب جدية له', l.ref USING ERRCODE = '23514'; END IF;
    IF l.supplier IS NULL THEN RAISE EXCEPTION 'لا يوجد مورد مسجل على الحجز %', l.ref USING ERRCODE = '23514'; END IF;
    cur := l.currency;
    room := ops_private.tr_deposit_room(_reservation, NULL);
    IF room IS NULL THEN RAISE EXCEPTION 'تكلفة الحجز % غير مسجلة؛ لا يمكن تحديد المستحق للمورد', l.ref USING ERRCODE = '23514'; END IF;
    IF _amount > room THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي للمورد على الحجز % (% %)', l.ref, greatest(room, 0), cur USING ERRCODE = '23514';
    END IF;
    _party := l.supplier;
    IF pname = '' THEN SELECT name INTO pname FROM public.parties WHERE id = l.supplier; END IF;
  ELSE
    IF coalesce(_category, '') NOT IN ('mission','purchase','other') THEN RAISE EXCEPTION 'اختر نوع الصرف' USING ERRCODE = '23514'; END IF;
    _party := NULL; _reservation := NULL;
    IF pname = '' THEN RAISE EXCEPTION 'اكتب اسم المستفيد' USING ERRCODE = '23514'; END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514'; END IF;

  IF _source_kind = 'cashbox' THEN
    PERFORM ops_private.tr_check_account(_source_account, cur, 'cashbox');
  ELSE
    _source_account := NULL;
    IF pacc = '' THEN RAISE EXCEPTION 'اكتب رقم حساب أو محفظة المستفيد' USING ERRCODE = '23514'; END IF;
  END IF;

  INSERT INTO public.transfer_requests(ref, purpose, category, department, party_id, reservation_id, currency, amount, description,
    source_kind, source_account_id, payee_name, payee_bank, payee_account, requested_by)
  VALUES (fin_private.next_ref('TQ'), _purpose, CASE WHEN _purpose = 'other' THEN _category ELSE '' END,
    left(btrim(coalesce(_department, '')), 80), _party, CASE WHEN _purpose = 'supplier_deposit' THEN _reservation END,
    cur, round(_amount, 2), left(btrim(_description), 1000), _source_kind, _source_account,
    left(pname, 200), left(pbank, 120), left(pacc, 120), auth.uid())
  RETURNING * INTO q;
  IF q.reservation_id IS NOT NULL THEN
    PERFORM ops_private.res_event(q.reservation_id, 'deposit_requested', NULL, NULL, '',
      jsonb_build_object('request', q.ref, 'amount', q.amount, 'currency', q.currency));
  END IF;
  RETURN jsonb_build_object('id', q.id, 'ref', q.ref);
END $$;

CREATE FUNCTION ops_private.tr_cancel(_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.transfer_requests;
BEGIN
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF q.requested_by IS DISTINCT FROM auth.uid() THEN RAISE EXCEPTION 'إلغاء الطلب لصاحبه فقط' USING ERRCODE = '42501'; END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب لم يعد بانتظار الموافقة' USING ERRCODE = '23514'; END IF;
  UPDATE public.transfer_requests SET status = 'cancelled', decision_note = left(btrim(coalesce(_reason, '')), 1000),
         decided_by = auth.uid(), decided_at = now() WHERE id = _id;
END $$;

-- ---------------------------------------------------------------- general manager decision
CREATE FUNCTION ops_private.tr_decide(_id uuid, _approve boolean, _account uuid, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.transfer_requests; a public.cash_accounts; room numeric; avail numeric;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الموافقة على طلبات التحويل للمدير العام فقط' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF NOT _approve THEN
    IF q.status NOT IN ('pending','approved') THEN RAISE EXCEPTION 'لا يمكن رفض هذا الطلب الآن' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '23514'; END IF;
    UPDATE public.transfer_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(),
           decision_note = left(btrim(_note), 1000), approved_account_id = NULL WHERE id = _id;
    RETURN;
  END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ليس بانتظار الموافقة' USING ERRCODE = '23514'; END IF;
  IF _account IS NOT NULL THEN
    a := ops_private.tr_check_account(_account, q.currency, NULL);
  END IF;
  IF q.purpose = 'customer_withdrawal' THEN
    avail := fin_private.confirmed_credit(q.party_id, q.currency);
    IF q.amount > avail THEN
      RAISE EXCEPTION 'رصيد العميل المتاح الآن (% %) أقل من المطلوب', greatest(avail, 0), q.currency USING ERRCODE = '23514';
    END IF;
  ELSIF q.purpose = 'supplier_deposit' THEN
    room := ops_private.tr_deposit_room(q.reservation_id, q.id);
    IF (SELECT stage FROM public.hotel_bookings WHERE reservation_id = q.reservation_id) IN ('cancelled','checked_in') THEN
      RAISE EXCEPTION 'الحجز ملغى أو منفذ؛ ارفض الطلب' USING ERRCODE = '23514';
    END IF;
    IF room IS NULL OR q.amount > room THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي للمورد على الحجز (% %)', greatest(coalesce(room, 0), 0), q.currency USING ERRCODE = '23514';
    END IF;
  END IF;
  UPDATE public.transfer_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(),
         decision_note = left(btrim(coalesce(_note, '')), 1000), approved_account_id = a.id,
         source_kind = CASE WHEN a.id IS NULL THEN source_kind WHEN a.kind = 'cashbox' THEN 'cashbox' ELSE 'bank' END,
         source_account_id = CASE WHEN a.id IS NULL THEN source_account_id WHEN a.kind = 'cashbox' THEN a.id ELSE NULL END
   WHERE id = _id;
END $$;

-- ---------------------------------------------------------------- finance executes
CREATE FUNCTION ops_private.tr_execute(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text,
  _doc_date date, _receipt_path text, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.transfer_requests; a public.cash_accounts; m public.payment_methods; d public.fin_documents; l record;
        acc uuid; avail numeric; room numeric; k text; ref text := btrim(coalesce(_transfer_ref, '')); rcv text := btrim(coalesce(_receiver, ''));
        path text := btrim(coalesce(_receipt_path, ''));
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

  acc := coalesce(q.approved_account_id, q.source_account_id, _account);
  IF acc IS NULL THEN RAISE EXCEPTION 'اختر الحساب الذي يُحوَّل منه' USING ERRCODE = '23514'; END IF;
  IF _account IS NOT NULL AND _account <> acc THEN
    RAISE EXCEPTION 'الحساب محدد في الطلب ولا يمكن تغييره' USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.tr_check_account(acc, q.currency, q.source_kind);
  m := fin_private.check_method(_method, ref, false);
  IF q.source_kind = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الصرف من الخزينة نقدًا' USING ERRCODE = '23514'; END IF;
    IF rcv = '' THEN RAISE EXCEPTION 'اكتب اسم مستلم المبلغ' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل' USING ERRCODE = '23514'; END IF;
    IF ref = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
    IF path = '' THEN RAISE EXCEPTION 'ارفع صورة إيصال التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> q.id::text THEN RAISE EXCEPTION 'مسار الإيصال غير صالح' USING ERRCODE = '22023'; END IF;

  k := CASE q.purpose WHEN 'customer_withdrawal' THEN 'customer_refund' WHEN 'supplier_deposit' THEN 'supplier_payment' ELSE 'expense' END;
  d := fin_private.existing(_key, k);
  IF d.id IS NOT NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مستخدم' USING ERRCODE = '23505'; END IF;

  -- lock order: party → reservation → account
  IF q.purpose = 'customer_withdrawal' THEN
    PERFORM fin_private.lock_party(q.party_id, 'customer');
    avail := fin_private.confirmed_credit(q.party_id, q.currency);
    IF q.amount > avail THEN
      RAISE EXCEPTION 'رصيد العميل المتاح الآن (% %) أقل من المطلوب', greatest(avail, 0), q.currency USING ERRCODE = '23514';
    END IF;
  ELSIF q.purpose = 'supplier_deposit' THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');
    PERFORM 1 FROM public.reservations WHERE id = q.reservation_id FOR UPDATE;
    SELECT * INTO l FROM ops_private.tr_booking_line(q.reservation_id);
    IF l.stage IN ('cancelled','checked_in') THEN RAISE EXCEPTION 'الحجز % ملغى أو منفذ؛ لا يمكن تحويل الجدية', l.ref USING ERRCODE = '23514'; END IF;
    room := ops_private.tr_deposit_room(q.reservation_id, q.id);
    IF room IS NULL OR q.amount > room THEN
      RAISE EXCEPTION 'المبلغ أكبر من المتبقي للمورد على الحجز % (% %)', l.ref, greatest(coalesce(room, 0), 0), q.currency USING ERRCODE = '23514';
    END IF;
  END IF;
  a := fin_private.active_account(acc, q.currency);

  d := fin_private.insert_doc(_key, k, 'posted', CASE WHEN k = 'expense' THEN NULL ELSE q.party_id END, NULL, a.id, NULL, m.id,
         q.currency, q.amount, coalesce(_doc_date, (now() AT TIME ZONE 'Africa/Cairo')::date), ref,
         CASE WHEN q.source_kind = 'cashbox' THEN rcv ELSE q.payee_name END,
         left(btrim(coalesce(_notes, '')), 2000), 'طلب تحويل ' || q.ref || ' — ' || left(q.description, 900), '[]', NULL);
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  IF q.purpose = 'supplier_deposit' THEN
    INSERT INTO public.fin_allocations(document_id, reservation_id, side, supplier_party_id, currency, amount, note)
    VALUES (d.id, q.reservation_id, 'supplier', q.party_id, q.currency, q.amount, 'جدية حجز — ' || q.ref);
    PERFORM ops_private.res_event(q.reservation_id, 'deposit_paid', NULL, NULL, '',
      jsonb_build_object('request', q.ref, 'document', d.ref, 'amount', q.amount, 'currency', q.currency));
  END IF;
  UPDATE public.transfer_requests SET status = 'executed', executed_by = auth.uid(), executed_at = now(), document_id = d.id,
         receipt_path = path WHERE id = q.id;
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false);
END $$;

-- ---------------------------------------------------------------- cancelled booking → claim the deposit back
CREATE FUNCTION ops_private.tr_refund_due(_q public.transfer_requests) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _q.purpose = 'supplier_deposit' AND _q.status = 'executed' AND _q.refund_document_id IS NULL
     AND EXISTS (SELECT 1 FROM public.hotel_bookings b WHERE b.reservation_id = _q.reservation_id AND b.stage = 'cancelled')
$$;

CREATE FUNCTION ops_private.tr_refund_receive(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text,
  _doc_date date, _notes text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.transfer_requests; a public.cash_accounts; d public.fin_documents; al public.fin_allocations;
BEGIN
  IF NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'تسجيل الاسترداد للحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  IF q.refund_document_id IS NOT NULL THEN
    SELECT * INTO d FROM public.fin_documents WHERE id = q.refund_document_id;
    IF d.idempotency_key = _key THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
    RAISE EXCEPTION 'تم تسجيل الاسترداد من قبل' USING ERRCODE = '23514';
  END IF;
  IF NOT ops_private.tr_refund_due(q) THEN RAISE EXCEPTION 'لا يوجد مبلغ مستحق على المورد لهذا الطلب' USING ERRCODE = '23514'; END IF;
  d := fin_private.existing(_key, 'supplier_refund');
  IF d.id IS NOT NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مستخدم' USING ERRCODE = '23505'; END IF;
  PERFORM fin_private.lock_party(q.party_id, NULL);
  PERFORM 1 FROM public.reservations WHERE id = q.reservation_id FOR UPDATE;
  PERFORM ops_private.tr_check_account(_account, q.currency, NULL);
  PERFORM fin_private.check_method(_method, _transfer_ref, false);
  a := fin_private.active_account(_account, q.currency);
  FOR al IN SELECT * FROM public.fin_allocations WHERE document_id = q.document_id AND status = 'active' FOR UPDATE LOOP
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'الحجز ملغى — استرداد الجدية ' || q.ref WHERE id = al.id;
  END LOOP;
  d := fin_private.insert_doc(_key, 'supplier_refund', 'posted', q.party_id, NULL, a.id, NULL, _method, q.currency, q.amount,
         coalesce(_doc_date, (now() AT TIME ZONE 'Africa/Cairo')::date), _transfer_ref, '',
         left(btrim(coalesce(_notes, '')), 2000), 'استرداد جدية حجز ملغى — ' || q.ref, '[]', NULL);
  PERFORM fin_private.move(d.id, a, (1)::smallint, d.amount, d.doc_date);
  UPDATE public.transfer_requests SET refund_document_id = d.id, refunded_by = auth.uid(), refunded_at = now() WHERE id = q.id;
  PERFORM ops_private.res_event(q.reservation_id, 'deposit_refunded', NULL, NULL, '',
    jsonb_build_object('request', q.ref, 'document', d.ref, 'amount', q.amount, 'currency', q.currency));
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false);
END $$;
