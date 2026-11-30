-- «الشيكات» — phase 2 (owner 2026-11-30, «abd2 fel mar7la tanya»): cheques we give suppliers, our cheque books, and
-- endorsing a customer's cheque to a supplier. Owner's decisions (on screen):
--  • what we owe the supplier goes down only when the cheque CLEARS from the bank (before that «مدفوع بشيك»);
--  • the cheque is made on the cheques page (finance) and the GM approves it there;
--  • our cheque books are registered with their numbers per bank account: the system proposes the next leaf, refuses
--    a number twice and keeps spoiled leaves;
--  • an endorsed customer cheque pays both sides only when the supplier cashes it; if it bounces it comes back to us
--    and both stay as they were (the customer cheque is «bounced» again, for the GM's decision).
-- Books: nothing is posted when a cheque is written. Clearing our cheque posts ONE ordinary supplier payment from the
-- bank (method «شيك»); clearing an endorsed cheque posts the customer's receipt and the supplier's payment through the
-- internal netting account (`NET-<CUR>`, always zero — the same path as «مقاصة»), so bookings, statements and dues
-- move together.

-- ------------------------------------------------------------------ the customer cheque can be «endorsed»
ALTER TABLE public.customer_cheques DROP CONSTRAINT IF EXISTS customer_cheques_status_check,
  ADD CONSTRAINT customer_cheques_status_check CHECK (status IN ('registered', 'in_hand', 'deposited', 'endorsed', 'cleared',
                                                                'bounced', 'legal', 'returned', 'cancelled'));
ALTER TABLE public.customer_cheques ADD COLUMN IF NOT EXISTS endorsed_to uuid;

-- an endorsed cheque still covers the customer's debt (it is not cashed yet)
CREATE OR REPLACE FUNCTION ops_private.chq_alive(_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT _status IN ('registered', 'in_hand', 'deposited', 'endorsed', 'bounced', 'legal') $$;
CREATE OR REPLACE FUNCTION ops_private.chq_covering(_status text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$ SELECT _status IN ('registered', 'in_hand', 'deposited', 'endorsed') $$;

-- ------------------------------------------------------------------ tables
CREATE TABLE IF NOT EXISTS public.cheque_books (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES public.cash_accounts(id),
  first_no bigint NOT NULL CHECK (first_no >= 0),
  last_no bigint NOT NULL,
  digits int NOT NULL DEFAULT 0 CHECK (digits BETWEEN 0 AND 20),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'closed')),
  closed_note text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid DEFAULT auth.uid(),
  CHECK (last_no >= first_no AND last_no - first_no < 1000)
);

CREATE TABLE IF NOT EXISTS public.cheque_leaf_voids (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  book_id uuid NOT NULL REFERENCES public.cheque_books(id),
  leaf bigint NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 300),
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  by_user uuid DEFAULT auth.uid(),
  UNIQUE (book_id, leaf)
);

CREATE TABLE IF NOT EXISTS public.supplier_cheques (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  kind text NOT NULL CHECK (kind IN ('own', 'endorsed')),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  account_id uuid REFERENCES public.cash_accounts(id),
  book_id uuid REFERENCES public.cheque_books(id),
  leaf bigint,
  cheque_no text NOT NULL,
  bank_name text NOT NULL DEFAULT '',
  due_date date NOT NULL,
  payee text NOT NULL DEFAULT '' CHECK (length(payee) <= 120),
  customer_cheque_id uuid REFERENCES public.customer_cheques(id),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 500),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'issued', 'cleared', 'bounced', 'cancelled', 'rejected')),
  decided_by uuid,
  decided_at timestamptz,
  decision_note text,
  cleared_on date,
  document_id uuid REFERENCES public.fin_documents(id),
  clear_key uuid NOT NULL DEFAULT gen_random_uuid(),
  status_note text,
  last_alert date,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK ((kind = 'own') = (account_id IS NOT NULL AND book_id IS NOT NULL AND leaf IS NOT NULL)),
  CHECK ((kind = 'endorsed') = (customer_cheque_id IS NOT NULL))
);
-- one leaf once (a refused request frees it); one live endorsement per customer cheque
CREATE UNIQUE INDEX IF NOT EXISTS supplier_cheques_leaf ON public.supplier_cheques (book_id, leaf) WHERE status <> 'rejected';
CREATE UNIQUE INDEX IF NOT EXISTS supplier_cheques_endorsed ON public.supplier_cheques (customer_cheque_id)
  WHERE status IN ('pending', 'issued');
CREATE INDEX IF NOT EXISTS supplier_cheques_party ON public.supplier_cheques (party_id, currency, status);

CREATE TABLE IF NOT EXISTS public.supplier_cheque_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  cheque_id uuid NOT NULL REFERENCES public.supplier_cheques(id),
  event text NOT NULL,
  note text NOT NULL DEFAULT '',
  details jsonb NOT NULL DEFAULT '{}',
  actor uuid DEFAULT auth.uid(),
  at timestamptz NOT NULL DEFAULT clock_timestamp()
);

ALTER TABLE public.cheque_books ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cheque_leaf_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_cheques ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_cheque_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cheque_books, public.cheque_leaf_voids, public.supplier_cheques, public.supplier_cheque_events
  FROM anon, authenticated;

-- ------------------------------------------------------------------ who
CREATE OR REPLACE FUNCTION ops_private.scq_can_manage() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT public.access_can('supplier_payments.create') $$;
CREATE OR REPLACE FUNCTION ops_private.scq_can_view() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$ SELECT ops_private.scq_can_manage() OR ops_private.chq_is_gm() OR public.access_can('finance.view') $$;

