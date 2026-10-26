-- Phase 4A: financial documents, cash movements, allocations (المرحلة الرابعة أ: المستندات المالية)
--
-- Concepts are kept separate:
--   * fin_documents      — a money document (receipt, refund, supplier payment, direct-to-supplier
--                          payment, account transfer, opening balance, reversal). Not revenue.
--   * fin_cash_movements — the actual in/out on a company-controlled account. Created only by the
--                          posting functions, in the same transaction as the document.
--   * fin_allocations    — how much of a document settles which reservation. Unallocated money
--                          stays as a customer credit / supplier advance, never as revenue.
-- Direct payments (customer paid the hotel/supplier itself) create NO cash movement: they settle
-- the customer's due and our payable to that supplier together, and must be fully allocated.
-- Posted documents are immutable; corrections are reversal documents. No deletes.

CREATE SCHEMA IF NOT EXISTS fin_private;
REVOKE ALL ON SCHEMA fin_private FROM PUBLIC, anon;
GRANT USAGE ON SCHEMA fin_private TO authenticated, service_role;
COMMENT ON SCHEMA fin_private IS 'Phase 4 finance functions (SECURITY DEFINER bodies behind public invoker wrappers).';

CREATE TABLE fin_private.ref_counters (
  prefix text NOT NULL, yy text NOT NULL, last int NOT NULL DEFAULT 0,
  PRIMARY KEY (prefix, yy)
);
REVOKE ALL ON fin_private.ref_counters FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- documents
CREATE TABLE public.fin_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('receipt','customer_refund','supplier_payment','supplier_refund',
                                     'direct_payment','account_transfer','opening_balance','reversal')),
  status text NOT NULL CHECK (status IN ('draft','posted','cancelled','reversed')),
  party_id uuid REFERENCES public.parties(id),
  supplier_party_id uuid REFERENCES public.parties(id),
  cash_account_id uuid REFERENCES public.cash_accounts(id),
  to_cash_account_id uuid REFERENCES public.cash_accounts(id),
  payment_method_id uuid REFERENCES public.payment_methods(id),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  doc_date date NOT NULL,
  transfer_ref text NOT NULL DEFAULT '' CHECK (length(transfer_ref) <= 120),
  counterparty_name text NOT NULL DEFAULT '' CHECK (length(counterparty_name) <= 200),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 1000),
  planned_allocations jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(planned_allocations) = 'array'),
  reversal_of uuid UNIQUE REFERENCES public.fin_documents(id),
  idempotency_key uuid NOT NULL UNIQUE,
  posted_at timestamptz, posted_by uuid REFERENCES public.profiles(id),
  cancelled_at timestamptz, cancelled_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT fin_documents_draft_kind CHECK (status <> 'draft' OR kind = 'supplier_payment'),
  CONSTRAINT fin_documents_shape CHECK (CASE kind
    WHEN 'receipt'          THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'customer_refund'  THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'supplier_payment' THEN party_id IS NOT NULL AND (status = 'draft' OR cash_account_id IS NOT NULL) AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'supplier_refund'  THEN party_id IS NOT NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL AND supplier_party_id IS NULL
    WHEN 'direct_payment'   THEN party_id IS NOT NULL AND supplier_party_id IS NOT NULL AND cash_account_id IS NULL AND to_cash_account_id IS NULL
    WHEN 'account_transfer' THEN party_id IS NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NOT NULL AND cash_account_id <> to_cash_account_id
    WHEN 'opening_balance'  THEN party_id IS NULL AND cash_account_id IS NOT NULL AND to_cash_account_id IS NULL
    WHEN 'reversal'         THEN reversal_of IS NOT NULL AND status = 'posted'
  END),
  CONSTRAINT fin_documents_reversal_only CHECK ((kind = 'reversal') = (reversal_of IS NOT NULL))
);
CREATE INDEX fin_documents_party_idx ON public.fin_documents(party_id, currency, doc_date);
CREATE INDEX fin_documents_supplier_idx ON public.fin_documents(supplier_party_id) WHERE supplier_party_id IS NOT NULL;
CREATE INDEX fin_documents_date_idx ON public.fin_documents(doc_date DESC, created_at DESC);
CREATE INDEX fin_documents_status_idx ON public.fin_documents(kind, status);
COMMENT ON TABLE public.fin_documents IS 'سندات القبض والصرف والتحويلات. السند ليس إيرادًا؛ الإيراد يُحتسب في المرحلة الخامسة.';
COMMENT ON COLUMN public.fin_documents.transfer_ref IS 'رقم التحويل / الإيصال البنكي — إلزامي لغير النقدي.';

