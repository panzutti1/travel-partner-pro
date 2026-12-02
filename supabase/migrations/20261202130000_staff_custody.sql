-- «العهدة» — money given to an employee to spend for the company, settled with what he spent (owner 2026-12-02).
-- Owner's decisions: the employee asks through «طلبات التحويل» (a new kind «عهدة»), the general manager approves, finance
-- pays; each custody has its own settle-by date (default 7 days); the employee records what he spent (receipt picture
-- optional) and the cash he gives back; finance or the GM accepts / refuses each line; ordinary expenses only (never a
-- supplier payment); more than one open custody is fine, but never a new one while one is past its date; past its date
-- the GM decides: extend, take it from the salary (becomes a staff advance) or carry it as a company expense.
-- Books (same account the staff advances already use, 1250 «سلف وعهد الموظفين»):
--   paid out    Dr 1250 / Cr bank or cashbox   (an `expense` document with expense_account_id = 1250, like an advance)
--   spent       Dr 6400 / 6500 / 6900 / Cr 1250 (journal, no cash)
--   given back  Dr cashbox / Cr 1250           (an `other_income` document on 1250)
--   written off Dr 6900 / Cr 1250 (journal);  to salary: the rest becomes a `staff_advances` row on the same document,
--   so payroll takes it back from 1250 as it already does.
-- No existing financial function changes: the request is a normal `other` transfer request (tr_create, unchanged); paying
-- it goes through custody_pay (the public wrapper transfer_request_pay routes a custody request there; a trigger refuses
-- any other way of marking it paid). Additions only.

CREATE TABLE public.staff_custodies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  request_id uuid NOT NULL UNIQUE REFERENCES public.transfer_requests(id),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL DEFAULT 'EGP' CHECK (currency = 'EGP'),
  purpose text NOT NULL CHECK (length(btrim(purpose)) BETWEEN 1 AND 500),
  due_on date NOT NULL,
  status text NOT NULL DEFAULT 'requested'
    CHECK (status IN ('requested', 'open', 'settled', 'to_salary', 'written_off', 'cancelled')),
  document_id uuid UNIQUE REFERENCES public.fin_documents(id),
  given_on date,
  advance_id uuid REFERENCES public.staff_advances(id),
  entry_id uuid,
  closed_at timestamptz,
  closed_by uuid REFERENCES public.profiles(id),
  close_note text NOT NULL DEFAULT '' CHECK (length(close_note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id)
);
CREATE INDEX staff_custodies_user_idx ON public.staff_custodies(user_id, status);

CREATE TABLE public.custody_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  custody_id uuid NOT NULL REFERENCES public.staff_custodies(id),
  kind text NOT NULL CHECK (kind IN ('expense', 'return')),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  item_date date NOT NULL,
  category text NOT NULL DEFAULT '' CHECK (category IN ('', 'mission', 'purchase', 'other')),
  description text NOT NULL DEFAULT '' CHECK (length(description) <= 500),
  receipt_path text NOT NULL DEFAULT '' CHECK (length(receipt_path) <= 300),
  no_receipt_reason text NOT NULL DEFAULT '' CHECK (length(no_receipt_reason) <= 300),
  cash_account_id uuid REFERENCES public.cash_accounts(id),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'withdrawn')),
  reviewed_by uuid REFERENCES public.profiles(id),
  reviewed_at timestamptz,
  review_note text NOT NULL DEFAULT '' CHECK (length(review_note) <= 500),
  entry_id uuid,
  document_id uuid REFERENCES public.fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid REFERENCES public.profiles(id),
  CHECK (kind = 'return' OR (category <> '' AND length(btrim(description)) >= 1)),
  CHECK (kind = 'expense' OR cash_account_id IS NOT NULL)
);
CREATE INDEX custody_items_custody_idx ON public.custody_items(custody_id, status);

CREATE TABLE public.custody_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  custody_id uuid NOT NULL REFERENCES public.staff_custodies(id),
  action text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  actor_id uuid REFERENCES public.profiles(id),
  at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX custody_events_custody_idx ON public.custody_events(custody_id, at);

-- closed tables: read / written only through the functions below
ALTER TABLE public.staff_custodies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custody_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.custody_events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_custodies, public.custody_items, public.custody_events FROM anon, authenticated;
CREATE SEQUENCE public.staff_custody_seq;

-- ---------------------------------------------------------------- helpers
CREATE OR REPLACE FUNCTION ops_private.custody_today() RETURNS date LANGUAGE sql STABLE AS
$$ SELECT (now() AT TIME ZONE 'Africa/Cairo')::date $$;

-- finance or the general manager
CREATE OR REPLACE FUNCTION ops_private.custody_reviewer() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS
$$ SELECT public.access_can('transfer_requests.execute') OR public.access_can('transfer_requests.approve') $$;