CREATE OR REPLACE FUNCTION ops_private.scq_event(_cheque uuid, _event text, _note text, _details jsonb)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public'
AS $$
  INSERT INTO public.supplier_cheque_events(cheque_id, event, note, details)
  VALUES (_cheque, _event, left(btrim(coalesce(_note, '')), 1000), coalesce(_details, '{}'))
$$;

CREATE OR REPLACE FUNCTION ops_private.scq_leaf_text(_b public.cheque_books, _leaf bigint) RETURNS text
LANGUAGE sql IMMUTABLE AS $$ SELECT lpad(_leaf::text, greatest(_b.digits, length(_leaf::text)), '0') $$;

-- the first free leaf of a book (not written on, not spoiled), or null when it is used up
CREATE OR REPLACE FUNCTION ops_private.scq_next_leaf(_book uuid) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT g.n FROM public.cheque_books b, generate_series(b.first_no, b.last_no) g(n)
   WHERE b.id = _book
     AND NOT EXISTS (SELECT 1 FROM public.supplier_cheques s WHERE s.book_id = b.id AND s.leaf = g.n AND s.status <> 'rejected')
     AND NOT EXISTS (SELECT 1 FROM public.cheque_leaf_voids v WHERE v.book_id = b.id AND v.leaf = g.n)
   ORDER BY g.n LIMIT 1
$$;

-- ------------------------------------------------------------------ cheque books (finance)
CREATE OR REPLACE FUNCTION ops_private.cheque_book_add(_account uuid, _first text, _last text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE a public.cash_accounts; f bigint; l bigint; b uuid;
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'دفاتر الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = _account;
  IF a.id IS NULL OR NOT a.is_active OR a.kind <> 'bank' OR a.code LIKE 'NET-%' THEN
    RAISE EXCEPTION 'اختار حساب البنك بتاع الدفتر' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_first, '')) !~ '^\d{1,18}$' OR btrim(coalesce(_last, '')) !~ '^\d{1,18}$' THEN
    RAISE EXCEPTION 'اكتب أول وآخر رقم في الدفتر (أرقام بس)' USING ERRCODE = '22023';
  END IF;
  f := btrim(_first)::bigint; l := btrim(_last)::bigint;
  IF l < f THEN RAISE EXCEPTION 'آخر رقم لازم يكون بعد أول رقم' USING ERRCODE = '22023'; END IF;
  IF l - f >= 1000 THEN RAISE EXCEPTION 'الدفتر الواحد أقصاه 1000 ورقة' USING ERRCODE = '22023'; END IF;
  PERFORM 1 FROM public.cash_accounts WHERE id = a.id FOR UPDATE;
  IF EXISTS (SELECT 1 FROM public.cheque_books x WHERE x.account_id = a.id AND x.first_no <= l AND x.last_no >= f) THEN
    RAISE EXCEPTION 'الأرقام دي داخلة في دفتر متسجل قبل كده على نفس الحساب' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.cheque_books(account_id, first_no, last_no, digits, note)
  VALUES (a.id, f, l, length(btrim(_first)), left(btrim(coalesce(_note, '')), 300)) RETURNING id INTO b;
  RETURN jsonb_build_object('id', b, 'leaves', l - f + 1);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_book_close(_book uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'دفاتر الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  UPDATE public.cheque_books SET status = 'closed', closed_note = left(btrim(_note), 300) WHERE id = _book AND status = 'active';
  IF NOT FOUND THEN RAISE EXCEPTION 'الدفتر مش موجود أو مقفول' USING ERRCODE = '23514'; END IF;
END $function$;

-- a spoiled leaf (written wrong, torn): kept, never used
CREATE OR REPLACE FUNCTION ops_private.cheque_leaf_void(_book uuid, _leaf text, _reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.cheque_books; n bigint;
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'دفاتر الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO b FROM public.cheque_books WHERE id = _book FOR UPDATE;
  IF b.id IS NULL THEN RAISE EXCEPTION 'الدفتر مش موجود' USING ERRCODE = '23503'; END IF;
  IF btrim(coalesce(_leaf, '')) !~ '^\d{1,18}$' THEN RAISE EXCEPTION 'اكتب رقم الورقة' USING ERRCODE = '22023'; END IF;
  n := btrim(_leaf)::bigint;
  IF n < b.first_no OR n > b.last_no THEN RAISE EXCEPTION 'الرقم ده مش في الدفتر' USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_reason, '')) = '' THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.supplier_cheques WHERE book_id = b.id AND leaf = n AND status <> 'rejected') THEN
    RAISE EXCEPTION 'الورقة دي عليها شيك — الغي الشيك نفسه' USING ERRCODE = '23514';
  END IF;
  INSERT INTO public.cheque_leaf_voids(book_id, leaf, reason) VALUES (b.id, n, left(btrim(_reason), 300))
  ON CONFLICT (book_id, leaf) DO NOTHING;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.cheque_books_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.scq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', b.id, 'account_id', b.account_id, 'account', a.name, 'currency', a.currency, 'first', ops_private.scq_leaf_text(b, b.first_no),
      'last', ops_private.scq_leaf_text(b, b.last_no), 'leaves', b.last_no - b.first_no + 1, 'status', b.status, 'note', b.note,
      'used', (SELECT count(*) FROM public.supplier_cheques s WHERE s.book_id = b.id AND s.status <> 'rejected'),
      'voided', (SELECT count(*) FROM public.cheque_leaf_voids v WHERE v.book_id = b.id),
      'voids', coalesce((SELECT jsonb_agg(jsonb_build_object('leaf', ops_private.scq_leaf_text(b, v.leaf), 'reason', v.reason, 'at', v.at) ORDER BY v.leaf)
                           FROM public.cheque_leaf_voids v WHERE v.book_id = b.id), '[]'),
      'next', (SELECT ops_private.scq_leaf_text(b, ops_private.scq_next_leaf(b.id))),
      -- the account: its confirmed balance and what our cheques not cleared yet will take from it
      'balance', fin_private.account_balance(a.id),
      'outstanding', (SELECT coalesce(sum(s.amount), 0) FROM public.supplier_cheques s
                       WHERE s.account_id = a.id AND s.kind = 'own' AND s.status IN ('pending', 'issued')))
      ORDER BY a.name, b.status, b.first_no)
      FROM public.cheque_books b JOIN public.cash_accounts a ON a.id = b.account_id), '[]');
