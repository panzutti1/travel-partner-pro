-- «مستحقات الدفع» (owner 2026-12-05): ONE transfer request to a supplier for several of his bookings — the whole
-- amount or a part of each — approved once by the GM and paid once by finance, the money landing on each booking.
-- On screen the owner chose «طلب واحد مربوط بالحجوزات». Built as a BATCH over the existing per-booking requests:
-- every booking still gets its own supplier_deposit request made by the unchanged ops_private.tr_create (one open
-- request per booking group, never above what is owed), and the batch only ties them together. Deciding,
-- cancelling and paying go through new wrappers that call the unchanged tr_decide / tr_cancel / tr_pay_route for
-- every request of the batch in one transaction. No existing function is changed; additions only, no DROP.

CREATE TABLE IF NOT EXISTS public.transfer_request_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ref text NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  requested_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.transfer_request_batches ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public.transfer_request_batches IS 'طلب تحويل واحد لمورد على كذا حجز — كل حجز ليه طلبه، والدفعة بتربطهم';

ALTER TABLE public.transfer_requests ADD COLUMN IF NOT EXISTS batch_id uuid REFERENCES public.transfer_request_batches(id);
CREATE INDEX IF NOT EXISTS transfer_requests_batch_idx ON public.transfer_requests(batch_id) WHERE batch_id IS NOT NULL;

-- the requests of the batch a request belongs to (or the request alone), oldest first, locked
CREATE OR REPLACE FUNCTION ops_private.tr_batch_members(_id uuid)
RETURNS SETOF public.transfer_requests LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b uuid;
BEGIN
  SELECT batch_id INTO b FROM public.transfer_requests WHERE id = _id;
  IF b IS NULL THEN
    RETURN QUERY SELECT * FROM public.transfer_requests WHERE id = _id FOR UPDATE;
  ELSE
    RETURN QUERY SELECT * FROM public.transfer_requests WHERE batch_id = b ORDER BY created_at, ref FOR UPDATE;
  END IF;
END $$;

-- create: _items = [{reservation_id, amount}] of ONE supplier and currency
CREATE OR REPLACE FUNCTION ops_private.tr_batch_create(_party uuid, _currency text, _items jsonb, _source_kind text,
  _source_account uuid, _payee_name text, _payee_bank text, _payee_account text, _description text, _pay_by date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur text := upper(btrim(coalesce(_currency, ''))); it jsonb; rid uuid; amt numeric; l record;
        roots uuid[] := '{}'; root uuid; b public.transfer_request_batches; r jsonb; out jsonb := '[]';
        n int; descr text := btrim(coalesce(_description, '')); today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF auth.uid() IS NULL OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = auth.uid() AND is_active) THEN
    RAISE EXCEPTION 'سجّل الدخول بحساب فعّال' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_items) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'اختار الحجوزات' USING ERRCODE = '22023'; END IF;
  n := jsonb_array_length(_items);
  IF n < 1 THEN RAISE EXCEPTION 'اختار حجز واحد على الأقل' USING ERRCODE = '23514'; END IF;
  IF n > 60 THEN RAISE EXCEPTION 'حجوزات كتير في طلب واحد (60 بالكتير)' USING ERRCODE = '23514'; END IF;
  IF _pay_by IS NOT NULL AND _pay_by < today THEN
    RAISE EXCEPTION 'آخر ميعاد للتحويل لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
  END IF;
  PERFORM fin_private.lock_party(_party, 'supplier');
  -- check every booking first: same supplier and currency, one line per booking group, a real amount
  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    rid := (it->>'reservation_id')::uuid;
    amt := round((it->>'amount')::numeric, 2);
    SELECT * INTO l FROM ops_private.tr_booking_line(rid);
    IF l.ref IS NULL THEN RAISE EXCEPTION 'حجز مش موجود في الطلب' USING ERRCODE = '23503'; END IF;
    IF amt IS NULL OR amt <= 0 THEN RAISE EXCEPTION 'اكتب مبلغ الحجز %', l.ref USING ERRCODE = '23514'; END IF;
    IF l.supplier IS DISTINCT FROM _party THEN
      RAISE EXCEPTION 'الحجز % مش على المورد ده', l.ref USING ERRCODE = '23514';
    END IF;
    IF l.currency IS DISTINCT FROM cur THEN
      RAISE EXCEPTION 'الحجز % بعملة تانية (%) — اعمل له طلب لوحده', l.ref, l.currency USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(group_id, id) INTO root FROM public.reservations WHERE id = rid;
    IF root = ANY (roots) THEN
      RAISE EXCEPTION 'الحجز % متكرر في الطلب (أو فترة من نفس الحجز)', l.ref USING ERRCODE = '23514';
    END IF;
    roots := roots || root;
  END LOOP;

  IF n > 1 THEN
    INSERT INTO public.transfer_request_batches(ref, party_id, currency, requested_by)
    VALUES (fin_private.next_ref('TB'), _party, cur, auth.uid()) RETURNING * INTO b;
    descr := 'ضمن طلب مجمّع ' || b.ref || ' (' || n || ' حجوزات)' || CASE WHEN descr = '' THEN '' ELSE E'\n' || descr END;
  END IF;

  FOR it IN SELECT * FROM jsonb_array_elements(_items) LOOP
    rid := (it->>'reservation_id')::uuid;
    amt := round((it->>'amount')::numeric, 2);
    r := ops_private.tr_create('supplier_deposit', '', '', NULL, rid, cur, amt, descr, _source_kind, _source_account,
                               _payee_name, _payee_bank, _payee_account);
    IF b.id IS NOT NULL THEN
      UPDATE public.transfer_requests SET batch_id = b.id WHERE id = (r->>'id')::uuid;
    END IF;
    IF _pay_by IS NOT NULL THEN PERFORM ops_private.tr_pay_by_set((r->>'id')::uuid, _pay_by); END IF;
    out := out || jsonb_build_array(r || jsonb_build_object('reservation_id', rid, 'amount', amt));
  END LOOP;
  RETURN jsonb_build_object('batch_id', b.id, 'batch_ref', b.ref, 'requests', out,
                            'ref', coalesce(b.ref, out->0->>'ref'), 'payout_saved', (out->0->>'payout_saved')::boolean);
