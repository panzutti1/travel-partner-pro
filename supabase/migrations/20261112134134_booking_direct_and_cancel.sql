-- Owner's decisions 2026-11-12:
-- 1. No «حجز مبدئي»: a booking made in «إنشاء حجز» goes to the hotel / supplier right away (stage
--    hotel_confirmation) — no payment, names, papers or credit limit hold it. Over-limit credit
--    customers only show the alert. The 21 bookings still in «حجز مبدئي» move to «مستني المورد».
-- 2. Papers are never required: confirming a visa / flight no longer needs the uploaded result,
--    and the confirmation number is optional (it can be added later).
-- 3. Cancelling (before check-in, paid or not) is decided by the booking team: what the customer
--    pays as a cancellation fee and what the hotel / supplier keeps, with a reason. The line keeps
--    those as its sell / cost (cancel_fee / cancel_fee_cost), so statements, balances and the books
--    follow. Customer money above the fee goes back to the customer's balance; money we paid the
--    supplier above what it keeps is due back from it (supplier allocations above it are released).
-- 4. The payment plan («غيّر طريقة الدفع») stays editable after sending, until anything is collected.

CREATE OR REPLACE FUNCTION ops_private.hb_direct_send(_reservation uuid, _note text DEFAULT '')
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL OR b.stage <> 'awaiting' THEN RETURN false; END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, CASE WHEN b.kind = 'service' THEN 'sent_to_supplier' ELSE 'sent_to_hotel' END,
    CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END, coalesce(b.stay_id, b.extra_id),
    coalesce(nullif(btrim(_note), ''), 'حجز مباشر — من غير حجز مبدئي'), '{}');
  RETURN true;
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_direct_send(uuid, text) FROM PUBLIC, anon, authenticated;

-- 1. every booking of «إنشاء حجز» goes straight to the supplier after its payments are recorded
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := replace(src,
    $o$  paid := ops_private.ub_pay(rids, _p->'lines', coalesce(_p->'payment', '{}'));$o$,
    $n$  paid := ops_private.ub_pay(rids, _p->'lines', coalesce(_p->'payment', '{}'));
  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$n$);
  IF out = src THEN RAISE EXCEPTION 'ub_create: pattern not found'; END IF;
  EXECUTE out;
END $mig$;

-- 2. confirmation: number optional, no papers needed
CREATE OR REPLACE FUNCTION ops_private.hb_hotel_confirm(_reservation uuid, _confirmation_no text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings; no text := left(btrim(coalesce(_confirmation_no, '')), 80);
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['hotel_confirmation']);
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'confirmed', confirmation_no = no, confirmed_at = now()
     WHERE id = b.extra_id AND status = 'requested';
  ELSE
    UPDATE public.reservation_stays SET status = 'confirmed', hotel_confirmation_no = no, confirmed_at = now()
     WHERE id = b.stay_id AND status = 'requested';
  END IF;
  UPDATE public.hotel_bookings SET stage = 'confirmed', hotel_confirmed_at = now(), hotel_confirmed_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'line_confirmed', CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END,
    coalesce(b.stay_id, b.extra_id), '',
    jsonb_build_object('from', 'requested', 'to', 'confirmed', 'confirmation_no', no));
  PERFORM ops_private.res_refresh(_reservation);
END $$;

