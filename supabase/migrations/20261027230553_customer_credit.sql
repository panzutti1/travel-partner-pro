-- Customer credit accounts («عملاء كريديت») and customer/supplier netting («مقاصة»).
--
-- * parties.payment_mode: cash (default, pays per booking) or credit. Only finance (receipts.create) sets the
--   mode and parties.credit_limit (in the party's default currency).
-- * Top-up («شحن رصيد»): the booking team or finance records a receipt without a booking. A transfer waits for
--   finance confirmation (fin_transfer_checks with party_id, reservation_id NULL); only confirmed money counts.
-- * Credit customers' bookings are paid automatically: confirmed balance is allocated first (oldest arrival
--   first), then the credit limit covers the rest. Within the limit the booking goes straight to the hotel;
--   over the limit it waits in «انتظار التأكيد» until finance approves (hotel_booking_credit_approve).
-- * Netting: when the customer is also our supplier, finance moves an amount we owe them (supplier dues on
--   bookings) into their customer balance through an internal netting account (in = out, no cash moves).

ALTER TABLE public.parties ADD COLUMN payment_mode text NOT NULL DEFAULT 'cash' CHECK (payment_mode IN ('cash','credit'));

CREATE FUNCTION md_private.party_credit_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'INSERT' AND (NEW.payment_mode <> 'cash' OR NEW.credit_limit IS NOT NULL))
     OR (TG_OP = 'UPDATE' AND (NEW.payment_mode IS DISTINCT FROM OLD.payment_mode OR NEW.credit_limit IS DISTINCT FROM OLD.credit_limit)) THEN
    IF NOT public.access_can('receipts.create') AND auth.uid() IS NOT NULL THEN
      RAISE EXCEPTION 'نوع التعامل والحد الائتماني تحددهم الحسابات' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER md_party_credit_guard BEFORE INSERT OR UPDATE ON public.parties FOR EACH ROW EXECUTE FUNCTION md_private.party_credit_guard();

ALTER TABLE public.hotel_bookings ADD COLUMN credit_approved_at timestamptz, ADD COLUMN credit_approved_by uuid,
  ADD COLUMN credit_note text NOT NULL DEFAULT '' CHECK (length(credit_note) <= 500);

-- deposits have no booking
ALTER TABLE public.fin_transfer_checks ALTER COLUMN reservation_id DROP NOT NULL;
ALTER TABLE public.fin_transfer_checks ADD COLUMN party_id uuid REFERENCES public.parties(id);
UPDATE public.fin_transfer_checks t SET party_id = d.party_id FROM public.fin_documents d WHERE d.id = t.document_id AND t.party_id IS NULL;
CREATE INDEX fin_transfer_checks_party_idx ON public.fin_transfer_checks(party_id);

-- internal netting method
INSERT INTO public.payment_methods(code, name_ar, kind, is_active, sort_order)
SELECT 'netting', 'مقاصة (عميل/مورد)', 'other', true, 90
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'netting');

-- ---------------------------------------------------------------- balances
-- confirmed customer balance: unallocated receipts minus refunds, without receipts still waiting for finance
CREATE FUNCTION fin_private.confirmed_credit(_party uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT fin_private.customer_credit(_party, _currency)
       - coalesce((SELECT sum(d.amount - fin_private.doc_allocated(d.id))
                   FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                   WHERE d.party_id = _party AND d.currency = _currency AND d.status = 'posted' AND t.status = 'pending'), 0)
$$;

CREATE FUNCTION fin_private.pending_deposits(_party uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(d.amount), 0) FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
  WHERE t.party_id = _party AND t.reservation_id IS NULL AND d.currency = _currency AND d.status = 'posted' AND t.status = 'pending'
$$;

-- credit in use: what the customer still owes on bookings already sent to the supplier
CREATE FUNCTION ops_private.credit_used(_party uuid, _currency text, _exclude uuid DEFAULT NULL) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(greatest(m.due - m.paid, 0)), 0)
  FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
  CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
  WHERE r.customer_party_id = _party AND m.currency = _currency
    AND b.stage IN ('hotel_confirmation','confirmed','checked_in')
    AND (_exclude IS NULL OR b.reservation_id <> _exclude)
