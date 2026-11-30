-- The 3% withholding, finished (owner 2026-11-30):
--   1. A cancelled booking loses its withholding completely, both sides — «كأن مفيش حاجة حصلت» (owner: the tax is
--      never paid before a booking is done). The documents are reversed (no balance, no «رصيدنا عنده»), the entries
--      leave the reports (kept in wht_removed), a notice of that booking is voided, and the cancellation is counted on
--      the money really paid. Withholding of OTHER bookings booked in the same document (a period / a group transfer)
--      is booked again for them unchanged. Runs from a trigger on hotel_bookings (stage → cancelled), so every cancel
--      path does it (owner: «تمام كده»).
--   2. The customer's notice: arrived or not (owner: «وصل ولا لأ بس»).
--   3. Using our balance with the tax authority (1270) in the company's return: Dr 2200 «ضرائب مستحقة» / Cr 1270, no
--      cash (owner: «تسوية من ضرائب مستحقة»).
--   4. Everywhere (owner: «موافق»): the withholding leaves the «المصروفات» and «إيرادات أخرى» lists (text-only filter),
--      the customer's withholding counts as a collection on the executive pages (not as cash), and strategy_tax()
--      feeds a «الضرائب» card there.

-- ── 1. cancellation ─────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.wht_removed (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  side text NOT NULL CHECK (side IN ('supplier', 'customer')),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  entry jsonb NOT NULL,
  reason text NOT NULL,
  removed_by uuid DEFAULT auth.uid(),
  removed_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wht_removed ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wht_removed FROM anon, authenticated;

-- fin_private.reverse without the approval limit (the system undoes its own tax document) and without the
-- credit checks (the tax document is reversed together with its allocation, so balances do not move)
CREATE OR REPLACE FUNCTION ops_private.wht_doc_undo(_key uuid, _doc uuid, _reason text) RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; rv public.fin_documents; al public.fin_allocations; m record; a public.cash_accounts;
        today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  rv := fin_private.existing(_key, 'reversal');
  IF rv.id IS NOT NULL THEN RETURN rv; END IF;
  SELECT * INTO d FROM public.fin_documents WHERE id = _doc FOR UPDATE;
  IF d.id IS NULL OR d.status <> 'posted' THEN RETURN NULL; END IF;
  FOR al IN SELECT * FROM public.fin_allocations WHERE document_id = d.id AND status = 'active' ORDER BY reservation_id FOR UPDATE LOOP
    UPDATE public.fin_allocations SET status = 'released', released_at = now(), released_by = auth.uid(),
      release_reason = 'عكس المستند ' || d.ref || ' — ' || _reason WHERE id = al.id;
  END LOOP;
  rv := fin_private.insert_doc_fx(_key, 'reversal', 'posted', d.party_id, d.supplier_party_id, d.cash_account_id, d.to_cash_account_id,
                               d.payment_method_id, d.currency, d.amount, today, d.transfer_ref, d.counterparty_name,
                               'عكس ' || d.ref, _reason, '[]', d.id, d.fx_rate);
  FOR m IN SELECT cash_account_id, direction, amount FROM public.fin_cash_movements WHERE document_id = d.id ORDER BY cash_account_id LOOP
    a := fin_private.lock_account(m.cash_account_id);
    PERFORM fin_private.move(rv.id, a, (-m.direction)::smallint, m.amount, today);
  END LOOP;
  UPDATE public.fin_documents SET status = 'reversed' WHERE id = d.id;
  RETURN rv;
END $$;

CREATE OR REPLACE FUNCTION ops_private.wht_cancel_booking(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE why text := 'الحجز اتلغى — الخصم اتشال'; e record; dd record; o record; n uuid; doc public.fin_documents;
        cust_back numeric := 0; sup_back numeric := 0; v numeric; mine numeric; new_amt numeric; lft numeric; x numeric;
        nd public.fin_documents; np uuid; rkey uuid; r public.reservations; keep jsonb; released jsonb := '[]';
        q record; warn jsonb := '[]';
BEGIN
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
  RETURN jsonb_build_object('customer', cust_back, 'supplier', sup_back, 'released', released, 'warnings', warn);
END $$;

-- no withholding is recorded on a cancelled booking (the cancel removed it; a later one would stay forever) — a
-- transfer after the cancel (the supplier's approved fee) may still carry its own
CREATE OR REPLACE FUNCTION ops_private.wht_entry_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NEW.source IN ('booking', 'period')
     AND EXISTS (SELECT 1 FROM public.reservations rr WHERE rr.id = NEW.reservation_id AND rr.status = 'cancelled') THEN
    RAISE EXCEPTION 'الحجز % ملغي — مينفعش يتسجل عليه خصم 3%%', (SELECT ref FROM public.reservations WHERE id = NEW.reservation_id)
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wht_entry_guard BEFORE INSERT ON public.wht_entries
  FOR EACH ROW EXECUTE FUNCTION ops_private.wht_entry_guard();
CREATE OR REPLACE FUNCTION ops_private.cust_wht_entry_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.reservations rr WHERE rr.id = NEW.reservation_id AND rr.status = 'cancelled') THEN
    RAISE EXCEPTION 'الحجز % ملغي — مينفعش يتسجل عليه خصم 3%%', (SELECT ref FROM public.reservations WHERE id = NEW.reservation_id)
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cust_wht_entry_guard BEFORE INSERT ON public.cust_wht_entries
  FOR EACH ROW EXECUTE FUNCTION ops_private.cust_wht_entry_guard();
-- a period leaves cancelled bookings out
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.wht_period_rows'::regproc);
        old text := 'WHERE x.due IS NOT NULL AND x.due > 0 AND r.status <> ''draft''';
        new text := 'WHERE x.due IS NOT NULL AND x.due > 0 AND r.status NOT IN (''draft'', ''cancelled'')';
BEGIN
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'wht_period_rows changed — check the cancelled filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
END $mig$;

CREATE OR REPLACE FUNCTION ops_private.wht_on_cancel() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.wht_entries WHERE reservation_id = NEW.reservation_id)
     OR EXISTS (SELECT 1 FROM public.cust_wht_entries WHERE reservation_id = NEW.reservation_id) THEN
    PERFORM ops_private.wht_cancel_booking(NEW.reservation_id);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER wht_on_cancel AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW WHEN (NEW.stage = 'cancelled' AND OLD.stage IS DISTINCT FROM 'cancelled')
  EXECUTE FUNCTION ops_private.wht_on_cancel();

-- ── 2. the customer's notice ────────────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.cust_wht_entries ADD COLUMN IF NOT EXISTS notice_received boolean NOT NULL DEFAULT false;
ALTER TABLE public.cust_wht_entries ADD COLUMN IF NOT EXISTS notice_marked_at timestamptz;
ALTER TABLE public.cust_wht_entries ADD COLUMN IF NOT EXISTS notice_marked_by uuid;

CREATE OR REPLACE FUNCTION ops_private.cust_wht_notice_set(_entry uuid, _received boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE e public.cust_wht_entries;
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('supplier_payments.create')) THEN
    RAISE EXCEPTION 'للحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  UPDATE public.cust_wht_entries SET notice_received = coalesce(_received, false), notice_marked_at = now(), notice_marked_by = auth.uid()
   WHERE id = _entry RETURNING * INTO e;
  IF e.id IS NULL THEN RAISE EXCEPTION 'الخصم غير موجود' USING ERRCODE = '23503'; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'cust_wht_notice', 'reservations', e.reservation_id, jsonb_build_object('entry', e.id, 'received', e.notice_received));
  RETURN jsonb_build_object('id', e.id, 'notice_received', e.notice_received);
