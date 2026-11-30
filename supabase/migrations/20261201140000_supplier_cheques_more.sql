-- «الشيكات» — what was still missing (owner 2026-11-30, «كله»): when OUR cheque to a supplier bounces, the general
-- manager decides (before: finance could only cancel it). The rest of that batch (supplier statement, cash forecast,
-- printing the leaf, the hand-over receipt, the Excel report, the suppliers' calendar / aging) is read-only and lives
-- in the app.
--
--   bounced  →  GM decides  ─┬─ represent  (own cheque only: the supplier deposits the same cheque again, maybe on a
--                            │              new date — it is «issued» again, within what we still owe)
--                            ├─ replace    (closed; finance writes a new cheque — goes to the GM like any cheque)
--                            ├─ transfer   (closed; finance pays it by a transfer request to the supplier)
--                            └─ close      (closed; nothing replaces it now — the debt to the supplier stays open)
--
-- Nothing here moves money: a bounced cheque never did. Closing it frees what it held for the supplier's dues.
-- No DROP, no DELETE.

ALTER TABLE public.supplier_cheques
  ADD COLUMN IF NOT EXISTS bounce_count integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bounced_on date,
  ADD COLUMN IF NOT EXISTS bounce_way text CHECK (bounce_way IN ('represent', 'replace', 'transfer', 'close')),
  ADD COLUMN IF NOT EXISTS bounce_note text;

-- ------------------------------------------------------------------ bounced: also keeps when and how many times
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_bounce(_id uuid, _reason text, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; c public.customer_cheques; dt date := coalesce(_date, ops_private.hb_today());
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'شيكات الموردين للحسابات' USING ERRCODE = '42501'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الارتداد' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id;
  IF s.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF s.kind = 'endorsed' THEN SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id; END IF;
  IF c.id IS NOT NULL AND c.party_id < s.party_id THEN
    PERFORM fin_private.lock_party(c.party_id, NULL); PERFORM fin_private.lock_party(s.party_id, NULL);
  ELSE
    PERFORM fin_private.lock_party(s.party_id, NULL);
    IF c.id IS NOT NULL THEN PERFORM fin_private.lock_party(c.party_id, NULL); END IF;
  END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id FOR UPDATE;
  IF s.status <> 'issued' THEN RAISE EXCEPTION 'الشيك لازم يكون اتسلّم للمورد' USING ERRCODE = '23514'; END IF;
  IF dt > ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الارتداد مش مظبوط' USING ERRCODE = '22023'; END IF;
  UPDATE public.supplier_cheques SET status = 'bounced', status_note = left(btrim(_reason), 500), bounced_on = dt,
         bounce_count = bounce_count + 1, bounce_way = NULL, bounce_note = NULL, updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.scq_event(_id, 'bounced', _reason, jsonb_build_object('date', dt));
  IF s.kind = 'endorsed' THEN
    SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id FOR UPDATE;
    IF c.status <> 'endorsed' OR c.endorsed_to IS DISTINCT FROM s.id THEN
      RAISE EXCEPTION 'شيك العميل مش مظهّر للمورد ده' USING ERRCODE = '23514';
    END IF;
    UPDATE public.customer_cheques SET status = 'bounced', bounce_count = bounce_count + 1, bounced_on = dt,
           bounce_reason = left('ارتد عند المورد: ' || btrim(_reason), 500), decision = NULL, decision_note = NULL,
           decided_by = NULL, decided_at = NULL, early_status = NULL, endorsed_to = NULL, status_note = NULL,
           updated_at = clock_timestamp()
     WHERE id = c.id;
    PERFORM ops_private.chq_event(c.id, 'bounced', 'ارتد عند المورد: ' || _reason, jsonb_build_object('date', dt, 'supplier_cheque', s.ref));
    IF c.reservation_id IS NOT NULL THEN
      PERFORM ops_private.res_event(c.reservation_id, 'cheque_bounced', NULL, NULL, btrim(_reason),
        jsonb_build_object('cheque', c.ref, 'amount', c.amount, 'currency', c.currency));
    END IF;
  END IF;
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update',
    CASE WHEN s.kind = 'endorsed' THEN 'شيك عميل مظهّر ارتد عند المورد — مستني قرارك' ELSE 'شيكنا لمورد ارتد من بنكنا — مستني قرارك' END,
    (SELECT name FROM public.parties WHERE id = s.party_id) || ' — ' || s.ref || ' — '
      || to_char(s.amount, 'FM999,999,990.00') || ' ' || s.currency || ' — ' || btrim(_reason), '/gm-desk', s.reservation_id);
END $function$;

-- ------------------------------------------------------------------ cancel: a bounced cheque is the GM's now
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_cancel(_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; c public.customer_cheques;
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'شيكات الموردين للحسابات' USING ERRCODE = '42501'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id;
  IF s.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF s.kind = 'endorsed' THEN SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id; END IF;
  IF c.id IS NOT NULL AND c.party_id < s.party_id THEN
    PERFORM fin_private.lock_party(c.party_id, NULL); PERFORM fin_private.lock_party(s.party_id, NULL);
  ELSE
    PERFORM fin_private.lock_party(s.party_id, NULL);
    IF c.id IS NOT NULL THEN PERFORM fin_private.lock_party(c.party_id, NULL); END IF;
  END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id FOR UPDATE;
  IF s.status = 'bounced' THEN RAISE EXCEPTION 'الشيك المرتد المدير العام بيقرر فيه' USING ERRCODE = '23514'; END IF;
  IF s.status NOT IN ('pending', 'issued') THEN RAISE EXCEPTION 'الشيك ده ما ينفعش يتلغي' USING ERRCODE = '23514'; END IF;
  UPDATE public.supplier_cheques SET status = 'cancelled', status_note = left(btrim(_reason), 500), updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.scq_event(_id, 'cancelled', _reason, '{}');
  IF s.kind = 'endorsed' THEN
    SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id FOR UPDATE;
    IF c.status = 'endorsed' AND c.endorsed_to = s.id THEN
      UPDATE public.customer_cheques SET status = 'in_hand', endorsed_to = NULL, status_note = NULL, updated_at = clock_timestamp()
       WHERE id = c.id;
      PERFORM ops_private.chq_event(c.id, 'endorse_cancelled', _reason, jsonb_build_object('supplier_cheque', s.ref));
    END IF;
  END IF;
END $function$;

-- ------------------------------------------------------------------ the GM's decision on a bounced cheque
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_bounce_decide(_id uuid, _way text, _due date, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; a public.cash_accounts; today date := ops_private.hb_today();
        way text := coalesce(_way, ''); due date; label text; room numeric;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RAISE EXCEPTION 'قرار الشيك المرتد للمدير العام' USING ERRCODE = '42501'; END IF;
  IF way NOT IN ('represent', 'replace', 'transfer', 'close') THEN RAISE EXCEPTION 'اختار القرار' USING ERRCODE = '22023'; END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id;
  IF s.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(s.party_id, NULL);
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id FOR UPDATE;
  IF s.status <> 'bounced' THEN RAISE EXCEPTION 'الشيك ده مش مرتد (أو اتقرر فيه)' USING ERRCODE = '23514'; END IF;
  label := CASE way WHEN 'represent' THEN 'يتقدّم تاني' WHEN 'replace' THEN 'هيتكتب شيك بديل'
                    WHEN 'transfer' THEN 'هيتدفع تحويل' ELSE 'اتقفل — الفلوس لسه علينا للمورد' END;
  IF way = 'represent' THEN
    IF s.kind <> 'own' THEN RAISE EXCEPTION 'شيك العميل المظهّر ما ينفعش يتقدّم تاني من هنا' USING ERRCODE = '23514'; END IF;
    SELECT * INTO a FROM public.cash_accounts WHERE id = s.account_id;
    IF a.id IS NULL OR NOT a.is_active THEN RAISE EXCEPTION 'حساب البنك بتاع الشيك موقوف' USING ERRCODE = '23514'; END IF;
    due := coalesce(_due, today);
    IF due < today OR due > today + 366 THEN RAISE EXCEPTION 'اكتب تاريخ التقديم الجديد صح' USING ERRCODE = '22023'; END IF;
    -- still within what we owe (the dues may have been paid another way since it bounced)
    room := ops_private.scq_room(s.party_id, s.reservation_id, s.currency, s.id);
    IF s.amount > room + 0.009 THEN
      RAISE EXCEPTION 'الشيك (% %) بقى أكتر من اللي لسه علينا للمورد (% %) — اختار قرار تاني', s.amount, s.currency, room, s.currency
        USING ERRCODE = '23514';
    END IF;
    UPDATE public.supplier_cheques SET status = 'issued', due_date = due, bounce_way = way,
           bounce_note = left(btrim(coalesce(_note, '')), 500),
           status_note = 'اتقدّم تاني بعد الارتداد' || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END,
           last_alert = NULL, updated_at = clock_timestamp()
     WHERE id = _id;
  ELSE
    UPDATE public.supplier_cheques SET status = 'cancelled', bounce_way = way, bounce_note = left(btrim(coalesce(_note, '')), 500),
           status_note = left('مرتد — ' || label || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, 500),
           updated_at = clock_timestamp()
     WHERE id = _id;
  END IF;
  PERFORM ops_private.scq_event(_id, 'bounce_decided', _note,
    jsonb_build_object('way', way, 'due', CASE WHEN way = 'represent' THEN due END));
  PERFORM ops_private.notify(ARRAY[s.created_by], auth.uid(), 'booking_update', 'قرار المدير في الشيك المرتد: ' || label,
    s.ref || ' — ' || (SELECT name FROM public.parties WHERE id = s.party_id) || ' — '
      || to_char(s.amount, 'FM999,999,990.00') || ' ' || s.currency
      || CASE WHEN way = 'represent' THEN ' — يتقدّم يوم ' || to_char(due, 'YYYY-MM-DD') ELSE '' END
      || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, '/cheques', s.reservation_id);
END $function$;

-- ------------------------------------------------------------------ reading: the new fields; the GM sees bounced ones
CREATE OR REPLACE FUNCTION ops_private.scq_json(s public.supplier_cheques) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'id', s.id, 'ref', s.ref, 'kind', s.kind, 'party_id', s.party_id, 'party', (SELECT name FROM public.parties WHERE id = s.party_id),
    'reservation_id', s.reservation_id, 'booking', (SELECT ref FROM public.reservations WHERE id = s.reservation_id),
    'currency', s.currency, 'amount', s.amount, 'account_id', s.account_id,
    'account', (SELECT name FROM public.cash_accounts WHERE id = s.account_id), 'book_id', s.book_id,
    'cheque_no', s.cheque_no, 'bank', s.bank_name, 'due_date', s.due_date, 'payee', s.payee,
    'customer_cheque_id', s.customer_cheque_id,
    'customer_cheque', (SELECT ref FROM public.customer_cheques x WHERE x.id = s.customer_cheque_id),
    'customer', (SELECT p.name FROM public.customer_cheques x JOIN public.parties p ON p.id = x.party_id WHERE x.id = s.customer_cheque_id),
    'note', s.note, 'status', s.status, 'status_note', s.status_note, 'decision_note', s.decision_note, 'decided_at', s.decided_at,
    'cleared_on', s.cleared_on, 'document', (SELECT ref FROM public.fin_documents WHERE id = s.document_id),
    'by', (SELECT full_name FROM public.profiles WHERE id = s.created_by), 'at', s.created_at,
    'bounce_count', s.bounce_count, 'bounced_on', s.bounced_on, 'bounce_way', s.bounce_way, 'bounce_note', s.bounce_note,
    'days', s.due_date - ops_private.hb_today(),
    'alert', CASE WHEN s.status = 'pending' THEN 'to_approve'
                  WHEN s.status = 'issued' AND s.kind = 'own' AND s.due_date <= ops_private.hb_today() + 3 THEN 'fund_it'
                  WHEN s.status = 'bounced' THEN 'bounced' ELSE NULL END)
$$;

CREATE OR REPLACE FUNCTION ops_private.supplier_cheques_gm_queue()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RETURN '[]'; END IF;
  RETURN coalesce((SELECT jsonb_agg(ops_private.scq_json(s) ORDER BY s.created_at)
                     FROM public.supplier_cheques s WHERE s.status IN ('pending', 'bounced')), '[]');
END $function$;

CREATE OR REPLACE FUNCTION public.supplier_cheque_bounce_decide(_id uuid, _way text, _due date DEFAULT NULL, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.supplier_cheque_bounce_decide(_id, _way, _due, _note) $$;

-- same as the other cheque functions: the public wrapper is an invoker, the definer checks the GM itself
REVOKE ALL ON FUNCTION ops_private.supplier_cheque_bounce_decide(uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_cheque_bounce_decide(uuid, text, date, text) TO authenticated;
REVOKE ALL ON FUNCTION public.supplier_cheque_bounce_decide(uuid, text, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_cheque_bounce_decide(uuid, text, date, text) TO authenticated;
