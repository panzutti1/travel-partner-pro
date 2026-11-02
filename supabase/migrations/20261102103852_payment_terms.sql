-- Payment terms and payment plans (شروط الدفع / خطة الدفع).
--  • Contracting records once per hotel (accommodation) or supplier (party): the minimum paid to us
--    before the booking goes to the hotel/supplier (% of the booking), whether the rest may be
--    collected on arrival in one of our cashboxes, and whether the guest may pay part / all of the
--    hotel's due at the hotel itself.
--  • «حجز جديد» stores a plan per booking line (reservation_payment_plans): the minimum to us, the
--    amount to collect on arrival (cashbox) and the amount paid at the hotel. It can also spend the
--    customer's balance and record payments now (bank transfer / cash), split over the lines.
--  • Sending to the hotel needs the minimum paid AND confirmed (pending transfers don't count).
--  • Collected on arrival: the booking team records it into the plan's cashbox; the cashbox's
--    custodian (cash_accounts.custodian_id) or finance confirms it (fin_transfer_checks.kind = 'cashbox').
--  • Paid at the hotel: recorded at check-in as a direct payment (customer → supplier), so it lowers
--    both what the customer owes us and what we owe the hotel (never more than the hotel's due).

-- ------------------------------------------------------------------ tables
CREATE TABLE public.payment_terms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  accommodation_id uuid UNIQUE REFERENCES public.accommodations(id),
  party_id uuid UNIQUE REFERENCES public.parties(id),
  min_prepay_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (min_prepay_pct BETWEEN 0 AND 100),
  arrival_account_id uuid REFERENCES public.cash_accounts(id),
  hotel_pay text NOT NULL DEFAULT 'none' CHECK (hotel_pay IN ('none','part','full')),
  hotel_max_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (hotel_max_pct BETWEEN 0 AND 100),
  notes text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT payment_terms_target CHECK ((accommodation_id IS NULL) <> (party_id IS NULL))
);
COMMENT ON TABLE public.payment_terms IS 'Payment terms per hotel or supplier; written only by public.payment_terms_save.';
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.payment_terms FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.payment_terms FOR EACH ROW EXECUTE FUNCTION md_private.audit();
ALTER TABLE public.payment_terms ENABLE ROW LEVEL SECURITY;
CREATE POLICY pt_read ON public.payment_terms FOR SELECT TO authenticated USING (public.access_can('workspace.view'));
REVOKE INSERT, UPDATE, DELETE ON public.payment_terms FROM anon, authenticated;
GRANT SELECT ON public.payment_terms TO authenticated;

CREATE TABLE public.reservation_payment_plans (
  reservation_id uuid PRIMARY KEY REFERENCES public.reservations(id),
  currency text NOT NULL,
  total numeric(14,2) NOT NULL,
  prepay_pct numeric(5,2) NOT NULL DEFAULT 0,
  prepay_min numeric(14,2) NOT NULL DEFAULT 0,
  arrival_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (arrival_amount >= 0),
  arrival_account_id uuid REFERENCES public.cash_accounts(id),
  hotel_amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (hotel_amount >= 0),
  hotel_document_id uuid REFERENCES public.fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  CONSTRAINT rpp_arrival_account CHECK (arrival_amount = 0 OR arrival_account_id IS NOT NULL)
);
COMMENT ON TABLE public.reservation_payment_plans IS 'How a booking is paid: minimum to us before sending, on arrival in a cashbox, at the hotel.';
ALTER TABLE public.reservation_payment_plans ENABLE ROW LEVEL SECURITY;
CREATE POLICY rpp_read ON public.reservation_payment_plans FOR SELECT TO authenticated USING (ops_private.hb_can_view());
REVOKE INSERT, UPDATE, DELETE ON public.reservation_payment_plans FROM anon, authenticated;
GRANT SELECT ON public.reservation_payment_plans TO authenticated;

ALTER TABLE public.cash_accounts ADD COLUMN custodian_id uuid REFERENCES public.profiles(id);
COMMENT ON COLUMN public.cash_accounts.custodian_id IS 'مسؤول الخزنة: confirms cash collected on arrival into this cashbox.';

ALTER TABLE public.fin_transfer_checks ADD COLUMN kind text NOT NULL DEFAULT 'transfer'
  CHECK (kind IN ('transfer','cashbox'));
COMMENT ON COLUMN public.fin_transfer_checks.kind IS 'transfer: finance verifies a bank transfer; cashbox: the cashbox custodian confirms cash collected on arrival.';

-- ------------------------------------------------------------------ terms
CREATE OR REPLACE FUNCTION ops_private.pay_terms_json(t public.payment_terms)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN t.id IS NULL THEN NULL ELSE jsonb_build_object(
    'id', t.id, 'accommodation_id', t.accommodation_id, 'party_id', t.party_id,
    'min_prepay_pct', t.min_prepay_pct, 'arrival_account_id', t.arrival_account_id,
    'arrival_account_name', (SELECT name FROM public.cash_accounts WHERE id = t.arrival_account_id),
    'hotel_pay', t.hotel_pay, 'hotel_max_pct', t.hotel_max_pct, 'notes', t.notes) END
$$;

/** The terms that govern a booking: the hotel's own, else its supplier's. */
CREATE OR REPLACE FUNCTION ops_private.pay_terms_for(_reservation uuid)
RETURNS public.payment_terms LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; s public.reservation_stays; e public.reservation_extras; t public.payment_terms;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.stay_id IS NOT NULL THEN
    SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
    SELECT * INTO t FROM public.payment_terms WHERE accommodation_id = s.accommodation_id;
    IF t.id IS NULL THEN SELECT * INTO t FROM public.payment_terms WHERE party_id = s.supplier_party_id; END IF;
  ELSIF b.extra_id IS NOT NULL THEN
    SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
    SELECT * INTO t FROM public.payment_terms WHERE party_id = e.supplier_party_id;
  END IF;
  RETURN t;
END $$;

/** Terms for the booking page: hotels by id, suppliers by party id. */
CREATE OR REPLACE FUNCTION ops_private.pay_terms_lookup(_hotels uuid[], _parties uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('workspace.view') THEN RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'hotels', (SELECT coalesce(jsonb_object_agg(h.id, ops_private.pay_terms_json(t)), '{}')
                 FROM public.accommodations h
                 JOIN public.payment_terms t ON t.accommodation_id = h.id
                   OR (t.party_id = h.supplier_party_id AND NOT EXISTS (SELECT 1 FROM public.payment_terms x WHERE x.accommodation_id = h.id))
                WHERE h.id = ANY(coalesce(_hotels, '{}'))),
    'parties', (SELECT coalesce(jsonb_object_agg(t.party_id, ops_private.pay_terms_json(t)), '{}')
                  FROM public.payment_terms t WHERE t.party_id = ANY(coalesce(_parties, '{}'))));
END $$;

CREATE OR REPLACE FUNCTION ops_private.pay_terms_save(_p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE acc uuid := nullif(_p->>'accommodation_id', '')::uuid; pty uuid := nullif(_p->>'party_id', '')::uuid;
        pre numeric := coalesce(nullif(_p->>'min_prepay_pct', '')::numeric, 0);
        arr uuid := nullif(_p->>'arrival_account_id', '')::uuid;
        hp text := coalesce(nullif(_p->>'hotel_pay', ''), 'none');
        hmax numeric := coalesce(nullif(_p->>'hotel_max_pct', '')::numeric, 0);
        a public.cash_accounts; t public.payment_terms;
BEGIN
  IF NOT (public.access_can('hotels.manage') OR public.access_can('rates.manage') OR public.access_can('suppliers.edit')) THEN
    RAISE EXCEPTION 'شروط الدفع للتعاقدات' USING ERRCODE = '42501';
  END IF;
  IF (acc IS NULL) = (pty IS NULL) THEN RAISE EXCEPTION 'حدد الفندق أو المورد' USING ERRCODE = '22023'; END IF;
  IF acc IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = acc) THEN
    RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503';
  END IF;
  IF pty IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.parties WHERE id = pty AND is_supplier) THEN
    RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503';
  END IF;
  IF pre < 0 OR pre > 100 THEN RAISE EXCEPTION 'نسبة المقدم من 0 لحد 100' USING ERRCODE = '23514'; END IF;
  IF hp NOT IN ('none','part','full') THEN RAISE EXCEPTION 'اختيار الدفع في الفندق غير صحيح' USING ERRCODE = '22023'; END IF;
  IF arr IS NOT NULL THEN
    SELECT * INTO a FROM public.cash_accounts WHERE id = arr;
    IF a.id IS NULL OR a.kind <> 'cashbox' OR NOT a.is_active OR a.code LIKE 'NET-%' THEN
      RAISE EXCEPTION 'اختار خزنة شغالة للتحصيل عند الوصول' USING ERRCODE = '23514';
    END IF;
  END IF;
  hmax := CASE hp WHEN 'none' THEN 0 WHEN 'full' THEN 100 ELSE hmax END;
  IF hp = 'part' AND (hmax <= 0 OR hmax >= 100) THEN
    RAISE EXCEPTION 'حدد أقصى نسبة تتدفع في الفندق (أكبر من 0 وأقل من 100)' USING ERRCODE = '23514';
  END IF;
  IF acc IS NOT NULL THEN SELECT * INTO t FROM public.payment_terms WHERE accommodation_id = acc FOR UPDATE;
  ELSE SELECT * INTO t FROM public.payment_terms WHERE party_id = pty FOR UPDATE; END IF;
  IF t.id IS NULL THEN
    INSERT INTO public.payment_terms(accommodation_id, party_id, min_prepay_pct, arrival_account_id, hotel_pay, hotel_max_pct, notes)
    VALUES (acc, pty, round(pre, 2), arr, hp, round(hmax, 2), left(btrim(coalesce(_p->>'notes', '')), 1000))
    RETURNING * INTO t;
  ELSE
    UPDATE public.payment_terms SET min_prepay_pct = round(pre, 2), arrival_account_id = arr, hotel_pay = hp,
           hotel_max_pct = round(hmax, 2), notes = left(btrim(coalesce(_p->>'notes', '')), 1000)
     WHERE id = t.id RETURNING * INTO t;
  END IF;
  RETURN ops_private.pay_terms_json(t);