$$;

CREATE FUNCTION ops_private.credit_status(_party uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'mode', p.payment_mode, 'currency', p.default_currency, 'limit', coalesce(p.credit_limit, 0),
    'balance', greatest(fin_private.confirmed_credit(p.id, p.default_currency), 0),
    'pending_deposits', fin_private.pending_deposits(p.id, p.default_currency),
    'used', ops_private.credit_used(p.id, p.default_currency),
    'headroom', CASE WHEN p.payment_mode = 'credit'
                     THEN coalesce(p.credit_limit, 0) - ops_private.credit_used(p.id, p.default_currency) ELSE 0 END)
  FROM public.parties p WHERE p.id = _party
$$;

-- spend confirmed balance on the customer's open bookings (oldest arrival first); credit customers only
CREATE FUNCTION ops_private.apply_customer_balance(_party uuid, _currency text) RETURNS numeric
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; bk record; avail numeric; free numeric; need numeric; amt numeric; used numeric := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party AND payment_mode = 'credit') THEN RETURN 0; END IF;
  FOR d IN SELECT x.* FROM public.fin_documents x
            WHERE x.party_id = _party AND x.currency = _currency AND x.kind = 'receipt' AND x.status = 'posted'
              AND x.amount > fin_private.doc_allocated(x.id)
              AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = x.id AND t.status = 'pending')
            ORDER BY x.doc_date, x.created_at LOOP
    FOR bk IN SELECT b.reservation_id, m.due - m.paid AS owed
               FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
               CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
               JOIN public.reservation_stays s ON s.id = b.stay_id
               WHERE r.customer_party_id = _party AND m.currency = _currency AND b.stage <> 'cancelled' AND m.due - m.paid > 0
               ORDER BY s.check_in, r.created_at LOOP
      free := d.amount - fin_private.doc_allocated(d.id);
      EXIT WHEN free <= 0;
      avail := fin_private.confirmed_credit(_party, _currency);
      EXIT WHEN avail <= 0;
      SELECT m.due - m.paid INTO need FROM ops_private.hb_money(bk.reservation_id) m;  -- fresh: earlier receipts may have paid it
      amt := least(free, need, avail);
      CONTINUE WHEN amt <= 0;
      IF EXISTS (SELECT 1 FROM public.fin_allocations WHERE document_id = d.id AND reservation_id = bk.reservation_id AND status = 'active') THEN
        CONTINUE;  -- one allocation per receipt and booking
      END IF;
      PERFORM fin_private.alloc(d, bk.reservation_id, amt, 'خصم من رصيد العميل');
      used := used + amt;
    END LOOP;
  END LOOP;
  RETURN used;
END $$;