-- what is still in the employee's hands: given − accepted spending − accepted returns (0 once it was closed another way)
CREATE OR REPLACE FUNCTION ops_private.custody_left(_id uuid) RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN c.status IN ('to_salary', 'written_off', 'cancelled', 'requested') THEN 0
              ELSE c.amount - coalesce((SELECT sum(i.amount) FROM public.custody_items i
                                         WHERE i.custody_id = c.id AND i.status = 'approved'), 0) END
    FROM public.staff_custodies c WHERE c.id = _id
$$;

-- a request the GM refused or someone cancelled: the custody never started
CREATE OR REPLACE FUNCTION ops_private.custody_state(c public.staff_custodies) RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN c.status = 'requested' THEN
           CASE (SELECT q.status FROM public.transfer_requests q WHERE q.id = c.request_id)
             WHEN 'rejected' THEN 'rejected' WHEN 'cancelled' THEN 'cancelled' WHEN 'approved' THEN 'approved' ELSE 'requested' END
         ELSE c.status END
$$;

CREATE OR REPLACE FUNCTION ops_private.custody_overdue(c public.staff_custodies) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.status = 'open' AND c.due_on < ops_private.custody_today() AND ops_private.custody_left(c.id) > 0.005
$$;

CREATE OR REPLACE FUNCTION ops_private.custody_log(_id uuid, _action text, _details jsonb) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.custody_events(custody_id, action, details, actor_id) VALUES (_id, _action, coalesce(_details, '{}'), auth.uid());
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details) VALUES (auth.uid(), 'custody_' || _action, 'staff_custodies', _id, coalesce(_details, '{}'));
$$;

-- closes it when nothing is left and nothing waits
CREATE OR REPLACE FUNCTION ops_private.custody_settle_if_done(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.staff_custodies WHERE id = _id AND status = 'open')
     AND abs(ops_private.custody_left(_id)) < 0.005
     AND NOT EXISTS (SELECT 1 FROM public.custody_items WHERE custody_id = _id AND status = 'pending') THEN
    UPDATE public.staff_custodies SET status = 'settled', closed_at = now(), closed_by = auth.uid() WHERE id = _id;
    PERFORM ops_private.custody_log(_id, 'settled', '{}');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.custody_json(c public.staff_custodies, _items boolean) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object(
    'id', c.id, 'ref', c.ref, 'user_id', c.user_id, 'user_name', (SELECT full_name FROM public.profiles WHERE id = c.user_id),
    'amount', c.amount, 'currency', c.currency, 'purpose', c.purpose, 'due_on', c.due_on, 'given_on', c.given_on,
    'status', ops_private.custody_state(c), 'overdue', ops_private.custody_overdue(c),
    'request_ref', q.ref, 'request_status', q.status, 'document_ref', d.ref,
    'spent', coalesce((SELECT sum(i.amount) FROM public.custody_items i WHERE i.custody_id = c.id AND i.kind = 'expense' AND i.status = 'approved'), 0),
    'returned', coalesce((SELECT sum(i.amount) FROM public.custody_items i WHERE i.custody_id = c.id AND i.kind = 'return' AND i.status = 'approved'), 0),
    'pending', coalesce((SELECT sum(i.amount) FROM public.custody_items i WHERE i.custody_id = c.id AND i.status = 'pending'), 0),
    'pending_count', (SELECT count(*) FROM public.custody_items i WHERE i.custody_id = c.id AND i.status = 'pending'),
    'left', ops_private.custody_left(c.id),
    'closed_at', c.closed_at, 'close_note', c.close_note, 'created_at', c.created_at,
    'items', CASE WHEN _items THEN coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', i.id, 'kind', i.kind, 'amount', i.amount, 'item_date', i.item_date, 'category', i.category,
        'description', i.description, 'receipt_path', i.receipt_path, 'no_receipt_reason', i.no_receipt_reason,
        'cash_account', (SELECT name FROM public.cash_accounts WHERE id = i.cash_account_id), 'status', i.status,
        'reviewed_by', (SELECT full_name FROM public.profiles WHERE id = i.reviewed_by), 'reviewed_at', i.reviewed_at,
        'review_note', i.review_note, 'created_at', i.created_at) ORDER BY i.item_date, i.created_at)
      FROM public.custody_items i WHERE i.custody_id = c.id), '[]') END,
    'events', CASE WHEN _items THEN coalesce((SELECT jsonb_agg(jsonb_build_object('action', e.action, 'details', e.details,
        'by', (SELECT full_name FROM public.profiles WHERE id = e.actor_id), 'at', e.at) ORDER BY e.at)
      FROM public.custody_events e WHERE e.custody_id = c.id), '[]') END)
  FROM public.transfer_requests q LEFT JOIN public.fin_documents d ON d.id = c.document_id
  WHERE q.id = c.request_id