-- ---------------------------------------------------------------- cash movements
CREATE TABLE public.fin_cash_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  cash_account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  direction smallint NOT NULL CHECK (direction IN (1, -1)),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  movement_date date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id),
  UNIQUE (document_id, cash_account_id, direction)
);
CREATE INDEX fin_cash_movements_account_idx ON public.fin_cash_movements(cash_account_id, movement_date, created_at);
COMMENT ON TABLE public.fin_cash_movements IS 'الحركة الفعلية على الخزائن والحسابات البنكية والمحافظ. لا تُعدل ولا تُحذف.';

-- ---------------------------------------------------------------- allocations
CREATE TABLE public.fin_allocations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  side text NOT NULL CHECK (side IN ('customer','supplier','direct')),
  supplier_party_id uuid REFERENCES public.parties(id),
  currency char(3) NOT NULL REFERENCES public.currencies(code),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','released')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  released_at timestamptz, released_by uuid REFERENCES public.profiles(id),
  release_reason text NOT NULL DEFAULT '' CHECK (length(release_reason) <= 500),
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid REFERENCES public.profiles(id),
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid REFERENCES public.profiles(id),
  CONSTRAINT fin_allocations_supplier CHECK ((side = 'customer') = (supplier_party_id IS NULL))
);
CREATE UNIQUE INDEX fin_allocations_active_uq ON public.fin_allocations(document_id, reservation_id) WHERE status = 'active';
CREATE INDEX fin_allocations_reservation_idx ON public.fin_allocations(reservation_id, currency) WHERE status = 'active';
CREATE INDEX fin_allocations_supplier_idx ON public.fin_allocations(supplier_party_id, currency) WHERE status = 'active';
COMMENT ON TABLE public.fin_allocations IS 'تخصيص مبلغ من سند على حجز. الجزء غير المخصص يبقى رصيدًا دائنًا للعميل أو دفعة مقدمة للمورد.';