-- ---------------------------------------------------------------- credit check before going to the hotel
-- returns NULL when the booking may go to the hotel, else the reason it may not
CREATE FUNCTION ops_private.hb_payment_block(_reservation uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; p public.parties; b public.hotel_bookings; mon record; head numeric;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO p FROM public.parties WHERE id = r.customer_party_id;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  IF p.payment_mode = 'credit' AND p.default_currency = mon.currency THEN
    IF b.credit_approved_at IS NOT NULL OR mon.due - mon.paid <= 0 THEN RETURN NULL; END IF;
    head := coalesce(p.credit_limit, 0) - ops_private.credit_used(p.id, mon.currency, _reservation);
    IF mon.due - mon.paid <= head THEN RETURN NULL; END IF;
    RETURN format('تجاوز الحد الائتماني للعميل: المطلوب %s والمتاح %s %s؛ يحتاج موافقة الحسابات',
                  mon.due - mon.paid, greatest(head, 0), mon.currency);
  END IF;
  IF mon.paid <= 0 THEN RETURN 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق'; END IF;
  RETURN NULL;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_send_to_hotel(_reservation uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; why text; cur text;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT ops_private.hb_names_complete(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل الإرسال للفندق' USING ERRCODE = '23514';
  END IF;
  cur := (ops_private.hb_money(_reservation)).currency;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, cur);
  why := ops_private.hb_payment_block(_reservation);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', why USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'sent_to_hotel', 'stay', b.stay_id, '', '{}');
END $$;

-- credit customers: booking goes to the hotel by itself when names are complete and it is covered
CREATE FUNCTION ops_private.hb_try_auto_send(_reservation uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = r.customer_party_id AND payment_mode = 'credit') THEN RETURN false; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, (ops_private.hb_money(_reservation)).currency);
  IF b.stage <> 'awaiting' OR NOT ops_private.hb_names_complete(b.stay_id) OR ops_private.hb_payment_block(_reservation) IS NOT NULL THEN
    RETURN false;
  END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'sent_to_hotel', 'stay', b.stay_id, 'عميل كريديت: خصم تلقائي من الرصيد/الحد الائتماني', '{}');
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_book(_hotel uuid, _check_in date, _check_out date, _meal_plan text, _currency text,
                                    _rooms jsonb, _customer uuid, _new_customer jsonb, _notes text, _sell_total numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE res jsonb; sent boolean;
BEGIN
  res := ops_private.hb_create(_hotel, _check_in, _check_out, _meal_plan, _currency, _rooms, _customer, _new_customer, _notes);
  PERFORM ops_private.hb_apply_total((res->>'id')::uuid, _sell_total);
  sent := ops_private.hb_try_auto_send((res->>'id')::uuid);
  RETURN res || jsonb_build_object('auto_sent', sent);
END $$;

-- finance approves going over the credit limit
CREATE FUNCTION ops_private.hb_credit_approve(_reservation uuid, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; r public.reservations; sent boolean;
BEGIN
  IF NOT public.access_can('receipts.create') THEN RAISE EXCEPTION 'موافقة تجاوز الحد الائتماني للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = r.customer_party_id AND payment_mode = 'credit') THEN
    RAISE EXCEPTION 'العميل ليس عميل كريديت' USING ERRCODE = '23514';
  END IF;
  UPDATE public.hotel_bookings SET credit_approved_at = now(), credit_approved_by = auth.uid(), credit_note = left(btrim(coalesce(_note, '')), 500)
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'credit_approved', NULL, NULL, btrim(coalesce(_note, '')), '{}');
  sent := ops_private.hb_try_auto_send(_reservation);
  RETURN jsonb_build_object('auto_sent', sent);
END $$;

-- ---------------------------------------------------------------- top-up (شحن رصيد)
CREATE FUNCTION ops_private.customer_deposit(_key uuid, _party uuid, _amount numeric, _account uuid, _method uuid,
                                             _transfer_ref text, _receiver text, _doc_date date, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.fin_documents; a public.cash_accounts; m public.payment_methods; p public.parties;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'شحن الرصيد لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  d := fin_private.existing(_key, 'receipt');
  IF d.id IS NOT NULL THEN RETURN fin_private.result(d, true); END IF;
  p := fin_private.lock_party(_party, 'customer');
  a := fin_private.active_account(_account, NULL);
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر حساب الشركة أو الخزينة' USING ERRCODE = '23514'; END IF;
  m := fin_private.check_method(_method, _transfer_ref, false);
  IF a.kind = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الدفع في الخزينة يكون نقديًا' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_receiver, '')) = '' THEN RAISE EXCEPTION 'اكتب اسم مستلم المبلغ في الخزينة' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل للحساب البنكي/المحفظة' USING ERRCODE = '23514'; END IF;
    IF btrim(coalesce(_transfer_ref, '')) = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  d := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, a.id, NULL, m.id, a.currency, _amount,
                              coalesce(_doc_date, ops_private.hb_today()), _transfer_ref, _receiver,
                              btrim('شحن رصيد — ' || coalesce(_notes, '')), '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  IF a.kind <> 'cashbox' THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id) VALUES (d.id, NULL, p.id);
  ELSE
    PERFORM ops_private.apply_customer_balance(p.id, a.currency);
  END IF;
  RETURN fin_private.result(d, false);
END $$;

-- ---------------------------------------------------------------- netting (مقاصة)
CREATE FUNCTION ops_private.supplier_open_dues(_party uuid, _currency text)
RETURNS TABLE(reservation_id uuid, ref text, owed numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.rid, r.ref, x.due - fin_private.sup_paid(x.rid, _party, _currency)
  FROM (SELECT DISTINCT t.reservation_id AS rid, fin_private.sup_due(t.reservation_id, _party, _currency) AS due
        FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party AND t.currency = _currency) x
  JOIN public.reservations r ON r.id = x.rid
  WHERE x.due IS NOT NULL AND r.status <> 'draft' AND x.due - fin_private.sup_paid(x.rid, _party, _currency) > 0
  ORDER BY r.created_at
$$;

CREATE FUNCTION ops_private.party_netting(_key uuid, _party uuid, _currency text, _amount numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.parties; acc public.cash_accounts; m uuid; rc public.fin_documents; sp public.fin_documents;
        owed numeric; due record; left_amt numeric; amt numeric;
BEGIN
  IF NOT (public.access_can('receipts.create') AND public.access_can('supplier_payments.create') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'المقاصة للحسابات' USING ERRCODE = '42501';
  END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب بيان المقاصة' USING ERRCODE = '23514'; END IF;
  rc := fin_private.existing(_key, 'receipt');
  IF rc.id IS NOT NULL THEN RETURN fin_private.result(rc, true); END IF;
  p := fin_private.lock_party(_party, NULL);
  IF NOT (p.is_customer AND p.is_supplier) THEN RAISE EXCEPTION 'المقاصة لجهة عميل ومورد في نفس الوقت' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.check_amount(_amount);
  SELECT coalesce(sum(o.owed), 0) INTO owed FROM ops_private.supplier_open_dues(p.id, _currency) o;
  IF _amount > owed THEN
    RAISE EXCEPTION 'المبلغ أكبر من المستحق لهذا المورد على الحجوزات (% %)', owed, _currency USING ERRCODE = '23514';
  END IF;
  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-' || _currency;
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-' || _currency, 'حساب المقاصة الداخلي (' || _currency || ')', 'bank', _currency, 'حساب داخلي للمقاصة بين العميل والمورد؛ رصيده صفر دائمًا')
    RETURNING * INTO acc;
  END IF;
  acc := fin_private.lock_account(acc.id);
  SELECT id INTO m FROM public.payment_methods WHERE code = 'netting';
  rc := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, acc.id, NULL, m, _currency, _amount, ops_private.hb_today(),
                               '', '', 'مقاصة: ' || btrim(_note), '', '[]', NULL);
  PERFORM fin_private.move(rc.id, acc, 1::smallint, _amount, rc.doc_date);
  sp := fin_private.insert_doc(gen_random_uuid(), 'supplier_payment', 'posted', p.id, NULL, acc.id, NULL, m, _currency, _amount,
                               ops_private.hb_today(), '', '', 'مقاصة: ' || btrim(_note), '', '[]', NULL);
  PERFORM fin_private.move(sp.id, acc, (-1)::smallint, _amount, sp.doc_date);
  left_amt := _amount;
  FOR due IN SELECT * FROM ops_private.supplier_open_dues(p.id, _currency) LOOP
    EXIT WHEN left_amt <= 0;
    amt := least(left_amt, due.owed);
    PERFORM fin_private.alloc(sp, due.reservation_id, amt, 'مقاصة مع رصيد العميل');
    left_amt := left_amt - amt;
  END LOOP;
  PERFORM ops_private.apply_customer_balance(p.id, _currency);
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_netting', 'parties', p.id,
          jsonb_build_object('amount', _amount, 'currency', _currency, 'receipt', rc.ref, 'supplier_payment', sp.ref, 'note', btrim(_note)));
  RETURN fin_private.result(rc, false) || jsonb_build_object('supplier_payment', sp.ref);
END $$;

-- ---------------------------------------------------------------- customer accounts list + credit settings
CREATE FUNCTION ops_private.customer_accounts(_q text, _party uuid) RETURNS TABLE(
  id uuid, code text, name text, phone text, category text, payment_mode text, currency text, credit_limit numeric,
  balance numeric, pending_deposits numeric, used numeric, headroom numeric, is_supplier boolean, supplier_owed numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, '')))); fin boolean := public.access_can('supplier_costs.view');
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على أرصدة العملاء' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT p.id, p.code, p.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         k.name, p.payment_mode, p.default_currency::text, coalesce(p.credit_limit, 0),
         greatest(fin_private.confirmed_credit(p.id, p.default_currency), 0),
         fin_private.pending_deposits(p.id, p.default_currency),
         ops_private.credit_used(p.id, p.default_currency),
         CASE WHEN p.payment_mode = 'credit' THEN coalesce(p.credit_limit, 0) - ops_private.credit_used(p.id, p.default_currency) ELSE 0 END,
         p.is_supplier,
         CASE WHEN fin AND p.is_supplier THEN (SELECT coalesce(sum(o.owed), 0) FROM ops_private.supplier_open_dues(p.id, p.default_currency) o) END
  FROM public.parties p JOIN public.party_categories k ON k.id = p.category_id
  WHERE p.is_customer AND p.status <> 'archived'
    AND (_party IS NULL OR p.id = _party)
    AND (nq = '' OR lower(p.name) LIKE '%' || nq || '%' OR lower(p.code) LIKE '%' || nq || '%'
         OR EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id AND c.phone LIKE '%' || nq || '%'))
  ORDER BY (p.payment_mode = 'credit') DESC, p.name
  LIMIT 300;