$$;

-- ---------------------------------------------------------------- 1) the request (any active employee, for himself)
CREATE OR REPLACE FUNCTION ops_private.custody_request(_amount numeric, _purpose text, _due_on date, _source_kind text, _source_account uuid,
                                                       _payee_bank text, _payee_account text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE nm text; r jsonb; cid uuid; due date := coalesce(_due_on, ops_private.custody_today() + 7); late text;
BEGIN
  SELECT full_name INTO nm FROM public.profiles WHERE id = auth.uid() AND is_active;
  IF nm IS NULL THEN RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501'; END IF;
  IF length(btrim(coalesce(_purpose, ''))) = 0 THEN RAISE EXCEPTION 'اكتب العهدة لإيه' USING ERRCODE = '23514'; END IF;
  IF due < ops_private.custody_today() OR due > ops_private.custody_today() + 180 THEN
    RAISE EXCEPTION 'ميعاد التسوية لازم يكون من النهارده لحد 6 شهور' USING ERRCODE = '23514';
  END IF;
  SELECT c.ref INTO late FROM public.staff_custodies c WHERE c.user_id = auth.uid() AND ops_private.custody_overdue(c) LIMIT 1;
  IF late IS NOT NULL THEN
    RAISE EXCEPTION 'عندك عهدة عدّى ميعاد تسويتها (%) — سوّيها الأول', late USING ERRCODE = '23514';
  END IF;
  r := ops_private.tr_create('other', 'other', '', NULL, NULL, 'EGP', _amount, 'عهدة: ' || btrim(_purpose) || ' — التسوية قبل ' || due,
                             _source_kind, _source_account, nm, coalesce(_payee_bank, ''), coalesce(_payee_account, ''));
  INSERT INTO public.staff_custodies(ref, user_id, request_id, amount, purpose, due_on, created_by)
  VALUES ('CU' || to_char(ops_private.custody_today(), 'YY') || '-' || lpad(nextval('public.staff_custody_seq')::text, 4, '0'),
          auth.uid(), (r->>'id')::uuid, round(_amount, 2), btrim(_purpose), due, auth.uid())
  RETURNING id INTO cid;
  PERFORM ops_private.custody_log(cid, 'requested', jsonb_build_object('amount', _amount, 'due_on', due, 'request', r->>'ref'));
  RETURN r || jsonb_build_object('custody_id', cid);
END $$;

-- ---------------------------------------------------------------- 2) paying it out (finance, as a transfer request)
CREATE OR REPLACE FUNCTION ops_private.custody_pay(_key uuid, _id uuid, _account uuid, _method uuid, _transfer_ref text, _receiver text,
                                                   _doc_date date, _receipt_path text, _notes text, _fee numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE q public.transfer_requests; c public.staff_custodies; a public.cash_accounts; m public.payment_methods; d public.fin_documents;
        acc uuid; sk text; ref text := btrim(coalesce(_transfer_ref, '')); rcv text := btrim(coalesce(_receiver, ''));
        path text := btrim(coalesce(_receipt_path, '')); nm text; dt date := coalesce(_doc_date, ops_private.custody_today()); fee text;
BEGIN
  IF NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'تنفيذ طلبات التحويل للحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO q FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  SELECT * INTO c FROM public.staff_custodies WHERE request_id = _id FOR UPDATE;
  IF q.id IS NULL OR c.id IS NULL THEN RAISE EXCEPTION 'الطلب ده مش عهدة' USING ERRCODE = '23503'; END IF;
  IF q.status = 'executed' THEN
    SELECT * INTO d FROM public.fin_documents WHERE id = q.document_id;
    IF d.idempotency_key = _key THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
    RAISE EXCEPTION 'تم تنفيذ الطلب من قبل' USING ERRCODE = '23514';
  END IF;
  IF q.status <> 'approved' THEN RAISE EXCEPTION 'الطلب لم يوافق عليه المدير العام' USING ERRCODE = '23514'; END IF;
  acc := coalesce(_account, q.approved_account_id, q.source_account_id);
  IF acc IS NULL THEN RAISE EXCEPTION 'اختر الحساب الذي يُصرف منه' USING ERRCODE = '23514'; END IF;
  SELECT CASE WHEN kind = 'cashbox' THEN 'cashbox' ELSE 'bank' END INTO sk FROM public.cash_accounts WHERE id = acc;
  PERFORM ops_private.tr_check_account(acc, 'EGP', coalesce(sk, 'bank'));
  m := fin_private.check_method(_method, ref, false);
  IF sk = 'cashbox' THEN
    IF m.kind <> 'cash' THEN RAISE EXCEPTION 'الصرف من الخزينة نقدًا' USING ERRCODE = '23514'; END IF;
  ELSE
    IF m.kind = 'cash' THEN RAISE EXCEPTION 'اختر طريقة التحويل' USING ERRCODE = '23514'; END IF;
    IF ref = '' THEN RAISE EXCEPTION 'اكتب رقم التحويل' USING ERRCODE = '23514'; END IF;
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> q.id::text THEN RAISE EXCEPTION 'مسار الإيصال غير صالح' USING ERRCODE = '22023'; END IF;
  d := fin_private.existing(_key, 'expense');
  IF d.id IS NOT NULL THEN RAISE EXCEPTION 'مفتاح منع التكرار مستخدم' USING ERRCODE = '23505'; END IF;
  a := fin_private.active_account(acc, 'EGP');
  SELECT full_name INTO nm FROM public.profiles WHERE id = c.user_id;
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, payment_method_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', a.id, m.id, 'EGP', fin_private.check_amount(c.amount), fin_private.check_date(dt), ref,
          left(CASE WHEN rcv <> '' THEN rcv ELSE nm END, 200), left(btrim(coalesce(_notes, '')), 2000),
          'عهدة ' || c.ref || ' — ' || nm || ' — ' || left(c.purpose, 400) || ' (طلب تحويل ' || q.ref || ')', '[]',
          _key, now(), auth.uid(), ops_private.ledger_key('staff_advances'), path)
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  fee := ops_private.fx_fee(_key, a.id, coalesce(_fee, 0), d.doc_date, q.ref);
  PERFORM set_config('vx.custody_pay', '1', true);
  UPDATE public.transfer_requests SET source_kind = sk, source_account_id = CASE WHEN sk = 'cashbox' THEN acc ELSE NULL END,
         approved_account_id = CASE WHEN sk = 'cashbox' THEN NULL ELSE acc END, status = 'executed', executed_by = auth.uid(),
         executed_at = now(), document_id = d.id, receipt_path = path WHERE id = q.id;
  PERFORM set_config('vx.custody_pay', '', true);
  UPDATE public.staff_custodies SET status = 'open', document_id = d.id, given_on = d.doc_date WHERE id = c.id;
  PERFORM ops_private.custody_log(c.id, 'paid', jsonb_build_object('document', d.ref, 'amount', d.amount, 'account', a.name));
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false, 'fee_ref', fee, 'custody', c.ref);
END $$;