END $function$;

-- ------------------------------------------------------------------ how much may still be paid by cheque
-- what we still owe the supplier on that booking (or on all his bookings), less the live cheques for it
CREATE OR REPLACE FUNCTION ops_private.scq_room(_party uuid, _reservation uuid, _currency text, _except uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE owed numeric; live numeric; all_owed numeric; all_live numeric;
BEGIN
  -- live = our cheques not cleared + supplier-deposit transfer requests still open (never pay the same money twice)
  SELECT coalesce(sum(o.owed), 0) INTO all_owed FROM ops_private.supplier_open_dues(_party, _currency) o;
  SELECT coalesce(sum(amount), 0) INTO all_live FROM public.supplier_cheques
   WHERE party_id = _party AND currency = _currency AND status IN ('pending', 'issued') AND id IS DISTINCT FROM _except;
  all_live := all_live + coalesce((SELECT sum(t.amount) FROM public.transfer_requests t
                                    WHERE t.purpose = 'supplier_deposit' AND t.party_id = _party AND t.currency = _currency
                                      AND t.status IN ('pending', 'approved')), 0);
  IF _reservation IS NULL THEN RETURN greatest(0, all_owed - all_live); END IF;
  SELECT coalesce(sum(o.owed), 0) INTO owed FROM ops_private.supplier_open_dues(_party, _currency) o
   WHERE o.reservation_id = _reservation;
  SELECT coalesce(sum(amount), 0) INTO live FROM public.supplier_cheques
   WHERE party_id = _party AND currency = _currency AND reservation_id = _reservation AND status IN ('pending', 'issued')
     AND id IS DISTINCT FROM _except;
  live := live + coalesce((SELECT sum(t.amount) FROM public.transfer_requests t
                            WHERE t.purpose = 'supplier_deposit' AND t.party_id = _party AND t.currency = _currency
                              AND t.reservation_id = _reservation AND t.status IN ('pending', 'approved')), 0);
  RETURN greatest(0, least(owed - live, all_owed - all_live));
END $function$;

-- what can be paid to this supplier: per booking and per currency (the dialog)
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_targets(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE cur text; out jsonb := '[]'; whole jsonb := '{}';
BEGIN
  IF NOT (ops_private.scq_can_manage() OR ops_private.chq_is_gm()) THEN RETURN '[]'; END IF;
  FOR cur IN SELECT code FROM public.currencies LOOP
    out := out || coalesce((
      SELECT jsonb_agg(jsonb_build_object('reservation', o.reservation_id, 'ref', o.ref, 'currency', cur, 'owed', o.owed,
                                          'room', ops_private.scq_room(_party, o.reservation_id, cur, NULL)))
        FROM ops_private.supplier_open_dues(_party, cur) o WHERE o.owed > 0.009), '[]');
    whole := whole || jsonb_build_object(cur, ops_private.scq_room(_party, NULL, cur, NULL));
  END LOOP;
  RETURN jsonb_build_object('name', (SELECT name FROM public.parties WHERE id = _party), 'items', out, 'whole', whole);
END $function$;

-- ------------------------------------------------------------------ our cheque to a supplier (finance → GM)
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_issue(_party uuid, _reservation uuid, _book uuid, _leaf text,
                                                            _amount numeric, _due date, _payee text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.parties; b public.cheque_books; a public.cash_accounts; n bigint; amt numeric := round(coalesce(_amount, 0), 2);
        room numeric; id_ uuid; ref_ text; today date := ops_private.hb_today();
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'شيكات الموردين للحسابات' USING ERRCODE = '42501'; END IF;
  p := fin_private.lock_party(_party, 'supplier');
  SELECT * INTO b FROM public.cheque_books WHERE id = _book FOR UPDATE;
  IF b.id IS NULL OR b.status <> 'active' THEN RAISE EXCEPTION 'اختار دفتر شيكات شغال' USING ERRCODE = '23514'; END IF;
  SELECT * INTO a FROM public.cash_accounts WHERE id = b.account_id;
  IF NOT a.is_active THEN RAISE EXCEPTION 'حساب البنك بتاع الدفتر موقوف' USING ERRCODE = '23514'; END IF;
  IF _reservation IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ops_private.supplier_open_dues(p.id, a.currency::text) o
                                               WHERE o.reservation_id = _reservation) THEN
    RAISE EXCEPTION 'مفيش فلوس علينا للمورد ده على الحجز ده بعملة الحساب' USING ERRCODE = '23514';
  END IF;
  IF btrim(coalesce(_leaf, '')) = '' THEN n := ops_private.scq_next_leaf(b.id);
  ELSIF btrim(_leaf) ~ '^\d{1,18}$' THEN n := btrim(_leaf)::bigint;
  ELSE RAISE EXCEPTION 'رقم الشيك أرقام بس' USING ERRCODE = '22023';
  END IF;
  IF n IS NULL THEN RAISE EXCEPTION 'الدفتر خلص — سجّل دفتر جديد' USING ERRCODE = '23514'; END IF;
  IF n < b.first_no OR n > b.last_no THEN RAISE EXCEPTION 'الرقم ده مش في الدفتر' USING ERRCODE = '23514'; END IF;
  IF EXISTS (SELECT 1 FROM public.cheque_leaf_voids WHERE book_id = b.id AND leaf = n) THEN
    RAISE EXCEPTION 'الورقة دي اتلغت قبل كده' USING ERRCODE = '23514';
  END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '22023'; END IF;
  IF _due IS NULL OR _due < today - 30 OR _due > today + 1100 THEN
    RAISE EXCEPTION 'اكتب تاريخ الشيك صح' USING ERRCODE = '22023';
  END IF;
  room := ops_private.scq_room(p.id, _reservation, a.currency::text, NULL);
  IF amt > room + 0.009 THEN
    RAISE EXCEPTION 'الشيك (% %) أكتر من اللي لسه علينا للمورد (% %)', amt, a.currency, room, a.currency USING ERRCODE = '23514';
  END IF;
  ref_ := fin_private.next_ref('SCQ');
  BEGIN
    INSERT INTO public.supplier_cheques(ref, kind, party_id, reservation_id, currency, amount, account_id, book_id, leaf,
                                        cheque_no, bank_name, due_date, payee, note)
    VALUES (ref_, 'own', p.id, _reservation, a.currency::text, amt, a.id, b.id, n, ops_private.scq_leaf_text(b, n), a.name,
            _due, left(btrim(coalesce(nullif(_payee, ''), p.name)), 120), left(btrim(coalesce(_note, '')), 500))
    RETURNING id INTO id_;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'الشيك رقم % من الدفتر ده اتكتب قبل كده', ops_private.scq_leaf_text(b, n) USING ERRCODE = '23505';
  END;
  PERFORM ops_private.scq_event(id_, 'requested', _note, '{}');
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update', 'شيك لمورد مستني موافقتك',
    p.name || ' — ' || to_char(amt, 'FM999,999,990.00') || ' ' || a.currency || ' — شيك ' || ops_private.scq_leaf_text(b, n),
    '/gm-desk', _reservation);
  RETURN jsonb_build_object('id', id_, 'ref', ref_, 'cheque_no', ops_private.scq_leaf_text(b, n));
END $function$;

-- ------------------------------------------------------------------ endorse a customer's cheque to a supplier
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_endorse(_customer_cheque uuid, _party uuid, _reservation uuid, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE p public.parties; c public.customer_cheques; room numeric; id_ uuid; ref_ text;
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'تظهير الشيكات للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _customer_cheque;
  IF c.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  -- two parties: lock them in id order (never a deadlock with the other side)
  IF c.party_id < _party THEN PERFORM fin_private.lock_party(c.party_id, NULL); p := fin_private.lock_party(_party, 'supplier');
  ELSE p := fin_private.lock_party(_party, 'supplier'); PERFORM fin_private.lock_party(c.party_id, NULL);
  END IF;
  SELECT * INTO c FROM public.customer_cheques WHERE id = _customer_cheque FOR UPDATE;
  IF c.status <> 'in_hand' THEN RAISE EXCEPTION 'الشيك لازم يكون في الحافظة عشان يتظهّر' USING ERRCODE = '23514'; END IF;
  IF c.party_id = p.id THEN RAISE EXCEPTION 'ما ينفعش تظهّر شيك العميل لنفسه' USING ERRCODE = '23514'; END IF;
  IF ops_private.hb_today() > c.due_date + 165 THEN
    RAISE EXCEPTION 'الشيك قرّب يعدّي 6 شهور — اودعه بدل ما تظهّره' USING ERRCODE = '23514';
  END IF;
  IF _reservation IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ops_private.supplier_open_dues(p.id, c.currency) o
                                               WHERE o.reservation_id = _reservation) THEN
    RAISE EXCEPTION 'مفيش فلوس علينا للمورد ده على الحجز ده بعملة الشيك' USING ERRCODE = '23514';
  END IF;
  room := ops_private.scq_room(p.id, _reservation, c.currency, NULL);
  IF c.amount > room + 0.009 THEN
    RAISE EXCEPTION 'الشيك (% %) أكتر من اللي لسه علينا للمورد (% %)', c.amount, c.currency, room, c.currency USING ERRCODE = '23514';
  END IF;
  ref_ := fin_private.next_ref('SCQ');
  BEGIN
    INSERT INTO public.supplier_cheques(ref, kind, party_id, reservation_id, currency, amount, cheque_no, bank_name, due_date,
                                        payee, customer_cheque_id, note)
    VALUES (ref_, 'endorsed', p.id, _reservation, c.currency, c.amount, c.cheque_no, c.bank_name, c.due_date, p.name, c.id,
            left(btrim(coalesce(_note, '')), 500))
    RETURNING id INTO id_;
  EXCEPTION WHEN unique_violation THEN
    RAISE EXCEPTION 'الشيك ده فيه طلب تظهير قبل كده' USING ERRCODE = '23505';
  END;
  -- it leaves the wallet at once: nobody deposits, returns or asks early for it while the GM decides
  UPDATE public.customer_cheques SET status = 'endorsed', endorsed_to = id_, early_status = NULL,
         status_note = 'مستني موافقة المدير على التظهير لـ ' || p.name, updated_at = clock_timestamp()
   WHERE id = c.id;
  PERFORM ops_private.scq_event(id_, 'requested', _note, jsonb_build_object('customer_cheque', c.ref));
  PERFORM ops_private.chq_event(c.id, 'endorse_requested', _note, jsonb_build_object('supplier', p.name, 'ref', ref_));
  PERFORM ops_private.notify(ops_private.gm_users(), auth.uid(), 'booking_update', 'تظهير شيك لمورد مستني موافقتك',
    (SELECT name FROM public.parties WHERE id = c.party_id) || ' ← ' || p.name || ' — '
      || to_char(c.amount, 'FM999,999,990.00') || ' ' || c.currency || ' — شيك ' || c.cheque_no, '/gm-desk', _reservation);
  RETURN jsonb_build_object('id', id_, 'ref', ref_);
END $function$;

-- ------------------------------------------------------------------ the GM decides
CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_decide(_id uuid, _approve boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; c public.customer_cheques;
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RAISE EXCEPTION 'شيكات الموردين بموافقة المدير العام' USING ERRCODE = '42501'; END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'موافق ولا لأ؟' USING ERRCODE = '22023'; END IF;
  IF NOT _approve AND btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '22023'; END IF;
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
  IF s.status <> 'pending' THEN RAISE EXCEPTION 'الشيك ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  IF s.kind = 'endorsed' THEN SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id FOR UPDATE; END IF;
  IF _approve THEN
    -- still within what we owe (dues may have moved since the request)
    IF s.amount > ops_private.scq_room(s.party_id, s.reservation_id, s.currency, s.id) + 0.009 THEN
      RAISE EXCEPTION 'الشيك بقى أكتر من اللي لسه علينا للمورد — ارفضه' USING ERRCODE = '23514';
    END IF;
    IF s.kind = 'endorsed' THEN
      IF c.status <> 'endorsed' OR c.endorsed_to IS DISTINCT FROM s.id THEN
        RAISE EXCEPTION 'شيك العميل ما بقاش مستني التظهير ده — ارفضه' USING ERRCODE = '23514';
      END IF;
      UPDATE public.customer_cheques SET status_note = 'مظهّر لـ ' || (SELECT name FROM public.parties WHERE id = s.party_id),
             updated_at = clock_timestamp() WHERE id = c.id;
      PERFORM ops_private.chq_event(c.id, 'endorsed', _note, jsonb_build_object('supplier_cheque', s.ref));
    END IF;
  ELSIF s.kind = 'endorsed' AND c.status = 'endorsed' AND c.endorsed_to = s.id THEN
    -- refused: the customer cheque goes back to the wallet
    UPDATE public.customer_cheques SET status = 'in_hand', endorsed_to = NULL, status_note = NULL, updated_at = clock_timestamp()
     WHERE id = c.id;
    PERFORM ops_private.chq_event(c.id, 'endorse_refused', _note, jsonb_build_object('supplier_cheque', s.ref));
  END IF;
  UPDATE public.supplier_cheques SET status = CASE WHEN _approve THEN 'issued' ELSE 'rejected' END, decided_by = auth.uid(),
         decided_at = now(), decision_note = left(btrim(coalesce(_note, '')), 500), updated_at = clock_timestamp()
   WHERE id = _id;
  PERFORM ops_private.scq_event(_id, CASE WHEN _approve THEN 'approved' ELSE 'rejected' END, _note, '{}');
  PERFORM ops_private.notify(ARRAY[s.created_by], auth.uid(), 'booking_update',
    CASE WHEN _approve THEN 'المدير وافق على شيك المورد' ELSE 'المدير رفض شيك المورد' END,
    s.ref || ' — ' || (SELECT name FROM public.parties WHERE id = s.party_id)
      || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END, '/cheques', s.reservation_id);
END $function$;

-- ------------------------------------------------------------------ cleared (the supplier cashed it)
CREATE OR REPLACE FUNCTION ops_private.scq_pay_supplier(_doc public.fin_documents, _party uuid, _reservation uuid, _note text)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
-- the supplier payment goes on the cheque's booking first, then his other open bookings oldest first; what is left
-- stays as our balance with him (like any supplier payment)
DECLARE left_ numeric := _doc.amount; take numeric; o record; d public.fin_documents := _doc;
BEGIN
  IF _reservation IS NOT NULL THEN
    SELECT x.owed INTO take FROM ops_private.supplier_open_dues(_party, _doc.currency) x WHERE x.reservation_id = _reservation;
    take := least(left_, coalesce(take, 0));
    IF take > 0.005 THEN
      PERFORM fin_private.alloc(d, _reservation, take, _note);
      left_ := left_ - take;
    END IF;
  END IF;
  FOR o IN SELECT * FROM ops_private.supplier_open_dues(_party, _doc.currency) LOOP
    EXIT WHEN left_ <= 0.005;
    CONTINUE WHEN o.reservation_id IS NULL OR o.reservation_id IS NOT DISTINCT FROM _reservation;
    take := least(left_, o.owed);
    CONTINUE WHEN take <= 0.005;
    SELECT * INTO d FROM public.fin_documents WHERE id = _doc.id;
    PERFORM fin_private.alloc(d, o.reservation_id, take, _note);
    left_ := left_ - take;
  END LOOP;
  RETURN left_;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_clear(_id uuid, _date date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; c public.customer_cheques; a public.cash_accounts; net public.cash_accounts;
        m public.payment_methods; sp public.fin_documents; rc public.fin_documents; dt date := coalesce(_date, ops_private.hb_today());
        left_ numeric; take numeric; o record; why text;
BEGIN
  IF NOT ops_private.scq_can_manage() THEN RAISE EXCEPTION 'صرف شيكات الموردين للحسابات' USING ERRCODE = '42501'; END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id;
  IF s.id IS NULL THEN RAISE EXCEPTION 'الشيك مش موجود' USING ERRCODE = '23503'; END IF;
  IF s.kind = 'endorsed' THEN SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id; END IF;
  -- lock order: parties (id order) → cheque → reservation → account
  IF c.id IS NOT NULL AND c.party_id < s.party_id THEN
    PERFORM fin_private.lock_party(c.party_id, NULL); PERFORM fin_private.lock_party(s.party_id, NULL);
  ELSE
    PERFORM fin_private.lock_party(s.party_id, NULL);
    IF c.id IS NOT NULL THEN PERFORM fin_private.lock_party(c.party_id, NULL); END IF;
  END IF;
  SELECT * INTO s FROM public.supplier_cheques WHERE id = _id FOR UPDATE;
  IF s.status = 'cleared' AND s.document_id IS NOT NULL THEN
    RETURN jsonb_build_object('document', (SELECT ref FROM public.fin_documents WHERE id = s.document_id), 'again', true);
  END IF;
  IF s.status <> 'issued' THEN RAISE EXCEPTION 'الشيك لازم يكون اتسلّم للمورد عشان يتصرف' USING ERRCODE = '23514'; END IF;
  IF s.kind = 'endorsed' THEN
    SELECT * INTO c FROM public.customer_cheques WHERE id = s.customer_cheque_id FOR UPDATE;
    IF c.status <> 'endorsed' OR c.endorsed_to IS DISTINCT FROM s.id THEN
      RAISE EXCEPTION 'شيك العميل مش مظهّر للمورد ده' USING ERRCODE = '23514';
    END IF;
    IF c.crossed AND dt < c.due_date THEN
      RAISE EXCEPTION 'شيك العميل مسطّر — ما بيتصرفش قبل تاريخه (%)', c.due_date USING ERRCODE = '22023';
    END IF;
  END IF;
  IF dt > ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ الصرف لسه ماجاش' USING ERRCODE = '22023'; END IF;
  IF dt < s.created_at::date - 1 THEN RAISE EXCEPTION 'تاريخ الصرف قبل ما الشيك يتكتب' USING ERRCODE = '22023'; END IF;
  IF c.reservation_id IS NOT NULL THEN PERFORM 1 FROM public.reservations WHERE id = c.reservation_id FOR UPDATE; END IF;
  IF s.reservation_id IS NOT NULL THEN PERFORM 1 FROM public.reservations WHERE id = s.reservation_id FOR UPDATE; END IF;
  SELECT * INTO m FROM public.payment_methods WHERE code = 'cheque';
  why := 'شيك ' || s.cheque_no || ' (' || s.ref || ')';
  PERFORM set_config('vx.sys_alloc', 'on', true);
  IF s.kind = 'own' THEN
    a := fin_private.lock_account(s.account_id);
    sp := fin_private.insert_doc(s.clear_key, 'supplier_payment', 'posted', s.party_id, NULL, a.id, NULL, m.id, a.currency,
                                 s.amount, dt, 'شيك ' || s.cheque_no, s.payee,
                                 btrim('دفع بشيك ' || s.cheque_no || ' — ' || a.name || ' (' || s.ref || ')'), '', '[]', NULL);
    -- refused if the account doesn't hold the money (fin_private.move): the cheque stays «issued»
    PERFORM fin_private.move(sp.id, a, (-1)::smallint, sp.amount, sp.doc_date);
    PERFORM ops_private.scq_pay_supplier(sp, s.party_id, s.reservation_id, why);
  ELSE
    net := ops_private.net_account(s.currency);
    -- the customer paid (his cheque was cashed by the supplier) …
    rc := fin_private.insert_doc(c.clear_key, 'receipt', 'posted', c.party_id, NULL, net.id, NULL, m.id, net.currency, c.amount, dt,
                                 c.ref || ' #' || c.cheque_no, nullif(c.drawer_name, ''),
                                 btrim('سداد مديونية — شيك ' || c.cheque_no || ' — ' || c.bank_name || ' (' || c.ref || ') مظهّر لـ '
                                       || (SELECT name FROM public.parties WHERE id = s.party_id)), '', '[]', NULL);
    PERFORM fin_private.move(rc.id, net, 1::smallint, rc.amount, rc.doc_date);
    left_ := rc.amount;
    IF c.reservation_id IS NOT NULL THEN
      SELECT x.owed INTO take FROM ops_private.customer_open_dues(c.party_id, c.currency) x WHERE x.reservation_id = c.reservation_id;
      take := least(left_, coalesce(take, 0));
      IF take > 0.005 THEN
        PERFORM fin_private.alloc(rc, c.reservation_id, take, 'شيك ' || c.cheque_no || ' (' || c.ref || ')');
        left_ := left_ - take;
        PERFORM ops_private.res_event(c.reservation_id, 'cheque_cleared', NULL, NULL, 'شيك ' || c.cheque_no || ' (مظهّر)',
          jsonb_build_object('amount', take, 'currency', c.currency, 'document', rc.ref, 'cheque', c.ref));
      END IF;
    END IF;
    FOR o IN SELECT * FROM ops_private.customer_open_dues(c.party_id, c.currency) LOOP
      EXIT WHEN left_ <= 0.005;
      CONTINUE WHEN o.reservation_id IS NULL OR o.reservation_id IS NOT DISTINCT FROM c.reservation_id;
      take := least(left_, o.owed);
      CONTINUE WHEN take <= 0.005;
      SELECT * INTO rc FROM public.fin_documents WHERE id = rc.id;
      PERFORM fin_private.alloc(rc, o.reservation_id, take, 'شيك ' || c.cheque_no || ' (' || c.ref || ')');
      left_ := left_ - take;
    END LOOP;
    INSERT INTO public.customer_payment_purpose(document_id, purpose, applied_at, applied_amount)
    VALUES (rc.id, 'debt', now(), round(rc.amount - left_, 2)) ON CONFLICT (document_id) DO NOTHING;
    UPDATE public.customer_cheques SET status = 'cleared', cleared_on = dt, receipt_document_id = rc.id, status_note = NULL,
           updated_at = clock_timestamp() WHERE id = c.id;
    PERFORM ops_private.chq_event(c.id, 'cleared', 'اتصرف عند المورد', jsonb_build_object('document', rc.ref, 'date', dt, 'supplier_cheque', s.ref));
    -- … and with the same money we paid the supplier
    SELECT * INTO net FROM public.cash_accounts WHERE id = net.id;
    sp := fin_private.insert_doc(s.clear_key, 'supplier_payment', 'posted', s.party_id, NULL, net.id, NULL, m.id, net.currency,
                                 s.amount, dt, 'شيك ' || s.cheque_no, s.payee,
                                 btrim('تظهير شيك العميل ' || c.cheque_no || ' — ' || c.bank_name || ' (' || c.ref || ')'), '', '[]', NULL);
    PERFORM fin_private.move(sp.id, net, (-1)::smallint, sp.amount, sp.doc_date);
    PERFORM ops_private.scq_pay_supplier(sp, s.party_id, s.reservation_id, why);
  END IF;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.supplier_cheques SET status = 'cleared', cleared_on = dt, document_id = sp.id, status_note = NULL,
         updated_at = clock_timestamp() WHERE id = _id;
  PERFORM ops_private.scq_event(_id, 'cleared', '', jsonb_build_object('document', sp.ref, 'date', dt));
  RETURN jsonb_build_object('document', sp.ref, 'receipt', rc.ref, 'amount', s.amount);
END $function$;

-- the bank refused it (ours: no balance; endorsed: the customer's cheque bounced at the supplier) → nothing paid;
-- an endorsed cheque comes back to us as a bounced customer cheque, for the GM's decision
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
  UPDATE public.supplier_cheques SET status = 'bounced', status_note = left(btrim(_reason), 500), updated_at = clock_timestamp()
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
    CASE WHEN s.kind = 'endorsed' THEN 'شيك عميل مظهّر ارتد عند المورد — مستني قرارك' ELSE 'شيك لمورد ارتد من بنكنا' END,
    (SELECT name FROM public.parties WHERE id = s.party_id) || ' — ' || s.ref || ' — '
      || to_char(s.amount, 'FM999,999,990.00') || ' ' || s.currency || ' — ' || btrim(_reason), '/gm-desk', s.reservation_id);
END $function$;

-- cancelled before it is cashed: a request (the leaf stays used — it may be written), or a cheque the supplier gave
-- back / lost; an endorsed customer cheque comes back to the wallet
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
  IF s.status NOT IN ('pending', 'issued', 'bounced') THEN RAISE EXCEPTION 'الشيك ده ما ينفعش يتلغي' USING ERRCODE = '23514'; END IF;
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

-- ------------------------------------------------------------------ reading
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
    'days', s.due_date - ops_private.hb_today(),
    'alert', CASE WHEN s.status = 'pending' THEN 'to_approve'
                  WHEN s.status = 'issued' AND s.kind = 'own' AND s.due_date <= ops_private.hb_today() + 3 THEN 'fund_it'
                  WHEN s.status = 'bounced' THEN 'bounced' ELSE NULL END)
$$;

-- _status: '' = live (pending / issued / bounced), 'all', or one status
CREATE OR REPLACE FUNCTION ops_private.supplier_cheques_list(_status text, _party uuid, _q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE q text := lower(btrim(coalesce(_q, ''))); st text := coalesce(_status, '');
BEGIN
  IF NOT ops_private.scq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(ops_private.scq_json(s) ORDER BY
             CASE s.status WHEN 'bounced' THEN 0 WHEN 'pending' THEN 1 WHEN 'issued' THEN 2 ELSE 3 END, s.due_date, s.ref)
      FROM public.supplier_cheques s
     WHERE (_party IS NULL OR s.party_id = _party)
       AND (st = 'all' OR (st = '' AND s.status IN ('pending', 'issued', 'bounced')) OR s.status = st)
       AND (q = '' OR lower(s.ref || ' ' || s.cheque_no || ' ' || s.bank_name || ' ' || s.payee || ' '
                            || coalesce((SELECT name FROM public.parties WHERE id = s.party_id), '') || ' '
                            || coalesce((SELECT ref FROM public.reservations WHERE id = s.reservation_id), '')) LIKE '%' || q || '%')
    ), '[]');
END $function$;

CREATE OR REPLACE FUNCTION ops_private.supplier_cheque_events(_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.scq_can_view() THEN RETURN '[]'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('event', e.event, 'note', e.note, 'details', e.details, 'at', e.at,
                                                       'by', (SELECT full_name FROM public.profiles WHERE id = e.actor))
                                    ORDER BY e.at, e.id)
                     FROM public.supplier_cheque_events e WHERE e.cheque_id = _id), '[]');