-- ---------------------------------------------------------------- supplier column on line totals
CREATE OR REPLACE VIEW public.reservation_line_totals WITH (security_invoker = true) AS
SELECT 'stay'::text AS line_kind, s.id AS line_id, s.reservation_id, s.currency, s.status,
  CASE WHEN s.status = 'cancelled' THEN s.cancel_fee ELSE
    (coalesce((SELECT sum(rm.qty * rm.sell_unit) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * s.child_sell_unit - s.free_rooms * s.free_sell_unit) * s.nights + s.sell_adjustment END AS sell_total,
  CASE WHEN c.stay_id IS NULL THEN NULL WHEN s.status = 'cancelled' THEN c.cancel_fee_cost ELSE
    (coalesce((SELECT sum(rm.qty * coalesce((c.room_costs->>rm.room_type_code)::numeric, 0)) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * c.child_cost_unit - s.free_rooms * c.free_cost_unit) * s.nights + c.cost_adjustment END AS cost_total,
  s.supplier_party_id
FROM public.reservation_stays s LEFT JOIN public.reservation_stay_costs c ON c.stay_id = s.id
UNION ALL
SELECT 'transfer', t.id, t.reservation_id, t.currency, t.status,
  CASE WHEN t.status = 'cancelled' THEN t.cancel_fee ELSE t.seats * t.sell_per_seat + t.sell_adjustment END,
  CASE WHEN c.transfer_id IS NULL THEN NULL WHEN t.status = 'cancelled' THEN c.cancel_fee_cost ELSE t.seats * c.cost_per_seat + c.cost_adjustment END,
  t.supplier_party_id
FROM public.reservation_transfers t LEFT JOIN public.reservation_transfer_costs c ON c.transfer_id = t.id
UNION ALL
SELECT 'extra', e.id, e.reservation_id, e.currency, e.status,
  CASE WHEN e.status = 'cancelled' THEN e.cancel_fee ELSE round(e.qty * e.sell_unit, 2) END,
  CASE WHEN c.extra_id IS NULL THEN NULL WHEN e.status = 'cancelled' THEN c.cancel_fee_cost ELSE round(e.qty * c.cost_unit, 2) END,
  e.supplier_party_id
FROM public.reservation_extras e LEFT JOIN public.reservation_extra_costs c ON c.extra_id = e.id;

-- ---------------------------------------------------------------- immutability guards
CREATE FUNCTION fin_private.guard_document() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE ignore text[] := ARRAY['status','updated_at','updated_by'];
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يمكن حذف المستندات المالية' USING ERRCODE = '42501'; END IF;
  IF OLD.status = 'draft' THEN
    IF NEW.status NOT IN ('draft','posted','cancelled') THEN RAISE EXCEPTION 'انتقال حالة غير صالح' USING ERRCODE = '23514'; END IF;
    RETURN NEW;
  END IF;
  IF NOT (OLD.status = 'posted' AND NEW.status = 'reversed') THEN
    RAISE EXCEPTION 'المستند المالي المُرحّل لا يُعدل؛ استخدم القيد العكسي' USING ERRCODE = '42501';
  END IF;
  IF (to_jsonb(NEW) - ignore) IS DISTINCT FROM (to_jsonb(OLD) - ignore) THEN
    RAISE EXCEPTION 'المستند المالي المُرحّل لا يُعدل؛ استخدم القيد العكسي' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_guard BEFORE UPDATE OR DELETE ON public.fin_documents FOR EACH ROW EXECUTE FUNCTION fin_private.guard_document();

CREATE FUNCTION fin_private.guard_movement() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  RAISE EXCEPTION 'حركات الحسابات لا تُعدل ولا تُحذف' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER fin_guard BEFORE UPDATE OR DELETE ON public.fin_cash_movements FOR EACH ROW EXECUTE FUNCTION fin_private.guard_movement();

CREATE FUNCTION fin_private.guard_allocation() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE ignore text[] := ARRAY['status','released_at','released_by','release_reason','updated_at','updated_by'];
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'لا يمكن حذف التخصيصات؛ ألغِ التخصيص بسبب' USING ERRCODE = '42501'; END IF;
  IF NOT (OLD.status = 'active' AND NEW.status = 'released') OR (to_jsonb(NEW) - ignore) IS DISTINCT FROM (to_jsonb(OLD) - ignore) THEN
    RAISE EXCEPTION 'التخصيص لا يُعدل؛ ألغِه وأنشئ تخصيصًا جديدًا' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fin_guard BEFORE UPDATE OR DELETE ON public.fin_allocations FOR EACH ROW EXECUTE FUNCTION fin_private.guard_allocation();

CREATE FUNCTION fin_private.stamp_movement() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.created_at := now(); NEW.created_by := auth.uid(); RETURN NEW; END $$;
CREATE TRIGGER fin_stamp BEFORE INSERT ON public.fin_cash_movements FOR EACH ROW EXECUTE FUNCTION fin_private.stamp_movement();

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['fin_documents','fin_allocations'] LOOP
    EXECUTE format('CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.stamp()', t);
    EXECUTE format('CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.%I FOR EACH ROW EXECUTE FUNCTION md_private.audit()', t);
  END LOOP;
  FOREACH t IN ARRAY ARRAY['fin_documents','fin_allocations','fin_cash_movements'] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('REVOKE ALL ON public.%I FROM PUBLIC, anon, authenticated', t);
    EXECUTE format('GRANT SELECT ON public.%I TO authenticated', t);
    EXECUTE format('GRANT ALL ON public.%I TO service_role', t);
    EXECUTE format('CREATE POLICY fin_read ON public.%I FOR SELECT TO authenticated USING (public.access_can(''finance.view''))', t);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION fin_private.guard_document(), fin_private.guard_movement(), fin_private.guard_allocation(), fin_private.stamp_movement()
  FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------- internal helpers
CREATE FUNCTION fin_private.next_ref(_prefix text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE y text := to_char(now() AT TIME ZONE 'Africa/Cairo', 'YY'); n int;
BEGIN
  INSERT INTO fin_private.ref_counters(prefix, yy, last) VALUES (_prefix, y, 1)
  ON CONFLICT (prefix, yy) DO UPDATE SET last = fin_private.ref_counters.last + 1
  RETURNING last INTO n;
  RETURN _prefix || y || '-' || lpad(n::text, 5, '0');
END $$;

CREATE FUNCTION fin_private.require(_permission text, _message text) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can(_permission) THEN RAISE EXCEPTION '%', _message USING ERRCODE = '42501'; END IF;
END $$;

-- Rejects zero/negative amounts and more than 2 decimals (no silent rounding of money).
CREATE FUNCTION fin_private.check_amount(_amount numeric) RETURNS numeric
LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
BEGIN
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'المبلغ يجب أن يكون أكبر من صفر' USING ERRCODE = '22023'; END IF;
  IF _amount <> round(_amount, 2) THEN RAISE EXCEPTION 'المبلغ يقبل رقمين عشريين فقط' USING ERRCODE = '22023'; END IF;
  IF _amount > 999999999999.99 THEN RAISE EXCEPTION 'المبلغ كبير جدًا' USING ERRCODE = '22023'; END IF;
  RETURN _amount;
END $$;

-- Serializes everything that changes a party's balances (credit, refunds, allocations).
CREATE FUNCTION fin_private.lock_party(_party uuid, _side text) RETURNS public.parties
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties;
BEGIN
  SELECT * INTO p FROM public.parties WHERE id = _party FOR NO KEY UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الطرف غير موجود' USING ERRCODE = '23503'; END IF;
  IF _side = 'customer' AND NOT p.is_customer THEN RAISE EXCEPTION 'هذا الطرف ليس عميلًا' USING ERRCODE = '23514'; END IF;
  IF _side = 'supplier' AND NOT p.is_supplier THEN RAISE EXCEPTION 'هذا الطرف ليس موردًا' USING ERRCODE = '23514'; END IF;
  RETURN p;
END $$;

CREATE FUNCTION fin_private.lock_account(_account uuid) RETURNS public.cash_accounts
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.cash_accounts;
BEGIN
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account FOR NO KEY UPDATE;
  IF a.id IS NULL THEN RAISE EXCEPTION 'الحساب/الخزينة غير موجود' USING ERRCODE = '23503'; END IF;
  RETURN a;
END $$;

CREATE FUNCTION fin_private.account_balance(_account uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _account
$$;

-- Caller must hold the account lock. Money out may never take an account below zero.
CREATE FUNCTION fin_private.move(_doc uuid, _account public.cash_accounts, _direction smallint, _amount numeric, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  INSERT INTO public.fin_cash_movements(document_id, cash_account_id, direction, amount, currency, movement_date)
  VALUES (_doc, _account.id, _direction, _amount, _account.currency, _date);
  IF _direction = -1 AND fin_private.account_balance(_account.id) < 0 THEN
    RAISE EXCEPTION 'الرصيد غير كافٍ في %', _account.name USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION fin_private.check_method(_method uuid, _transfer_ref text, _allow_direct boolean) RETURNS public.payment_methods
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m public.payment_methods;
BEGIN
  SELECT * INTO m FROM public.payment_methods WHERE id = _method;
  IF m.id IS NULL THEN RAISE EXCEPTION 'اختر طريقة الدفع' USING ERRCODE = '23503'; END IF;
  IF NOT m.is_active THEN RAISE EXCEPTION 'طريقة الدفع موقوفة' USING ERRCODE = '23514'; END IF;
  IF m.kind = 'hotel_direct' AND NOT _allow_direct THEN
    RAISE EXCEPTION 'التحصيل المباشر لدى الفندق يُسجل كدفع مباشر للمورد وليس في خزينة الشركة' USING ERRCODE = '23514';
  END IF;
  IF m.kind IN ('bank_transfer','bank_deposit','wallet','instant_transfer','card') AND btrim(coalesce(_transfer_ref,'')) = '' THEN
    RAISE EXCEPTION 'أدخل رقم التحويل / المرجع لطريقة الدفع غير النقدية' USING ERRCODE = '23514';
  END IF;
  RETURN m;
END $$;

-- Customer due on a reservation in one currency (drafts owe nothing yet; cancelled lines = fees).
CREATE FUNCTION fin_private.cust_due(_reservation uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(t.sell_total), 0) FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
  WHERE t.reservation_id = _reservation AND t.currency = _currency AND r.status <> 'draft'
$$;

CREATE FUNCTION fin_private.cust_paid(_reservation uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
  WHERE reservation_id = _reservation AND currency = _currency AND status = 'active' AND side IN ('customer','direct')
$$;

-- NULL when any line of that supplier still has no cost recorded.
CREATE FUNCTION fin_private.sup_due(_reservation uuid, _supplier uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN bool_or(t.cost_total IS NULL) THEN NULL ELSE coalesce(sum(t.cost_total), 0) END
  FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
  WHERE t.reservation_id = _reservation AND t.supplier_party_id = _supplier AND t.currency = _currency AND r.status <> 'draft'
$$;

CREATE FUNCTION fin_private.sup_paid(_reservation uuid, _supplier uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
  WHERE reservation_id = _reservation AND supplier_party_id = _supplier AND currency = _currency AND status = 'active' AND side IN ('supplier','direct')
$$;

CREATE FUNCTION fin_private.doc_allocated(_doc uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(amount), 0) FROM public.fin_allocations WHERE document_id = _doc AND status = 'active'
$$;

-- Unallocated customer credit: posted receipts − their active allocations − posted refunds.
CREATE FUNCTION fin_private.customer_credit(_party uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT sum(d.amount - fin_private.doc_allocated(d.id)) FROM public.fin_documents d
                   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'receipt' AND d.status = 'posted'), 0)
       - coalesce((SELECT sum(d.amount) FROM public.fin_documents d
                   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'customer_refund' AND d.status = 'posted'), 0)
$$;

-- Unallocated supplier advance: posted payments − their active allocations − posted supplier refunds.
CREATE FUNCTION fin_private.supplier_advance(_party uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT sum(d.amount - fin_private.doc_allocated(d.id)) FROM public.fin_documents d
                   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'supplier_payment' AND d.status = 'posted'), 0)
       - coalesce((SELECT sum(d.amount) FROM public.fin_documents d
                   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'supplier_refund' AND d.status = 'posted'), 0)
$$;

CREATE FUNCTION fin_private.result(_doc public.fin_documents, _duplicate boolean) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('id', _doc.id, 'ref', _doc.ref, 'status', _doc.status, 'duplicate', _duplicate)
$$;

-- Idempotency: same key → same document. Serialized per key with an advisory lock.
CREATE FUNCTION fin_private.existing(_key uuid, _kind text) RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents;
BEGIN
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مطلوب' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('fin:' || _key::text, 0));
  SELECT * INTO d FROM public.fin_documents WHERE idempotency_key = _key;
  IF d.id IS NOT NULL AND (d.kind <> _kind OR d.created_by IS DISTINCT FROM auth.uid()) THEN
    RAISE EXCEPTION 'مفتاح منع التكرار مستخدم لمستند آخر' USING ERRCODE = '23505';
  END IF;
  RETURN d;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['fin_private.next_ref(text)','fin_private.require(text,text)','fin_private.check_amount(numeric)',
    'fin_private.lock_party(uuid,text)','fin_private.lock_account(uuid)','fin_private.account_balance(uuid)',
    'fin_private.move(uuid,public.cash_accounts,smallint,numeric,date)','fin_private.check_method(uuid,text,boolean)',
    'fin_private.cust_due(uuid,text)','fin_private.cust_paid(uuid,text)','fin_private.sup_due(uuid,uuid,text)','fin_private.sup_paid(uuid,uuid,text)',
    'fin_private.doc_allocated(uuid)','fin_private.customer_credit(uuid,text)','fin_private.supplier_advance(uuid,text)',
    'fin_private.result(public.fin_documents,boolean)','fin_private.existing(uuid,text)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
  END LOOP;
END $$;