END $$;

-- approve / refuse a request and every other request of its batch, in one go
CREATE OR REPLACE FUNCTION ops_private.tr_decide_all(_id uuid, _approve boolean, _account uuid, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.transfer_requests; n int := 0; batched boolean;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الموافقة على طلبات التحويل للمدير العام فقط' USING ERRCODE = '42501';
  END IF;
  SELECT batch_id IS NOT NULL INTO batched FROM public.transfer_requests WHERE id = _id;
  IF batched IS NULL THEN RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503'; END IF;
  -- a request outside a batch: exactly the old call, same messages
  IF NOT batched THEN
    PERFORM ops_private.tr_decide(_id, _approve, _account, _note);
    RETURN jsonb_build_object('count', 1);
  END IF;
  FOR m IN SELECT * FROM ops_private.tr_batch_members(_id) LOOP
    CONTINUE WHEN m.status NOT IN ('pending', 'approved') OR (_approve AND m.status <> 'pending');
    BEGIN
      PERFORM ops_private.tr_decide(m.id, _approve, _account, _note);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION '% — الطلب % (حجز %)؛ تقدر ترفض الحجز ده لوحده من قايمة الطلب المجمّع', SQLERRM, m.ref,
        coalesce((SELECT ref FROM public.reservations WHERE id = m.reservation_id), '—') USING ERRCODE = SQLSTATE;
    END;
    n := n + 1;
  END LOOP;
  -- the same batch decided a moment ago from another of its rows (e.g. «اعتمد المختار»): nothing left to do
  IF n = 0 AND EXISTS (SELECT 1 FROM public.transfer_requests WHERE id = _id
                         AND status = CASE WHEN _approve THEN 'approved' ELSE 'rejected' END) THEN
    RETURN jsonb_build_object('count', 0, 'already', true);
  END IF;
  IF n = 0 THEN
    RAISE EXCEPTION '%', CASE WHEN _approve THEN 'الطلب ليس بانتظار الموافقة' ELSE 'لا يمكن رفض هذا الطلب الآن' END
      USING ERRCODE = '23514';
  END IF;
  RETURN jsonb_build_object('count', n);
END $$;

-- the requester withdraws the whole batch (pending ones)
CREATE OR REPLACE FUNCTION ops_private.tr_cancel_all(_id uuid, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.transfer_requests; n int := 0;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.transfer_requests WHERE id = _id) THEN
    RAISE EXCEPTION 'الطلب غير موجود' USING ERRCODE = '23503';
  END IF;
  FOR m IN SELECT * FROM ops_private.tr_batch_members(_id) LOOP
    CONTINUE WHEN m.status <> 'pending' AND m.id <> _id;
    PERFORM ops_private.tr_cancel(m.id, _reason);
    n := n + 1;
  END LOOP;
  RETURN jsonb_build_object('count', n);
END $$;

-- finance pays the request — and, for a batch, every approved request of it — as ONE transfer: same account,
-- method, transfer number and date; a cross-currency amount is shared by each request's net; the bank fee once.
-- _receipts = {request_id: path} (each path under its own request id, the unchanged rule).
CREATE OR REPLACE FUNCTION ops_private.tr_pay_all(_key uuid, _id uuid, _method uuid, _account uuid, _transfer_ref text,
  _receiver text, _doc_date date, _receipts jsonb, _notes text, _paid numeric, _fee numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.transfer_requests; ms public.transfer_requests[] := '{}'; tot numeric := 0; left_ numeric; part numeric;
        i int := 0; n int; r jsonb; first jsonb; refs jsonb := '[]'; b uuid;
BEGIN
  IF NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'تنفيذ طلبات التحويل للحسابات' USING ERRCODE = '42501';
  END IF;
  SELECT batch_id INTO b FROM public.transfer_requests WHERE id = _id;
  IF b IS NULL THEN
    RETURN ops_private.tr_pay_route(_key, _id, _method, _account, _transfer_ref, _receiver, _doc_date,
                                    coalesce(_receipts->>_id::text, ''), _notes, _paid, _fee);
  END IF;
  FOR m IN SELECT * FROM ops_private.tr_batch_members(_id) LOOP
    CONTINUE WHEN m.status IN ('rejected', 'cancelled');
    -- paid before on its own (not by this payment): leave it out
    CONTINUE WHEN m.status = 'executed' AND NOT EXISTS (
      SELECT 1 FROM public.fin_documents d WHERE d.id = m.document_id
         AND d.idempotency_key = md5(_key::text || ':' || m.id::text)::uuid);
    IF m.status = 'pending' THEN
      RAISE EXCEPTION 'الطلب % في نفس الطلب المجمّع لسه مستني موافقة المدير العام', m.ref USING ERRCODE = '23514';
    END IF;
    ms := ms || m;
    tot := tot + m.amount - coalesce(m.wht_amount, 0);
  END LOOP;
  n := cardinality(ms);
  IF n = 0 THEN RAISE EXCEPTION 'مفيش حاجة تتحوّل في الطلب ده' USING ERRCODE = '23514'; END IF;
  left_ := _paid;
  FOREACH m IN ARRAY ms LOOP
    i := i + 1;
    part := CASE WHEN _paid IS NULL THEN NULL
                 WHEN i = n THEN left_
                 WHEN tot > 0 THEN round(_paid * (m.amount - coalesce(m.wht_amount, 0)) / tot, 2)
                 ELSE 0 END;
    IF _paid IS NOT NULL THEN left_ := left_ - part; END IF;
    r := ops_private.tr_pay_route(md5(_key::text || ':' || m.id::text)::uuid, m.id, _method, _account, _transfer_ref,
           _receiver, _doc_date, coalesce(_receipts->>m.id::text, ''), _notes, part, CASE WHEN i = 1 THEN _fee ELSE 0 END);
    IF first IS NULL THEN first := r; END IF;
    refs := refs || jsonb_build_array(r->>'ref');
  END LOOP;
  RETURN first || jsonb_build_object('refs', refs, 'count', n,
    'ref', (SELECT string_agg(x, '، ') FROM jsonb_array_elements_text(refs) x));
END $$;

-- overlay for the screens: the batch of each request the caller may see
CREATE OR REPLACE FUNCTION ops_private.tr_batches(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', q.id, 'batch_id', b.id, 'batch_ref', b.ref,
           'members', (SELECT jsonb_agg(jsonb_build_object('id', x.id, 'ref', x.ref, 'status', x.status,
                                'booking_ref', r.ref, 'amount', x.amount, 'wht', coalesce(x.wht_amount, 0))
                                ORDER BY x.created_at, x.ref)
                         FROM public.transfer_requests x LEFT JOIN public.reservations r ON r.id = x.reservation_id
                        WHERE x.batch_id = b.id),
           'total', (SELECT sum(x.amount) FROM public.transfer_requests x
                      WHERE x.batch_id = b.id AND x.status NOT IN ('rejected', 'cancelled')),
           'net', (SELECT sum(x.amount - coalesce(x.wht_amount, 0)) FROM public.transfer_requests x
                    WHERE x.batch_id = b.id AND x.status NOT IN ('rejected', 'cancelled')))), '[]')
  FROM public.transfer_requests q JOIN public.transfer_request_batches b ON b.id = q.batch_id
  WHERE q.id = ANY (_ids) AND auth.uid() IS NOT NULL
    AND (ops_private.tr_manager() OR q.requested_by = auth.uid())