END $$;

-- ------------------------------------------------------------------ plan
/** Paid by the customer on a booking and already confirmed (transfers/cash still waiting for a check don't count). */
CREATE OR REPLACE FUNCTION ops_private.pay_confirmed(_reservation uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(al.amount), 0) FROM public.fin_allocations al
  WHERE al.reservation_id = _reservation AND al.side IN ('customer','direct') AND al.status = 'active'
    AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                     WHERE t.document_id = al.document_id AND t.status = 'pending' AND d.status = 'posted')
$$;

CREATE OR REPLACE FUNCTION ops_private.pay_supplier(_reservation uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(s.supplier_party_id, e.supplier_party_id)
  FROM public.hotel_bookings b
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  WHERE b.reservation_id = _reservation
$$;

/** Creates the plan of a new booking from its terms and the parts the agent chose. */
CREATE OR REPLACE FUNCTION ops_private.pay_plan_set(_reservation uuid, _arrival numeric, _hotel numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.payment_terms; mon record; arr numeric := round(coalesce(_arrival, 0), 2); htl numeric := round(coalesce(_hotel, 0), 2);
        later numeric; sdue numeric; ref text;
BEGIN
  t := ops_private.pay_terms_for(_reservation);
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  IF arr < 0 OR htl < 0 THEN RAISE EXCEPTION 'المبالغ لازم تكون موجبة' USING ERRCODE = '23514'; END IF;
  IF t.id IS NULL THEN
    IF arr > 0 OR htl > 0 THEN
      RAISE EXCEPTION 'الحجز % مالوش شروط دفع تسمح بالدفع عند الوصول أو في الفندق', ref USING ERRCODE = '23514';
    END IF;
    RETURN;
  END IF;
  IF arr > 0 AND t.arrival_account_id IS NULL THEN
    RAISE EXCEPTION 'الدفع عند الوصول مش متاح في الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF arr > 0 AND NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = t.arrival_account_id AND currency = mon.currency AND is_active) THEN
    RAISE EXCEPTION 'خزنة الوصول مش بنفس عملة الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF htl > 0 AND t.hotel_pay = 'none' THEN
    RAISE EXCEPTION 'الدفع في الفندق مش متاح في الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF htl > round(mon.due * t.hotel_max_pct / 100, 2) THEN
    RAISE EXCEPTION 'أقصى مبلغ يتدفع في الفندق في الحجز % هو % %', ref, round(mon.due * t.hotel_max_pct / 100, 2), mon.currency
      USING ERRCODE = '23514';
  END IF;
  later := round(mon.due * (100 - t.min_prepay_pct) / 100, 2);
  IF arr + htl > later THEN
    RAISE EXCEPTION 'لازم يتدفع لينا مقدم % %% على الأقل في الحجز %؛ أقصى مبلغ بعدين % %', t.min_prepay_pct, ref, later, mon.currency
      USING ERRCODE = '23514';
  END IF;
  IF htl > 0 THEN
    sdue := fin_private.sup_due(_reservation, ops_private.pay_supplier(_reservation), mon.currency);
    IF sdue IS NULL OR htl > sdue THEN
      RAISE EXCEPTION 'المبلغ اللي يتدفع في الفندق أكبر من حق الفندق في الحجز %؛ قلّله', ref USING ERRCODE = '23514';
    END IF;
  END IF;
  INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount,
                                               arrival_account_id, hotel_amount)
  VALUES (_reservation, mon.currency, mon.due, t.min_prepay_pct, round(mon.due * t.min_prepay_pct / 100, 2), arr,
          CASE WHEN arr > 0 OR t.arrival_account_id IS NOT NULL THEN t.arrival_account_id END, htl);
  PERFORM ops_private.res_event(_reservation, 'payment_plan', NULL, NULL, '',
    jsonb_build_object('prepay_min', round(mon.due * t.min_prepay_pct / 100, 2), 'arrival', arr, 'hotel', htl, 'currency', mon.currency));
END $$;

CREATE OR REPLACE FUNCTION ops_private.pay_plan_json(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.reservation_payment_plans; a public.cash_accounts;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  IF pl.reservation_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = pl.arrival_account_id;
  RETURN jsonb_build_object(
    'currency', pl.currency, 'total', pl.total, 'prepay_pct', pl.prepay_pct, 'prepay_min', pl.prepay_min,
    'confirmed', ops_private.pay_confirmed(_reservation),
    'arrival_amount', pl.arrival_amount, 'arrival_account_id', pl.arrival_account_id, 'arrival_account_name', a.name,
    'arrival_collected', (SELECT coalesce(sum(al.amount), 0) FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
                           JOIN public.fin_transfer_checks t ON t.document_id = d.id AND t.kind = 'cashbox'
                          WHERE al.reservation_id = _reservation AND al.status = 'active' AND d.status = 'posted'),
    'arrival_pending', (SELECT coalesce(sum(d.amount), 0) FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                         WHERE t.reservation_id = _reservation AND t.kind = 'cashbox' AND t.status = 'pending' AND d.status = 'posted'),
    'hotel_amount', pl.hotel_amount,
    'hotel_recorded', (SELECT jsonb_build_object('ref', d.ref, 'amount', d.amount, 'date', d.doc_date) FROM public.fin_documents d WHERE d.id = pl.hotel_document_id),
    'custodian', (SELECT full_name FROM public.profiles WHERE id = a.custodian_id),
    'can_confirm', a.id IS NOT NULL AND (a.custodian_id = auth.uid() OR public.access_can('transfers.verify')));
END $$;

/** Spends the customer's confirmed, unallocated money on one booking (at most _amount). */
CREATE OR REPLACE FUNCTION ops_private.pay_use_balance(_reservation uuid, _amount numeric)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.reservations; mon record; d public.fin_documents; free numeric; avail numeric; need numeric; amt numeric; used numeric := 0;
BEGIN
  IF coalesce(_amount, 0) <= 0 THEN RETURN 0; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  FOR d IN SELECT x.* FROM public.fin_documents x
            WHERE x.party_id = r.customer_party_id AND x.currency = mon.currency AND x.kind = 'receipt' AND x.status = 'posted'
              AND x.amount > fin_private.doc_allocated(x.id)
              AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = x.id AND t.status = 'pending')
              AND NOT EXISTS (SELECT 1 FROM public.fin_allocations a WHERE a.document_id = x.id AND a.reservation_id = _reservation AND a.status = 'active')
            ORDER BY x.doc_date, x.created_at LOOP
    free := d.amount - fin_private.doc_allocated(d.id);
    avail := fin_private.confirmed_credit(r.customer_party_id, mon.currency);
    SELECT m.due - m.paid INTO need FROM ops_private.hb_money(_reservation) m;
    amt := least(free, avail, need, _amount - used);
    EXIT WHEN amt <= 0;
    PERFORM fin_private.alloc(d, _reservation, amt, 'خصم من رصيد العميل');
    used := used + amt;
  END LOOP;
  RETURN used;
END $$;

/** Customer's confirmed balance per currency (money paid in and not spent yet). */
CREATE OR REPLACE FUNCTION ops_private.customer_balance(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(c.cur, c.bal), '{}') FROM (
            SELECT x.currency::text AS cur, fin_private.confirmed_credit(_party, x.currency::text) AS bal
            FROM (SELECT DISTINCT currency FROM public.fin_documents WHERE party_id = _party AND kind = 'receipt') x) c
          WHERE c.bal > 0);
