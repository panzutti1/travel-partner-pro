-- «التحصيل عند المورد» (owner 2026-11-22): any booking (hotel or any service) may have all or part of the customer's
-- money collected by the supplier directly. Decisions: recorded at check-in / «تم التنفيذ» with the amount actually
-- collected (prefilled with the planned one); what the supplier collects above his cost is money he owes us and is
-- deducted at once from what we owe him on his other bookings (oldest first), the rest staying as «رصيدنا عنده».

-- 1. The internal netting account, one per currency (was inline in party_netting).
CREATE OR REPLACE FUNCTION ops_private.net_account(_currency text)
RETURNS public.cash_accounts LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE acc public.cash_accounts;
BEGIN
  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-' || _currency;
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-' || _currency, 'حساب المقاصة الداخلي (' || _currency || ')', 'bank', _currency,
            'حساب داخلي للمقاصة بين العميل والمورد؛ رصيده صفر دائمًا')
    RETURNING * INTO acc;
  END IF;
  RETURN fin_private.lock_account(acc.id);
END $$;
REVOKE ALL ON FUNCTION ops_private.net_account(text) FROM PUBLIC;

-- 2. A collection at the supplier is allowed on every booking, whatever the terms, up to the booking's price.
CREATE OR REPLACE FUNCTION ops_private.pay_plan_set(_reservation uuid, _arrival numeric, _hotel numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE t public.payment_terms; mon record; arr numeric := round(coalesce(_arrival, 0), 2); htl numeric := round(coalesce(_hotel, 0), 2);
        ref text;
BEGIN
  t := ops_private.pay_terms_for(_reservation);
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  IF arr < 0 OR htl < 0 THEN RAISE EXCEPTION 'المبالغ لازم تكون موجبة' USING ERRCODE = '23514'; END IF;
  IF arr > 0 AND (t.id IS NULL OR t.arrival_account_id IS NULL) THEN
    RAISE EXCEPTION 'الدفع عند الوصول مش متاح في الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF arr > 0 AND NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = t.arrival_account_id AND currency = mon.currency AND is_active) THEN
    RAISE EXCEPTION 'خزنة الوصول مش بنفس عملة الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF arr + htl > mon.due THEN
    RAISE EXCEPTION 'اللي يتدفع عند الوصول وعند المورد أكبر من سعر الحجز %', ref USING ERRCODE = '23514';
  END IF;
  IF t.id IS NULL AND arr = 0 AND htl = 0
     AND NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans WHERE reservation_id = _reservation) THEN
    RETURN;
  END IF;
  INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount,
                                               arrival_account_id, hotel_amount)
  VALUES (_reservation, mon.currency, mon.due, 0, 0::numeric, arr,
          CASE WHEN arr > 0 OR t.arrival_account_id IS NOT NULL THEN t.arrival_account_id END, htl)
  ON CONFLICT (reservation_id) DO UPDATE SET currency = EXCLUDED.currency, total = EXCLUDED.total,
    prepay_pct = EXCLUDED.prepay_pct, prepay_min = EXCLUDED.prepay_min, arrival_amount = EXCLUDED.arrival_amount,
    arrival_account_id = EXCLUDED.arrival_account_id, hotel_amount = EXCLUDED.hotel_amount;
  PERFORM ops_private.res_event(_reservation, 'payment_plan', NULL, NULL, '',
    jsonb_build_object('prepay_min', 0::numeric, 'arrival', arr, 'hotel', htl, 'currency', mon.currency));
END $$;

-- 3. At booking: the supplier part is capped by the booking's price only (no longer by the supplier's cost).
CREATE OR REPLACE FUNCTION ops_private.ub_hotel_cap(_reservation uuid, _hotel numeric)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d numeric;
BEGIN
  IF _hotel IS NULL OR _hotel <= 0 THEN RETURN _hotel; END IF;
  d := (ops_private.hb_money(_reservation)).due;
  RETURN least(_hotel, greatest(coalesce(d, 0), 0));
END $$;