-- a custody request is paid only by custody_pay (never as a plain expense)
CREATE OR REPLACE FUNCTION ops_private.custody_request_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF NEW.status = 'executed' AND OLD.status IS DISTINCT FROM 'executed'
     AND coalesce(current_setting('vx.custody_pay', true), '') <> '1'
     AND EXISTS (SELECT 1 FROM public.staff_custodies WHERE request_id = NEW.id) THEN
    RAISE EXCEPTION 'الطلب ده عهدة — بيتصرف من «تنفيذ» العهدة' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER custody_request_guard BEFORE UPDATE ON public.transfer_requests
  FOR EACH ROW EXECUTE FUNCTION ops_private.custody_request_guard();

CREATE OR REPLACE FUNCTION ops_private.tr_pay_route(_key uuid, _id uuid, _method uuid, _account uuid, _transfer_ref text, _receiver text,
                                                    _doc_date date, _receipt_path text, _notes text, _paid numeric, _fee numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM public.staff_custodies WHERE request_id = _id) THEN
    IF _paid IS NOT NULL THEN RAISE EXCEPTION 'العهدة بالجنيه بس' USING ERRCODE = '23514'; END IF;
    RETURN ops_private.custody_pay(_key, _id, _account, _method, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes, _fee);
  END IF;
  RETURN ops_private.tr_execute_fx(_key, _id, _account, _method, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes, _paid, _fee);
END $$;

CREATE OR REPLACE FUNCTION public.transfer_request_pay(_key uuid, _id uuid, _method uuid, _account uuid DEFAULT NULL::uuid,
  _transfer_ref text DEFAULT ''::text, _receiver text DEFAULT ''::text, _doc_date date DEFAULT NULL::date, _receipt_path text DEFAULT ''::text,
  _notes text DEFAULT ''::text, _paid numeric DEFAULT NULL::numeric, _fee numeric DEFAULT 0)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.tr_pay_route(_key, _id, _method, _account, _transfer_ref, _receiver, _doc_date, _receipt_path, _notes, _paid, _fee) $$;