END $function$;

CREATE OR REPLACE FUNCTION ops_private.supplier_cheques_gm_queue()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.chq_is_gm() THEN RETURN '[]'; END IF;
  RETURN coalesce((SELECT jsonb_agg(ops_private.scq_json(s) ORDER BY s.created_at)
                     FROM public.supplier_cheques s WHERE s.status = 'pending'), '[]');
END $function$;

-- ------------------------------------------------------------------ the plan of a customer's target counts endorsed cheques
-- (same as 20261130080000 with 'endorsed' among the cheques still to cash)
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
              AND reservation_id IS NOT DISTINCT FROM _reservation AND status IN ('in_hand', 'deposited', 'endorsed')
            ORDER BY due_date, ref LOOP
    items := items || jsonb_build_object('date', greatest(c.due_date, today), 'amount', c.amount, 'way', 'transfer',
                                         'note', left('شيك ' || c.cheque_no || ' — ' || c.bank_name, 200));
    tot := tot + c.amount; last_d := greatest(c.due_date, today);
  END LOOP;
  IF _reservation IS NULL THEN
    owed := ops_private.chq_owed(_party, NULL, _currency);
  ELSE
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

-- ------------------------------------------------------------------ the daily reminder: our cheques whose date comes
CREATE OR REPLACE FUNCTION ops_private.supplier_cheques_notify_due()
RETURNS int LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE s public.supplier_cheques; today date := ops_private.hb_today(); n int := 0; who uuid[];
BEGIN
  who := ops_private.perm_users('supplier_payments.create');
  FOR s IN SELECT * FROM public.supplier_cheques
            WHERE kind = 'own' AND status = 'issued' AND due_date <= today + 3 AND last_alert IS DISTINCT FROM today
            ORDER BY due_date FOR UPDATE SKIP LOCKED LOOP
    PERFORM ops_private.notify(who, NULL, 'booking_update',
      CASE WHEN s.due_date <= today THEN 'شيك لمورد ميعاده جه — اتأكد إن فلوسه في الحساب'
           ELSE 'شيك لمورد ميعاده بعد ' || (s.due_date - today) || ' يوم — جهّز فلوسه' END,
      (SELECT name FROM public.parties WHERE id = s.party_id) || ' — ' || s.ref || ' — '
        || to_char(s.amount, 'FM999,999,990.00') || ' ' || s.currency || ' — '
        || coalesce((SELECT name FROM public.cash_accounts WHERE id = s.account_id), ''), '/cheques', s.reservation_id);
    UPDATE public.supplier_cheques SET last_alert = today WHERE id = s.id;
    n := n + 1;
  END LOOP;
  RETURN n;
