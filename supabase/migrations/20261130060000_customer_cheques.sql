-- «الشيكات» — phase 1: customers' cheques (owner 2026-11-30, plan «cheques-plan» approved with «موافق»).
-- Decisions (owner, on screen):
--  • the debt goes down only when the cheque CLEARS (اتصرف); before that it shows as «مغطاة بشيكات»;
--  • the employee registers the cheques (+ photo), finance confirms it really has them (في الحافظة);
--  • every cheque becomes an instalment — of the booking, or of the whole debt — made when finance confirms;
--  • bounced → finance records it, the debt is simply still there, the GM decides (re-deposit / replacement cheque /
--    cash / legal);
--  • reminders 3 days before the deposit date, again when a deposited cheque isn't cleared after 2 working days;
--  • depositing before the cheque's date needs the GM's approval (a crossed cheque can't be deposited early at all:
--    Egyptian Commercial Law 17/1999 art. 503/2), and a cheque must be presented within 6 months (art. 504).
-- Books: nothing is posted when a cheque is received. Clearing posts ONE ordinary customer receipt («سداد مديونية»,
-- method «شيك») into the bank account, already confirmed — the same path as a confirmed transfer — so the bookings,
-- the opening balance, the instalments, the customer page and the statement all move together.

-- ------------------------------------------------------------------ the method (inactive: only clearing uses it)
INSERT INTO public.payment_methods(code, name_ar, kind, is_active, sort_order)
SELECT 'cheque', 'شيك', 'other', false, 95
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'cheque');

-- ------------------------------------------------------------------ tables
CREATE TABLE IF NOT EXISTS public.customer_cheque_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  currency text NOT NULL,
  rest_date date,
  rest_way text CHECK (rest_way IN ('transfer', 'cash')),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  plan_status text NOT NULL DEFAULT 'pending' CHECK (plan_status IN ('pending', 'made', 'skipped')),
  plan_note text NOT NULL DEFAULT '',
  confirmed_at timestamptz,
  confirmed_by uuid,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid DEFAULT auth.uid()
);

CREATE TABLE IF NOT EXISTS public.customer_cheques (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  batch_id uuid NOT NULL REFERENCES public.customer_cheque_batches(id),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  cheque_no text NOT NULL CHECK (length(btrim(cheque_no)) BETWEEN 1 AND 40),
  bank_name text NOT NULL CHECK (length(btrim(bank_name)) BETWEEN 1 AND 80),
  drawer_name text NOT NULL DEFAULT '' CHECK (length(drawer_name) <= 120),
  due_date date NOT NULL,
  crossed boolean NOT NULL DEFAULT false,
  image_path text,
  status text NOT NULL DEFAULT 'registered'
    CHECK (status IN ('registered', 'in_hand', 'deposited', 'cleared', 'bounced', 'legal', 'returned', 'cancelled')),
  deposit_account_id uuid REFERENCES public.cash_accounts(id),
  deposited_on date,
  cleared_on date,
  receipt_document_id uuid REFERENCES public.fin_documents(id),
  clear_key uuid NOT NULL DEFAULT gen_random_uuid(),
  early_status text CHECK (early_status IN ('pending', 'approved', 'rejected')),
  early_reason text,
  early_by uuid,
  early_at timestamptz,
  early_decided_by uuid,
  early_decided_at timestamptz,
  early_note text,
  bounce_count int NOT NULL DEFAULT 0,
  bounced_on date,
  bounce_reason text,
  decision text CHECK (decision IN ('redeposit', 'replace', 'cash', 'legal')),
  decision_note text,
  decided_by uuid,
  decided_at timestamptz,
  replaces uuid REFERENCES public.customer_cheques(id),
  replaced_by uuid REFERENCES public.customer_cheques(id),
  status_note text,
  last_alert date,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
-- the same physical cheque can't be registered twice while it is alive
CREATE UNIQUE INDEX IF NOT EXISTS customer_cheques_once
  ON public.customer_cheques (party_id, lower(btrim(bank_name)), btrim(cheque_no))
  WHERE status NOT IN ('cancelled', 'returned');
CREATE INDEX IF NOT EXISTS customer_cheques_party ON public.customer_cheques (party_id, currency, status);
CREATE INDEX IF NOT EXISTS customer_cheques_due ON public.customer_cheques (status, due_date);

CREATE TABLE IF NOT EXISTS public.customer_cheque_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheque_id uuid NOT NULL REFERENCES public.customer_cheques(id),
  event text NOT NULL,
  note text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS customer_cheque_events_cheque ON public.customer_cheque_events (cheque_id, at);

ALTER TABLE public.customer_cheque_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_cheque_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_cheque_batches, public.customer_cheques, public.customer_cheque_events FROM anon, authenticated;

-- ------------------------------------------------------------------ the photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cheque-images', 'cheque-images', false, 10485760, ARRAY['image/jpeg','image/png','image/webp','application/pdf'])
ON CONFLICT (id) DO NOTHING;

-- ------------------------------------------------------------------ who
CREATE OR REPLACE FUNCTION ops_private.chq_can_register() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create') $$;
CREATE OR REPLACE FUNCTION ops_private.chq_can_manage() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT public.access_can('transfers.verify') $$;
CREATE OR REPLACE FUNCTION ops_private.chq_is_gm() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT public.access_can('transfer_requests.approve') $$;
CREATE OR REPLACE FUNCTION ops_private.chq_can_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT ops_private.chq_can_register() OR ops_private.chq_can_manage() OR ops_private.chq_is_gm()
          OR public.access_can('finance.view') $$;

-- users holding a permission (for the notifications)
CREATE OR REPLACE FUNCTION ops_private.perm_users(_perm text) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT coalesce(array_agg(DISTINCT a.user_id), '{}')
    FROM public.access_assignments a
    JOIN public.access_permissions g ON g.role_code = a.role_code
    JOIN public.profiles p ON p.id = a.user_id AND p.is_active
   WHERE g.permission = _perm
$$;

CREATE POLICY cheque_images_insert ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'cheque-images' AND ops_private.chq_can_register());
CREATE POLICY cheque_images_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'cheque-images' AND ops_private.chq_can_view());