END $$;

-- ── 3. using 1270 in the company's tax return ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.wht_offsets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  doc_date date NOT NULL,
  period text NOT NULL CHECK (length(btrim(period)) BETWEEN 1 AND 200),
  notes text NOT NULL DEFAULT '',
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  pair_document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  created_by uuid DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.wht_offsets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.wht_offsets FROM anon, authenticated;

-- what customers withheld for us and was not used yet in a return
CREATE OR REPLACE FUNCTION ops_private.wht_receivable_left() RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT sum(amount) FROM public.cust_wht_entries), 0) - coalesce((SELECT sum(amount) FROM public.wht_offsets), 0)
$$;

CREATE OR REPLACE FUNCTION ops_private.wht_offset_record(_key uuid, _amount numeric, _date date, _period text, _notes text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ex public.wht_offsets; amt numeric := round(coalesce(_amount, 0), 2); acc public.cash_accounts;
        pair public.fin_documents; d public.fin_documents; dt date := coalesce(_date, ops_private.hb_today());
        tax_acc uuid := (SELECT id FROM public.ledger_accounts WHERE code = '2200' AND NOT is_group LIMIT 1); lft numeric;
BEGIN
  IF NOT (public.access_can('supplier_payments.create') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.wht_offsets WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  IF tax_acc IS NULL THEN RAISE EXCEPTION 'حساب 2200 «ضرائب مستحقة» مش موجود' USING ERRCODE = '23503'; END IF;
  IF btrim(coalesce(_period, '')) = '' THEN RAISE EXCEPTION 'اكتب الإقرار (مثلًا إقرار 2026)' USING ERRCODE = '23514'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('wht_offsets'));
  SELECT * INTO ex FROM public.wht_offsets WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  lft := ops_private.wht_receivable_left();
  IF amt <= 0 OR amt > lft THEN
    RAISE EXCEPTION 'المبلغ لازم يكون أكبر من صفر ومش أكتر من رصيدنا عند الضرايب (% ج)', lft USING ERRCODE = '23514';
  END IF;
  SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-WHT-EGP';
  IF acc.id IS NULL THEN
    INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
    VALUES ('NET-WHT-EGP', 'خصم تحت حساب الضريبة (EGP) — حساب داخلي', 'bank', 'EGP', 'حساب داخلي للخصم تحت حساب الضريبة؛ رصيده صفر دائمًا')
    RETURNING * INTO acc;
  END IF;
  acc := fin_private.lock_account(acc.id);
  -- «in» from 1270 first, then «out» to 2200: the internal account never goes below 0
  pair := ops_private.other_income_insert(md5(_key::text || ':offset-in')::uuid, acc, ops_private.ledger_key('wht_receivable'), NULL, amt, dt,
            'مصلحة الضرائب', 'استخدام رصيد الخصم في ' || btrim(_period), '', 'تسوية خصم تحت حساب الضريبة');
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, 'EGP', amt, dt, '', 'مصلحة الضرائب',
          'رصيد الخصم اتخصم من ' || btrim(_period) || CASE WHEN btrim(coalesce(_notes, '')) <> '' THEN ' — ' || btrim(_notes) ELSE '' END,
          'تسوية ضرائب مستحقة', '[]', _key, now(), auth.uid(), tax_acc, '')
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, acc, (-1)::smallint, amt, dt);
  INSERT INTO public.wht_offsets(idempotency_key, amount, doc_date, period, notes, document_id, pair_document_id)
  VALUES (_key, amt, dt, btrim(_period), btrim(coalesce(_notes, '')), d.id, pair.id) RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'wht_offset_record', 'fin_documents', d.id, jsonb_build_object('amount', amt, 'period', btrim(_period)));
  RETURN to_jsonb(ex) || jsonb_build_object('duplicate', false, 'left', lft - amt);