END $function$;

DO $$ BEGIN
  PERFORM cron.schedule('vx-supplier-cheques-due', '25 4 * * *', 'SELECT ops_private.supplier_cheques_notify_due()');
EXCEPTION WHEN others THEN RAISE NOTICE 'cron not scheduled: %', SQLERRM;
END $$;

-- ------------------------------------------------------------------ grants + public wrappers
REVOKE ALL ON FUNCTION ops_private.scq_event(uuid, text, text, jsonb), ops_private.scq_next_leaf(uuid),
  ops_private.scq_room(uuid, uuid, text, uuid), ops_private.scq_pay_supplier(public.fin_documents, uuid, uuid, text),
  ops_private.scq_json(public.supplier_cheques), ops_private.supplier_cheques_notify_due(),
  ops_private.chq_replan(uuid, uuid, text, date, text, numeric, boolean, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.scq_can_manage(), ops_private.scq_can_view(),
  ops_private.scq_leaf_text(public.cheque_books, bigint) TO authenticated;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ops_private.cheque_book_add(uuid, text, text, text)',
    'ops_private.cheque_book_close(uuid, text)',
    'ops_private.cheque_leaf_void(uuid, text, text)',
    'ops_private.cheque_books_list()',
    'ops_private.supplier_cheque_targets(uuid)',
    'ops_private.supplier_cheque_issue(uuid, uuid, uuid, text, numeric, date, text, text)',
    'ops_private.supplier_cheque_endorse(uuid, uuid, uuid, text)',
    'ops_private.supplier_cheque_decide(uuid, boolean, text)',
    'ops_private.supplier_cheque_clear(uuid, date)',
    'ops_private.supplier_cheque_bounce(uuid, text, date)',
    'ops_private.supplier_cheque_cancel(uuid, text)',
    'ops_private.supplier_cheques_list(text, uuid, text)',
    'ops_private.supplier_cheque_events(uuid)',
    'ops_private.supplier_cheques_gm_queue()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;

CREATE OR REPLACE FUNCTION public.cheque_book_add(_account uuid, _first text, _last text, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_book_add(_account, _first, _last, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_book_close(_book uuid, _note text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_book_close(_book, _note) $$;
CREATE OR REPLACE FUNCTION public.cheque_leaf_void(_book uuid, _leaf text, _reason text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.cheque_leaf_void(_book, _leaf, _reason) $$;
CREATE OR REPLACE FUNCTION public.cheque_books_list()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.cheque_books_list() $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_targets(_party uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_targets(_party) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_issue(_party uuid, _reservation uuid, _book uuid, _leaf text, _amount numeric,
  _due date, _payee text DEFAULT '', _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.supplier_cheque_issue(_party, _reservation, _book, _leaf, _amount, _due, _payee, _note) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_endorse(_customer_cheque uuid, _party uuid, _reservation uuid, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.supplier_cheque_endorse(_customer_cheque, _party, _reservation, _note) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_decide(_id uuid, _approve boolean, _note text DEFAULT '')
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_decide(_id, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_clear(_id uuid, _date date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_clear(_id, _date) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_bounce(_id uuid, _reason text, _date date DEFAULT NULL)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_bounce(_id, _reason, _date) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_cancel(_id uuid, _reason text)
RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_cancel(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheques_list(_status text DEFAULT '', _party uuid DEFAULT NULL, _q text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheques_list(_status, _party, _q) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheque_events(_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheque_events(_id) $$;
CREATE OR REPLACE FUNCTION public.supplier_cheques_gm_queue()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.supplier_cheques_gm_queue() $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.cheque_book_add(uuid, text, text, text)',
    'public.cheque_book_close(uuid, text)',
    'public.cheque_leaf_void(uuid, text, text)',
    'public.cheque_books_list()',
    'public.supplier_cheque_targets(uuid)',
    'public.supplier_cheque_issue(uuid, uuid, uuid, text, numeric, date, text, text)',
    'public.supplier_cheque_endorse(uuid, uuid, uuid, text)',
    'public.supplier_cheque_decide(uuid, boolean, text)',
    'public.supplier_cheque_clear(uuid, date)',
    'public.supplier_cheque_bounce(uuid, text, date)',
    'public.supplier_cheque_cancel(uuid, text)',
    'public.supplier_cheques_list(text, uuid, text)',
    'public.supplier_cheque_events(uuid)',
    'public.supplier_cheques_gm_queue()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f);
  END LOOP;
END $$;
