-- «رصيد عند المورد» (owner 2026-11-17): money we transfer to a supplier as a balance for our bookings,
-- kept apart from «تأمين» (a guarantee, used only when someone chooses to). Paid through a transfer
-- request (purpose supplier_balance, GM approves, finance pays) → an unallocated supplier payment.
-- Finance / GM (`supplier_payments.create`) deduct from the balance (all, part or nothing) on bookings we
-- owe him — from the transfer request, «مستحقات الدفع» or the supplier page — or take it back; every
-- use shows in his statement. Pools: insurance = insurance paid − used − taken back (≤ the unallocated
-- advance); balance = the rest of the unallocated advance (top-ups, released / extra payments).
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

ALTER TABLE public.transfer_requests DROP CONSTRAINT transfer_requests_purpose_check;
ALTER TABLE public.transfer_requests ADD CONSTRAINT transfer_requests_purpose_check
  CHECK (purpose = ANY (ARRAY['customer_withdrawal', 'supplier_deposit', 'supplier_insurance', 'supplier_balance', 'other']));
ALTER TABLE public.transfer_requests DROP CONSTRAINT transfer_requests_shape;
ALTER TABLE public.transfer_requests ADD CONSTRAINT transfer_requests_shape CHECK (
  CASE purpose
    WHEN 'customer_withdrawal' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'supplier_deposit' THEN party_id IS NOT NULL AND reservation_id IS NOT NULL AND category = ''
    WHEN 'supplier_insurance' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'supplier_balance' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'other' THEN party_id IS NULL AND reservation_id IS NULL AND category <> ''
    ELSE NULL
  END);

ALTER TABLE public.supplier_insurance_uses
  ADD COLUMN IF NOT EXISTS pool text NOT NULL DEFAULT 'insurance' CHECK (pool IN ('insurance', 'balance'));

CREATE TABLE public.supplier_pool_backs (
  idempotency_key uuid PRIMARY KEY,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  pool text NOT NULL CHECK (pool IN ('insurance', 'balance')),
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  currency text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  reason text NOT NULL,
  created_by uuid REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.supplier_pool_backs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_pool_backs FROM anon, authenticated;

DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.tr_create'::regproc);
  out := pg_temp.rep(src, $a$('customer_withdrawal','supplier_deposit','supplier_insurance','other')$a$,
                          $a$('customer_withdrawal','supplier_deposit','supplier_insurance','supplier_balance','other')$a$);
  out := pg_temp.rep(out, $a$NOT IN ('supplier_deposit', 'supplier_insurance')$a$, $a$NOT IN ('supplier_deposit', 'supplier_insurance', 'supplier_balance')$a$);
  out := pg_temp.rep(out, $a$ELSIF _purpose = 'supplier_insurance' THEN$a$, $a$ELSIF _purpose IN ('supplier_insurance', 'supplier_balance') THEN$a$);
  out := pg_temp.rep(out, $a$purpose = 'supplier_insurance' AND currency = cur$a$, $a$purpose = _purpose AND currency = cur$a$);
  out := pg_temp.rep(out, $a$RAISE EXCEPTION 'فيه طلب تأمين مفتوح للمورد ده (الطلب %)؛ استنى لما يتحوّل أو يتلغي', q.ref$a$,
                          $a$RAISE EXCEPTION 'فيه طلب % مفتوح للمورد ده (الطلب %)؛ استنى لما يتحوّل أو يتلغي',
        CASE WHEN _purpose = 'supplier_balance' THEN 'رصيد' ELSE 'تأمين' END, q.ref$a$);
  out := pg_temp.rep(out, $a$reason := 'تأمين للمورد ' || p.name || ' — بيتخصم بعدين من اللي علينا على حجوزاتنا معاه أو يرجعلنا';$a$,
                          $a$reason := CASE WHEN _purpose = 'supplier_balance'
                 THEN 'رصيد لينا عند المورد ' || p.name || ' — بيتخصم منه اللي علينا على حجوزاتنا معاه'
                 ELSE 'تأمين للمورد ' || p.name || ' — بيتخصم بعدين من اللي علينا على حجوزاتنا معاه أو يرجعلنا' END;$a$);
  out := pg_temp.rep(out, $a$WHEN _purpose = 'supplier_insurance' THEN 'مفيش حساب$a$, $a$WHEN _purpose IN ('supplier_insurance', 'supplier_balance') THEN 'مفيش حساب$a$);
  EXECUTE out;

  src := pg_get_functiondef('ops_private.tr_execute_fx'::regproc);
  out := pg_temp.rep(src, $a$WHEN 'supplier_insurance' THEN 'supplier_payment' ELSE 'expense' END;$a$,
                          $a$WHEN 'supplier_insurance' THEN 'supplier_payment' WHEN 'supplier_balance' THEN 'supplier_payment' ELSE 'expense' END;$a$);
  out := pg_temp.rep(out, $a$ELSIF q.purpose = 'supplier_insurance' THEN$a$, $a$ELSIF q.purpose IN ('supplier_insurance', 'supplier_balance') THEN$a$);
  EXECUTE out;
END $do$;

-- What is ours with him, per pool.
CREATE OR REPLACE FUNCTION ops_private.sup_pools(_party uuid, _currency text)
RETURNS TABLE(insurance numeric, balance numeric) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE adv numeric := greatest(fin_private.supplier_advance(_party, _currency), 0); ins numeric;
BEGIN
  ins := coalesce((SELECT sum(d.amount) FROM public.fin_documents d
                    WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'supplier_payment' AND d.status = 'posted'
                      AND EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = d.id AND q.purpose = 'supplier_insurance')), 0)
       - coalesce((SELECT sum(u.amount) FROM public.supplier_insurance_uses u
                    WHERE u.party_id = _party AND u.currency = _currency AND u.pool = 'insurance'), 0)
       - coalesce((SELECT sum(b.amount) FROM public.supplier_pool_backs b JOIN public.fin_documents d ON d.id = b.document_id
                    WHERE b.party_id = _party AND b.currency = _currency AND b.pool = 'insurance' AND d.status = 'posted'), 0);
  ins := least(greatest(ins, 0), adv);
  RETURN QUERY SELECT round(ins, 2), round(adv - ins, 2);