-- the confirmation number can be added / fixed later
CREATE OR REPLACE FUNCTION ops_private.hb_set_confirmation(_reservation uuid, _confirmation_no text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings; no text := left(btrim(coalesce(_confirmation_no, '')), 80);
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['confirmed', 'checked_in']);
  IF no = '' THEN RAISE EXCEPTION 'اكتب رقم التأكيد' USING ERRCODE = '23514'; END IF;
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET confirmation_no = no WHERE id = b.extra_id;
  ELSE
    UPDATE public.reservation_stays SET hotel_confirmation_no = no WHERE id = b.stay_id;
  END IF;
  PERFORM ops_private.res_event(_reservation, 'confirmation_no_set', NULL, NULL, '', jsonb_build_object('confirmation_no', no));
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_set_confirmation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_set_confirmation(uuid, text) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hotel_booking_set_confirmation(_reservation uuid, _confirmation_no text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.hb_set_confirmation(_reservation, _confirmation_no) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_set_confirmation(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_set_confirmation(uuid, text) TO authenticated, service_role;

-- 3. cancel with what each side pays
CREATE OR REPLACE FUNCTION ops_private.hb_cancel_settle(_reservation uuid, _reason text, _customer_fee numeric, _supplier_fee numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings; r public.reservations; why text := btrim(coalesce(_reason, ''));
        cfee numeric := round(coalesce(_customer_fee, 0), 2); sfee numeric := round(coalesce(_supplier_fee, 0), 2);
        cur text; sell numeric; cost numeric; sup uuid; from_stage text;
        al public.fin_allocations; d public.fin_documents; keep numeric; back_c numeric := 0; back_s numeric := 0;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting', 'hotel_confirmation', 'confirmed']);
  from_stage := b.stage;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  IF cfee < 0 OR sfee < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;

  SELECT t.currency, t.sell_total, t.cost_total, t.supplier_party_id INTO cur, sell, cost, sup
    FROM public.reservation_line_totals t
   WHERE t.reservation_id = _reservation AND t.line_id = coalesce(b.stay_id, b.extra_id);
  IF cfee > coalesce(sell, 0) THEN
    RAISE EXCEPTION 'غرامة العميل (%) أكبر من سعر الحجز (% %)', cfee, coalesce(sell, 0), cur USING ERRCODE = '23514';
  END IF;
  IF cost IS NOT NULL AND sfee > cost THEN
    RAISE EXCEPTION 'اللي هياخده المورد (%) أكبر من تكلفة الحجز (% %)', sfee, cost, cur USING ERRCODE = '23514';
  END IF;

  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'cancelled', cancel_fee = cfee, cancel_reason = why, cancelled_at = now()
     WHERE id = b.extra_id;
    UPDATE public.reservation_extra_costs SET cancel_fee_cost = sfee WHERE extra_id = b.extra_id;
    IF NOT FOUND THEN
      INSERT INTO public.reservation_extra_costs(extra_id, cost_unit, cancel_fee_cost) VALUES (b.extra_id, 0, sfee);
    END IF;
  ELSE
    UPDATE public.reservation_stays SET status = 'cancelled', cancel_fee = cfee, cancel_reason = why, cancelled_at = now()
     WHERE id = b.stay_id;
    UPDATE public.reservation_stay_costs SET cancel_fee_cost = sfee WHERE stay_id = b.stay_id;
    IF NOT FOUND THEN
      INSERT INTO public.reservation_stay_costs(stay_id, cost_source, cancel_fee_cost) VALUES (b.stay_id, 'manual', sfee);
    END IF;
  END IF;
  UPDATE public.reservations SET status = 'cancelled', cancel_reason = why, cancelled_at = now(), cancelled_by = auth.uid()
   WHERE id = _reservation;
  UPDATE public.hotel_bookings SET stage = 'cancelled' WHERE reservation_id = _reservation;

  -- customer money above the fee goes back to the customer's balance
  PERFORM set_config('vx.sys_alloc', 'on', true);
  keep := cfee;
  FOR al IN SELECT * FROM public.fin_allocations
             WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = cur
             ORDER BY created_at FOR UPDATE LOOP
    IF keep >= al.amount THEN keep := keep - al.amount; CONTINUE; END IF;
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'إلغاء الحجز: ' || why WHERE id = al.id;
    back_c := back_c + al.amount - keep;
    IF keep > 0 THEN
      SELECT * INTO d FROM public.fin_documents WHERE id = al.document_id;
      PERFORM fin_private.alloc(d, _reservation, keep, 'غرامة إلغاء');
      keep := 0;
    END IF;
  END LOOP;
  -- money we paid the supplier above what it keeps is due back from it
  keep := sfee;
  FOR al IN SELECT * FROM public.fin_allocations
             WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur
             ORDER BY created_at FOR UPDATE LOOP
    IF keep >= al.amount THEN keep := keep - al.amount; CONTINUE; END IF;
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
           release_reason = 'إلغاء الحجز: ' || why WHERE id = al.id;
    back_s := back_s + al.amount - keep;
    IF keep > 0 THEN
      SELECT * INTO d FROM public.fin_documents WHERE id = al.document_id;
      PERFORM fin_private.alloc(d, _reservation, keep, 'اللي أخده المورد من الإلغاء');
      keep := 0;
    END IF;
  END LOOP;
  PERFORM set_config('vx.sys_alloc', '', true);

  PERFORM ops_private.res_event(_reservation, 'cancelled', NULL, NULL, why,
    jsonb_build_object('from', from_stage, 'customer_fee', cfee, 'supplier_fee', sfee, 'currency', cur,
                       'back_to_customer', back_c, 'due_from_supplier', back_s));
  RETURN jsonb_build_object('currency', cur, 'customer_fee', cfee, 'supplier_fee', sfee,
                            'back_to_customer', back_c, 'due_from_supplier', back_s);
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_cancel_settle(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_cancel_settle(uuid, text, numeric, numeric) TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hotel_booking_cancel_settle(_reservation uuid, _reason text, _customer_fee numeric, _supplier_fee numeric)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.hb_cancel_settle(_reservation, _reason, _customer_fee, _supplier_fee) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_cancel_settle(uuid, text, numeric, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_cancel_settle(uuid, text, numeric, numeric) TO authenticated, service_role;

-- 4. the payment plan stays editable after sending, until anything is collected on arrival / at the hotel
CREATE OR REPLACE FUNCTION ops_private.pay_plan_editable(_reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.hotel_bookings b WHERE b.reservation_id = _reservation
                  AND b.stage IN ('awaiting', 'hotel_confirmation', 'confirmed'))
     AND NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id = _reservation AND p.hotel_document_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t JOIN public.fin_documents d ON d.id = t.document_id
                      WHERE t.reservation_id = _reservation AND t.kind = 'cashbox' AND t.status <> 'rejected' AND d.status = 'posted')
$$;

-- the bookings still in «حجز مبدئي» move to «مستني المورد» (owner approved)
SELECT ops_private.hb_direct_send(b.reservation_id, 'نُقل من «حجز مبدئي» لـ«مستني المورد» بعد إلغاء مرحلة الحجز المبدئي')
  FROM public.hotel_bookings b WHERE b.stage = 'awaiting';
