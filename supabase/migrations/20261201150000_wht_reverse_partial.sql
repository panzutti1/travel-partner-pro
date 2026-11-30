-- The 3% withholding, last two gaps (owner 2026-11-30: «حل المشكلة دي»):
--   1. A supplier transfer reversed by hand takes its tax with it: reversing the cash document of a transfer request
--      undoes its withholding document too, and reversing a withholding document by hand undoes its 2210 pair; either
--      way the entries leave the reports (archived in wht_removed) and their notice is voided. Trigger on fin_documents.
--   2. A partial cancellation (rooms that did not check in, an early exit) re-sizes the 3% to the new price: the four
--      decide functions now take the booking's withholding off right after their locks (so the money they compute and
--      refund is real cash only) and put it back, on the booking's new price at the same rate, right before they close.
--      Text-only insertions into those functions, guarded like the earlier ones (owner's authorization).

-- the cancel's undo with a reason, so a partial cancellation can use it too; the one-argument form stays for the trigger
CREATE OR REPLACE FUNCTION ops_private.wht_cancel_booking(_reservation uuid, _why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE why text := coalesce(nullif(btrim(_why), ''), 'الحجز اتلغى — الخصم اتشال'); e record; dd record; o record; n uuid; doc public.fin_documents;
        cust_back numeric := 0; sup_back numeric := 0; v numeric; mine numeric; new_amt numeric; lft numeric; x numeric;
        nd public.fin_documents; np uuid; rkey uuid; r public.reservations; keep jsonb; released jsonb := '[]';
        q record; warn jsonb := '[]';
BEGIN
  -- our own undo: the reversal trigger below must not act on it a second time
  PERFORM set_config('vx.wht_undo', 'on', true);
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  -- customer: one document per booking — undo the asset first (money back into the internal account), then the receipt
  FOR e IN SELECT * FROM public.cust_wht_entries WHERE reservation_id = _reservation ORDER BY created_at LOOP
    SELECT coalesce(sum(amount), 0) INTO v FROM public.fin_allocations
     WHERE document_id = e.document_id AND reservation_id = _reservation AND status = 'active';
    cust_back := cust_back + v;
    -- the receipt spent on another booking (after a release) stops paying it: logged on that booking
    FOR o IN SELECT al.reservation_id, sum(al.amount) AS amount FROM public.fin_allocations al
              WHERE al.document_id = e.document_id AND al.status = 'active' AND al.reservation_id <> _reservation GROUP BY 1 LOOP
      released := released || jsonb_build_object('reservation_id', o.reservation_id, 'amount', o.amount, 'side', 'customer');
      PERFORM ops_private.res_event(o.reservation_id, 'wht_payment_released', NULL, NULL, why,
        jsonb_build_object('amount', o.amount, 'cancelled', r.ref, 'side', 'customer'));
    END LOOP;
    PERFORM ops_private.wht_doc_undo(md5(e.pair_document_id::text || ':wht-undo')::uuid, e.pair_document_id, why);
    PERFORM ops_private.wht_doc_undo(md5(e.document_id::text || ':wht-undo')::uuid, e.document_id, why);
    IF fin_private.customer_credit(e.party_id, 'EGP') < 0 THEN
      RAISE EXCEPTION 'خصم العميل على الحجز ده اترد له كفلوس قبل كده — راجع الحسابات قبل الإلغاء' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.wht_removed(side, reservation_id, entry, reason) VALUES ('customer', _reservation, to_jsonb(e), why);
    DELETE FROM public.cust_wht_entries WHERE id = e.id;
  END LOOP;

  -- supplier: a document may cover other bookings too (a period, a group transfer, or its unplaced tax spent later)
  FOR dd IN SELECT DISTINCT we.document_id, we.pair_document_id, we.party_id, we.currency
              FROM public.wht_entries we WHERE we.reservation_id = _reservation LOOP
    SELECT * INTO doc FROM public.fin_documents WHERE id = dd.document_id;
    CONTINUE WHEN doc.status <> 'posted';
    SELECT coalesce(sum(amount), 0) INTO v FROM public.fin_allocations
     WHERE document_id = dd.document_id AND reservation_id = _reservation AND status = 'active';
    sup_back := sup_back + v;
    SELECT coalesce(sum(amount), 0) INTO mine FROM public.wht_entries WHERE document_id = dd.document_id AND reservation_id = _reservation;
    new_amt := greatest(doc.amount - mine, 0);
    -- what the document pays on other bookings: bookings with their own entry first
    SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', k.reservation_id, 'amount', k.amount) ORDER BY k.has_entry DESC, k.reservation_id), '[]')
      INTO keep
      FROM (SELECT al.reservation_id, sum(al.amount) AS amount,
                   EXISTS (SELECT 1 FROM public.wht_entries w2 WHERE w2.document_id = dd.document_id AND w2.reservation_id = al.reservation_id) AS has_entry
              FROM public.fin_allocations al
             WHERE al.document_id = dd.document_id AND al.status = 'active' AND al.reservation_id <> _reservation
             GROUP BY al.reservation_id) k;
    -- undo the supplier payment first (money back into the internal account), then its 2210 pair
    PERFORM ops_private.wht_doc_undo(md5(dd.document_id::text || ':wht-undo')::uuid, dd.document_id, why);
    IF dd.pair_document_id IS NOT NULL THEN
      PERFORM ops_private.wht_doc_undo(md5(dd.pair_document_id::text || ':wht-undo')::uuid, dd.pair_document_id, why);
    END IF;
    lft := new_amt;
    IF new_amt > 0 THEN
      rkey := md5(dd.document_id::text || ':wht-rebook:' || _reservation::text)::uuid;
      nd := ops_private.wht_book(rkey, dd.party_id, dd.currency, new_amt, ops_private.hb_today(),
              'إعادة تسجيل الخصم بعد إلغاء حجز ' || coalesce(r.ref, '') || ' (كان على ' || doc.ref || ')');
      SELECT id INTO np FROM public.fin_documents WHERE idempotency_key = md5(rkey::text || ':wht-pair')::uuid;
      UPDATE public.wht_entries SET document_id = nd.id, pair_document_id = np
       WHERE document_id = dd.document_id AND reservation_id <> _reservation;
      UPDATE public.transfer_requests SET wht_document_id = nd.id WHERE wht_document_id = dd.document_id;
    END IF;
    PERFORM set_config('vx.sys_alloc', 'on', true);
    FOR o IN SELECT (j->>'reservation_id')::uuid AS reservation_id, (j->>'amount')::numeric AS amount FROM jsonb_array_elements(keep) j LOOP
      x := least(o.amount, lft);
      IF x > 0 THEN
        PERFORM fin_private.alloc(nd, o.reservation_id, x, 'خصم تحت حساب الضريبة');
        lft := lft - x;
      END IF;
      -- the cancelled booking's tax had been spent on this booking: it stops paying it, logged on it
      IF o.amount - x > 0 THEN
        released := released || jsonb_build_object('reservation_id', o.reservation_id, 'amount', o.amount - x, 'side', 'supplier');
        PERFORM ops_private.res_event(o.reservation_id, 'wht_payment_released', NULL, NULL, why,
          jsonb_build_object('amount', o.amount - x, 'cancelled', r.ref, 'side', 'supplier'));
      END IF;
    END LOOP;
  END LOOP;
  -- a notice of this booking is voided (other bookings on it are freed and can be issued again)
  FOR n IN SELECT DISTINCT notice_id FROM public.wht_entries WHERE reservation_id = _reservation AND notice_id IS NOT NULL LOOP
    UPDATE public.wht_entries SET notice_id = NULL WHERE notice_id = n;
    UPDATE public.wht_notices SET status = 'void', void_reason = why, voided_at = now(), voided_by = auth.uid()
     WHERE id = n AND status = 'final';
  END LOOP;
  UPDATE public.wht_notices SET status = 'void', void_reason = why, voided_at = now(), voided_by = auth.uid()
   WHERE reservation_id = _reservation AND status = 'final';
  FOR e IN SELECT * FROM public.wht_entries WHERE reservation_id = _reservation LOOP
    INSERT INTO public.wht_removed(side, reservation_id, entry, reason) VALUES ('supplier', _reservation, to_jsonb(e), why);
    DELETE FROM public.wht_entries WHERE id = e.id;
  END LOOP;
  -- already paid to the tax authority / used in a return (owner: should not happen before a booking is done): flagged
  FOR q IN SELECT DISTINCT extract(year FROM (w->'entry'->>'doc_date')::date)::int AS y, extract(quarter FROM (w->'entry'->>'doc_date')::date)::int AS qq
             FROM (SELECT to_jsonb(wr) AS w FROM public.wht_removed wr WHERE wr.reservation_id = _reservation AND wr.side = 'supplier'
                     AND wr.removed_at = now()) z LOOP
    IF (SELECT coalesce(sum(amount), 0) FROM public.wht_remittances WHERE year = q.y AND quarter = q.qq)
       > (SELECT coalesce(sum(amount), 0) FROM public.wht_entries WHERE extract(year FROM doc_date) = q.y AND extract(quarter FROM doc_date) = q.qq) THEN
      warn := warn || jsonb_build_object('kind', 'remitted', 'year', q.y, 'quarter', q.qq);
    END IF;
  END LOOP;
  IF ops_private.wht_receivable_left() < 0 THEN
    warn := warn || jsonb_build_object('kind', 'offset', 'left', ops_private.wht_receivable_left());
  END IF;
  -- the cancellation counts only the money really paid
  IF cust_back > 0 OR sup_back > 0 OR jsonb_array_length(released) > 0 OR jsonb_array_length(warn) > 0 THEN
    UPDATE public.cancellation_settlements SET paid = paid - cust_back, supplier_paid = supplier_paid - sup_back
     WHERE reservation_id = _reservation AND status = 'pending';
    PERFORM ops_private.res_event(_reservation, 'wht_removed', NULL, NULL, why,
      jsonb_build_object('customer', cust_back, 'supplier', sup_back, 'released', released, 'warnings', warn));
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'wht_cancel_booking', 'reservations', _reservation,
            jsonb_build_object('customer', cust_back, 'supplier', sup_back, 'released', released, 'warnings', warn));
  END IF;
  PERFORM set_config('vx.wht_undo', '', true);
  RETURN jsonb_build_object('customer', cust_back, 'supplier', sup_back, 'released', released, 'warnings', warn);
END $$;

CREATE OR REPLACE FUNCTION ops_private.wht_cancel_booking(_reservation uuid) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$ SELECT ops_private.wht_cancel_booking(_reservation, NULL) $$;

-- the booking's 3% back on its new price, same rate, after a partial cancellation
CREATE OR REPLACE FUNCTION ops_private.wht_rehold(_reservation uuid, _why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; s record; c record; gross numeric; tax numeric; d public.fin_documents; pair public.fin_documents;
        k uuid; room numeric; acc public.cash_accounts; st record; out jsonb := '[]';
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL OR r.status = 'cancelled' THEN RETURN out; END IF;
  -- supplier: one entry per supplier, at the rate it had
  FOR s IN SELECT DISTINCT ON ((wr.entry->>'party_id')) (wr.entry->>'party_id')::uuid AS party, (wr.entry->>'rate')::numeric AS rate,
                  (wr.entry->>'vat_inclusive')::boolean AS vat
             FROM public.wht_removed wr
            WHERE wr.reservation_id = _reservation AND wr.side = 'supplier' AND wr.removed_at = now() AND wr.reason = _why
            ORDER BY (wr.entry->>'party_id'), wr.removed_at LOOP
    gross := fin_private.sup_due(_reservation, s.party, 'EGP')
             - coalesce((SELECT sum(we.gross) FROM public.wht_entries we WHERE we.reservation_id = _reservation AND we.party_id = s.party), 0);
    CONTINUE WHEN coalesce(gross, 0) <= 0;
    tax := ops_private.wht_calc(gross, s.rate, s.vat);
    CONTINUE WHEN tax <= 0;
    k := md5(_reservation::text || ':' || s.party::text || ':' || now()::text || ':wht-rehold')::uuid;
    d := ops_private.wht_book(k, s.party, 'EGP', tax, ops_private.hb_today(),
           'حجز ' || r.ref || ' — ' || s.rate || '% من ' || gross || ' (بعد ' || _why || ')');
    room := fin_private.sup_due(_reservation, s.party, 'EGP') - fin_private.sup_paid(_reservation, s.party, 'EGP');
    PERFORM set_config('vx.sys_alloc', 'on', true);
    IF least(tax, greatest(room, 0)) > 0 THEN
      PERFORM fin_private.alloc(d, _reservation, least(tax, greatest(room, 0)), 'خصم تحت حساب الضريبة');
    END IF;
    INSERT INTO public.wht_entries(party_id, reservation_id, currency, gross, base, rate, vat_inclusive, amount, document_id,
                                   pair_document_id, source, doc_date, service_date, created_by)
    VALUES (s.party, _reservation, 'EGP', gross, ops_private.wht_base(gross, s.vat), s.rate, s.vat, tax, d.id,
            (SELECT id FROM public.fin_documents WHERE idempotency_key = md5(k::text || ':wht-pair')::uuid),
            'booking', d.doc_date, ops_private.wht_start(_reservation), auth.uid());
    out := out || jsonb_build_object('side', 'supplier', 'gross', gross, 'amount', tax);
  END LOOP;
  -- customer: the same, his receipt + our 1270 asset through the internal account
  FOR c IN SELECT (wr.entry->>'rate')::numeric AS rate, (wr.entry->>'vat_inclusive')::boolean AS vat,
                  coalesce((wr.entry->>'notice_received')::boolean, false) AS notice
             FROM public.wht_removed wr
            WHERE wr.reservation_id = _reservation AND wr.side = 'customer' AND wr.removed_at = now() AND wr.reason = _why
            ORDER BY wr.removed_at LIMIT 1 LOOP
    SELECT * INTO st FROM ops_private.cust_wht_state(_reservation);
    gross := st.due - st.withheld;
    CONTINUE WHEN coalesce(gross, 0) <= 0;
    tax := ops_private.wht_calc(gross, c.rate, c.vat);
    CONTINUE WHEN tax <= 0;
    k := md5(_reservation::text || ':' || now()::text || ':cwht-rehold')::uuid;
    acc := fin_private.lock_account((SELECT id FROM public.cash_accounts WHERE code = 'NET-WHT-EGP'));
    PERFORM set_config('vx.sys_alloc', 'on', true);
    d := fin_private.insert_doc(k, 'receipt', 'posted', r.customer_party_id, NULL, acc.id, NULL, fin_private.cust_wht_method(), 'EGP', tax,
                                ops_private.hb_today(), '', 'مصلحة الضرائب',
                                'حجز ' || r.ref || ' — العميل خصم ' || c.rate || '% من ' || gross || ' (بعد ' || _why || ')', '', '[]', NULL);
    PERFORM fin_private.move(d.id, acc, 1::smallint, tax, d.doc_date);
    INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                     notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
    VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, 'EGP', tax, d.doc_date, '', 'مصلحة الضرائب',
            'خصم تحت حساب الضريبة خصمه العميل لصالحنا (' || d.ref || ' — حجز ' || r.ref || ')',
            'ضريبة خصم لينا عند مصلحة الضرائب', '[]', md5(k::text || ':cwht-pair')::uuid, now(), auth.uid(),
            ops_private.ledger_key('wht_receivable'), '')
    RETURNING * INTO pair;
    PERFORM fin_private.move(pair.id, acc, (-1)::smallint, tax, pair.doc_date);
    -- what the booking still owes takes it; the rest is what he really paid above the new price (his balance)
    room := st.due - st.paid;
    IF least(tax, greatest(room, 0)) > 0 THEN
      PERFORM fin_private.alloc(d, _reservation, least(tax, greatest(room, 0)), 'العميل خصم تحت حساب الضريبة');
    END IF;
    INSERT INTO public.cust_wht_entries(idempotency_key, party_id, reservation_id, gross, base, rate, vat_inclusive, amount,
                                        document_id, pair_document_id, doc_date, notice_received)
    VALUES (k, r.customer_party_id, _reservation, gross, ops_private.wht_base(gross, c.vat), c.rate, c.vat, tax, d.id, pair.id, d.doc_date, c.notice);
    out := out || jsonb_build_object('side', 'customer', 'gross', gross, 'amount', tax);
  END LOOP;
  IF jsonb_array_length(out) > 0 THEN
    PERFORM ops_private.res_event(_reservation, 'wht_resized', NULL, NULL, _why, jsonb_build_object('items', out));
  END IF;
  RETURN out;
END $$;

-- 1. reversal by hand
CREATE OR REPLACE FUNCTION ops_private.wht_on_reverse() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE why text := 'الدفعة اتلغت — الخصم اتشال معاها'; q record; e record; n uuid;
BEGIN
  IF coalesce(current_setting('vx.wht_undo', true), '') = 'on' THEN RETURN NEW; END IF;
  IF NEW.kind <> 'supplier_payment' THEN RETURN NEW; END IF;
  IF NEW.payment_method_id IS DISTINCT FROM fin_private.wht_method() THEN
    -- the cash of a transfer request: its withholding document goes too (that reversal comes back here)
    FOR q IN SELECT wht_document_id FROM public.transfer_requests WHERE document_id = NEW.id AND wht_document_id IS NOT NULL LOOP
      PERFORM ops_private.wht_doc_undo(md5(q.wht_document_id::text || ':wht-undo')::uuid, q.wht_document_id, why);
    END LOOP;
    RETURN NEW;
  END IF;
  -- a withholding document: its 2210 pair, then its entries leave the reports
  FOR e IN SELECT DISTINCT pair_document_id FROM public.wht_entries WHERE document_id = NEW.id AND pair_document_id IS NOT NULL LOOP
    PERFORM set_config('vx.wht_undo', 'on', true);
    PERFORM ops_private.wht_doc_undo(md5(e.pair_document_id::text || ':wht-undo')::uuid, e.pair_document_id, why);
    PERFORM set_config('vx.wht_undo', '', true);
  END LOOP;
  FOR n IN SELECT DISTINCT notice_id FROM public.wht_entries WHERE document_id = NEW.id AND notice_id IS NOT NULL LOOP
    UPDATE public.wht_entries SET notice_id = NULL WHERE notice_id = n;
    UPDATE public.wht_notices SET status = 'void', void_reason = why, voided_at = now(), voided_by = auth.uid() WHERE id = n AND status = 'final';
  END LOOP;
  FOR e IN SELECT * FROM public.wht_entries WHERE document_id = NEW.id LOOP
    INSERT INTO public.wht_removed(side, reservation_id, entry, reason) VALUES ('supplier', e.reservation_id, to_jsonb(e), why);
    DELETE FROM public.wht_entries WHERE id = e.id;
    PERFORM ops_private.res_event(e.reservation_id, 'wht_removed', NULL, NULL, why, jsonb_build_object('document', NEW.ref, 'amount', e.amount));
  END LOOP;
  RETURN NEW;
END $$;
CREATE TRIGGER wht_on_reverse AFTER UPDATE OF status ON public.fin_documents
  FOR EACH ROW WHEN (OLD.status = 'posted' AND NEW.status = 'reversed')
  EXECUTE FUNCTION ops_private.wht_on_reverse();

-- 2. partial cancellations: take the 3% off after the locks, put it back on the new price before closing
DO $mig$
DECLARE f text; def text; lk text := 'PERFORM fin_private.lock_party(r.customer_party_id, NULL);'; cl text; w text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.hb_early_exit_decide', 'ops_private.hb_early_exit_decide_stay',
                           'ops_private.hb_room_noshow_decide', 'ops_private.hb_room_noshow_decide_stay'] LOOP
    def := pg_get_functiondef(f::regproc);
    cl := CASE WHEN f LIKE '%early_exit%' THEN 'UPDATE public.room_early_exit_requests SET status = ''approved'''
               ELSE 'UPDATE public.room_noshow_requests SET status = ''approved''' END;
    w := CASE WHEN f LIKE '%early_exit%' THEN '''خروج مبكر — الخصم اتعدّل على السعر الجديد'''
              ELSE '''غرف لم تسكن — الخصم اتعدّل على السعر الجديد''' END;
    IF (length(def) - length(replace(def, lk, ''))) / length(lk) <> 1
       OR (length(def) - length(replace(def, cl, ''))) / length(cl) <> 1 THEN
      RAISE EXCEPTION '% changed — check the withholding hooks by hand', f;
    END IF;
    def := replace(def, lk, lk || ' PERFORM ops_private.wht_cancel_booking(q.reservation_id, ' || w || ');');
    def := replace(def, cl, 'PERFORM ops_private.wht_rehold(q.reservation_id, ' || w || '); ' || cl);
    EXECUTE def;
  END LOOP;
END $mig$;

REVOKE ALL ON FUNCTION ops_private.wht_cancel_booking(uuid, text), ops_private.wht_cancel_booking(uuid), ops_private.wht_rehold(uuid, text),
  ops_private.wht_on_reverse() FROM PUBLIC, anon, authenticated;