END $$;

/** The hotel's part paid by the guest at the hotel: recorded once, at check-in, as a direct payment. */
CREATE OR REPLACE FUNCTION ops_private.pay_hotel_part(_reservation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.reservation_payment_plans; r public.reservations; sup uuid; sdue numeric; amt numeric; d public.fin_documents; m uuid;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF pl.reservation_id IS NULL OR pl.hotel_amount <= 0 OR pl.hotel_document_id IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  sup := ops_private.pay_supplier(_reservation);
  sdue := fin_private.sup_due(_reservation, sup, pl.currency);
  IF sdue IS NULL THEN RETURN; END IF;
  amt := least(pl.hotel_amount, sdue - fin_private.sup_paid(_reservation, sup, pl.currency),
               fin_private.cust_due(_reservation, pl.currency) - fin_private.cust_paid(_reservation, pl.currency));
  IF amt <= 0 THEN RETURN; END IF;
  SELECT id INTO m FROM public.payment_methods WHERE code = 'hotel_cash';
  PERFORM set_config('vx.sys_alloc', 'on', true);
  d := fin_private.insert_doc(gen_random_uuid(), 'direct_payment', 'posted', r.customer_party_id, sup, NULL, NULL, m, pl.currency, amt,
                              ops_private.hb_today(), '', '', 'دفع في الفندق — حجز ' || r.ref, '', '[]', NULL);
  PERFORM fin_private.alloc(d, _reservation, amt, 'دفع مباشر في الفندق');
  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.reservation_payment_plans SET hotel_document_id = d.id WHERE reservation_id = _reservation;
END $$;

-- ------------------------------------------------------------------ arrival collection (cashbox)
CREATE OR REPLACE FUNCTION ops_private.arrival_collect(_key uuid, _reservation uuid, _amount numeric, _receiver text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pl public.reservation_payment_plans; res jsonb; m uuid; doc uuid; r public.reservations;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'التحصيل لفريق الحجوزات أو المالية' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF pl.arrival_account_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مالوش تحصيل عند الوصول' USING ERRCODE = '23514'; END IF;
  SELECT id INTO m FROM public.payment_methods WHERE code = 'cash';
  res := ops_private.hb_record_payment(_key, _reservation, _amount, pl.arrival_account_id, m, '', _receiver, NULL,
                                       btrim('تحصيل عند الوصول ' || coalesce(_note, '')));
  doc := (res->>'id')::uuid;
  IF NOT coalesce((res->>'replayed')::boolean, false) THEN
    INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id, kind) VALUES (doc, _reservation, r.customer_party_id, 'cashbox');
  END IF;
  RETURN res;
END $$;

CREATE OR REPLACE FUNCTION ops_private.cashbox_confirm(_doc uuid, _received boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t public.fin_transfer_checks; cust uuid;
BEGIN
  SELECT * INTO t FROM public.fin_transfer_checks WHERE document_id = _doc;
  IF t.document_id IS NULL OR t.kind <> 'cashbox' THEN RAISE EXCEPTION 'ده مش تحصيل خزنة' USING ERRCODE = '23503'; END IF;
  SELECT a.custodian_id INTO cust FROM public.fin_documents d JOIN public.cash_accounts a ON a.id = d.cash_account_id WHERE d.id = _doc;
  IF NOT (cust = auth.uid() OR public.access_can('transfers.verify')) THEN
    RAISE EXCEPTION 'التأكيد لمسؤول الخزنة أو الحسابات' USING ERRCODE = '42501';
  END IF;
  PERFORM set_config('vx.cashbox_ok', 'on', true);
  PERFORM ops_private.hb_verify_transfer(_doc, _received, _note);
  PERFORM set_config('vx.cashbox_ok', 'off', true);
END $$;

/** Arrival collections: bookings with an amount to collect in a cashbox, and collections waiting for the custodian. */
CREATE OR REPLACE FUNCTION ops_private.arrivals_board(_account uuid, _q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nq text := public.md_like_escape(lower(btrim(coalesce(_q, ''))));
        mine uuid[] := ARRAY(SELECT id FROM public.cash_accounts WHERE custodian_id = auth.uid());
        all_ok boolean := public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') OR public.access_can('transfers.verify');
BEGIN
  IF NOT all_ok AND cardinality(mine) = 0 THEN RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'today', ops_private.hb_today(),
    'accounts', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'currency', a.currency,
                   'custodian', (SELECT full_name FROM public.profiles WHERE id = a.custodian_id), 'mine', a.custodian_id = auth.uid())
                   ORDER BY a.name), '[]')
                 FROM public.cash_accounts a
                 WHERE a.kind = 'cashbox' AND a.is_active AND (all_ok OR a.id = ANY(mine))
                   AND EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.arrival_account_id = a.id)),
    'rows', (SELECT coalesce(jsonb_agg(x ORDER BY x->>'start', x->>'ref'), '[]') FROM (
      SELECT jsonb_build_object(
        'reservation_id', r.id, 'ref', r.ref, 'stage', b.stage, 'kind', b.kind,
        'customer', pa.name,
        'phone', (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
        'title', coalesce(h.name, e.description), 'start', coalesce(s.check_in, e.service_date), 'end', coalesce(s.check_out, e.service_date),
        'account_id', a.id, 'account', a.name, 'currency', mon.currency,
        'arrival_amount', pl.arrival_amount, 'outstanding', mon.due - mon.paid,
        'can_confirm', a.custodian_id = auth.uid() OR public.access_can('transfers.verify'),
        'can_collect', public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create'),
        'pending', (SELECT coalesce(jsonb_agg(jsonb_build_object('document_id', d.id, 'ref', d.ref, 'amount', d.amount, 'receiver', d.counterparty_name,
                       'by', pr.full_name, 'at', d.created_at) ORDER BY d.created_at), '[]')
                    FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                    LEFT JOIN public.profiles pr ON pr.id = d.created_by
                    WHERE t.reservation_id = r.id AND t.kind = 'cashbox' AND t.status = 'pending' AND d.status = 'posted'),
        'confirmed', (SELECT coalesce(sum(d.amount), 0) FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                      WHERE t.reservation_id = r.id AND t.kind = 'cashbox' AND t.status = 'confirmed' AND d.status = 'posted')) AS x
      FROM public.reservation_payment_plans pl
      JOIN public.reservations r ON r.id = pl.reservation_id
      JOIN public.hotel_bookings b ON b.reservation_id = r.id
      JOIN public.parties pa ON pa.id = r.customer_party_id
      JOIN public.cash_accounts a ON a.id = pl.arrival_account_id
      LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
      LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
      LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
      CROSS JOIN LATERAL ops_private.hb_money(r.id) mon
      WHERE pl.arrival_amount > 0 AND b.stage <> 'cancelled'
        AND (all_ok OR a.id = ANY(mine))
        AND (_account IS NULL OR a.id = _account)
        AND ((mon.due - mon.paid > 0 AND b.stage IN ('awaiting','hotel_confirmation','confirmed','checked_in'))
             OR EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                         WHERE t.reservation_id = r.id AND t.kind = 'cashbox' AND t.status = 'pending' AND d.status = 'posted'))
        AND (nq = '' OR lower(r.ref) LIKE '%' || nq || '%' OR lower(pa.name) LIKE '%' || nq || '%'
             OR lower(coalesce(h.name, e.description, '')) LIKE '%' || nq || '%')
      LIMIT 500) q));