-- ---------------------------------------------------------------- 3) the employee's lines
CREATE OR REPLACE FUNCTION ops_private.custody_item_add(_custody uuid, _kind text, _amount numeric, _date date, _category text,
                                                        _description text, _receipt_path text, _no_receipt_reason text, _cash_account uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.staff_custodies; room numeric; iid uuid; path text := btrim(coalesce(_receipt_path, ''));
BEGIN
  SELECT * INTO c FROM public.staff_custodies WHERE id = _custody FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'العهدة مش موجودة' USING ERRCODE = '23503'; END IF;
  IF c.user_id <> auth.uid() THEN RAISE EXCEPTION 'دي مش عهدتك' USING ERRCODE = '42501'; END IF;
  IF c.status <> 'open' THEN RAISE EXCEPTION 'العهدة مش مفتوحة' USING ERRCODE = '23514'; END IF;
  IF _kind NOT IN ('expense', 'return') THEN RAISE EXCEPTION 'اختار صرفت ولا رجّعت' USING ERRCODE = '22023'; END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  room := ops_private.custody_left(c.id)
          - coalesce((SELECT sum(amount) FROM public.custody_items WHERE custody_id = c.id AND status = 'pending'), 0);
  IF round(_amount, 2) > room + 0.004 THEN
    RAISE EXCEPTION 'المبلغ أكبر من اللي فاضل في العهدة (% جنيه بعد البنود اللي مستنية المراجعة)', greatest(room, 0) USING ERRCODE = '23514';
  END IF;
  IF _date IS NULL OR _date > ops_private.custody_today() OR _date < coalesce(c.given_on, c.created_at::date) - 1 THEN
    RAISE EXCEPTION 'التاريخ لازم يكون من يوم صرف العهدة لحد النهارده' USING ERRCODE = '23514';
  END IF;
  IF path <> '' AND split_part(path, '/', 1) <> c.id::text THEN RAISE EXCEPTION 'مسار الفاتورة غير صالح' USING ERRCODE = '22023'; END IF;
  IF _kind = 'expense' THEN
    IF coalesce(_category, '') NOT IN ('mission', 'purchase', 'other') THEN RAISE EXCEPTION 'اختار نوع المصروف' USING ERRCODE = '22023'; END IF;
    IF length(btrim(coalesce(_description, ''))) = 0 THEN RAISE EXCEPTION 'اكتب صرفت على إيه' USING ERRCODE = '23514'; END IF;
  ELSE
    IF NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = _cash_account AND is_active AND code NOT LIKE 'NET-%' AND currency = 'EGP') THEN
      RAISE EXCEPTION 'اختار الخزنة أو الحساب اللي رجّعت فيه الفلوس' USING ERRCODE = '23514';
    END IF;
  END IF;
  INSERT INTO public.custody_items(custody_id, kind, amount, item_date, category, description, receipt_path, no_receipt_reason, cash_account_id, created_by)
  VALUES (c.id, _kind, round(_amount, 2), _date, CASE WHEN _kind = 'expense' THEN _category ELSE '' END, left(btrim(coalesce(_description, '')), 500),
          path, left(btrim(coalesce(_no_receipt_reason, '')), 300), CASE WHEN _kind = 'return' THEN _cash_account END, auth.uid())
  RETURNING id INTO iid;
  PERFORM ops_private.custody_log(c.id, 'item_' || _kind, jsonb_build_object('item', iid, 'amount', round(_amount, 2)));
  RETURN jsonb_build_object('id', iid);
END $$;