END $$;

CREATE FUNCTION ops_private.customer_set_credit(_party uuid, _mode text, _limit numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('receipts.create') THEN RAISE EXCEPTION 'نوع التعامل والحد الائتماني تحددهم الحسابات' USING ERRCODE = '42501'; END IF;
  IF _mode NOT IN ('cash','credit') THEN RAISE EXCEPTION 'نوع التعامل غير صالح' USING ERRCODE = '22023'; END IF;
  IF _limit IS NOT NULL AND (_limit < 0 OR _limit <> round(_limit, 2)) THEN RAISE EXCEPTION 'الحد الائتماني غير صالح' USING ERRCODE = '22023'; END IF;
  UPDATE public.parties SET payment_mode = _mode, credit_limit = CASE WHEN _mode = 'credit' THEN coalesce(_limit, 0) ELSE NULL END
   WHERE id = _party AND is_customer;
  IF NOT FOUND THEN RAISE EXCEPTION 'العميل غير موجود' USING ERRCODE = '23503'; END IF;
END $$;

-- ---------------------------------------------------------------- transfer checks now cover deposits
CREATE OR REPLACE FUNCTION ops_private.hb_verify_transfer(_doc uuid, _received boolean, _note text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.fin_transfer_checks; d public.fin_documents; rv public.fin_documents; al public.fin_allocations; mv record;
        a public.cash_accounts; today date := ops_private.hb_today();
BEGIN
  IF NOT public.access_can('transfers.verify') THEN
    RAISE EXCEPTION 'تأكيد التحويلات للحسابات' USING ERRCODE = '42501';
  END IF;
  IF _received IS NULL THEN RAISE EXCEPTION 'حدد هل وصل التحويل أم لا' USING ERRCODE = '22023'; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc;
  IF d.id IS NULL THEN RAISE EXCEPTION 'التحويل غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(d.party_id, NULL);
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  SELECT * INTO t FROM public.fin_transfer_checks WHERE document_id = _doc FOR UPDATE;
  IF t.document_id IS NULL THEN RAISE EXCEPTION 'هذا المستند ليس تحويلًا ينتظر التأكيد' USING ERRCODE = '23503'; END IF;
  IF t.status <> 'pending' OR d.status <> 'posted' THEN
    RAISE EXCEPTION 'تمت مراجعة هذا التحويل من قبل' USING ERRCODE = '23514';
  END IF;
  IF t.reservation_id IS NOT NULL THEN PERFORM 1 FROM public.reservations WHERE id = t.reservation_id FOR UPDATE; END IF;

  IF _received THEN
    UPDATE public.fin_transfer_checks SET status = 'confirmed', reviewed_at = now(), reviewed_by = auth.uid(),
           note = left(btrim(coalesce(_note, '')), 1000)
     WHERE document_id = _doc;
    IF t.reservation_id IS NOT NULL THEN
      PERFORM ops_private.res_event(t.reservation_id, 'transfer_confirmed', NULL, NULL, btrim(coalesce(_note, '')),
        jsonb_build_object('document', d.ref, 'amount', d.amount, 'currency', d.currency, 'transfer_ref', d.transfer_ref));
    ELSE
      -- confirmed top-up: spend it on the customer's open bookings
      PERFORM ops_private.apply_customer_balance(d.party_id, d.currency);
    END IF;
    RETURN;
  END IF;

  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب رفض التحويل' USING ERRCODE = '23514'; END IF;
  FOR al IN SELECT * FROM public.fin_allocations WHERE document_id = d.id AND status = 'active' ORDER BY reservation_id FOR UPDATE LOOP
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'تحويل لم يصل — ' || d.ref
     WHERE id = al.id;
  END LOOP;
  rv := fin_private.insert_doc(gen_random_uuid(), 'reversal', 'posted', d.party_id, d.supplier_party_id, d.cash_account_id, NULL,
                               d.payment_method_id, d.currency, d.amount, today, d.transfer_ref, d.counterparty_name,
                               'عكس ' || d.ref || ' — تحويل لم يصل', btrim(_note), '[]', d.id);
  FOR mv IN SELECT cash_account_id, direction, amount FROM public.fin_cash_movements WHERE document_id = d.id ORDER BY cash_account_id LOOP
    a := fin_private.lock_account(mv.cash_account_id);
    PERFORM fin_private.move(rv.id, a, (-mv.direction)::smallint, mv.amount, today);
  END LOOP;
  UPDATE public.fin_documents SET status = 'reversed' WHERE id = d.id;
  IF fin_private.customer_credit(d.party_id, d.currency) < 0 THEN
    RAISE EXCEPTION 'لا يمكن الرفض: جزء من المبلغ تم رده للعميل؛ اعكس سند الرد أولًا' USING ERRCODE = '23514';
  END IF;
  UPDATE public.fin_transfer_checks SET status = 'rejected', reviewed_at = now(), reviewed_by = auth.uid(),
         note = left(btrim(_note), 1000), reversal_document_id = rv.id
   WHERE document_id = _doc;
  IF t.reservation_id IS NOT NULL THEN
    PERFORM ops_private.res_event(t.reservation_id, 'transfer_rejected', NULL, NULL, btrim(_note),
      jsonb_build_object('document', d.ref, 'amount', d.amount, 'currency', d.currency, 'transfer_ref', d.transfer_ref, 'reversal', rv.ref));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_transfers(_status text, _q text) RETURNS TABLE(
  document_id uuid, ref text, doc_date date, amount numeric, currency text, account_name text, bank_name text,
  account_number text, method text, transfer_ref text, recorded_by text, recorded_at timestamptz, own boolean,
  reservation_id uuid, booking_ref text, customer_name text, customer_phone text, hotel_name text, cover_path text,
  check_in date, check_out date, status text, reviewed_by text, reviewed_at timestamptz, note text, reversal_ref text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
BEGIN
  IF NOT public.access_can('transfers.verify') THEN RAISE EXCEPTION 'تأكيد التحويلات للحسابات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT d.id, d.ref, d.doc_date, d.amount, d.currency::text, ca.name, ca.bank_name, ca.account_number, pm.name_ar, d.transfer_ref,
         pr.full_name, d.created_at, false,
         r.id, r.ref, pa.name,
         (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
         h.name, h.cover_path, s.check_in, s.check_out,
         CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END,
         rp.full_name, t.reviewed_at, t.note, rv.ref
  FROM public.fin_transfer_checks t
  JOIN public.fin_documents d ON d.id = t.document_id
  LEFT JOIN public.reservations r ON r.id = t.reservation_id
  JOIN public.parties pa ON pa.id = coalesce(r.customer_party_id, t.party_id, d.party_id)
  LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
  LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
  LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
  LEFT JOIN public.profiles pr ON pr.id = d.created_by
  LEFT JOIN public.profiles rp ON rp.id = t.reviewed_by
  LEFT JOIN public.fin_documents rv ON rv.id = t.reversal_document_id
  WHERE (_status IS NULL OR _status = '' OR
         (CASE WHEN t.status = 'pending' AND d.status <> 'posted' THEN 'rejected' ELSE t.status END) = _status)
    AND (nq = '' OR lower(d.transfer_ref) LIKE '%' || nq || '%' OR lower(coalesce(r.ref, '')) LIKE '%' || nq || '%'
         OR lower(pa.name) LIKE '%' || nq || '%' OR lower(d.ref) LIKE '%' || nq || '%' OR d.amount::text LIKE nq || '%')
  ORDER BY (t.status = 'pending') DESC, d.created_at DESC
  LIMIT 500;
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_flags() RETURNS TABLE(reservation_id uuid, pending_transfers int, rejected_transfers int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على حجوزات الفنادق' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT t.reservation_id,
         count(*) FILTER (WHERE t.status = 'pending' AND d.status = 'posted')::int,
         count(*) FILTER (WHERE t.status = 'rejected')::int
  FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
  WHERE t.reservation_id IS NOT NULL
  GROUP BY t.reservation_id;
END $$;

-- the netting account is internal: not offered for payments
CREATE OR REPLACE FUNCTION ops_private.hb_accounts() RETURNS TABLE(id uuid, name text, kind text, currency text, bank_name text, account_number text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT c.id, c.name, c.kind, c.currency::text, c.bank_name,
                      CASE WHEN length(c.account_number) > 4 THEN '…' || right(c.account_number, 4) ELSE c.account_number END
               FROM public.cash_accounts c WHERE c.is_active AND c.kind <> 'card_terminal' AND c.code NOT LIKE 'NET-%' ORDER BY c.kind, c.name;
END $$;

-- ---------------------------------------------------------------- grants + wrappers
DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'fin_private.confirmed_credit(uuid, text)', 'fin_private.pending_deposits(uuid, text)',
    'ops_private.credit_used(uuid, text, uuid)', 'ops_private.credit_status(uuid)', 'ops_private.apply_customer_balance(uuid, text)',
    'ops_private.hb_payment_block(uuid)', 'ops_private.hb_try_auto_send(uuid)', 'ops_private.hb_credit_approve(uuid, text)',
    'ops_private.customer_deposit(uuid, uuid, numeric, uuid, uuid, text, text, date, text)',
    'ops_private.supplier_open_dues(uuid, text)', 'ops_private.party_netting(uuid, uuid, text, numeric, text)',
    'ops_private.customer_accounts(text, uuid)', 'ops_private.customer_set_credit(uuid, text, numeric)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION md_private.party_credit_guard() FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.hotel_booking_credit_approve(_reservation uuid, _note text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.hb_credit_approve(_reservation, _note) $$;
CREATE FUNCTION public.customer_deposit(_key uuid, _party uuid, _amount numeric, _account uuid, _method uuid,
  _transfer_ref text DEFAULT '', _receiver text DEFAULT '', _doc_date date DEFAULT NULL, _notes text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.customer_deposit(_key, _party, _amount, _account, _method, _transfer_ref, _receiver, _doc_date, _notes) $$;
CREATE FUNCTION public.party_netting(_key uuid, _party uuid, _currency text, _amount numeric, _note text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.party_netting(_key, _party, _currency, _amount, _note) $$;
CREATE FUNCTION public.customer_accounts(_q text DEFAULT '', _party uuid DEFAULT NULL) RETURNS TABLE(
  id uuid, code text, name text, phone text, category text, payment_mode text, currency text, credit_limit numeric,
  balance numeric, pending_deposits numeric, used numeric, headroom numeric, is_supplier boolean, supplier_owed numeric)
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT * FROM ops_private.customer_accounts(_q, _party) $$;
CREATE FUNCTION public.customer_set_credit(_party uuid, _mode text, _limit numeric DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.customer_set_credit(_party, _mode, _limit) $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.hotel_booking_credit_approve(uuid, text)',
    'public.customer_deposit(uuid, uuid, numeric, uuid, uuid, text, text, date, text)',
    'public.party_netting(uuid, uuid, text, numeric, text)', 'public.customer_accounts(text, uuid)',
    'public.customer_set_credit(uuid, text, numeric)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
