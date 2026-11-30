-- «الشيكات» — completing phase 1 (owner 2026-11-30, «تكملة المرحلة 1»):
--  • the instalments follow the cheques: when the GM decides on a bounced cheque, or finance gives a cheque back, the
--    plan the cheques made is rebuilt from the cheques still alive, and what they no longer cover is due today;
--  • bounce charges: the GM may put the bank's bounce charges on the customer (an ordinary «إضافة على حساب العميل»).
-- Nothing posted by the existing financial functions changes; only the cheques' own functions (2026-11-30) are replaced.

ALTER TABLE public.customer_cheques
  ADD COLUMN IF NOT EXISTS bounce_fee numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS bounce_fee_count int NOT NULL DEFAULT 0;

-- = ops_private.customer_debt_plan_set without its caller check: the GM (who may not hold finance.view /
-- receipts.create) rebuilds a plan the cheques made; the cheques' functions check their callers themselves
CREATE OR REPLACE FUNCTION ops_private.chq_debt_plan_write(_party uuid, _currency text, _items jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cur text := upper(btrim(coalesce(_currency, ''))); owed numeric; tot numeric := 0; it jsonb; n int := 0;
        pid uuid; dd date; amt numeric; prev date;
BEGIN
  PERFORM fin_private.lock_party(_party, NULL);
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) < 1 THEN
    RAISE EXCEPTION 'اكتب الأقساط' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_items) > 36 THEN RAISE EXCEPTION 'أقصى حاجة 36 قسط' USING ERRCODE = '22023'; END IF;
  owed := ops_private.customer_owed_now(_party, cur);
  IF owed <= 0 THEN RAISE EXCEPTION 'العميل مش عليه فلوس بالعملة دي' USING ERRCODE = '23514'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    dd := (it->>'date')::date; amt := round((it->>'amount')::numeric, 2);
    IF dd IS NULL OR amt IS NULL OR amt <= 0 THEN RAISE EXCEPTION 'اكتب تاريخ ومبلغ القسط %', n USING ERRCODE = '22023'; END IF;
    IF dd < ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ القسط % فات', n USING ERRCODE = '22023'; END IF;
    IF prev IS NOT NULL AND dd < prev THEN RAISE EXCEPTION 'الأقساط لازم تكون بالترتيب (القسط %)', n USING ERRCODE = '22023'; END IF;
    prev := dd; tot := tot + amt;
  END LOOP;
  IF abs(tot - owed) > 0.009 THEN
    RAISE EXCEPTION 'مجموع الأقساط (%) لازم يساوي اللي عليه (% %)', tot, owed, cur USING ERRCODE = '23514';
  END IF;
  UPDATE public.customer_debt_plans SET replaced_at = now(), replaced_by = auth.uid()
   WHERE party_id = _party AND currency = cur AND replaced_at IS NULL;
  INSERT INTO public.customer_debt_plans(party_id, currency, total, note)
  VALUES (_party, cur, owed, left(btrim(coalesce(_note, '')), 500)) RETURNING id INTO pid;
  n := 0;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    INSERT INTO public.customer_debt_plan_items(plan_id, seq, due_date, amount)
    VALUES (pid, n, (it->>'date')::date, round((it->>'amount')::numeric, 2));
  END LOOP;
  INSERT INTO public.collection_notes(party_id, kind, note, amount, currency, created_by)
  VALUES (_party, 'note', 'اتقسّطت المديونية على ' || n || ' قسط' || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END,
          owed, cur, auth.uid());
  RETURN jsonb_build_object('id', pid, 'total', owed, 'count', n);
END $function$;