-- 4. Recording what the supplier collected (at check-in / «تم التنفيذ»).
CREATE OR REPLACE FUNCTION ops_private.pay_hotel_part(_reservation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pl public.reservation_payment_plans; r public.reservations; sup uuid; sdue numeric; amt numeric;
        direct numeric := 0; extra numeric := 0; d public.fin_documents; rc public.fin_documents; sp public.fin_documents;
        acc public.cash_accounts; m uuid; o record; left_ numeric; take numeric; used jsonb := '[]';
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF pl.reservation_id IS NULL OR pl.hotel_amount <= 0 OR pl.hotel_document_id IS NOT NULL THEN RETURN; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  sup := ops_private.pay_supplier(_reservation);
  IF sup IS NULL THEN RAISE EXCEPTION 'الحجز % مالوش مورد يتسجل عنده التحصيل', r.ref USING ERRCODE = '23514'; END IF;
  amt := least(pl.hotel_amount, fin_private.cust_due(_reservation, pl.currency) - fin_private.cust_paid(_reservation, pl.currency));
  IF amt <= 0 THEN RETURN; END IF;
  sdue := fin_private.sup_due(_reservation, sup, pl.currency);
  IF sdue IS NOT NULL THEN
    direct := greatest(least(amt, sdue - fin_private.sup_paid(_reservation, sup, pl.currency)), 0);
  END IF;
  extra := round(amt - direct, 2);
  SELECT id INTO m FROM public.payment_methods WHERE code = 'hotel_cash';
  PERFORM set_config('vx.sys_alloc', 'on', true);
  -- up to what we still owe him on this booking: the guest paid the supplier for us
  IF direct > 0 THEN
    d := fin_private.insert_doc(gen_random_uuid(), 'direct_payment', 'posted', r.customer_party_id, sup, NULL, NULL, m, pl.currency, direct,
                                ops_private.hb_today(), '', '', 'تحصيل لدى المورد — حجز ' || r.ref, '', '[]', NULL);
    PERFORM fin_private.alloc(d, _reservation, direct, 'تحصيل لدى المورد');
  END IF;
  -- above it: the customer paid us (through the supplier) and the supplier now holds that money for us
  IF extra > 0 THEN
    acc := ops_private.net_account(pl.currency);
    rc := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', r.customer_party_id, NULL, acc.id, NULL, m, pl.currency, extra,
                                 ops_private.hb_today(), '', '', 'تحصيل لدى المورد — حجز ' || r.ref, '', '[]', NULL);
    PERFORM fin_private.move(rc.id, acc, 1::smallint, extra, rc.doc_date);
    PERFORM fin_private.alloc(rc, _reservation, extra, 'تحصيل لدى المورد');
    sp := fin_private.insert_doc(gen_random_uuid(), 'supplier_payment', 'posted', sup, NULL, acc.id, NULL, m, pl.currency, extra,
                                 ops_private.hb_today(), '', '',
                                 'حصّل من عميلنا أكتر من تكلفته في حجز ' || r.ref || ' — الفرق لينا عنده', '', '[]', NULL);
    PERFORM fin_private.move(sp.id, acc, (-1)::smallint, extra, sp.doc_date);
    left_ := extra;
    FOR o IN SELECT * FROM ops_private.supplier_open_dues(sup, pl.currency) LOOP
      EXIT WHEN left_ <= 0.005;
      take := least(left_, o.owed);
      CONTINUE WHEN take <= 0;
      PERFORM fin_private.alloc(sp, o.reservation_id, take, 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);
      used := used || jsonb_build_object('ref', o.ref, 'amount', take);
      left_ := left_ - take;
    END LOOP;
  END IF;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.reservation_payment_plans SET hotel_document_id = coalesce(d.id, rc.id) WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'supplier_collected', NULL, NULL, '',
    jsonb_build_object('amount', amt, 'cost_part', direct, 'extra', extra, 'currency', pl.currency,
                       'deducted', used, 'left_with_supplier', greatest(coalesce(left_, 0), 0)));
END $$;
REVOKE ALL ON FUNCTION ops_private.pay_hotel_part(uuid) FROM PUBLIC;

-- 5. The amount the supplier really collected, set right before check-in (or later, until it is recorded).
CREATE OR REPLACE FUNCTION ops_private.supplier_collect_set(_reservation uuid, _amount numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pl public.reservation_payment_plans; mon record; ref text; amt numeric := round(coalesce(_amount, 0), 2); left_ numeric;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تسجيل التحصيل عند المورد لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  IF ref IS NULL THEN RAISE EXCEPTION 'الحجز مش موجود' USING ERRCODE = '23503'; END IF;
  IF amt < 0 THEN RAISE EXCEPTION 'المبلغ لازم يكون موجب' USING ERRCODE = '23514'; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF pl.hotel_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'التحصيل عند المورد في الحجز % اتسجل خلاص', ref USING ERRCODE = '23514';
  END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  left_ := fin_private.cust_due(_reservation, mon.currency) - fin_private.cust_paid(_reservation, mon.currency);
  IF amt > left_ + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', ref, greatest(left_, 0), mon.currency USING ERRCODE = '23514';
  END IF;
  IF pl.reservation_id IS NULL THEN
    IF amt = 0 THEN RETURN; END IF;
    INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, hotel_amount)
    VALUES (_reservation, mon.currency, mon.due, 0, 0, 0, amt);
  ELSE
    UPDATE public.reservation_payment_plans
       SET hotel_amount = amt, arrival_amount = least(arrival_amount, greatest(mon.due - amt, 0))
     WHERE reservation_id = _reservation;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'supplier_collect_set', NULL, NULL, '',
    jsonb_build_object('amount', amt, 'currency', mon.currency, 'planned', coalesce(pl.hotel_amount, 0)));
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_collect_set(uuid, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_collect_set(uuid, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION ops_private.hb_check_in_collect(_reservation uuid, _note text, _collected numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _collected IS NOT NULL THEN PERFORM ops_private.supplier_collect_set(_reservation, _collected); END IF;
  PERFORM ops_private.hb_check_in(_reservation, _note);
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_check_in_collect(uuid, text, numeric) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.hb_check_in_collect(uuid, text, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_booking_check_in_collect(_reservation uuid, _note text, _collected numeric DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hb_check_in_collect(_reservation, _note, _collected) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_check_in_collect(uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_check_in_collect(uuid, text, numeric) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_supplier_collect_set(_reservation uuid, _amount numeric)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_collect_set(_reservation, _amount) $$;
REVOKE ALL ON FUNCTION public.booking_supplier_collect_set(uuid, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_supplier_collect_set(uuid, numeric) TO authenticated;