-- the employee takes back a line nobody reviewed yet
CREATE OR REPLACE FUNCTION ops_private.custody_item_withdraw(_item uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.custody_items; c public.staff_custodies;
BEGIN
  SELECT * INTO i FROM public.custody_items WHERE id = _item FOR UPDATE;
  SELECT * INTO c FROM public.staff_custodies WHERE id = i.custody_id;
  IF i.id IS NULL OR c.user_id <> auth.uid() THEN RAISE EXCEPTION 'البند مش بتاعك' USING ERRCODE = '42501'; END IF;
  IF i.status <> 'pending' THEN RAISE EXCEPTION 'البند اتراجع خلاص' USING ERRCODE = '23514'; END IF;
  UPDATE public.custody_items SET status = 'withdrawn' WHERE id = i.id;
  PERFORM ops_private.custody_log(c.id, 'item_withdrawn', jsonb_build_object('item', i.id));
  PERFORM ops_private.custody_settle_if_done(c.id);
END $$;

-- ---------------------------------------------------------------- 4) review (finance or the GM)
CREATE OR REPLACE FUNCTION ops_private.custody_item_review(_item uuid, _approve boolean, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE i public.custody_items; c public.staff_custodies; a public.cash_accounts; d public.fin_documents; eid uuid; nm text;
        exp uuid; note text := btrim(coalesce(_note, ''));
BEGIN
  IF NOT ops_private.custody_reviewer() THEN RAISE EXCEPTION 'مراجعة العهد للحسابات أو المدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO i FROM public.custody_items WHERE id = _item FOR UPDATE;
  IF i.id IS NULL THEN RAISE EXCEPTION 'البند مش موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO c FROM public.staff_custodies WHERE id = i.custody_id FOR UPDATE;
  IF c.user_id = auth.uid() AND NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'متقدرش تراجع بند في عهدتك — حد تاني من الحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  IF i.status <> 'pending' THEN RAISE EXCEPTION 'البند اتراجع خلاص' USING ERRCODE = '23514'; END IF;
  IF c.status <> 'open' THEN RAISE EXCEPTION 'العهدة مش مفتوحة' USING ERRCODE = '23514'; END IF;
  IF NOT _approve THEN
    IF length(note) < 3 THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '23514'; END IF;
    UPDATE public.custody_items SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(note, 500) WHERE id = i.id;
    PERFORM ops_private.custody_log(c.id, 'item_rejected', jsonb_build_object('item', i.id, 'amount', i.amount, 'note', note));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;
  IF i.amount > ops_private.custody_left(c.id) + 0.004 THEN
    RAISE EXCEPTION 'البند أكبر من اللي فاضل في العهدة' USING ERRCODE = '23514';
  END IF;
  SELECT full_name INTO nm FROM public.profiles WHERE id = c.user_id;
  IF i.kind = 'expense' THEN
    exp := ops_private.ledger_key(CASE i.category WHEN 'mission' THEN 'exp_mission' WHEN 'purchase' THEN 'exp_purchase' ELSE 'exp_other' END);
    eid := ops_private.ledger_insert(i.item_date, 'manual', NULL, NULL, NULL,
             'مصروف من عهدة ' || c.ref || ' — ' || nm || ' — ' || i.description,
             jsonb_build_array(ops_private.ledger_line(exp, i.amount, 'EGP', NULL, NULL, NULL, i.description),
               ops_private.ledger_line(ops_private.ledger_key('staff_advances'), -i.amount, 'EGP', NULL, NULL, NULL, 'عهدة ' || c.ref)),
             md5('vx-custody-item:' || i.id)::uuid);
    UPDATE public.custody_items SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(note, 500),
           entry_id = eid WHERE id = i.id;
  ELSE
    a := fin_private.active_account(i.cash_account_id, 'EGP');
    INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                     notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id)
    VALUES (fin_private.next_ref('OI'), 'other_income', 'posted', a.id, 'EGP', i.amount, fin_private.check_date(i.item_date), '',
            left(nm, 200), left(i.description, 2000), 'رد باقي عهدة ' || c.ref || ' — ' || nm, '[]',
            md5('vx-custody-return:' || i.id)::uuid, now(), auth.uid(), ops_private.ledger_key('staff_advances'))
    RETURNING * INTO d;
    PERFORM fin_private.move(d.id, a, (1)::smallint, d.amount, d.doc_date);
    UPDATE public.custody_items SET status = 'approved', reviewed_by = auth.uid(), reviewed_at = now(), review_note = left(note, 500),
           document_id = d.id WHERE id = i.id;
  END IF;
  PERFORM ops_private.custody_log(c.id, 'item_approved', jsonb_build_object('item', i.id, 'kind', i.kind, 'amount', i.amount));
  PERFORM ops_private.custody_settle_if_done(c.id);
  RETURN jsonb_build_object('status', 'approved', 'left', ops_private.custody_left(c.id));
END $$;