$$;

-- «مستحقات الدفع»: the open request on each booking (who asked, its state, its last day, its batch)
CREATE OR REPLACE FUNCTION ops_private.payables_open_requests(_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE rid uuid; l record; out jsonb := '[]'; o jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT (ops_private.can_payables() OR ops_private.hb_can_view()) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  IF cardinality(_ids) > 1000 THEN RAISE EXCEPTION 'حجوزات كتير' USING ERRCODE = '22023'; END IF;
  FOREACH rid IN ARRAY coalesce(_ids, '{}') LOOP
    SELECT * INTO l FROM ops_private.tr_booking_line(rid);
    CONTINUE WHEN l.ref IS NULL OR l.supplier IS NULL;
    SELECT jsonb_build_object('reservation_id', rid, 'id', q2.id, 'ref', q2.ref, 'status', q2.status,
             'amount', q2.amount, 'pay_by', q2.pay_by, 'by', coalesce(p.full_name, ''), 'mine', q2.requested_by = auth.uid(),
             'created_at', q2.created_at, 'batch_ref', b.ref)
      INTO o
      FROM public.transfer_requests q2 JOIN public.reservations rr ON rr.id = q2.reservation_id
      LEFT JOIN public.profiles p ON p.id = q2.requested_by
      LEFT JOIN public.transfer_request_batches b ON b.id = q2.batch_id
     WHERE coalesce(rr.group_id, rr.id) = (SELECT coalesce(r0.group_id, r0.id) FROM public.reservations r0 WHERE r0.id = rid)
       AND q2.purpose = 'supplier_deposit' AND q2.status IN ('pending', 'approved')
       AND q2.party_id = l.supplier AND q2.currency::text = l.currency
     ORDER BY q2.created_at LIMIT 1;
    IF o IS NOT NULL THEN out := out || jsonb_build_array(o); END IF;
    o := NULL;
  END LOOP;
  RETURN out;
END $$;

REVOKE ALL ON FUNCTION ops_private.tr_batch_members(uuid) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.tr_batch_create(uuid, text, jsonb, text, uuid, text, text, text, text, date) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.tr_decide_all(uuid, boolean, uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.tr_cancel_all(uuid, text) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.tr_pay_all(uuid, uuid, uuid, uuid, text, text, date, jsonb, text, numeric, numeric) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.tr_batches(uuid[]) FROM PUBLIC;
REVOKE ALL ON FUNCTION ops_private.payables_open_requests(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.tr_batch_create(uuid, text, jsonb, text, uuid, text, text, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.tr_decide_all(uuid, boolean, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.tr_cancel_all(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.tr_pay_all(uuid, uuid, uuid, uuid, text, text, date, jsonb, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.tr_batches(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.payables_open_requests(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.transfer_request_batch_create(_party uuid, _currency text, _items jsonb,
  _source_kind text DEFAULT 'bank', _source_account uuid DEFAULT NULL, _payee_name text DEFAULT '',
  _payee_bank text DEFAULT '', _payee_account text DEFAULT '', _description text DEFAULT '', _pay_by date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.tr_batch_create(_party, _currency, _items, _source_kind, _source_account, _payee_name,
                                     _payee_bank, _payee_account, _description, _pay_by) $$;
CREATE OR REPLACE FUNCTION public.transfer_request_decide_all(_id uuid, _approve boolean, _account uuid DEFAULT NULL,
  _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.tr_decide_all(_id, _approve, _account, _note) $$;
CREATE OR REPLACE FUNCTION public.transfer_request_cancel_all(_id uuid, _reason text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.tr_cancel_all(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.transfer_request_pay_all(_key uuid, _id uuid, _method uuid, _account uuid DEFAULT NULL,
  _transfer_ref text DEFAULT '', _receiver text DEFAULT '', _doc_date date DEFAULT NULL, _receipts jsonb DEFAULT '{}',
  _notes text DEFAULT '', _paid numeric DEFAULT NULL, _fee numeric DEFAULT 0)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.tr_pay_all(_key, _id, _method, _account, _transfer_ref, _receiver, _doc_date, _receipts, _notes, _paid, _fee) $$;
CREATE OR REPLACE FUNCTION public.transfer_request_batches(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.tr_batches(_ids) $$;
CREATE OR REPLACE FUNCTION public.payables_open_requests(_ids uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.payables_open_requests(_ids) $$;

REVOKE ALL ON FUNCTION public.transfer_request_batch_create(uuid, text, jsonb, text, uuid, text, text, text, text, date) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_request_decide_all(uuid, boolean, uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_request_cancel_all(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_request_pay_all(uuid, uuid, uuid, uuid, text, text, date, jsonb, text, numeric, numeric) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.transfer_request_batches(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.payables_open_requests(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.transfer_request_batch_create(uuid, text, jsonb, text, uuid, text, text, text, text, date) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_request_decide_all(uuid, boolean, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_request_cancel_all(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_request_pay_all(uuid, uuid, uuid, uuid, text, text, date, jsonb, text, numeric, numeric) TO authenticated;
GRANT EXECUTE ON FUNCTION public.transfer_request_batches(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.payables_open_requests(uuid[]) TO authenticated;