CREATE OR REPLACE FUNCTION ops_private.chq_event(_cheque uuid, _event text, _note text, _details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  INSERT INTO public.customer_cheque_events(cheque_id, event, note, details)
  VALUES (_cheque, _event, left(btrim(coalesce(_note, '')), 1000), coalesce(_details, '{}'))
$$;

-- what the cheque is still covering (alive = not cleared, not given back, not cancelled)
CREATE OR REPLACE FUNCTION ops_private.chq_alive(_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT _status IN ('registered', 'in_hand', 'deposited', 'bounced', 'legal') $$;
-- what still COVERS the debt (owner 2026-11-30: a bounced cheque or one in legal action no longer covers it — it shows
-- apart as bounced, and the customer may give new cheques for that money)
CREATE OR REPLACE FUNCTION ops_private.chq_covering(_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT _status IN ('registered', 'in_hand', 'deposited') $$;

-- what the target still owes: the booking (due − paid) or the whole debt
CREATE OR REPLACE FUNCTION ops_private.chq_owed(_party uuid, _reservation uuid, _currency text) RETURNS numeric
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE m record;
BEGIN
  IF _reservation IS NULL THEN RETURN coalesce(ops_private.customer_owed_now(_party, _currency), 0); END IF;
  SELECT * INTO m FROM ops_private.hb_money(_reservation);
  IF m.currency IS DISTINCT FROM _currency THEN RETURN 0; END IF;
  RETURN greatest(0, coalesce(m.due, 0) - coalesce(m.paid, 0));
END $$;

-- ------------------------------------------------------------------ register (the employee)
-- _items: [{no, bank, drawer, amount, date, crossed, image}]
CREATE OR REPLACE FUNCTION ops_private.cheques_register(_party uuid, _reservation uuid, _currency text, _items jsonb,
                                                       _rest_date date, _rest_way text, _note text, _replaces uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.parties; r public.reservations; cur text := upper(btrim(coalesce(_currency, ''))); b uuid;
        it jsonb; n int := 0; tot numeric := 0; amt numeric; dd date; no_ text; bank text; owed numeric; covered numeric;
        c uuid; refs jsonb := '[]'; today date := ops_private.hb_today(); old public.customer_cheques; m record;
BEGIN
  IF NOT ops_private.chq_can_register() THEN
    RAISE EXCEPTION 'تسجيل الشيكات لفريق الحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  -- the whole debt (opening balance included) is finance's view, like «تقسيط المديونية»
  IF _reservation IS NULL AND NOT ops_private.rcv_can() THEN
    RAISE EXCEPTION 'الشيكات على المديونية كلها للحسابات — اختار الحجز اللي الشيكات عليه' USING ERRCODE = '42501';
  END IF;
  p := fin_private.lock_party(_party, 'customer');
  IF _reservation IS NOT NULL THEN
    SELECT * INTO r FROM public.reservations WHERE id = _reservation;
    IF r.id IS NULL OR r.customer_party_id IS DISTINCT FROM p.id THEN
      RAISE EXCEPTION 'الحجز ده مش للعميل ده' USING ERRCODE = '23514';
    END IF;
    SELECT * INTO m FROM ops_private.hb_money(_reservation);
    IF cur = '' THEN cur := m.currency; END IF;
    IF m.currency IS DISTINCT FROM cur THEN
      RAISE EXCEPTION 'الحجز ده بعملة % — الشيكات لازم تكون بنفس العملة', m.currency USING ERRCODE = '23514';
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN
    RAISE EXCEPTION 'اختار العملة' USING ERRCODE = '22023';
  END IF;
  IF coalesce(jsonb_typeof(_items), '') <> 'array' OR jsonb_array_length(_items) < 1 THEN
    RAISE EXCEPTION 'اكتب الشيكات' USING ERRCODE = '22023';
  END IF;
  -- 24 = the most instalments a plan takes (ops_private.inst_clean)
  IF jsonb_array_length(_items) > 24 THEN RAISE EXCEPTION 'أقصى حاجة 24 شيك مرة واحدة' USING ERRCODE = '22023'; END IF;
  IF _rest_way IS NOT NULL AND _rest_way NOT IN ('transfer', 'cash') THEN
    RAISE EXCEPTION 'الباقي هيتدفع إزاي؟' USING ERRCODE = '22023';
  END IF;
  IF _replaces IS NOT NULL THEN
    SELECT * INTO old FROM public.customer_cheques WHERE id = _replaces FOR UPDATE;
    IF old.id IS NULL OR old.party_id <> p.id OR old.decision IS DISTINCT FROM 'replace' OR old.replaced_by IS NOT NULL THEN
      RAISE EXCEPTION 'الشيك المرتد ده مش مستني شيك بديل' USING ERRCODE = '23514';
    END IF;
    IF old.reservation_id IS DISTINCT FROM _reservation OR old.currency <> cur THEN
      RAISE EXCEPTION 'الشيك البديل لازم يكون على نفس الحجز وبنفس العملة' USING ERRCODE = '23514';
    END IF;
  END IF;

  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    BEGIN
      amt := round((it->>'amount')::numeric, 2); dd := (it->>'date')::date;
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'الشيك %: المبلغ أو التاريخ مش مكتوب صح', n USING ERRCODE = '22023';
    END;
    no_ := btrim(coalesce(it->>'no', '')); bank := btrim(coalesce(it->>'bank', ''));
    IF no_ = '' THEN RAISE EXCEPTION 'الشيك %: اكتب رقم الشيك', n USING ERRCODE = '22023'; END IF;
    IF bank = '' THEN RAISE EXCEPTION 'الشيك %: اكتب اسم البنك', n USING ERRCODE = '22023'; END IF;
    IF amt IS NULL OR amt <= 0 THEN RAISE EXCEPTION 'الشيك %: اكتب المبلغ', n USING ERRCODE = '22023'; END IF;
    IF dd IS NULL THEN RAISE EXCEPTION 'الشيك %: اكتب تاريخ الشيك', n USING ERRCODE = '22023'; END IF;
    IF dd < today - 180 THEN
      RAISE EXCEPTION 'الشيك %: تاريخه عدّى عليه أكتر من 6 شهور — البنك مش هيصرفه', n USING ERRCODE = '23514';
    END IF;
    IF dd > today + 1100 THEN RAISE EXCEPTION 'الشيك %: التاريخ بعيد أوي', n USING ERRCODE = '22023'; END IF;
    tot := tot + amt;
  END LOOP;
  IF (SELECT count(*) FROM (SELECT lower(btrim(e->>'bank')), btrim(e->>'no') FROM jsonb_array_elements(_items) e
                            GROUP BY 1, 2 HAVING count(*) > 1) x) > 0 THEN
    RAISE EXCEPTION 'فيه شيك متكرر (نفس الرقم ونفس البنك)' USING ERRCODE = '23514';
  END IF;

  -- never cover more than what is owed (what is already covered by live cheques counts)
  owed := ops_private.chq_owed(p.id, _reservation, cur);
  -- what live cheques already cover: on the whole debt every cheque of the customer counts; on a booking that
  -- booking's cheques (and below, every cheque against all his open bookings)
  SELECT coalesce(sum(amount), 0) INTO covered FROM public.customer_cheques
   WHERE party_id = p.id AND currency = cur AND ops_private.chq_covering(status) AND id IS DISTINCT FROM _replaces
     AND (_reservation IS NULL OR reservation_id = _reservation);
  IF owed <= 0.005 THEN
    RAISE EXCEPTION '%', CASE WHEN _reservation IS NULL THEN 'العميل مش عليه فلوس بالعملة دي'
                              ELSE 'مفيش فلوس باقية على الحجز ده' END USING ERRCODE = '23514';
  END IF;
  IF covered + tot > owed + 0.009 THEN
    RAISE EXCEPTION 'الشيكات (% %) أكتر من اللي عليه (% %)%', tot, cur, owed, cur,
      CASE WHEN covered > 0 THEN ' — وفيه شيكات قبلها بـ ' || covered || ' ' || cur ELSE '' END USING ERRCODE = '23514';
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT coalesce(sum(amount), 0) INTO covered FROM public.customer_cheques
     WHERE party_id = p.id AND currency = cur AND ops_private.chq_covering(status) AND id IS DISTINCT FROM _replaces;
    IF covered + tot > (SELECT coalesce(sum(o.owed), 0) FROM ops_private.customer_open_dues(p.id, cur) o)
                       + coalesce((SELECT sum(amount) FROM public.customer_cheques
                                    WHERE party_id = p.id AND currency = cur AND reservation_id IS NULL
                                      AND ops_private.chq_covering(status)), 0) + 0.009 THEN
      RAISE EXCEPTION 'شيكات العميل كلها (% %) هتبقى أكتر من اللي عليه على حجوزاته', covered + tot, cur USING ERRCODE = '23514';
    END IF;
  END IF;

  INSERT INTO public.customer_cheque_batches(party_id, reservation_id, currency, rest_date, rest_way, note)
  VALUES (p.id, _reservation, cur, _rest_date, _rest_way, left(btrim(coalesce(_note, '')), 500)) RETURNING id INTO b;

  FOR it IN SELECT value FROM jsonb_array_elements(_items) ORDER BY (value->>'date')::date LOOP
    BEGIN
      INSERT INTO public.customer_cheques(ref, batch_id, party_id, reservation_id, currency, amount, cheque_no, bank_name,
                                          drawer_name, due_date, crossed, image_path, replaces)
      VALUES (fin_private.next_ref('CHQ'), b, p.id, _reservation, cur, round((it->>'amount')::numeric, 2),
              btrim(it->>'no'), btrim(it->>'bank'), left(btrim(coalesce(it->>'drawer', '')), 120), (it->>'date')::date,
              coalesce((it->>'crossed')::boolean, false), nullif(btrim(coalesce(it->>'image', '')), ''), _replaces)
      RETURNING id INTO c;
    EXCEPTION WHEN unique_violation THEN
      RAISE EXCEPTION 'الشيك رقم % من % متسجل قبل كده', btrim(it->>'no'), btrim(it->>'bank') USING ERRCODE = '23505';
    END;
    PERFORM ops_private.chq_event(c, 'registered', _note, jsonb_build_object('batch', b));
    refs := refs || to_jsonb((SELECT ref FROM public.customer_cheques WHERE id = c));
    IF _replaces IS NOT NULL THEN
      UPDATE public.customer_cheques SET replaced_by = c, updated_at = clock_timestamp() WHERE id = _replaces AND replaced_by IS NULL;
      PERFORM ops_private.chq_event(_replaces, 'replaced', '', jsonb_build_object('by', c));
    END IF;
  END LOOP;

  IF _reservation IS NOT NULL THEN
    PERFORM ops_private.res_event(_reservation, 'cheques_registered', NULL, NULL, left(btrim(coalesce(_note, '')), 300),
      jsonb_build_object('count', n, 'total', tot, 'currency', cur, 'refs', refs));
  END IF;
  PERFORM ops_private.notify(ops_private.perm_users('transfers.verify'), auth.uid(), 'booking_update',
    'شيكات مستنية تأكيد الاستلام',
    p.name || ' — ' || n || ' شيك بـ ' || to_char(tot, 'FM999,999,990.00') || ' ' || cur, '/cheques?status=registered', _reservation);
  RETURN jsonb_build_object('batch', b, 'count', n, 'total', tot, 'refs', refs);
END $function$;

-- ------------------------------------------------------------------ the instalments, made when finance confirms
-- = ops_private.booking_set_customer_installments without its caller check (the cheques' confirmer — finance or the
-- GM, who has neither hotel_bookings.manage nor receipts.create — is checked by cheques_confirm itself)
CREATE OR REPLACE FUNCTION ops_private.chq_booking_installments(_reservation uuid, _items jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a uuid; s jsonb; rids uuid[]; items jsonb; keep_ids uuid[]; kept numeric := 0; before jsonb; arr numeric; hot numeric;
BEGIN
  a := ops_private.inst_anchor(_reservation);
  IF a IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('inst:' || a::text));
  items := ops_private.inst_clean(coalesce(_items, '[]'));
  s := ops_private.inst_state(a);
  before := s->'items';
  IF s IS NOT NULL THEN
    SELECT array_agg((x #>> '{}')::uuid) INTO rids FROM jsonb_array_elements(s->'reservations') x;
    SELECT array_agg((e->>'id')::uuid), coalesce(sum((e->>'amount')::numeric), 0) INTO keep_ids, kept
      FROM jsonb_array_elements(s->'items') e WHERE e->>'status' = 'paid';
  ELSE
    SELECT array_agg(r.id) INTO rids FROM public.reservations r
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
     WHERE coalesce(r.group_id, r.id) = a AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
       AND (SELECT greatest(0, m.due - m.paid) FROM ops_private.hb_money(r.id) m) > 0;
    IF rids IS NULL THEN RAISE EXCEPTION 'مفيش فلوس باقية على الحجز ده' USING ERRCODE = '23514'; END IF;
  END IF;
  IF jsonb_array_length(items) < 2 THEN
    RAISE EXCEPTION 'لدفعة واحدة استخدم «تاريخ الدفع»؛ الجدول دفعتين أو أكتر' USING ERRCODE = '22023';
  END IF;
  UPDATE public.customer_installments SET replaced_at = now(), replaced_by = auth.uid()
   WHERE anchor_id = a AND replaced_at IS NULL AND NOT id = ANY(coalesce(keep_ids, '{}'));
  SELECT coalesce(sum(p.arrival_amount), 0), coalesce(sum(p.hotel_amount), 0) INTO arr, hot
    FROM unnest(rids) x LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x;
  PERFORM ops_private.inst_write(a, rids, items, NULL, arr, hot, 0);
  PERFORM ops_private.inst_sync(a);
  PERFORM ops_private.res_event(x, 'installments_set', NULL, NULL, left(btrim(coalesce(_note, '')), 300),
    jsonb_build_object('items', items, 'before', coalesce(before, '[]'))) FROM unnest(rids) x;
  RETURN ops_private.inst_state(a);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.chq_make_plan(_batch uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE bt public.customer_cheque_batches; items jsonb := '[]'; tot numeric := 0; owed numeric; rest numeric;
        today date := ops_private.hb_today(); last_d date; c record; msg text; st jsonb; rids uuid[];
BEGIN
  SELECT * INTO bt FROM public.customer_cheque_batches WHERE id = _batch FOR UPDATE;
  -- every cheque still to come on the same target (an earlier batch too), so a new plan never drops one
  FOR c IN SELECT * FROM public.customer_cheques
            WHERE party_id = bt.party_id AND currency = bt.currency
              AND reservation_id IS NOT DISTINCT FROM bt.reservation_id AND status IN ('in_hand', 'deposited')
            ORDER BY due_date, ref LOOP
    items := items || jsonb_build_object('date', greatest(c.due_date, today), 'amount', c.amount, 'way', 'transfer',
                                         'note', left('شيك ' || c.cheque_no || ' — ' || c.bank_name, 200));
    tot := tot + c.amount; last_d := greatest(c.due_date, today);
  END LOOP;
  IF jsonb_array_length(items) = 0 THEN RETURN; END IF;
  IF bt.reservation_id IS NULL THEN
    owed := ops_private.chq_owed(bt.party_id, NULL, bt.currency);
  ELSE
    -- a booking's instalments cover its whole group (the services booked together), like «جدول الدفعات»
    st := ops_private.inst_state(ops_private.inst_anchor(bt.reservation_id));
    IF st IS NOT NULL THEN
      SELECT array_agg((x #>> '{}')::uuid) INTO rids FROM jsonb_array_elements(st->'reservations') x;
    ELSE
      SELECT array_agg(r.id) INTO rids FROM public.reservations r
        LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
       WHERE coalesce(r.group_id, r.id) = ops_private.inst_anchor(bt.reservation_id)
         AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
         AND (SELECT greatest(0, m.due - m.paid) FROM ops_private.hb_money(r.id) m) > 0;
    END IF;
    owed := coalesce(ops_private.inst_outstanding(rids), 0);
  END IF;
  rest := round(owed - tot, 2);
  IF rest > 0.009 THEN
    IF bt.rest_date IS NULL THEN
      UPDATE public.customer_cheque_batches SET plan_status = 'skipped',
             plan_note = 'الشيكات أقل من اللي عليه بـ ' || rest || ' ' || bt.currency || ' ومفيش ميعاد للباقي — الأقساط ما اتعملتش'
       WHERE id = _batch;
      RETURN;
    END IF;
    items := items || jsonb_build_object('date', greatest(bt.rest_date, last_d), 'amount', rest,
                                         'way', coalesce(bt.rest_way, 'transfer'), 'note', 'الباقي بعد الشيكات');
  ELSIF rest < -0.009 THEN
    UPDATE public.customer_cheque_batches SET plan_status = 'skipped',
           plan_note = 'الشيكات بقت أكتر من اللي عليه دلوقتي — الأقساط ما اتعملتش' WHERE id = _batch;
    RETURN;
  END IF;
  BEGIN
    IF bt.reservation_id IS NOT NULL THEN
      IF jsonb_array_length(items) < 2 THEN
        UPDATE public.customer_cheque_batches SET plan_status = 'skipped',
               plan_note = 'شيك واحد بكل الباقي — مفيش تقسيط' WHERE id = _batch;
        RETURN;
      END IF;
      PERFORM ops_private.chq_booking_installments(bt.reservation_id, items, 'أقساط من الشيكات');
    ELSE
      PERFORM ops_private.customer_debt_plan_set(bt.party_id, bt.currency, items, 'أقساط من الشيكات');
    END IF;
    UPDATE public.customer_cheque_batches SET plan_status = 'made',
           plan_note = jsonb_array_length(items) || ' قسط' WHERE id = _batch;
  EXCEPTION WHEN others THEN
    GET STACKED DIAGNOSTICS msg = MESSAGE_TEXT;
    UPDATE public.customer_cheque_batches SET plan_status = 'skipped', plan_note = left('الأقساط ما اتعملتش: ' || msg, 300)
     WHERE id = _batch;
  END;
END $function$;

-- ------------------------------------------------------------------ finance confirms it has them (or not)
CREATE OR REPLACE FUNCTION ops_private.cheques_confirm(_batch uuid, _ok boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE bt public.customer_cheque_batches; c record; n int := 0;
BEGIN
  IF NOT ops_private.chq_can_manage() THEN
    RAISE EXCEPTION 'تأكيد استلام الشيكات للحسابات' USING ERRCODE = '42501';
  END IF;
  IF _ok IS NULL THEN RAISE EXCEPTION 'استلمتها ولا لأ؟' USING ERRCODE = '22023'; END IF;
  SELECT * INTO bt FROM public.customer_cheque_batches WHERE id = _batch;
  IF bt.id IS NULL THEN RAISE EXCEPTION 'الشيكات مش موجودة' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(bt.party_id, NULL);
  SELECT * INTO bt FROM public.customer_cheque_batches WHERE id = _batch FOR UPDATE;
  IF NOT _ok AND btrim(coalesce(_note, '')) = '' THEN
    RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023';
  END IF;
  FOR c IN SELECT * FROM public.customer_cheques WHERE batch_id = _batch AND status = 'registered' ORDER BY ref FOR UPDATE LOOP
    n := n + 1;
    UPDATE public.customer_cheques
       SET status = CASE WHEN _ok THEN 'in_hand' ELSE 'cancelled' END,
           status_note = left(btrim(coalesce(_note, '')), 500), updated_at = clock_timestamp()
     WHERE id = c.id;
    PERFORM ops_private.chq_event(c.id, CASE WHEN _ok THEN 'received' ELSE 'not_received' END, _note, '{}');
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'الشيكات دي اتراجعت قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.customer_cheque_batches SET confirmed_at = now(), confirmed_by = auth.uid() WHERE id = _batch;
  IF _ok THEN PERFORM ops_private.chq_make_plan(_batch);
  ELSE UPDATE public.customer_cheque_batches SET plan_status = 'skipped', plan_note = 'الحسابات ما استلمتش الشيكات' WHERE id = _batch;
  END IF;
  PERFORM ops_private.notify(ARRAY[bt.created_by], auth.uid(), 'booking_update',
    CASE WHEN _ok THEN 'الحسابات استلمت الشيكات' ELSE 'الحسابات ما استلمتش الشيكات' END,
    (SELECT name FROM public.parties WHERE id = bt.party_id) || ' — ' || n || ' شيك'
      || CASE WHEN _ok THEN '' ELSE ' — ' || btrim(_note) END,
    '/cheques', bt.reservation_id);
  RETURN (SELECT jsonb_build_object('count', n, 'plan_status', plan_status, 'plan_note', plan_note)
            FROM public.customer_cheque_batches WHERE id = _batch);
END $function$;

-- the employee (or finance) takes back a cheque registered by mistake, before finance received it
CREATE OR REPLACE FUNCTION ops_private.cheque_cancel(_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF NOT (ops_private.chq_can_manage() OR (c.created_by = auth.uid() AND ops_private.chq_can_register())) THEN
    RAISE EXCEPTION 'إلغاء الشيك لمسجّله أو للحسابات' USING ERRCODE = '42501';
  END IF;
  IF c.status <> 'registered' THEN
    RAISE EXCEPTION 'الشيك ده الحسابات استلمته — يترجع للعميل من الحسابات' USING ERRCODE = '23514';
  END IF;
  UPDATE public.customer_cheques SET status = 'cancelled', status_note = left(btrim(coalesce(_note, '')), 500),
         updated_at = clock_timestamp() WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'cancelled', _note, '{}');
END $function$;

-- ------------------------------------------------------------------ early deposit (GM)
CREATE OR REPLACE FUNCTION ops_private.cheque_request_early(_id uuid, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT (ops_private.chq_can_manage() OR ops_private.chq_can_register()) THEN
    RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF NOT ops_private.chq_can_manage() AND c.created_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'تطلب الإيداع بدري للشيكات اللي إنت سجلتها بس' USING ERRCODE = '42501';
  END IF;
  IF c.status <> 'in_hand' THEN RAISE EXCEPTION 'الشيك لازم يكون في الحافظة' USING ERRCODE = '23514'; END IF;
  IF c.crossed THEN
    RAISE EXCEPTION 'الشيك مسطّر — البنك مش هيصرفه قبل تاريخه' USING ERRCODE = '23514';
  END IF;
  IF c.due_date <= ops_private.hb_today() THEN RAISE EXCEPTION 'ميعاد الشيك جه — اودعه عادي' USING ERRCODE = '23514'; END IF;
  IF c.early_status = 'pending' THEN RAISE EXCEPTION 'فيه طلب مستني المدير العام خلاص' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب ليه عايز تودعه بدري' USING ERRCODE = '22023'; END IF;
  UPDATE public.customer_cheques SET early_status = 'pending', early_reason = left(btrim(_reason), 500),
         early_by = auth.uid(), early_at = now(), early_decided_by = NULL, early_decided_at = NULL, early_note = NULL,
         updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'early_requested', _reason, '{}');
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update', 'طلب إيداع شيك قبل ميعاده',
    (SELECT name FROM public.parties WHERE id = c.party_id) || ' — ' || c.ref || ' — ' || btrim(_reason), '/gm-desk', c.reservation_id);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_decide_early(_id uuid, _approve boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN
    RAISE EXCEPTION 'الإيداع قبل الميعاد بموافقة المدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL OR c.early_status IS DISTINCT FROM 'pending' THEN
    RAISE EXCEPTION 'مفيش طلب مستني على الشيك ده' USING ERRCODE = '23514';
  END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'موافق ولا لأ؟' USING ERRCODE = '22023'; END IF;
  IF NOT _approve AND btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '22023'; END IF;
  UPDATE public.customer_cheques SET early_status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END,
         early_decided_by = auth.uid(), early_decided_at = now(), early_note = left(btrim(coalesce(_note, '')), 500),
         updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, CASE WHEN _approve THEN 'early_approved' ELSE 'early_rejected' END, _note, '{}');
  PERFORM ops_private.notify(ARRAY[c.early_by], auth.uid(), 'booking_update',
    CASE WHEN _approve THEN 'المدير وافق تودع الشيك بدري' ELSE 'المدير رفض إيداع الشيك بدري' END,
    c.ref || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, '/cheques', c.reservation_id);
END $function$;

-- ------------------------------------------------------------------ deposit / clear / bounce / give back (finance)
CREATE OR REPLACE FUNCTION ops_private.cheque_deposit(_id uuid, _account uuid, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; a public.cash_accounts; d date := coalesce(_date, ops_private.hb_today());
BEGIN
  IF NOT ops_private.chq_can_manage() THEN RAISE EXCEPTION 'إيداع الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF c.status <> 'in_hand' THEN RAISE EXCEPTION 'الشيك لازم يكون في الحافظة عشان يتودع' USING ERRCODE = '23514'; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account;
  IF a.id IS NULL OR NOT a.is_active OR a.kind <> 'bank' OR a.code LIKE 'NET-%' THEN
    RAISE EXCEPTION 'اختار حساب البنك اللي هتودع فيه' USING ERRCODE = '23514';
  END IF;
  IF a.currency::text <> c.currency THEN
    RAISE EXCEPTION 'الشيك بـ % والحساب ده بـ %', c.currency, a.currency USING ERRCODE = '23514';
  END IF;
  IF d > ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الإيداع لسه ماجاش' USING ERRCODE = '22023'; END IF;
  IF d < c.due_date THEN
    IF c.crossed THEN RAISE EXCEPTION 'الشيك مسطّر — ما ينفعش يتودع قبل تاريخه' USING ERRCODE = '23514'; END IF;
    IF c.early_status IS DISTINCT FROM 'approved' THEN
      RAISE EXCEPTION 'ميعاد الشيك لسه ماجاش — الإيداع بدري محتاج موافقة المدير العام' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF d > c.due_date + 180 THEN
    RAISE EXCEPTION 'عدّى على تاريخ الشيك أكتر من 6 شهور — البنك مش هيصرفه' USING ERRCODE = '23514';
  END IF;
  UPDATE public.customer_cheques SET status = 'deposited', deposit_account_id = a.id, deposited_on = d,
         status_note = NULL, updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'deposited', '', jsonb_build_object('account', a.name, 'date', d));
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_clear(_id uuid, _date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; a public.cash_accounts; d public.fin_documents; m public.payment_methods;
        dt date := coalesce(_date, ops_private.hb_today()); left_ numeric; take numeric; o record; first_ numeric := 0;
BEGIN
  IF NOT ops_private.chq_can_manage() THEN RAISE EXCEPTION 'صرف الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  -- lock order: party → cheque / document → reservation → account
  PERFORM fin_private.lock_party(c.party_id, NULL);
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  -- a retry after a time-out gets the first answer
  IF c.status = 'cleared' AND c.receipt_document_id IS NOT NULL THEN
    RETURN jsonb_build_object('document', (SELECT ref FROM public.fin_documents WHERE id = c.receipt_document_id),
                              'amount', c.amount, 'again', true);
  END IF;
  IF c.status <> 'deposited' THEN RAISE EXCEPTION 'الشيك لازم يكون متودع عشان يتصرف' USING ERRCODE = '23514'; END IF;
  IF dt < c.deposited_on THEN RAISE EXCEPTION 'تاريخ الصرف قبل تاريخ الإيداع' USING ERRCODE = '22023'; END IF;
  IF dt > ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الصرف لسه ماجاش' USING ERRCODE = '22023'; END IF;
  IF c.reservation_id IS NOT NULL THEN PERFORM 1 FROM public.reservations WHERE id = c.reservation_id FOR UPDATE; END IF;
  a := fin_private.lock_account(c.deposit_account_id);
  SELECT * INTO m FROM public.payment_methods WHERE code = 'cheque';
  -- ONE ordinary customer receipt into the bank, already confirmed (finance saw the money: that IS the check)
  d := fin_private.insert_doc(c.clear_key, 'receipt', 'posted', c.party_id, NULL, a.id, NULL, m.id, a.currency, c.amount, dt,
                              c.ref || ' #' || c.cheque_no, nullif(c.drawer_name, ''),
                              btrim('سداد مديونية — شيك ' || c.cheque_no || ' — ' || c.bank_name || ' (' || c.ref || ')'),
                              '', '[]', NULL);
  PERFORM fin_private.move(d.id, a, 1::smallint, d.amount, d.doc_date);
  INSERT INTO public.fin_transfer_checks(document_id, reservation_id, party_id, kind, status, reviewed_at, reviewed_by, note)
  VALUES (d.id, NULL, c.party_id, 'transfer', 'confirmed', now(), auth.uid(), 'شيك اتصرف — ' || c.ref);
  -- the cheque pays from ITS OWN receipt only (never the customer's older free balance): the booking it was given
  -- for first — if it is owed (an unapproved cancellation fee is not) — then his other open bookings, oldest first;
  -- what is left stays on the receipt and nets his opening balance / additions (confirmed_credit), like any debt payment
  left_ := d.amount;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  IF c.reservation_id IS NOT NULL THEN
    SELECT x.owed INTO take FROM ops_private.customer_open_dues(c.party_id, c.currency) x WHERE x.reservation_id = c.reservation_id;
    take := least(left_, coalesce(take, 0));
    IF take > 0.005 THEN
      PERFORM fin_private.alloc(d, c.reservation_id, take, 'شيك ' || c.cheque_no || ' (' || c.ref || ')');
      left_ := left_ - take; first_ := take;
      PERFORM ops_private.res_event(c.reservation_id, 'cheque_cleared', NULL, NULL, 'شيك ' || c.cheque_no,
        jsonb_build_object('amount', take, 'currency', c.currency, 'document', d.ref, 'cheque', c.ref));
    END IF;
  END IF;
  FOR o IN SELECT * FROM ops_private.customer_open_dues(c.party_id, c.currency) LOOP
    EXIT WHEN left_ <= 0.005;
    CONTINUE WHEN o.reservation_id IS NULL OR o.reservation_id IS NOT DISTINCT FROM c.reservation_id;
    take := least(left_, o.owed);
    CONTINUE WHEN take <= 0.005;
    SELECT * INTO d FROM public.fin_documents WHERE id = d.id;
    PERFORM fin_private.alloc(d, o.reservation_id, take, 'شيك ' || c.cheque_no || ' (' || c.ref || ')');
    left_ := left_ - take;
    INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
    VALUES (o.reservation_id, 'balance_used', 'سداد مديونية — ' || d.ref,
            jsonb_build_object('amount', take, 'currency', d.currency, 'document', d.ref), auth.uid());
  END LOOP;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  -- recorded as an applied debt payment, so nothing spends it a second time
  INSERT INTO public.customer_payment_purpose(document_id, purpose, applied_at, applied_amount)
  VALUES (d.id, 'debt', now(), round(d.amount - left_, 2))
  ON CONFLICT (document_id) DO NOTHING;
  UPDATE public.customer_cheques SET status = 'cleared', cleared_on = dt, receipt_document_id = d.id,
         status_note = NULL, updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'cleared', '', jsonb_build_object('document', d.ref, 'date', dt));
  PERFORM ops_private.notify(ARRAY[c.created_by], auth.uid(), 'booking_update', 'شيك اتصرف',
    (SELECT name FROM public.parties WHERE id = c.party_id) || ' — ' || c.ref || ' — '
      || to_char(c.amount, 'FM999,999,990.00') || ' ' || c.currency, '/cheques', c.reservation_id);
  RETURN jsonb_build_object('document', d.ref, 'amount', c.amount);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_bounce(_id uuid, _reason text, _date date)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; dt date := coalesce(_date, ops_private.hb_today());
BEGIN
  IF NOT ops_private.chq_can_manage() THEN RAISE EXCEPTION 'تسجيل ارتداد الشيك للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF c.status <> 'deposited' THEN RAISE EXCEPTION 'الشيك لازم يكون متودع عشان يرتد' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الارتداد (زي: الرصيد لا يسمح)' USING ERRCODE = '22023'; END IF;
  IF dt < c.deposited_on OR dt > ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الارتداد مش مظبوط' USING ERRCODE = '22023'; END IF;
  UPDATE public.customer_cheques SET status = 'bounced', bounce_count = bounce_count + 1, bounced_on = dt,
         bounce_reason = left(btrim(_reason), 500), decision = NULL, decision_note = NULL, decided_by = NULL,
         decided_at = NULL, early_status = NULL, updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'bounced', _reason, jsonb_build_object('date', dt, 'count', c.bounce_count + 1));
  IF c.reservation_id IS NOT NULL THEN
    PERFORM ops_private.res_event(c.reservation_id, 'cheque_bounced', NULL, NULL, btrim(_reason),
      jsonb_build_object('cheque', c.ref, 'amount', c.amount, 'currency', c.currency));
  END IF;
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update', 'شيك ارتد — مستني قرارك',
    (SELECT name FROM public.parties WHERE id = c.party_id) || ' — ' || c.ref || ' — '
      || to_char(c.amount, 'FM999,999,990.00') || ' ' || c.currency || ' — ' || btrim(_reason), '/gm-desk', c.reservation_id);
  PERFORM ops_private.notify(ARRAY[c.created_by], auth.uid(), 'booking_update', 'شيك ارتد',
    (SELECT name FROM public.parties WHERE id = c.party_id) || ' — ' || c.ref || ' — ' || btrim(_reason), '/cheques', c.reservation_id);
END $function$;

-- the GM decides what happens to a bounced cheque
CREATE OR REPLACE FUNCTION ops_private.cheque_decide_bounce(_id uuid, _decision text, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RAISE EXCEPTION 'قرار الشيك المرتد للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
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
  PERFORM ops_private.notify(ops_private.perm_users('transfers.verify') || ARRAY[c.created_by], auth.uid(), 'booking_update',
    'قرار المدير في الشيك المرتد',
    c.ref || ' — ' || CASE _decision WHEN 'redeposit' THEN 'يتودع تاني' WHEN 'replace' THEN 'شيك بديل من العميل'
                                     WHEN 'cash' THEN 'العميل يدفع كاش / تحويل' ELSE 'إجراء قانوني' END
      || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, '/cheques', c.reservation_id);
END $function$;

-- finance gives a cheque in hand back to the customer (he paid otherwise / a mistake)
CREATE OR REPLACE FUNCTION ops_private.cheque_return(_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_can_manage() THEN RAISE EXCEPTION 'رجوع الشيك للعميل من الحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _id FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF c.status <> 'in_hand' THEN RAISE EXCEPTION 'الشيك لازم يكون في الحافظة' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  UPDATE public.customer_cheques SET status = 'returned', status_note = left(btrim(_note), 500),
         updated_at = clock_timestamp() WHERE id = _id;
  PERFORM ops_private.chq_event(_id, 'returned', _note, '{}');
END $function$;

-- ------------------------------------------------------------------ reading
-- working days between two dates (Egypt: Friday and Saturday off)
CREATE OR REPLACE FUNCTION ops_private.chq_workdays(_from date, _to date) RETURNS int
LANGUAGE sql IMMUTABLE
AS $$ SELECT count(*)::int FROM generate_series(_from + 1, _to, interval '1 day') g(d)
       WHERE extract(isodow FROM g.d) NOT IN (5, 6) $$;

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
    'decision', c.decision, 'decision_note', c.decision_note, 'decided_at', c.decided_at,
    'replaces', (SELECT ref FROM public.customer_cheques x WHERE x.id = c.replaces),
    'replaced_by', (SELECT ref FROM public.customer_cheques x WHERE x.id = c.replaced_by),
    'by', (SELECT full_name FROM public.profiles WHERE id = c.created_by), 'at', c.created_at,
    'mine', c.created_by = auth.uid(),
    'plan_status', (SELECT plan_status FROM public.customer_cheque_batches WHERE id = c.batch_id),
    'plan_note', (SELECT plan_note FROM public.customer_cheque_batches WHERE id = c.batch_id),
    'days', c.due_date - ops_private.hb_today(),
    -- what needs attention (the same rules as the daily reminder)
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


-- _status: '' = all alive, 'all', or one status; _party narrows to a customer
CREATE OR REPLACE FUNCTION ops_private.cheques_list(_status text, _party uuid, _q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE q text := lower(btrim(coalesce(_q, ''))); st text := coalesce(_status, '');
BEGIN
  IF NOT ops_private.chq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(ops_private.chq_json(c) ORDER BY
             CASE c.status WHEN 'bounced' THEN 0 WHEN 'registered' THEN 1 WHEN 'deposited' THEN 2 WHEN 'in_hand' THEN 3
                           WHEN 'legal' THEN 4 ELSE 5 END, c.due_date, c.ref)
      FROM public.customer_cheques c
     WHERE (_party IS NULL OR c.party_id = _party)
       AND (c.reservation_id IS NOT NULL OR ops_private.rcv_can() OR ops_private.chq_can_manage() OR ops_private.chq_is_gm())
       AND (st = 'all'
            OR (st = '' AND (ops_private.chq_alive(c.status)
                             OR (c.status = 'returned' AND c.decision = 'replace' AND c.replaced_by IS NULL)))
            OR c.status = st)
       AND (q = '' OR lower(c.ref || ' ' || c.cheque_no || ' ' || c.bank_name || ' ' || c.drawer_name || ' '
                            || coalesce((SELECT name FROM public.parties WHERE id = c.party_id), '') || ' '
                            || coalesce((SELECT ref FROM public.reservations WHERE id = c.reservation_id), '')) LIKE '%' || q || '%')
    ), '[]');
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_events(_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.chq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'details', e.details, 'at', e.at,
                                                       'by', (SELECT full_name FROM public.profiles WHERE id = e.actor))
                                    ORDER BY e.at, e.id)
                     FROM public.customer_cheque_events e WHERE e.cheque_id = _id), '[]');
END $function$;

-- totals per status and currency (the page's cards)
CREATE OR REPLACE FUNCTION ops_private.cheques_summary()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE today date := ops_private.hb_today();
BEGIN
  IF NOT ops_private.chq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('status', s.status, 'currency', s.currency, 'count', s.n, 'amount', s.amt,
                                        'week', s.week))
      FROM (SELECT status, currency, count(*) n, sum(amount) amt,
                   sum(amount) FILTER (WHERE status = 'in_hand' AND due_date <= today + 7) week
              FROM public.customer_cheques WHERE ops_private.chq_alive(status) GROUP BY 1, 2) s), '[]');
END $function$;

-- what waits for the GM: early deposits and bounced cheques without a decision
CREATE OR REPLACE FUNCTION ops_private.cheques_gm_queue()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(ops_private.chq_json(c) ORDER BY c.updated_at)
      FROM public.customer_cheques c
     WHERE (c.status = 'bounced' AND c.decision IS NULL) OR (c.status = 'in_hand' AND c.early_status = 'pending')), '[]');
END $function$;

-- ------------------------------------------------------------------ the daily reminder (finance; bounced → GM)
CREATE OR REPLACE FUNCTION ops_private.cheques_notify_due()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE c public.customer_cheques; today date := ops_private.hb_today(); n int := 0; who uuid[]; t text; body text;
BEGIN
  who := ops_private.perm_users('receipts.create');
  IF cardinality(who) = 0 THEN who := ops_private.perm_users('transfers.verify'); END IF;
  FOR c IN SELECT * FROM public.customer_cheques
            WHERE last_alert IS DISTINCT FROM today
              AND ((status = 'in_hand' AND due_date <= today + 3)
                OR (status = 'deposited' AND ops_private.chq_workdays(deposited_on, today) >= 2))
            ORDER BY due_date FOR UPDATE SKIP LOCKED LOOP
    t := CASE WHEN c.status = 'deposited' THEN 'شيك متودع ولسه ما اتصرفش'
              WHEN today > c.due_date + 165 THEN 'شيك قرّب يعدّي 6 شهور — لازم يتودع'
              WHEN c.due_date <= today THEN 'شيك ميعاده جه — اودعه'
              ELSE 'شيك ميعاده بعد ' || (c.due_date - today) || ' يوم' END;
    body := (SELECT name FROM public.parties WHERE id = c.party_id) || ' — ' || c.ref || ' — '
            || to_char(c.amount, 'FM999,999,990.00') || ' ' || c.currency || ' — ' || to_char(c.due_date, 'YYYY-MM-DD');
    PERFORM ops_private.notify(who, NULL, 'booking_update', t, body, '/cheques', c.reservation_id);
    UPDATE public.customer_cheques SET last_alert = today WHERE id = c.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

DO $$ BEGIN
  PERFORM cron.schedule('vx-cheques-due', '20 4 * * *', 'SELECT ops_private.cheques_notify_due()');
EXCEPTION WHEN others THEN RAISE NOTICE 'cron not scheduled: %', SQLERRM;
END $$;

-- ------------------------------------------------------------------ grants + public wrappers
REVOKE ALL ON FUNCTION ops_private.perm_users(text), ops_private.chq_event(uuid, text, text, jsonb),
  ops_private.chq_owed(uuid, uuid, text), ops_private.chq_make_plan(uuid), ops_private.chq_booking_installments(uuid, jsonb, text), ops_private.chq_json(public.customer_cheques),
  ops_private.cheques_notify_due() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.chq_can_register(), ops_private.chq_can_manage(), ops_private.chq_is_gm(),
  ops_private.chq_can_view(), ops_private.chq_alive(text), ops_private.chq_covering(text), ops_private.chq_workdays(date, date) TO authenticated;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ops_private.cheques_register(uuid, uuid, text, jsonb, date, text, text, uuid)',
    'ops_private.cheques_confirm(uuid, boolean, text)',
    'ops_private.cheque_cancel(uuid, text)',
    'ops_private.cheque_request_early(uuid, text)',
    'ops_private.cheque_decide_early(uuid, boolean, text)',
    'ops_private.cheque_deposit(uuid, uuid, date)',
    'ops_private.cheque_clear(uuid, date)',
    'ops_private.cheque_bounce(uuid, text, date)',
    'ops_private.cheque_decide_bounce(uuid, text, text)',
    'ops_private.cheque_return(uuid, text)',
    'ops_private.cheques_list(text, uuid, text)',
    'ops_private.cheque_events(uuid)',
    'ops_private.cheques_summary()',
    'ops_private.cheques_gm_queue()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.cheques_register(_party uuid, _reservation uuid, _currency text, _items jsonb,
  _rest_date date DEFAULT NULL, _rest_way text DEFAULT NULL, _note text DEFAULT '', _replaces uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.cheques_register(_party, _reservation, _currency, _items, _rest_date, _rest_way, _note, _replaces) $$;
CREATE OR REPLACE FUNCTION public.cheques_confirm(_batch uuid, _ok boolean, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheques_confirm(_batch, _ok, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_cancel(_id uuid, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_cancel(_id, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_request_early(_id uuid, _reason text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_request_early(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.cheque_decide_early(_id uuid, _approve boolean, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_decide_early(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_deposit(_id uuid, _account uuid, _date date DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_deposit(_id, _account, _date) $$;
CREATE OR REPLACE FUNCTION public.cheque_clear(_id uuid, _date date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_clear(_id, _date) $$;
CREATE OR REPLACE FUNCTION public.cheque_bounce(_id uuid, _reason text, _date date DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_bounce(_id, _reason, _date) $$;
CREATE OR REPLACE FUNCTION public.cheque_decide_bounce(_id uuid, _decision text, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_decide_bounce(_id, _decision, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_return(_id uuid, _note text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_return(_id, _note) $$;
CREATE OR REPLACE FUNCTION public.cheques_list(_status text DEFAULT '', _party uuid DEFAULT NULL, _q text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.cheques_list(_status, _party, _q) $$;
CREATE OR REPLACE FUNCTION public.cheque_events(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.cheque_events(_id) $$;
CREATE OR REPLACE FUNCTION public.cheques_summary()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.cheques_summary() $$;
CREATE OR REPLACE FUNCTION public.cheques_gm_queue()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.cheques_gm_queue() $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.cheques_register(uuid, uuid, text, jsonb, date, text, text, uuid)',
    'public.cheques_confirm(uuid, boolean, text)',
    'public.cheque_cancel(uuid, text)',
    'public.cheque_request_early(uuid, text)',
    'public.cheque_decide_early(uuid, boolean, text)',
    'public.cheque_deposit(uuid, uuid, date)',
    'public.cheque_clear(uuid, date)',
    'public.cheque_bounce(uuid, text, date)',
    'public.cheque_decide_bounce(uuid, text, text)',
    'public.cheque_return(uuid, text)',
    'public.cheques_list(text, uuid, text)',
    'public.cheque_events(uuid)',
    'public.cheques_summary()',
    'public.cheques_gm_queue()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