-- ---------------------------------------------------------------- 5) the general manager's decisions
CREATE OR REPLACE FUNCTION ops_private.custody_decide(_custody uuid, _action text, _due_on date, _installment numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.staff_custodies; left_amt numeric; note text := btrim(coalesce(_note, '')); nm text; aid uuid; eid uuid;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN RAISE EXCEPTION 'القرار ده للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO c FROM public.staff_custodies WHERE id = _custody FOR UPDATE;
  IF c.id IS NULL THEN RAISE EXCEPTION 'العهدة مش موجودة' USING ERRCODE = '23503'; END IF;
  IF c.status <> 'open' THEN RAISE EXCEPTION 'العهدة مش مفتوحة' USING ERRCODE = '23514'; END IF;
  IF length(note) < 3 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '23514'; END IF;
  left_amt := ops_private.custody_left(c.id);
  SELECT full_name INTO nm FROM public.profiles WHERE id = c.user_id;
  IF _action = 'extend' THEN
    IF _due_on IS NULL OR _due_on < ops_private.custody_today() OR _due_on > ops_private.custody_today() + 180 THEN
      RAISE EXCEPTION 'اختار ميعاد جديد من النهارده لحد 6 شهور' USING ERRCODE = '23514';
    END IF;
    UPDATE public.staff_custodies SET due_on = _due_on WHERE id = c.id;
    PERFORM ops_private.custody_log(c.id, 'extended', jsonb_build_object('from', c.due_on, 'to', _due_on, 'note', note));
    RETURN jsonb_build_object('status', 'open', 'due_on', _due_on);
  END IF;
  IF _action NOT IN ('to_salary', 'write_off') THEN RAISE EXCEPTION 'اختار القرار' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.custody_items WHERE custody_id = c.id AND status = 'pending') THEN
    RAISE EXCEPTION 'فيه بنود مستنية المراجعة — راجعها الأول' USING ERRCODE = '23514';
  END IF;
  IF left_amt < 0.005 THEN RAISE EXCEPTION 'مفيش باقي في العهدة' USING ERRCODE = '23514'; END IF;
  IF _action = 'to_salary' THEN
    IF _installment IS NULL OR _installment <= 0 OR _installment > left_amt THEN
      RAISE EXCEPTION 'القسط الشهري لازم يكون أكبر من صفر ومش أكبر من الباقي (%)', left_amt USING ERRCODE = '23514';
    END IF;
    -- the rest is already on 1250: it becomes an advance on the same document, payroll takes it back
    INSERT INTO public.staff_advances(user_id, amount, installment, given_on, reason, document_id, created_by)
    VALUES (c.user_id, left_amt, round(_installment, 2), ops_private.custody_today(),
            left('باقي عهدة ' || c.ref || ' — ' || note, 500), c.document_id, auth.uid())
    RETURNING id INTO aid;
    UPDATE public.staff_custodies SET status = 'to_salary', advance_id = aid, closed_at = now(), closed_by = auth.uid(),
           close_note = left(note, 1000) WHERE id = c.id;
  ELSE
    eid := ops_private.ledger_insert(ops_private.custody_today(), 'manual', NULL, NULL, NULL,
             'شطب باقي عهدة ' || c.ref || ' — ' || nm || ' — ' || note,
             jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('exp_other'), left_amt, 'EGP', NULL, NULL, NULL, 'باقي عهدة ' || c.ref),
               ops_private.ledger_line(ops_private.ledger_key('staff_advances'), -left_amt, 'EGP', NULL, NULL, NULL, 'عهدة ' || c.ref)),
             md5('vx-custody-writeoff:' || c.id)::uuid);
    UPDATE public.staff_custodies SET status = 'written_off', entry_id = eid, closed_at = now(), closed_by = auth.uid(),
           close_note = left(note, 1000) WHERE id = c.id;
  END IF;
  PERFORM ops_private.custody_log(c.id, _action, jsonb_build_object('amount', left_amt, 'installment', _installment, 'note', note));
  RETURN jsonb_build_object('status', CASE _action WHEN 'to_salary' THEN 'to_salary' ELSE 'written_off' END, 'amount', left_amt);
END $$;

-- ---------------------------------------------------------------- 6) reads
CREATE OR REPLACE FUNCTION ops_private.my_custodies() RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(ops_private.custody_json(c, true) ORDER BY (c.status = 'open') DESC, c.created_at DESC), '[]')
    FROM public.staff_custodies c WHERE c.user_id = auth.uid()
$$;

CREATE OR REPLACE FUNCTION ops_private.custodies_board() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (ops_private.custody_reviewer() OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'صفحة العهد للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(ops_private.custody_json(c, false) ORDER BY c.created_at DESC) FROM public.staff_custodies c), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.custody_detail(_id uuid) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE c public.staff_custodies;
BEGIN
  SELECT * INTO c FROM public.staff_custodies WHERE id = _id;
  IF c.id IS NULL THEN RAISE EXCEPTION 'العهدة مش موجودة' USING ERRCODE = '23503'; END IF;
  IF c.user_id <> auth.uid() AND NOT (ops_private.custody_reviewer() OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'دي مش عهدتك' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.custody_json(c, true);
END $$;

-- which transfer requests are custodies (the requests screens mark them)
CREATE OR REPLACE FUNCTION ops_private.custody_requests(_ids uuid[]) RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(c.request_id, jsonb_build_object('ref', c.ref, 'due_on', c.due_on, 'user_name',
           (SELECT full_name FROM public.profiles WHERE id = c.user_id))), '{}')
    FROM public.staff_custodies c
   WHERE c.request_id = ANY (_ids)
     AND (c.user_id = auth.uid() OR ops_private.custody_reviewer() OR public.access_can('finance.view'))
$$;

-- receipts: private bucket, path {custody_id}/…; the holder uploads, he and finance / the GM read
INSERT INTO storage.buckets(id, name, public) VALUES ('custody-receipts', 'custody-receipts', false) ON CONFLICT (id) DO NOTHING;
CREATE OR REPLACE FUNCTION ops_private.custody_receipt_ok(_name text, _write boolean) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_custodies c
                  WHERE c.id::text = split_part(_name, '/', 1)
                    AND (c.user_id = auth.uid() OR ops_private.custody_reviewer() OR (NOT _write AND public.access_can('finance.view'))))