END $$;
REVOKE ALL ON FUNCTION ops_private.sup_pools(uuid, text) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ops_private.sup_pools_json(_party uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_object_agg(c, jsonb_build_object('balance', x.balance, 'insurance', x.insurance)), '{}')
    FROM (SELECT DISTINCT currency c FROM public.fin_documents
           WHERE party_id = _party AND kind = 'supplier_payment' AND status = 'posted') cc
    CROSS JOIN LATERAL ops_private.sup_pools(_party, cc.c) x
   WHERE x.balance > 0 OR x.insurance > 0
$$;
REVOKE ALL ON FUNCTION ops_private.sup_pools_json(uuid) FROM PUBLIC;

-- Deduct from a pool on bookings we owe him (finance / GM), with a reason; idempotent by key.
CREATE OR REPLACE FUNCTION ops_private.supplier_pool_apply(_key uuid, _party uuid, _currency text, _pool text, _items jsonb, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u public.supplier_insurance_uses; it jsonb; rid uuid; amt numeric; left_ numeric; room numeric; d public.fin_documents; take numeric;
        total numeric := 0; want numeric := 0; cur text := upper(btrim(coalesce(_currency, ''))); why text := btrim(coalesce(_reason, ''));
        ref text; done jsonb := '[]'; avail numeric; word text;
BEGIN
  IF _pool NOT IN ('insurance', 'balance') THEN RAISE EXCEPTION 'اختار الرصيد ولا التأمين' USING ERRCODE = '22023'; END IF;
  word := CASE _pool WHEN 'balance' THEN 'الرصيد' ELSE 'التأمين' END;
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'الخصم من % للحسابات والمدير العام', word USING ERRCODE = '42501';
  END IF;
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح العملية مفقود' USING ERRCODE = '22023'; END IF;
  SELECT * INTO u FROM public.supplier_insurance_uses WHERE idempotency_key = _key;
  IF u.idempotency_key IS NOT NULL THEN RETURN jsonb_build_object('amount', u.amount, 'items', u.items, 'replayed', true); END IF;
  IF length(why) < 2 THEN RAISE EXCEPTION 'اكتب سبب الخصم من %', word USING ERRCODE = '23514'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'اختار الحجوزات اللي هيتخصم عليها' USING ERRCODE = '22023';
  END IF;
  PERFORM fin_private.lock_party(_party, 'supplier');
  SELECT CASE _pool WHEN 'balance' THEN x.balance ELSE x.insurance END INTO avail FROM ops_private.sup_pools(_party, cur) x;
  SELECT coalesce(sum(round(coalesce(nullif(v->>'amount', '')::numeric, 0), 2)), 0) INTO want FROM jsonb_array_elements(_items) v;
  IF want > coalesce(avail, 0) + 0.004 THEN
    RAISE EXCEPTION '% اللي عند المورد مش مكفي (عنده % %)', word, greatest(coalesce(avail, 0), 0), cur USING ERRCODE = '23514';
  END IF;

  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    rid := nullif(it->>'reservation', '')::uuid;
    amt := round(coalesce(nullif(it->>'amount', '')::numeric, 0), 2);
    CONTINUE WHEN amt = 0;
    IF amt < 0 THEN RAISE EXCEPTION 'المبلغ مينفعش يبقى بالسالب' USING ERRCODE = '23514'; END IF;
    SELECT r.ref INTO ref FROM public.reservations r
      JOIN public.reservation_line_totals t ON t.reservation_id = r.id
     WHERE r.id = rid AND t.supplier_party_id = _party AND t.currency = cur LIMIT 1;
    IF ref IS NULL THEN RAISE EXCEPTION 'الحجز ده مش مع المورد ده بالعملة دي' USING ERRCODE = '23514'; END IF;
    PERFORM 1 FROM public.reservations WHERE id = rid FOR UPDATE;
    room := (SELECT sum(t.cost_total) FROM public.reservation_line_totals t
              WHERE t.reservation_id = rid AND t.supplier_party_id = _party AND t.currency = cur)
            - fin_private.sup_paid(rid, _party, cur);
    IF amt > coalesce(room, 0) THEN
      RAISE EXCEPTION 'المبلغ على الحجز % أكبر من اللي علينا فيه (% %)', ref, greatest(coalesce(room, 0), 0), cur USING ERRCODE = '23514';
    END IF;
    left_ := amt;
    FOR d IN SELECT * FROM public.fin_documents
              WHERE party_id = _party AND kind = 'supplier_payment' AND status = 'posted' AND currency = cur
              ORDER BY doc_date, created_at FOR UPDATE LOOP
      EXIT WHEN left_ <= 0;
      take := least(left_, d.amount - fin_private.doc_allocated(d.id), fin_private.supplier_advance(_party, cur));
      CONTINUE WHEN take <= 0;
      PERFORM fin_private.alloc(d, rid, take, 'خصم من ' || word || ' — ' || left(why, 200));
      left_ := left_ - take;
    END LOOP;
    IF left_ > 0 THEN
      RAISE EXCEPTION '% اللي عند المورد مش مكفي (ناقص % %)', word, left_, cur USING ERRCODE = '23514';
    END IF;
    PERFORM ops_private.res_event(rid, 'deposit_paid', NULL, NULL, left(why, 500),
      jsonb_build_object('from', _pool, 'amount', amt, 'currency', cur));
    total := total + amt;
    done := done || jsonb_build_array(jsonb_build_object('reservation', rid, 'ref', ref, 'amount', amt));
  END LOOP;
  IF total = 0 THEN RAISE EXCEPTION 'اكتب مبلغ على حجز واحد على الأقل' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.supplier_insurance_uses(idempotency_key, party_id, currency, amount, items, reason, pool)
  VALUES (_key, _party, cur, total, done, why, _pool);
  RETURN jsonb_build_object('amount', total, 'items', done, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_pool_apply(uuid, uuid, text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_pool_apply(uuid, uuid, text, text, jsonb, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_pool_apply(_key uuid, _party uuid, _currency text, _pool text, _items jsonb, _reason text)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.supplier_pool_apply(_key, _party, _currency, _pool, _items, _reason) $$;
REVOKE ALL ON FUNCTION public.supplier_pool_apply(uuid, uuid, text, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_pool_apply(uuid, uuid, text, text, jsonb, text) TO authenticated;

-- the old insurance call keeps working
CREATE OR REPLACE FUNCTION ops_private.supplier_insurance_apply(_key uuid, _party uuid, _currency text, _items jsonb, _reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  SELECT ops_private.supplier_pool_apply(_key, _party, _currency, 'insurance', _items, _reason)
$$;

-- The supplier gives money of a pool back into one of our accounts.
CREATE OR REPLACE FUNCTION ops_private.supplier_pool_back(_key uuid, _party uuid, _pool text, _account uuid, _method uuid,
  _amount numeric, _date date, _transfer_ref text, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.supplier_pool_backs; cur text; avail numeric; d public.fin_documents; why text := btrim(coalesce(_reason, ''));
        word text; nm text;
BEGIN
  IF _pool NOT IN ('insurance', 'balance') THEN RAISE EXCEPTION 'اختار الرصيد ولا التأمين' USING ERRCODE = '22023'; END IF;
  word := CASE _pool WHEN 'balance' THEN 'الرصيد' ELSE 'التأمين' END;
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'تسجيل رجوع % للحسابات والمدير العام', word USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.supplier_pool_backs WHERE idempotency_key = _key;
  IF b.idempotency_key IS NOT NULL THEN RETURN jsonb_build_object('document_id', b.document_id, 'replayed', true); END IF;
  IF length(why) < 2 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '23514'; END IF;
  SELECT currency INTO cur FROM public.cash_accounts WHERE id = _account;
  IF cur IS NULL THEN RAISE EXCEPTION 'اختار الحساب اللي الفلوس دخلته' USING ERRCODE = '22023'; END IF;
  PERFORM fin_private.lock_party(_party, 'supplier');
  SELECT CASE _pool WHEN 'balance' THEN x.balance ELSE x.insurance END INTO avail FROM ops_private.sup_pools(_party, cur) x;
  IF coalesce(_amount, 0) > coalesce(avail, 0) + 0.004 THEN
    RAISE EXCEPTION 'المبلغ أكبر من % اللي عند المورد (% %)', word, greatest(coalesce(avail, 0), 0), cur USING ERRCODE = '23514';
  END IF;
  SELECT name INTO nm FROM public.parties WHERE id = _party;
  PERFORM fin_private.record_refund(_key, 'supplier', _party, _account, _method, _amount, coalesce(_date, ops_private.hb_today()),
    coalesce(_transfer_ref, ''), coalesce(nm, ''), 'رجوع من ' || word || ' — ' || left(why, 400));
  d := fin_private.existing(_key, 'supplier_refund');
  INSERT INTO public.supplier_pool_backs(idempotency_key, party_id, pool, document_id, currency, amount, reason)
  VALUES (_key, _party, _pool, d.id, cur, d.amount, why);
  RETURN jsonb_build_object('document_id', d.id, 'ref', d.ref, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_pool_back(uuid, uuid, text, uuid, uuid, numeric, date, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_pool_back(uuid, uuid, text, uuid, uuid, numeric, date, text, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_pool_back(_key uuid, _party uuid, _pool text, _account uuid, _method uuid,
  _amount numeric, _date date, _transfer_ref text, _reason text)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$
  SELECT ops_private.supplier_pool_back(_key, _party, _pool, _account, _method, _amount, _date, _transfer_ref, _reason) $$;
REVOKE ALL ON FUNCTION public.supplier_pool_back(uuid, uuid, text, uuid, uuid, numeric, date, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_pool_back(uuid, uuid, text, uuid, uuid, numeric, date, text, text) TO authenticated;

-- Balances of many suppliers at once (payables, transfer requests): finance / GM / payables readers.
CREATE OR REPLACE FUNCTION ops_private.supplier_pools(_parties uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('supplier_payments.create') OR (public.access_can('supplier_costs.view') AND ops_private.can_payables())) THEN
    RETURN '{}'::jsonb;
  END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(p, j), '{}') FROM (
            SELECT p, ops_private.sup_pools_json(p) j FROM unnest(coalesce(_parties, '{}')) p) z WHERE j <> '{}'::jsonb);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_pools(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_pools(uuid[]) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_pools(_parties uuid[])
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.supplier_pools(_parties) $$;
REVOKE ALL ON FUNCTION public.supplier_pools(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_pools(uuid[]) TO authenticated;

DO $do$
DECLARE src text; out text;
BEGIN
  -- profile: pools per currency, balance requests and the pool on every log line
  src := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure);
  out := pg_temp.rep(src, $a$    'requests', CASE WHEN money THEN ($a$,
    $a$    'pools', CASE WHEN money THEN (
       SELECT coalesce(jsonb_agg(jsonb_build_object('currency', cc.c, 'balance', x.balance, 'insurance', x.insurance) ORDER BY cc.c), '[]')
         FROM (SELECT DISTINCT currency c FROM public.fin_documents
                WHERE party_id = _party AND kind IN ('supplier_payment', 'supplier_refund') AND status = 'posted') cc
         CROSS JOIN LATERAL ops_private.sup_pools(_party, cc.c) x) END,
    'requests', CASE WHEN money THEN ($a$);
  out := pg_temp.rep(out, $a$purpose IN ('supplier_deposit', 'supplier_insurance')$a$, $a$purpose IN ('supplier_deposit', 'supplier_insurance', 'supplier_balance')$a$);
  out := pg_temp.rep(out, $a$q.document_id = d.id AND q.purpose = 'supplier_insurance')$a$,
                          $a$q.document_id = d.id AND q.purpose IN ('supplier_insurance', 'supplier_balance'))$a$);
  out := pg_temp.rep(out, $a$jsonb_build_object('kind', 'paid', 'at', d.created_at,$a$,
    $a$jsonb_build_object('kind', 'paid', 'pool', (SELECT CASE WHEN q.purpose = 'supplier_balance' THEN 'balance' ELSE 'insurance' END
                                     FROM public.transfer_requests q WHERE q.document_id = d.id LIMIT 1), 'at', d.created_at,$a$);
  out := pg_temp.rep(out, $a$jsonb_build_object('kind', 'used', 'at', u.created_at,$a$, $a$jsonb_build_object('kind', 'used', 'pool', u.pool, 'at', u.created_at,$a$);
  out := pg_temp.rep(out, $a$jsonb_build_object('kind', 'back', 'at', d.created_at,$a$,
    $a$jsonb_build_object('kind', 'back', 'pool', (SELECT b.pool FROM public.supplier_pool_backs b WHERE b.document_id = d.id), 'at', d.created_at,$a$);
  EXECUTE out;

  -- directory: our balance / insurance with every supplier
  src := pg_get_functiondef('ops_private.supplier_directory'::regproc);
  out := pg_temp.rep(src, $a$'owed', CASE WHEN money AND ops_private.can_payables() THEN coalesce((SELECT o FROM owed WHERE owed.sid = p.id), '{}') END$a$,
    $a$'owed', CASE WHEN money AND ops_private.can_payables() THEN coalesce((SELECT o FROM owed WHERE owed.sid = p.id), '{}') END,
      'ours', CASE WHEN money AND ops_private.can_payables() THEN ops_private.sup_pools_json(p.id) END$a$);
  EXECUTE out;

  -- statement: every deduction from the balance / insurance shows (no amount: the payment is already there)
  src := pg_get_functiondef('fin_private.statement_entries'::regproc);
  out := pg_temp.rep(src, $a$OR (o.kind = 'direct_payment' AND o.supplier_party_id = _party))))$a$,
    $a$OR (o.kind = 'direct_payment' AND o.supplier_party_id = _party))))
  UNION ALL
  SELECT (u.created_at AT TIME ZONE 'Africa/Cairo')::date, 3, u.created_at, 'pool_use',
         (SELECT string_agg(x->>'ref', '، ') FROM jsonb_array_elements(u.items) x),
         concat_ws(' — ', CASE u.pool WHEN 'balance' THEN 'خصم من رصيدنا عند المورد' ELSE 'خصم من التأمين' END
                          || ' ' || to_char(u.amount, 'FM999,999,999,990.##') || ' ' || u.currency, nullif(u.reason, '')),
         0::numeric, 0::numeric, NULL::uuid, NULL::uuid
  FROM public.supplier_insurance_uses u WHERE _side = 'supplier' AND u.party_id = _party AND u.currency = _currency$a$);
  EXECUTE out;
END $do$;