END $$;

-- ------------------------------------------------------------------ booking: plans + payments in one call
/** After ub_create made the lines: plans, balance, payments now (split over the lines). */
CREATE OR REPLACE FUNCTION ops_private.ub_pay(_rids uuid[], _lines jsonb, _p jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i int; rid uuid; pay jsonb; left_amt numeric; amt numeric; pass int; mon record; pl public.reservation_payment_plans;
        a public.cash_accounts; m public.payment_methods; cap numeric; bal numeric; used numeric; n int := 0; cur text;
BEGIN
  FOR i IN 1 .. cardinality(_rids) LOOP
    PERFORM ops_private.pay_plan_set(_rids[i], nullif(_lines->(i - 1)->'payment'->>'arrival', '')::numeric,
                                     nullif(_lines->(i - 1)->'payment'->>'hotel', '')::numeric);
  END LOOP;

  -- the customer's balance, per currency, lines in order
  IF jsonb_typeof(_p->'use_balance') = 'object' THEN
    FOR cur, bal IN SELECT key, value::text::numeric FROM jsonb_each(_p->'use_balance') LOOP
      CONTINUE WHEN bal IS NULL OR bal <= 0;
      FOR i IN 1 .. cardinality(_rids) LOOP
        EXIT WHEN bal <= 0;
        CONTINUE WHEN (ops_private.hb_money(_rids[i])).currency <> cur;
        used := ops_private.pay_use_balance(_rids[i], bal);
        bal := bal - used;
      END LOOP;
    END LOOP;
  END IF;

  -- payments now: first each line's minimum, then what is due to us (not on arrival / at the hotel), then anything left
  FOR pay IN SELECT value FROM jsonb_array_elements(coalesce(_p->'payments', '[]')) LOOP
    left_amt := round(coalesce(nullif(pay->>'amount', '')::numeric, 0), 2);
    CONTINUE WHEN left_amt <= 0;
    n := n + 1;
    SELECT * INTO a FROM public.cash_accounts WHERE id = nullif(pay->>'account_id', '')::uuid;
    IF a.id IS NULL THEN RAISE EXCEPTION 'اختار الحساب أو الخزنة للدفعة %', n USING ERRCODE = '22023'; END IF;
    FOR pass IN 1 .. 3 LOOP
      FOR i IN 1 .. cardinality(_rids) LOOP
        EXIT WHEN left_amt <= 0;
        rid := _rids[i];
        SELECT * INTO mon FROM ops_private.hb_money(rid);
        CONTINUE WHEN mon.currency <> a.currency;
        SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = rid;
        cap := CASE pass
                 WHEN 1 THEN coalesce(pl.prepay_min, 0) - mon.paid
                 WHEN 2 THEN mon.due - coalesce(pl.arrival_amount, 0) - coalesce(pl.hotel_amount, 0) - mon.paid
                 ELSE mon.due - coalesce(pl.hotel_amount, 0) - mon.paid END;
        amt := least(left_amt, cap);
        CONTINUE WHEN amt <= 0;
        PERFORM ops_private.hb_record_payment(gen_random_uuid(), rid, amt, a.id, nullif(pay->>'method_id', '')::uuid,
                                              coalesce(pay->>'transfer_ref', ''), coalesce(pay->>'receiver', ''), NULL, 'دفعة مع الحجز');
        left_amt := left_amt - amt;
      END LOOP;
    END LOOP;
    IF left_amt > 0 THEN
      RAISE EXCEPTION 'الدفعة % أكبر من المطلوب على الحجز بـ % %', n, left_amt, a.currency USING ERRCODE = '23514';
    END IF;
  END LOOP;
  RETURN jsonb_build_object('plans', (SELECT coalesce(jsonb_agg(ops_private.pay_plan_json(x)), '[]') FROM unnest(_rids) x));
END $$;

-- ------------------------------------------------------------------ patches
DO $patch$
DECLARE src text; nw text;
BEGIN
  -- alloc: system allocations (hotel part at check-in) don't need the cost permission of the caller
  src := pg_get_functiondef('fin_private.alloc(public.fin_documents,uuid,numeric,text)'::regprocedure);
  nw := replace(src, $a$IF s IN ('supplier','direct') AND NOT public.access_can('supplier_costs.view') THEN$a$,
                     $a$IF s IN ('supplier','direct') AND NOT public.access_can('supplier_costs.view') AND coalesce(current_setting('vx.sys_alloc', true), '') <> 'on' THEN$a$);
  IF nw = src THEN RAISE EXCEPTION 'alloc patch failed'; END IF;
  EXECUTE nw;

  -- verify: cashbox collections are confirmed by the custodian through cashbox_confirm
  src := pg_get_functiondef('ops_private.hb_verify_transfer(uuid,boolean,text)'::regprocedure);
  nw := replace(src, $a$IF NOT public.access_can('transfers.verify') THEN$a$,
                     $a$IF NOT (public.access_can('transfers.verify') OR coalesce(current_setting('vx.cashbox_ok', true), '') = 'on') THEN$a$);
  IF nw = src THEN RAISE EXCEPTION 'verify patch failed'; END IF;
  EXECUTE nw;

  -- check-in waits only for bank transfers, not for the cashbox confirmation
  src := pg_get_functiondef('ops_private.hb_pending_transfers(uuid)'::regprocedure);
  nw := replace(src, $a$t.status = 'pending' AND d.status = 'posted'$a$, $a$t.status = 'pending' AND t.kind = 'transfer' AND d.status = 'posted'$a$);
  IF nw = src THEN RAISE EXCEPTION 'pending patch failed'; END IF;
  EXECUTE nw;

  -- finance's transfer list shows bank transfers only
  src := pg_get_functiondef('ops_private.hb_transfers(text,text)'::regprocedure);
  nw := replace(src, $a$  WHERE (_status IS NULL OR _status = '' OR$a$, $a$  WHERE t.kind = 'transfer' AND (_status IS NULL OR _status = '' OR$a$);
  IF nw = src THEN RAISE EXCEPTION 'transfers patch failed'; END IF;
  EXECUTE nw;

  -- sending: the plan's minimum, paid and confirmed
  src := pg_get_functiondef('ops_private.hb_payment_block(uuid)'::regprocedure);
  nw := replace(src, $a$DECLARE r public.reservations; p public.parties; b public.hotel_bookings; mon record; head numeric;$a$,
                     $a$DECLARE r public.reservations; p public.parties; b public.hotel_bookings; mon record; head numeric;
        pl public.reservation_payment_plans; conf numeric;$a$);
  nw := replace(nw, $a$  IF mon.paid <= 0 THEN RETURN 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق'; END IF;$a$,
                    $a$  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  IF pl.reservation_id IS NOT NULL THEN
    conf := ops_private.pay_confirmed(_reservation);
    IF pl.prepay_min > 0 THEN
      IF conf >= pl.prepay_min THEN RETURN NULL; END IF;
      RETURN format('المقدم المطلوب قبل الإرسال للفندق %s %s (%s%%)، والمدفوع المؤكد %s%s', pl.prepay_min, mon.currency,
                    trim(to_char(pl.prepay_pct, 'FM990.##')), conf,
                    CASE WHEN mon.paid > conf THEN format(' (و%s مستني تأكيد الحسابات)', mon.paid - conf) ELSE '' END);
    END IF;
    IF pl.arrival_amount + pl.hotel_amount >= mon.due THEN RETURN NULL; END IF;
  END IF;
  IF mon.paid <= 0 THEN RETURN 'سجّل دفعة (مقدم أو كامل) قبل الإرسال للفندق'; END IF;$a$);
  IF nw = src OR position('pl.prepay_min' in nw) = 0 THEN RAISE EXCEPTION 'payment_block patch failed'; END IF;
  EXECUTE nw;

  -- check-in records the part paid at the hotel
  src := pg_get_functiondef('ops_private.hb_check_in(uuid,text)'::regprocedure);
  nw := replace(src, $a$  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;$a$, $a$  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.pay_hotel_part(_reservation);$a$);
  IF nw = src THEN RAISE EXCEPTION 'check_in patch failed'; END IF;
  EXECUTE nw;

  -- booking detail shows the plan
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$    'pending_transfers', ops_private.hb_pending_transfers(r.id),$a$,
                     $a$    'pending_transfers', ops_private.hb_pending_transfers(r.id),
    'payment_plan', ops_private.pay_plan_json(r.id),$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail patch failed'; END IF;
  EXECUTE nw;

  -- unified booking: plans + payments after the lines
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  nw := replace(src, $a$det jsonb; pp jsonb; ttl text; sdate date; sup uuid; gid uuid; nm text; a numeric; mult int;$a$,
                     $a$det jsonb; pp jsonb; ttl text; sdate date; sup uuid; gid uuid; nm text; a numeric; mult int;
        rids uuid[] := '{}'; paid jsonb;$a$);
  nw := replace(nw, $a$    UPDATE public.reservations SET group_id = gid WHERE id = rid;
  END LOOP;

  res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', outj);$a$,
                    $a$    UPDATE public.reservations SET group_id = gid WHERE id = rid;
    rids := array_append(rids, rid);
  END LOOP;

  paid := ops_private.ub_pay(rids, _p->'lines', coalesce(_p->'payment', '{}'));
  res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', outj, 'payment', paid);$a$);
  IF position('ops_private.ub_pay' in nw) = 0 THEN RAISE EXCEPTION 'ub_create patch failed'; END IF;
  EXECUTE nw;
END $patch$;

-- ------------------------------------------------------------------ public wrappers
CREATE OR REPLACE FUNCTION public.payment_terms_save(_p jsonb) RETURNS jsonb LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.pay_terms_save(_p) $$;
CREATE OR REPLACE FUNCTION public.payment_terms_lookup(_hotels uuid[] DEFAULT '{}', _parties uuid[] DEFAULT '{}') RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.pay_terms_lookup(_hotels, _parties) $$;
CREATE OR REPLACE FUNCTION public.customer_balance(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.customer_balance(_party) $$;
CREATE OR REPLACE FUNCTION public.arrival_collect(_key uuid, _reservation uuid, _amount numeric, _receiver text, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.arrival_collect(_key, _reservation, _amount, _receiver, _note) $$;
CREATE OR REPLACE FUNCTION public.cashbox_confirm(_doc uuid, _received boolean, _note text DEFAULT '') RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.cashbox_confirm(_doc, _received, _note) $$;
CREATE OR REPLACE FUNCTION public.arrivals_board(_account uuid DEFAULT NULL, _q text DEFAULT '') RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.arrivals_board(_account, _q) $$;

REVOKE ALL ON FUNCTION ops_private.pay_terms_json(public.payment_terms), ops_private.pay_terms_for(uuid), ops_private.pay_terms_lookup(uuid[], uuid[]),
  ops_private.pay_terms_save(jsonb), ops_private.pay_confirmed(uuid), ops_private.pay_supplier(uuid), ops_private.pay_plan_set(uuid, numeric, numeric),
  ops_private.pay_plan_json(uuid), ops_private.pay_use_balance(uuid, numeric), ops_private.customer_balance(uuid), ops_private.pay_hotel_part(uuid),
  ops_private.arrival_collect(uuid, uuid, numeric, text, text), ops_private.cashbox_confirm(uuid, boolean, text),
  ops_private.arrivals_board(uuid, text), ops_private.ub_pay(uuid[], jsonb, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.pay_terms_lookup(uuid[], uuid[]), ops_private.pay_terms_save(jsonb), ops_private.customer_balance(uuid),
  ops_private.arrival_collect(uuid, uuid, numeric, text, text), ops_private.cashbox_confirm(uuid, boolean, text),
  ops_private.arrivals_board(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.payment_terms_save(jsonb), public.payment_terms_lookup(uuid[], uuid[]), public.customer_balance(uuid),
  public.arrival_collect(uuid, uuid, numeric, text, text), public.cashbox_confirm(uuid, boolean, text), public.arrivals_board(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.payment_terms_save(jsonb), public.payment_terms_lookup(uuid[], uuid[]), public.customer_balance(uuid),
  public.arrival_collect(uuid, uuid, numeric, text, text), public.cashbox_confirm(uuid, boolean, text), public.arrivals_board(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION ops_private.pay_plan_set(uuid, numeric, numeric), ops_private.pay_use_balance(uuid, numeric),
  ops_private.pay_hotel_part(uuid), ops_private.ub_pay(uuid[], jsonb, jsonb) FROM authenticated;
