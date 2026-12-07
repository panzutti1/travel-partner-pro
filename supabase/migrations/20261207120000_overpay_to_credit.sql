-- A customer who pays MORE than what is left on his booking (owner 2026-12-07: «الحجز بعناه بـ 1000 … يدفعوا عند
-- المورد 1200 … أو يحولوا لنا 200 زيادة … الفلوس الزيادة نحسبها أوتوماتيك وتروح لحساب التابع ليه كرصيد ليهم»).
-- Before, every payment above what was left was refused. Now the extra becomes the balance of the party the booking
-- belongs to («حجز تابع لـ» = reservations.customer_party_id):
--   * paid to us (bank transfer, wallet, cashbox, «تحصيل عند الوصول») — `booking_group_pay_base` / `hb_record_payment`:
--     the receipt keeps its whole amount, only what is left on the booking is allocated, the rest stays unallocated =
--     his balance (a transfer counts once finance confirms it, like any transfer);
--   * paid at the hotel / supplier — `supplier_collect_record`: what is left on the booking is recorded as before, the
--     extra is booked like a netting on NET-<CUR> (balance always 0): a receipt from the customer left unallocated (his
--     balance) and a supplier payment to the supplier left unallocated (the supplier holds our money = owes it to us).
-- Each overpayment leaves an event `overpaid_to_balance` on the booking. Planning a collection at the supplier
-- (`supplier_collect_set`) is unchanged — only what actually happened can be more. Guarded text replaces (they fail if
-- the live functions changed). Owner's authorization required («tab2»).

CREATE OR REPLACE FUNCTION ops_private.overpay_at_supplier(_reservation uuid, _amount numeric, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; mon record; sup uuid; acc public.cash_accounts; m uuid; rc public.fin_documents; sp public.fin_documents;
        amt numeric := round(coalesce(_amount, 0), 2);
BEGIN
  IF amt <= 0.005 THEN RETURN; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO mon FROM ops_private.hb_money(_reservation);
  sup := ops_private.pay_supplier(_reservation);
  IF sup IS NULL THEN RAISE EXCEPTION 'الحجز % مالوش مورد يتسجل عنده المبلغ الزيادة', r.ref USING ERRCODE = '23514'; END IF;
  acc := ops_private.net_account(mon.currency);
  SELECT id INTO m FROM public.payment_methods WHERE code = 'netting';
  rc := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', r.customer_party_id, NULL, acc.id, NULL, m, mon.currency, amt,
          ops_private.hb_today(), '', '', 'مبلغ زيادة دفعه العميل عند المورد — حجز ' || r.ref || ' (رصيد للعميل)', '', '[]', NULL);
  PERFORM fin_private.move(rc.id, acc, 1::smallint, amt, rc.doc_date);
  sp := fin_private.insert_doc(gen_random_uuid(), 'supplier_payment', 'posted', sup, NULL, acc.id, NULL, m, mon.currency, amt,
          ops_private.hb_today(), '', '', 'مبلغ زيادة حصّله المورد من العميل — حجز ' || r.ref || ' (عليه لينا)', '', '[]', NULL);
  PERFORM fin_private.move(sp.id, acc, (-1)::smallint, amt, sp.doc_date);
  PERFORM ops_private.res_event(_reservation, 'overpaid_to_balance', NULL, NULL,
    'العميل دفع عند المورد ' || amt || ' ' || mon.currency || ' زيادة — اتحطت رصيد للعميل',
    jsonb_build_object('amount', amt, 'currency', mon.currency, 'where', 'supplier', 'receipt', rc.ref, 'supplier_payment', sp.ref,
                       'note', coalesce(_note, '')));
END $$;
REVOKE ALL ON FUNCTION ops_private.overpay_at_supplier(uuid, numeric, text) FROM PUBLIC, anon, authenticated;

DO $patch$
DECLARE src text; out text;
BEGIN
  -- 1) group payment: the extra stays on the receipt
  src := pg_get_functiondef('ops_private.booking_group_pay_base(uuid,uuid,jsonb)'::regprocedure);
  out := replace(src, $a$    if left_cur > 0 then
      raise exception 'الدفعة % أكبر من الباقي على الحجز بـ % %',
        n, round(left_cur * fx,2), a.currency using errcode = '23514';
    end if;$a$, $b$    -- more than what is left: the extra stays on the receipt = the customer's balance (owner 2026-12-07)
    left_cur := greatest(round(left_cur, 2), 0);$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_group_pay_base changed (overpay check)'; END IF;
  src := out;
  out := replace(src, $a$      jsonb_build_object('id', d.id, 'ref', d.ref, 'amount', doc_amt,$a$,
                      $b$      jsonb_build_object('id', d.id, 'ref', d.ref, 'amount', doc_amt, 'extra', left_cur,$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_group_pay_base changed (receipts json)'; END IF;
  src := out;
  out := replace(src, $a$    total := total + physical_amount;$a$, $b$    if left_cur > 0 then
      perform ops_private.res_event(rids[1], 'overpaid_to_balance', null, null,
        'العميل دفع ' || left_cur || ' ' || cur || ' زيادة — اتحطت رصيد للعميل',
        jsonb_build_object('amount', left_cur, 'currency', cur, 'where', 'us', 'receipt', d.ref));
    end if;
    total := total + physical_amount;$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_group_pay_base changed (total)'; END IF;
  EXECUTE out;

  -- 2) one booking's payment (also «تحصيل عند الوصول»): allocate only what is left
  src := pg_get_functiondef('ops_private.hb_record_payment(uuid,uuid,numeric,uuid,uuid,text,text,date,text)'::regprocedure);
  out := replace(src, $a$  PERFORM fin_private.alloc(d, r.id, d.amount, 'دفعة حجز');$a$, $b$  rem := greatest(round(fin_private.cust_due(r.id, cur) - fin_private.cust_paid(r.id, cur), 2), 0);
  IF least(d.amount, rem) > 0 THEN PERFORM fin_private.alloc(d, r.id, least(d.amount, rem), 'دفعة حجز'); END IF;
  -- more than what is left: the extra stays on the receipt = the customer's balance (owner 2026-12-07)
  IF d.amount - rem > 0.005 THEN
    PERFORM ops_private.res_event(r.id, 'overpaid_to_balance', NULL, NULL,
      'العميل دفع ' || round(d.amount - rem, 2) || ' ' || cur || ' زيادة — اتحطت رصيد للعميل',
      jsonb_build_object('amount', round(d.amount - rem, 2), 'currency', cur, 'where', 'us', 'receipt', d.ref));
  END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'hb_record_payment changed (alloc)'; END IF;
  EXECUTE out;

  -- 3) collected at the supplier: the extra is the customer's balance and the supplier owes it to us
  src := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
  out := replace(src, $a$  IF amt > cust_left + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', r.ref, greatest(cust_left, 0), mon.currency USING ERRCODE = '23514';
  END IF;$a$, $b$  IF amt > greatest(cust_left, 0) + 0.005 THEN
    -- more than what is left (owner 2026-12-07): the extra goes to the customer's balance, the supplier owes it to us
    PERFORM ops_private.overpay_at_supplier(_res, amt - greatest(cust_left, 0), _note);
    amt := round(greatest(cust_left, 0), 2);
    IF amt <= 0.005 THEN
      RETURN jsonb_build_object('recorded', true, 'amount', 0, 'extra', round(_collected, 2));
    END IF;
  END IF;$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_collect_record changed (overpay check)'; END IF;
  EXECUTE out;
END $patch$;