END $$;

-- the customers' report: notices and the balance left
CREATE OR REPLACE FUNCTION ops_private.cust_wht_quarter(_year int, _q int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record;
BEGIN
  IF NOT (public.access_can('supplier_payments.create') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'تقرير الخصم للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _q NOT BETWEEN 1 AND 4 OR _year NOT BETWEEN 2000 AND 2100 THEN RAISE EXCEPTION 'اختر الربع' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM ops_private.wht_quarter_range(_year, _q);
  RETURN jsonb_build_object(
    'year', _year, 'quarter', _q, 'from', r.d_from, 'to', r.d_to,
    'rows', coalesce((
      SELECT jsonb_agg(x ORDER BY x->>'name') FROM (
        SELECT jsonb_build_object(
          'party_id', p.id, 'code', p.code, 'name', coalesce(nullif(btrim(p.legal_name), ''), p.name),
          'tax_id', coalesce(p.tax_id, ''), 'address', coalesce(p.address, ''),
          'rate', CASE WHEN count(DISTINCT e.rate) = 1 THEN min(e.rate) END,
          'count', count(*), 'gross', sum(e.gross), 'base', sum(e.base), 'amount', sum(e.amount),
          'received', count(*) FILTER (WHERE e.notice_received),
          'amount_received', coalesce(sum(e.amount) FILTER (WHERE e.notice_received), 0),
          'first', min(e.doc_date), 'last', max(e.doc_date),
          'bookings', string_agg(DISTINCT rv.ref, '، ')
        ) AS x
        FROM public.cust_wht_entries e JOIN public.parties p ON p.id = e.party_id
        JOIN public.reservations rv ON rv.id = e.reservation_id
        WHERE e.doc_date BETWEEN r.d_from AND r.d_to
        GROUP BY p.id
      ) s), '[]'),
    'total', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries WHERE doc_date BETWEEN r.d_from AND r.d_to),
    'received', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries WHERE doc_date BETWEEN r.d_from AND r.d_to AND notice_received),
    'ledger_balance', ops_private.wht_receivable_left(),
    'withheld_all', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries),
    'offsets', coalesce((SELECT jsonb_agg(jsonb_build_object('id', o.id, 'date', o.doc_date, 'amount', o.amount, 'period', o.period,
                 'notes', o.notes, 'ref', d.ref, 'by', (SELECT full_name FROM public.profiles WHERE id = o.created_by)) ORDER BY o.doc_date DESC)
               FROM public.wht_offsets o JOIN public.fin_documents d ON d.id = o.document_id), '[]'));