-- The plan of one target (a booking's group, or the whole debt) from its live cheques. What they don't cover: up to
-- `_now` is due TODAY (a cheque that stopped covering, a bounce charge), the rest stays on `_rest_date` after the last
-- cheque (the date agreed with the batch). Returns {status: made | skipped, note}. Never raises.
CREATE OR REPLACE FUNCTION ops_private.chq_replan(_party uuid, _reservation uuid, _currency text, _rest_date date,
                                                 _rest_way text, _now numeric, _now_way text, _now_note text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE items jsonb := '[]'; tot numeric := 0; owed numeric; rest numeric; today date := ops_private.hb_today();
        last_d date; c record; msg text; st jsonb; rids uuid[]; now_amt numeric;
BEGIN
  FOR c IN SELECT * FROM public.customer_cheques
            WHERE party_id = _party AND currency = _currency
              AND reservation_id IS NOT DISTINCT FROM _reservation AND status IN ('in_hand', 'deposited')
            ORDER BY due_date, ref LOOP
    items := items || jsonb_build_object('date', greatest(c.due_date, today), 'amount', c.amount, 'way', 'transfer',
                                         'note', left('شيك ' || c.cheque_no || ' — ' || c.bank_name, 200));
    tot := tot + c.amount; last_d := greatest(c.due_date, today);
  END LOOP;
  IF _reservation IS NULL THEN
    owed := ops_private.chq_owed(_party, NULL, _currency);
  ELSE
    -- a booking's instalments cover its whole group (the services booked together), like «جدول الدفعات»
    st := ops_private.inst_state(ops_private.inst_anchor(_reservation));
    IF st IS NOT NULL THEN
      SELECT array_agg((x #>> '{}')::uuid) INTO rids FROM jsonb_array_elements(st->'reservations') x;
    ELSE
      SELECT array_agg(r.id) INTO rids FROM public.reservations r
        LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
       WHERE coalesce(r.group_id, r.id) = ops_private.inst_anchor(_reservation)
         AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
         AND (SELECT greatest(0, m.due - m.paid) FROM ops_private.hb_money(r.id) m) > 0;
    END IF;
    owed := coalesce(ops_private.inst_outstanding(rids), 0);
  END IF;
  IF owed <= 0.009 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'مفيش فلوس باقية — الأقساط ما اتغيرتش');
  END IF;
  rest := round(owed - tot, 2);
  IF rest > 0.009 THEN
    now_amt := least(rest, greatest(round(coalesce(_now, 0), 2), 0));
    -- nothing agreed for the rest: all of it is due now (only after a cheque stopped covering)
    IF _rest_date IS NULL AND now_amt > 0 THEN now_amt := rest; END IF;
    IF now_amt < rest - 0.009 THEN
      IF _rest_date IS NULL THEN
        RETURN jsonb_build_object('status', 'skipped',
          'note', 'الشيكات أقل من اللي عليه بـ ' || rest || ' ' || _currency || ' ومفيش ميعاد للباقي — الأقساط ما اتعملتش');
      END IF;
      items := items || jsonb_build_object('date', greatest(_rest_date, coalesce(last_d, today)), 'amount', rest - now_amt,
                                           'way', coalesce(_rest_way, 'transfer'), 'note', 'الباقي بعد الشيكات');
    END IF;
    IF now_amt > 0.009 THEN
      items := jsonb_build_array(jsonb_build_object('date', today, 'amount', now_amt, 'way', coalesce(_now_way, 'transfer'),
                                                    'note', left(coalesce(_now_note, ''), 200))) || items;
    END IF;
  ELSIF rest < -0.009 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'الشيكات بقت أكتر من اللي عليه دلوقتي — الأقساط ما اتعملتش');
  END IF;
  IF jsonb_array_length(items) = 0 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'مفيش شيكات');
  END IF;
  BEGIN
    IF _reservation IS NOT NULL THEN
      IF jsonb_array_length(items) < 2 THEN
        RETURN jsonb_build_object('status', 'skipped', 'note', 'دفعة واحدة بكل الباقي — مفيش تقسيط');
      END IF;
      PERFORM ops_private.chq_booking_installments(_reservation, items, _note);
    ELSE
      PERFORM ops_private.chq_debt_plan_write(_party, _currency, items, _note);
    END IF;
    RETURN jsonb_build_object('status', 'made', 'note', jsonb_array_length(items) || ' قسط');
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    RETURN jsonb_build_object('status', 'skipped', 'note', left('الأقساط ما اتعملتش: ' || msg, 300));
  END;
END $function$;

-- (same as 2026-11-30, through chq_replan)
CREATE OR REPLACE FUNCTION ops_private.chq_make_plan(_batch uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE bt public.customer_cheque_batches; res jsonb;
BEGIN
  SELECT * INTO bt FROM public.customer_cheque_batches WHERE id = _batch FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.customer_cheques
                  WHERE party_id = bt.party_id AND currency = bt.currency
                    AND reservation_id IS NOT DISTINCT FROM bt.reservation_id AND status IN ('in_hand', 'deposited')) THEN
    RETURN;
  END IF;
  res := ops_private.chq_replan(bt.party_id, bt.reservation_id, bt.currency, bt.rest_date, bt.rest_way, 0, NULL, NULL,
                                'أقساط من الشيكات');
  UPDATE public.customer_cheque_batches SET plan_status = res->>'status', plan_note = res->>'note' WHERE id = _batch;
END $function$;

-- after a cheque stops covering (GM decision / given back / a bounce charge): rebuild the plan only if the cheques made
-- it. Due TODAY = every cheque of the target that stopped covering and wasn't replaced (bounced, legal, given back) and,
-- on the whole debt, the bounce charges — at most what is still owed; the batch's rest keeps its agreed date.
CREATE OR REPLACE FUNCTION ops_private.chq_follow(_cheque uuid, _way text, _why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; bt public.customer_cheque_batches; res jsonb; due_now numeric;
BEGIN
  SELECT * INTO c FROM public.customer_cheques WHERE id = _cheque;
  SELECT * INTO bt FROM public.customer_cheque_batches b
   WHERE b.party_id = c.party_id AND b.currency = c.currency
     AND b.reservation_id IS NOT DISTINCT FROM c.reservation_id AND b.plan_status = 'made'
   ORDER BY b.confirmed_at DESC NULLS LAST LIMIT 1;
  IF bt.id IS NULL THEN RETURN NULL; END IF;
  SELECT coalesce(sum(x.amount) FILTER (WHERE x.status IN ('bounced', 'legal', 'returned') AND x.replaced_by IS NULL), 0)
         + CASE WHEN c.reservation_id IS NULL THEN coalesce(sum(x.bounce_fee), 0) ELSE 0 END
    INTO due_now
    FROM public.customer_cheques x
   WHERE x.party_id = c.party_id AND x.currency = c.currency AND x.reservation_id IS NOT DISTINCT FROM c.reservation_id;
  res := ops_private.chq_replan(c.party_id, c.reservation_id, c.currency, bt.rest_date, bt.rest_way, due_now, _way, _why,
                                'الأقساط اتظبطت بعد ' || _why);
  PERFORM ops_private.chq_event(_cheque, 'replanned', res->>'note', res);
  RETURN res;
END $function$;

-- ------------------------------------------------------------------ the GM's decision (+ the instalments follow)
CREATE OR REPLACE FUNCTION ops_private.cheque_decide_bounce(_id uuid, _decision text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RAISE EXCEPTION 'قرار الشيك المرتد للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  -- lock order: party → cheque (the plan below locks the party too)
  PERFORM fin_private.lock_party(c.party_id, NULL);
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.status NOT IN ('bounced', 'legal') THEN RAISE EXCEPTION 'الشيك ده مش مرتد' USING ERRCODE = '23514'; END IF;
  IF _decision NOT IN ('redeposit', 'replace', 'cash', 'legal') THEN RAISE EXCEPTION 'اختار القرار' USING ERRCODE = '22023'; END IF;
  IF c.status = 'legal' AND _decision = 'legal' THEN RAISE EXCEPTION 'الشيك في الإجراء القانوني خلاص' USING ERRCODE = '23514'; END IF;
  IF _decision = 'redeposit' AND ops_private.hb_today() > c.due_date + 180 THEN
    RAISE EXCEPTION 'عدّى على تاريخ الشيك أكتر من 6 شهور — البنك مش هيصرفه' USING ERRCODE = '23514';
  END IF;
  UPDATE public.customer_cheques
     SET status = CASE _decision WHEN 'redeposit' THEN 'in_hand' WHEN 'legal' THEN 'legal' ELSE 'returned' END,
         decision = _decision, decision_note = left(btrim(coalesce(_note, '')), 500), decided_by = auth.uid(),
         decided_at = now(), deposit_account_id = CASE WHEN _decision = 'redeposit' THEN NULL ELSE deposit_account_id END,
         deposited_on = CASE WHEN _decision = 'redeposit' THEN NULL ELSE deposited_on END,
         status_note = CASE _decision WHEN 'replace' THEN 'مستني شيك بديل' WHEN 'cash' THEN 'العميل يدفع كاش / تحويل'
                                      ELSE NULL END,
         updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'decided_' || _decision, _note, '{}');
  PERFORM ops_private.chq_follow(_id,
    CASE WHEN _decision = 'cash' THEN 'cash' ELSE 'transfer' END,
    CASE _decision WHEN 'redeposit' THEN 'ارتداد الشيك ' || c.cheque_no || ' (هيتودع تاني)'
                   WHEN 'replace' THEN 'ارتداد الشيك ' || c.cheque_no || ' — مستني شيك بديل'
                   WHEN 'cash' THEN 'ارتداد الشيك ' || c.cheque_no || ' — كاش / تحويل'
                   ELSE 'ارتداد الشيك ' || c.cheque_no || ' — إجراء قانوني' END);
  PERFORM ops_private.notify(ops_private.perm_users('transfers.verify') || ARRAY[c.created_by], auth.uid(), 'booking_update',
    'قرار المدير في الشيك المرتد',
    c.ref || ' — ' || CASE _decision WHEN 'redeposit' THEN 'يتودع تاني' WHEN 'replace' THEN 'شيك بديل من العميل'
                                     WHEN 'cash' THEN 'العميل يدفع كاش / تحويل' ELSE 'إجراء قانوني' END
      || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, '/cheques', c.reservation_id);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_return(_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_can_manage() THEN RAISE EXCEPTION 'رجوع الشيك للعميل من الحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(c.party_id, NULL);
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.status <> 'in_hand' THEN RAISE EXCEPTION 'الشيك لازم يكون في الحافظة' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  UPDATE public.customer_cheques SET status = 'returned', status_note = left(btrim(_note), 500),
         updated_at = clock_timestamp() WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'returned', _note, '{}');
  PERFORM ops_private.chq_follow(_id, 'transfer', 'رجوع الشيك ' || c.cheque_no || ' للعميل');
END $function$;

-- ------------------------------------------------------------------ bounce charges on the customer (GM)
-- one charge per bounce (the key is the cheque + its bounce count): a retry never charges twice
CREATE OR REPLACE FUNCTION ops_private.cheque_bounce_fee(_id uuid, _amount numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; amt numeric := round(coalesce(_amount, 0), 2); r jsonb; why text;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN
    RAISE EXCEPTION 'تحميل مصاريف الارتداد على العميل للمدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(c.party_id, NULL);
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.bounce_count < 1 THEN RAISE EXCEPTION 'الشيك ده ما ارتدش' USING ERRCODE = '23514'; END IF;
  IF c.bounce_fee_count >= c.bounce_count THEN
    RETURN jsonb_build_object('fee', c.bounce_fee, 'again', true);
  END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب مبلغ المصاريف' USING ERRCODE = '22023'; END IF;
  IF amt > c.amount THEN RAISE EXCEPTION 'المصاريف أكبر من مبلغ الشيك' USING ERRCODE = '23514'; END IF;
  why := 'مصاريف ارتداد شيك ' || c.cheque_no || ' — ' || c.bank_name || ' (' || c.ref || ')'
         || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || left(btrim(_note), 200) ELSE '' END;
  r := ops_private.party_addition_add(md5('vx-chq-fee:' || c.id || ':' || c.bounce_count)::uuid, c.party_id, 'customer',
                                      c.currency, amt, why);
  UPDATE public.customer_cheques SET bounce_fee = bounce_fee + amt, bounce_fee_count = c.bounce_count,
         updated_at = clock_timestamp() WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'fee_charged', _note, jsonb_build_object('amount', amt, 'currency', c.currency));
  -- a plan of the whole debt the cheques made now owes the charge too
  IF c.reservation_id IS NULL THEN PERFORM ops_private.chq_follow(_id, 'transfer', 'مصاريف ارتداد الشيك ' || c.cheque_no); END IF;
  RETURN jsonb_build_object('fee', amt, 'again', false);
END $function$;

-- ------------------------------------------------------------------ reading: + the charges
CREATE OR REPLACE FUNCTION ops_private.chq_json(c public.customer_cheques) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object(
    'id', c.id, 'ref', c.ref, 'batch_id', c.batch_id, 'party_id', c.party_id,
    'party', (SELECT name FROM public.parties WHERE id = c.party_id),
    'reservation_id', c.reservation_id, 'booking', (SELECT ref FROM public.reservations WHERE id = c.reservation_id),
    'currency', c.currency, 'amount', c.amount, 'cheque_no', c.cheque_no, 'bank', c.bank_name, 'drawer', c.drawer_name,
    'due_date', c.due_date, 'crossed', c.crossed, 'image', c.image_path, 'status', c.status, 'status_note', c.status_note,
    'account_id', c.deposit_account_id, 'account', (SELECT name FROM public.cash_accounts WHERE id = c.deposit_account_id),
    'deposited_on', c.deposited_on, 'cleared_on', c.cleared_on,
    'receipt', (SELECT ref FROM public.fin_documents WHERE id = c.receipt_document_id),
    'early_status', c.early_status, 'early_reason', c.early_reason, 'early_note', c.early_note,
    'early_by', (SELECT full_name FROM public.profiles WHERE id = c.early_by), 'early_at', c.early_at,
    'bounce_count', c.bounce_count, 'bounced_on', c.bounced_on, 'bounce_reason', c.bounce_reason,
    'bounce_fee', c.bounce_fee, 'fee_due', c.bounce_count > c.bounce_fee_count,
    'decision', c.decision, 'decision_note', c.decision_note, 'decided_at', c.decided_at,
    'replaces', (SELECT ref FROM public.customer_cheques x WHERE x.id = c.replaces),
    'replaced_by', (SELECT ref FROM public.customer_cheques x WHERE x.id = c.replaced_by),
    'by', (SELECT full_name FROM public.profiles WHERE id = c.created_by), 'at', c.created_at,
    'mine', c.created_by = auth.uid(),
    'plan_status', (SELECT plan_status FROM public.customer_cheque_batches WHERE id = c.batch_id),
    'plan_note', (SELECT plan_note FROM public.customer_cheque_batches WHERE id = c.batch_id),
    'batch_at', (SELECT confirmed_at FROM public.customer_cheque_batches WHERE id = c.batch_id),
    'days', c.due_date - ops_private.hb_today(),
    'alert', CASE
      WHEN c.status = 'registered' THEN 'to_confirm'
      WHEN c.status = 'bounced' AND c.decision IS NULL THEN 'bounced'
      WHEN c.status = 'in_hand' AND c.early_status = 'pending' THEN 'early_pending'
      WHEN c.status = 'in_hand' AND ops_private.hb_today() > c.due_date + 165 THEN 'expiring'
      WHEN c.status = 'in_hand' AND c.due_date <= ops_private.hb_today() THEN 'deposit_now'
      WHEN c.status = 'in_hand' AND c.due_date <= ops_private.hb_today() + 3 THEN 'deposit_soon'
      WHEN c.status = 'deposited' AND ops_private.chq_workdays(c.deposited_on, ops_private.hb_today()) >= 2 THEN 'not_cleared'
      ELSE NULL END)
$$;

-- ------------------------------------------------------------------ grants + wrapper
REVOKE ALL ON FUNCTION ops_private.chq_debt_plan_write(uuid, text, jsonb, text),
  ops_private.chq_replan(uuid, uuid, text, date, text, numeric, text, text, text), ops_private.chq_follow(uuid, text, text),
  ops_private.chq_make_plan(uuid), ops_private.chq_json(public.customer_cheques) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.cheque_bounce_fee(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cheque_bounce_fee(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cheque_bounce_fee(_id uuid, _amount numeric, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_bounce_fee(_id, _amount, _note) $$;
REVOKE ALL ON FUNCTION public.cheque_bounce_fee(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cheque_bounce_fee(uuid, numeric, text) TO authenticated;