$$;
CREATE POLICY custody_receipts_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'custody-receipts' AND ops_private.custody_receipt_ok(name, true));
CREATE POLICY custody_receipts_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'custody-receipts' AND ops_private.custody_receipt_ok(name, false));

-- ---------------------------------------------------------------- public wrappers
CREATE OR REPLACE FUNCTION public.custody_request(_amount numeric, _purpose text, _due_on date DEFAULT NULL, _source_kind text DEFAULT 'bank',
                                                  _source_account uuid DEFAULT NULL, _payee_bank text DEFAULT '', _payee_account text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.custody_request(_amount, _purpose, _due_on, _source_kind, _source_account, _payee_bank, _payee_account) $$;
CREATE OR REPLACE FUNCTION public.custody_item_add(_custody uuid, _kind text, _amount numeric, _date date, _category text DEFAULT '',
  _description text DEFAULT '', _receipt_path text DEFAULT '', _no_receipt_reason text DEFAULT '', _cash_account uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.custody_item_add(_custody, _kind, _amount, _date, _category, _description, _receipt_path, _no_receipt_reason, _cash_account) $$;
CREATE OR REPLACE FUNCTION public.custody_item_withdraw(_item uuid) RETURNS void LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.custody_item_withdraw(_item) $$;
CREATE OR REPLACE FUNCTION public.custody_item_review(_item uuid, _approve boolean, _note text DEFAULT '') RETURNS jsonb LANGUAGE sql SET search_path = public AS
$$ SELECT ops_private.custody_item_review(_item, _approve, _note) $$;
CREATE OR REPLACE FUNCTION public.custody_decide(_custody uuid, _action text, _due_on date DEFAULT NULL, _installment numeric DEFAULT NULL, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.custody_decide(_custody, _action, _due_on, _installment, _note) $$;
CREATE OR REPLACE FUNCTION public.my_custodies() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.my_custodies() $$;
CREATE OR REPLACE FUNCTION public.custodies_board() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.custodies_board() $$;
CREATE OR REPLACE FUNCTION public.custody_detail(_id uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.custody_detail(_id) $$;
CREATE OR REPLACE FUNCTION public.custody_requests(_ids uuid[]) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.custody_requests(_ids) $$;

-- grants: the public wrappers are invoker, so the ops_private bodies the users reach get EXECUTE; helpers stay internal
REVOKE EXECUTE ON FUNCTION ops_private.custody_request(numeric, text, date, text, uuid, text, text), ops_private.custody_pay(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric),
  ops_private.tr_pay_route(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  ops_private.custody_item_add(uuid, text, numeric, date, text, text, text, text, uuid), ops_private.custody_item_withdraw(uuid),
  ops_private.custody_item_review(uuid, boolean, text), ops_private.custody_decide(uuid, text, date, numeric, text),
  ops_private.my_custodies(), ops_private.custodies_board(), ops_private.custody_detail(uuid), ops_private.custody_requests(uuid[]),
  ops_private.custody_today(), ops_private.custody_reviewer(), ops_private.custody_left(uuid), ops_private.custody_state(public.staff_custodies),
  ops_private.custody_overdue(public.staff_custodies), ops_private.custody_log(uuid, text, jsonb), ops_private.custody_settle_if_done(uuid),
  ops_private.custody_json(public.staff_custodies, boolean), ops_private.custody_receipt_ok(text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.custody_request(numeric, text, date, text, uuid, text, text),
  ops_private.tr_pay_route(uuid, uuid, uuid, uuid, text, text, date, text, text, numeric, numeric),
  ops_private.custody_item_add(uuid, text, numeric, date, text, text, text, text, uuid), ops_private.custody_item_withdraw(uuid),
  ops_private.custody_item_review(uuid, boolean, text), ops_private.custody_decide(uuid, text, date, numeric, text),
  ops_private.my_custodies(), ops_private.custodies_board(), ops_private.custody_detail(uuid), ops_private.custody_requests(uuid[]),
  ops_private.custody_receipt_ok(text, boolean) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.custody_request(numeric, text, date, text, uuid, text, text),
  public.custody_item_add(uuid, text, numeric, date, text, text, text, text, uuid), public.custody_item_withdraw(uuid),
  public.custody_item_review(uuid, boolean, text), public.custody_decide(uuid, text, date, numeric, text),
  public.my_custodies(), public.custodies_board(), public.custody_detail(uuid), public.custody_requests(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.custody_request(numeric, text, date, text, uuid, text, text),
  public.custody_item_add(uuid, text, numeric, date, text, text, text, text, uuid), public.custody_item_withdraw(uuid),
  public.custody_item_review(uuid, boolean, text), public.custody_decide(uuid, text, date, numeric, text),
  public.my_custodies(), public.custodies_board(), public.custody_detail(uuid), public.custody_requests(uuid[]) TO authenticated;
