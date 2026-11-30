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

-- The plan the cheques made for one target (a booking's group, or the whole debt): what was agreed for the rest (its
-- date, way and the amount still unpaid) and which plan it is, so a later change never rebuilds a plan someone else
-- set since (independent review 2026-11-30). One row per target.
CREATE TABLE IF NOT EXISTS public.customer_cheque_plans (
  party_id uuid NOT NULL REFERENCES public.parties(id),
  anchor uuid NOT NULL,                       -- the booking group's anchor, or the party id for the whole debt
  reservation_id uuid REFERENCES public.reservations(id),
  currency text NOT NULL,
  rest_date date,
  rest_way text,
  rest_amount numeric(14,2) NOT NULL DEFAULT 0,
  debt_plan_id uuid,                          -- whole debt: the customer_debt_plans row it wrote
  inst_at timestamptz,                        -- booking: when it wrote the instalments (their created_at)
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY (party_id, anchor, currency)
);
ALTER TABLE public.customer_cheque_plans ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_cheque_plans FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.chq_anchor(_party uuid, _reservation uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT CASE WHEN _reservation IS NULL THEN _party ELSE ops_private.inst_anchor(_reservation) END $$;

-- is the plan the cheques made still the live one?
CREATE OR REPLACE FUNCTION ops_private.chq_plan_live(_p public.customer_cheque_plans) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT CASE WHEN _p.party_id IS NULL THEN false
              WHEN _p.reservation_id IS NULL THEN
                EXISTS (SELECT 1 FROM public.customer_debt_plans d WHERE d.id = _p.debt_plan_id AND d.replaced_at IS NULL)
              ELSE _p.inst_at IS NOT NULL
                   AND NOT EXISTS (SELECT 1 FROM public.customer_installments i
                                    WHERE i.anchor_id = _p.anchor AND i.replaced_at IS NULL AND i.created_at > _p.inst_at)
         END
$$;

-- The plan of one target from its live cheques. What they don't cover: the agreed rest still unpaid (`_agreed`, null =
-- all of it) stays on `_rest_date` after the last cheque; anything above it (a cheque that stopped covering, a bounce
-- charge) is due TODAY — only when `_allow_now`, else the plan is skipped as before. Payments go against the part due
-- now first. Returns {status: made | skipped, note, later, debt_plan}. Never raises.
CREATE OR REPLACE FUNCTION ops_private.chq_replan(_party uuid, _reservation uuid, _currency text, _rest_date date,
                                                 _rest_way text, _agreed numeric, _allow_now boolean, _now_way text,
                                                 _now_note text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE items jsonb := '[]'; tot numeric := 0; owed numeric; rest numeric := 0; today date := ops_private.hb_today();
        last_d date; c record; msg text; st jsonb; rids uuid[]; later numeric := 0; now_amt numeric := 0;
        debt jsonb; a uuid; one jsonb;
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
    a := ops_private.inst_anchor(_reservation);
    st := ops_private.inst_state(a);
    IF st IS NOT NULL THEN
      SELECT array_agg((x #>> '{}')::uuid) INTO rids FROM jsonb_array_elements(st->'reservations') x;
    ELSE
      SELECT array_agg(r.id) INTO rids FROM public.reservations r
        LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
       WHERE coalesce(r.group_id, r.id) = a AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
         AND (SELECT greatest(0, m.due - m.paid) FROM ops_private.hb_money(r.id) m) > 0;
    END IF;
    owed := coalesce(ops_private.inst_outstanding(rids), 0);
  END IF;
  IF owed <= 0.009 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'مفيش فلوس باقية — الأقساط ما اتغيرتش', 'later', 0);
  END IF;
  rest := round(owed - tot, 2);
  IF rest < -0.009 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'الشيكات بقت أكتر من اللي عليه دلوقتي — الأقساط ما اتعملتش', 'later', 0);
  END IF;
  IF rest > 0.009 THEN
    later := CASE WHEN _agreed IS NULL THEN rest ELSE least(rest, greatest(round(_agreed, 2), 0)) END;
    IF _rest_date IS NULL THEN later := 0; END IF;
    now_amt := rest - later;
    IF now_amt > 0.009 AND NOT _allow_now THEN
      RETURN jsonb_build_object('status', 'skipped', 'later', 0,
        'note', 'الشيكات أقل من اللي عليه بـ ' || rest || ' ' || _currency || ' ومفيش ميعاد للباقي — الأقساط ما اتعملتش');
    END IF;
    IF later > 0.009 THEN
      items := items || jsonb_build_object('date', greatest(_rest_date, coalesce(last_d, today)), 'amount', later,
                                           'way', coalesce(_rest_way, 'transfer'), 'note', 'الباقي بعد الشيكات');
    END IF;
    IF now_amt > 0.009 THEN
      items := jsonb_build_array(jsonb_build_object('date', today, 'amount', now_amt, 'way', coalesce(_now_way, 'transfer'),
                                                    'note', left(coalesce(_now_note, 'مستحق دلوقتي'), 200))) || items;
    END IF;
  END IF;
  IF jsonb_array_length(items) = 0 THEN
    RETURN jsonb_build_object('status', 'skipped', 'note', 'مفيش شيكات', 'later', 0);
  END IF;
  BEGIN
    IF _reservation IS NOT NULL THEN
      IF jsonb_array_length(items) = 1 THEN
        -- one payment left: no instalments — the cheque-made ones end, the booking keeps one due date (like «تاريخ الدفع»)
        one := items->0;
        PERFORM pg_advisory_xact_lock(hashtext('inst:' || a::text));
        UPDATE public.customer_installments SET replaced_at = now(), replaced_by = auth.uid()
         WHERE anchor_id = a AND replaced_at IS NULL
           AND id NOT IN (SELECT (e->>'id')::uuid FROM jsonb_array_elements(coalesce(st->'items', '[]')) e
                           WHERE e->>'status' = 'paid' AND e->>'id' IS NOT NULL);
        UPDATE public.reservations r SET customer_due_date = (one->>'date')::date, customer_pay_way = one->>'way'
         WHERE r.id = ANY(coalesce(rids, ARRAY[_reservation]));
        PERFORM ops_private.res_event(x, 'installments_set', NULL, NULL, left(btrim(coalesce(_note, '')), 300),
          jsonb_build_object('items', items, 'single', true)) FROM unnest(coalesce(rids, ARRAY[_reservation])) x;
      ELSE
        PERFORM ops_private.chq_booking_installments(_reservation, items, _note);
      END IF;
    ELSE
      debt := ops_private.chq_debt_plan_write(_party, _currency, items, _note);
    END IF;
    RETURN jsonb_build_object('status', 'made', 'note', jsonb_array_length(items) || ' قسط', 'later', later,
                              'debt_plan', debt->>'id');
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    RETURN jsonb_build_object('status', 'skipped', 'note', left('الأقساط ما اتعملتش: ' || msg, 300), 'later', 0);
  END;
END $function$;

-- remember the plan the cheques just wrote
CREATE OR REPLACE FUNCTION ops_private.chq_plan_save(_party uuid, _reservation uuid, _currency text, _rest_date date,
                                                    _rest_way text, _res jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  INSERT INTO public.customer_cheque_plans AS p (party_id, anchor, reservation_id, currency, rest_date, rest_way,
                                                 rest_amount, debt_plan_id, inst_at)
  VALUES (_party, ops_private.chq_anchor(_party, _reservation), _reservation, _currency, _rest_date, _rest_way,
          coalesce((_res->>'later')::numeric, 0), nullif(_res->>'debt_plan', '')::uuid,
          CASE WHEN _reservation IS NULL THEN NULL ELSE now() END)
  ON CONFLICT (party_id, anchor, currency) DO UPDATE
     SET reservation_id = excluded.reservation_id, rest_date = excluded.rest_date, rest_way = excluded.rest_way,
         rest_amount = excluded.rest_amount, debt_plan_id = excluded.debt_plan_id, inst_at = excluded.inst_at,
         updated_at = clock_timestamp()
$$;

-- finance confirmed a batch: the cheques become the plan of their target
CREATE OR REPLACE FUNCTION ops_private.chq_make_plan(_batch uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE bt public.customer_cheque_batches; res jsonb; pl public.customer_cheque_plans; repl boolean; d date; w text;
BEGIN
  SELECT * INTO bt FROM public.customer_cheque_batches WHERE id = _batch FOR UPDATE;
  IF NOT EXISTS (SELECT 1 FROM public.customer_cheques
                  WHERE party_id = bt.party_id AND currency = bt.currency
                    AND reservation_id IS NOT DISTINCT FROM bt.reservation_id AND status IN ('in_hand', 'deposited')) THEN
    RETURN;
  END IF;
  SELECT * INTO pl FROM public.customer_cheque_plans
   WHERE party_id = bt.party_id AND anchor = ops_private.chq_anchor(bt.party_id, bt.reservation_id) AND currency = bt.currency;
  repl := EXISTS (SELECT 1 FROM public.customer_cheques WHERE batch_id = _batch AND replaces IS NOT NULL);
  IF bt.rest_date IS NOT NULL THEN
    -- a new date for the rest: what the cheques don't cover is the agreed rest
    d := bt.rest_date; w := bt.rest_way;
    res := ops_private.chq_replan(bt.party_id, bt.reservation_id, bt.currency, d, w, NULL, false, NULL, NULL, 'أقساط من الشيكات');
  ELSE
    -- no date with this batch: the rest agreed before keeps its date and amount; a replacement cheque may leave the
    -- rest of a bounced one due now
    d := pl.rest_date; w := pl.rest_way;
    res := ops_private.chq_replan(bt.party_id, bt.reservation_id, bt.currency, d, w, coalesce(pl.rest_amount, 0), repl,
                                  'transfer', 'الباقي من الشيك المرتد — مستحق دلوقتي', 'أقساط من الشيكات');
    IF pl.party_id IS NULL AND res->>'status' = 'skipped' THEN
      -- nothing agreed before: the old message (rest with no date)
      res := ops_private.chq_replan(bt.party_id, bt.reservation_id, bt.currency, NULL, NULL, NULL, false, NULL, NULL, 'أقساط من الشيكات');
    END IF;
  END IF;
  IF res->>'status' = 'made' THEN
    PERFORM ops_private.chq_plan_save(bt.party_id, bt.reservation_id, bt.currency, d, w, res);
  END IF;
  UPDATE public.customer_cheque_batches SET plan_status = res->>'status', plan_note = res->>'note' WHERE id = _batch;
END $function$;

-- after a cheque stops covering (GM decision / given back) or a bounce charge: rebuild the target's plan, only while
-- the plan the cheques made is still the live one (else just noted on the cheque)
CREATE OR REPLACE FUNCTION ops_private.chq_follow_target(_party uuid, _reservation uuid, _currency text, _cheque uuid,
                                                        _way text, _why text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE pl public.customer_cheque_plans; res jsonb;
BEGIN
  SELECT * INTO pl FROM public.customer_cheque_plans
   WHERE party_id = _party AND anchor = ops_private.chq_anchor(_party, _reservation) AND currency = _currency;
  IF pl.party_id IS NULL THEN RETURN NULL; END IF;
  IF NOT ops_private.chq_plan_live(pl) THEN
    PERFORM ops_private.chq_event(_cheque, 'plan_kept', 'الأقساط اتغيرت من بعد الشيكات — ما اتظبطتش لوحدها', '{}');
    RETURN NULL;
  END IF;
  res := ops_private.chq_replan(_party, _reservation, _currency, pl.rest_date, pl.rest_way, pl.rest_amount, true, _way,
                                _why || ' — مستحق دلوقتي', 'الأقساط اتظبطت بعد ' || _why);
  IF res->>'status' = 'made' THEN
    PERFORM ops_private.chq_plan_save(_party, _reservation, _currency, pl.rest_date, pl.rest_way, res);
  END IF;
  PERFORM ops_private.chq_event(_cheque, 'replanned', res->>'note', res);
  RETURN res;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.chq_follow(_cheque uuid, _way text, _why text) RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT ops_private.chq_follow_target(c.party_id, c.reservation_id, c.currency, c.id, _way, _why)
        FROM public.customer_cheques c WHERE c.id = _cheque $$;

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
  -- the charge is on the whole debt: a whole-debt plan the cheques made owes it too (due now)
  PERFORM ops_private.chq_follow_target(c.party_id, NULL, c.currency, c.id, 'transfer', 'مصاريف ارتداد الشيك ' || c.cheque_no);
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
  ops_private.chq_replan(uuid, uuid, text, date, text, numeric, boolean, text, text, text), ops_private.chq_follow(uuid, text, text),
  ops_private.chq_follow_target(uuid, uuid, text, uuid, text, text), ops_private.chq_plan_save(uuid, uuid, text, date, text, jsonb),
  ops_private.chq_anchor(uuid, uuid), ops_private.chq_plan_live(public.customer_cheque_plans),
  ops_private.chq_make_plan(uuid), ops_private.chq_json(public.customer_cheques) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.cheque_bounce_fee(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cheque_bounce_fee(uuid, numeric, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.cheque_bounce_fee(_id uuid, _amount numeric, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_bounce_fee(_id, _amount, _note) $$;
REVOKE ALL ON FUNCTION public.cheque_bounce_fee(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cheque_bounce_fee(uuid, numeric, text) TO authenticated;