END $$;

-- booking and customer reads carry the notice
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
  RETURN jsonb_build_object('customer_id', r.customer_party_id, 'ref', r.ref, 'can_apply', ops_private.cust_wht_can() AND r.status <> 'cancelled',
    'can_notice', ops_private.cust_wht_can() OR public.access_can('supplier_payments.create'),
    'due', st.due, 'paid', st.paid, 'withheld_gross', st.withheld,
    'gross', greatest(g, 0),
    'quote', jsonb_build_object('1', ops_private.wht_calc(greatest(g, 0), 1, true), '3', ops_private.wht_calc(greatest(g, 0), 3, true),
                                '5', ops_private.wht_calc(greatest(g, 0), 5, true)),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'date', e.doc_date, 'gross', e.gross, 'amount', e.amount, 'rate', e.rate,
                 'document', d.ref, 'notice_received', e.notice_received) ORDER BY e.created_at)
               FROM public.cust_wht_entries e JOIN public.fin_documents d ON d.id = e.document_id
               WHERE e.reservation_id = r.id), '[]'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.customer_wht(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('finance.view') OR public.access_can('statements.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT jsonb_build_object('total', coalesce(sum(e.amount), 0), 'gross', coalesce(sum(e.gross), 0), 'count', count(*),
                                    'bookings', count(DISTINCT e.reservation_id),
                                    'received', coalesce(sum(e.amount) FILTER (WHERE e.notice_received), 0),
                                    'pending', coalesce(sum(e.amount) FILTER (WHERE NOT e.notice_received), 0))
          FROM public.cust_wht_entries e WHERE e.party_id = _party);
END $$;

-- ── 4. everywhere ───────────────────────────────────────────────────────────────────────────────────────────────
-- the tax documents leave the «المصروفات» / «إيرادات أخرى» lists (they are not expenses or income)
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.expenses_overview'::regproc);
        old text := 'WHERE d.kind = ''expense'' AND d.status IN (''posted'', ''reversed'')';
        new text := 'WHERE d.kind = ''expense'' AND d.status IN (''posted'', ''reversed'') AND ca.code NOT LIKE ''NET-WHT-%'''
                 || ' AND d.expense_account_id IS DISTINCT FROM ops_private.ledger_key(''wht_payable'')'
                 || ' AND d.expense_account_id IS DISTINCT FROM ops_private.ledger_key(''wht_receivable'')';
BEGIN
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'expenses_overview changed — check the withholding filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
  def := pg_get_functiondef('ops_private.other_income_list'::regproc);
  old := 'WHERE d.kind = ''other_income'' AND d.doc_date BETWEEN';
  new := 'WHERE d.kind = ''other_income'' AND c.code NOT LIKE ''NET-WHT-%'' AND d.doc_date BETWEEN';
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'other_income_list changed — check the withholding filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
  -- the customer's withholding is a collection (it settles his bookings), though not cash
  def := pg_get_functiondef('strat_private.collection_facts'::regproc);
  old := 'AND coalesce(ca.code, '''') NOT LIKE ''NET-%''';
  new := 'AND (coalesce(ca.code, '''') NOT LIKE ''NET-%'' OR coalesce(pm.code, '''') = ''cust_wht'')';
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'collection_facts changed — check the withholding filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
  -- «كأن مفيش حاجة حصلت»: a withholding undone on cancel leaves the statements, the document and its reversal both
  def := pg_get_functiondef('ops_private.party_statement_detail_base'::regproc);
  old := 'AND (_side <> ''customer'' OR fin_private.transfer_state(coalesce(o.id, d.id)) IS DISTINCT FROM ''rejected'')';
  new := old || ' AND NOT (coalesce(o.payment_method_id, d.payment_method_id) IN (fin_private.wht_method(), fin_private.cust_wht_method())'
             || ' AND coalesce(o.status, d.status) = ''reversed'')';
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'party_statement_detail_base changed — check the withholding filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
  def := pg_get_functiondef('fin_private.statement_entries_base'::regproc);
  old := 'AND fin_private.transfer_state(coalesce(o.id, d.id)) IS DISTINCT FROM ''rejected''';
  new := old || ' AND NOT (coalesce(o.payment_method_id, d.payment_method_id) IN (fin_private.wht_method(), fin_private.cust_wht_method())'
             || ' AND coalesce(o.status, d.status) = ''reversed'')';
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'statement_entries_base (customer) changed — check the withholding filter by hand';
  END IF;
  def := replace(def, old, new);
  old := 'WHERE _side = ''supplier'' AND d.currency = _currency AND d.status IN (''posted'',''reversed'')';
  new := old || ' AND NOT (coalesce(o.payment_method_id, d.payment_method_id) IN (fin_private.wht_method(), fin_private.cust_wht_method())'
             || ' AND coalesce(o.status, d.status) = ''reversed'')';
  IF (length(def) - length(replace(def, old, ''))) / length(old) <> 1 THEN
    RAISE EXCEPTION 'statement_entries_base (supplier) changed — check the withholding filter by hand';
  END IF;
  EXECUTE replace(def, old, new);
END $mig$;

-- the executive «الضرائب» card
CREATE OR REPLACE FUNCTION ops_private.strategy_tax(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('strategy.view') THEN RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    -- what we withheld from suppliers: held for them until paid to the tax authority (2210)
    'supplier_withheld', (SELECT coalesce(sum(amount), 0) FROM public.wht_entries WHERE doc_date BETWEEN _from AND _to),
    'supplier_held', (SELECT coalesce(sum(amount), 0) FROM public.wht_entries) - (SELECT coalesce(sum(amount), 0) FROM public.wht_remittances),
    'remitted', (SELECT coalesce(sum(amount), 0) FROM public.wht_remittances WHERE doc_date BETWEEN _from AND _to),
    -- what customers withheld from us: our balance with the tax authority (1270)
    'customer_withheld', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries WHERE doc_date BETWEEN _from AND _to),
    'customer_balance', ops_private.wht_receivable_left(),
    'notices_missing', (SELECT coalesce(sum(amount), 0) FROM public.cust_wht_entries WHERE NOT notice_received),
    'offset', (SELECT coalesce(sum(amount), 0) FROM public.wht_offsets WHERE doc_date BETWEEN _from AND _to));
END $$;

-- ── wrappers / grants ───────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cust_wht_notice_set(_entry uuid, _received boolean) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.cust_wht_notice_set(_entry, _received) $$;
CREATE OR REPLACE FUNCTION public.wht_offset_record(_key uuid, _amount numeric, _date date, _period text, _notes text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.wht_offset_record(_key, _amount, _date, _period, _notes) $$;
CREATE OR REPLACE FUNCTION public.strategy_tax(_from date, _to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.strategy_tax(_from, _to) $$;

REVOKE ALL ON FUNCTION ops_private.wht_doc_undo(uuid, uuid, text), ops_private.wht_cancel_booking(uuid), ops_private.wht_on_cancel(),
  ops_private.wht_receivable_left(), ops_private.cust_wht_notice_set(uuid, boolean),
  ops_private.wht_offset_record(uuid, numeric, date, text, text), ops_private.strategy_tax(date, date),
  public.cust_wht_notice_set(uuid, boolean), public.wht_offset_record(uuid, numeric, date, text, text), public.strategy_tax(date, date)
  FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.wht_doc_undo(uuid, uuid, text), ops_private.wht_cancel_booking(uuid), ops_private.wht_on_cancel(),
  ops_private.wht_receivable_left(), ops_private.wht_entry_guard(), ops_private.cust_wht_entry_guard() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.cust_wht_notice_set(uuid, boolean), ops_private.wht_offset_record(uuid, numeric, date, text, text),
  ops_private.strategy_tax(date, date), public.cust_wht_notice_set(uuid, boolean),
  public.wht_offset_record(uuid, numeric, date, text, text), public.strategy_tax(date, date) TO authenticated;
