-- «تأمين للمورد» (owner 2026-11-16): money we put with a supplier against our bookings with him.
-- Paid only through a transfer request (GM approves, finance executes) → an unallocated supplier
-- payment. Later finance / GM either deduct it from what we owe on bookings, or take it back into
-- one of our accounts (supplier refund) — always with a reason.
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

ALTER TABLE public.transfer_requests DROP CONSTRAINT transfer_requests_purpose_check;
ALTER TABLE public.transfer_requests ADD CONSTRAINT transfer_requests_purpose_check
  CHECK (purpose = ANY (ARRAY['customer_withdrawal', 'supplier_deposit', 'supplier_insurance', 'other']));
ALTER TABLE public.transfer_requests DROP CONSTRAINT transfer_requests_shape;
ALTER TABLE public.transfer_requests ADD CONSTRAINT transfer_requests_shape CHECK (
  CASE purpose
    WHEN 'customer_withdrawal' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'supplier_deposit' THEN party_id IS NOT NULL AND reservation_id IS NOT NULL AND category = ''
    WHEN 'supplier_insurance' THEN party_id IS NOT NULL AND reservation_id IS NULL AND category = ''
    WHEN 'other' THEN party_id IS NULL AND reservation_id IS NULL AND category <> ''
    ELSE NULL
  END);

-- the general manager records supplier payments too (owner 2026-11-16: «الحسابات والمدير العام»)
INSERT INTO public.access_permissions(role_code, permission)
SELECT 'general_manager', 'supplier_payments.create'
 WHERE NOT EXISTS (SELECT 1 FROM public.access_permissions WHERE role_code = 'general_manager' AND permission = 'supplier_payments.create');

DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.tr_create'::regproc);
  out := pg_temp.rep(src, $a$IF _purpose NOT IN ('customer_withdrawal','supplier_deposit','other') THEN$a$,
                          $a$IF _purpose NOT IN ('customer_withdrawal','supplier_deposit','supplier_insurance','other') THEN$a$);
  out := pg_temp.rep(out, $a$IF descr = '' AND _purpose <> 'supplier_deposit' THEN$a$,
                          $a$IF descr = '' AND _purpose NOT IN ('supplier_deposit', 'supplier_insurance') THEN$a$);
  out := pg_temp.rep(out, $a$  ELSE
    IF coalesce(_category, '') NOT IN ('mission','purchase','other') THEN$a$, $a$  ELSIF _purpose = 'supplier_insurance' THEN
    p := fin_private.lock_party(_party, 'supplier');
    IF cur = '' THEN cur := coalesce(p.default_currency, 'EGP'); END IF;
    SELECT * INTO q FROM public.transfer_requests
     WHERE party_id = p.id AND purpose = 'supplier_insurance' AND currency = cur AND status IN ('pending', 'approved') LIMIT 1;
    IF q.id IS NOT NULL THEN
      RAISE EXCEPTION 'فيه طلب تأمين مفتوح للمورد ده (الطلب %)؛ استنى لما يتحوّل أو يتلغي', q.ref USING ERRCODE = '23505';
    END IF;
    IF pacc = '' THEN
      pa := ops_private.tr_payout_for(p.id, cur);
      IF pa.id IS NOT NULL THEN
        pa_id := pa.id; pname := pa.holder_name; pbank := ops_private.tr_payout_bank(pa); pacc := ops_private.tr_payout_number(pa);
      END IF;
    END IF;
    IF pname = '' THEN pname := p.name; END IF;
    reason := 'تأمين للمورد ' || p.name || ' — بيتخصم بعدين من اللي علينا على حجوزاتنا معاه أو يرجعلنا';
    descr := CASE WHEN descr = '' THEN reason ELSE reason || E'\n' || descr END;
  ELSE
    IF coalesce(_category, '') NOT IN ('mission','purchase','other') THEN$a$);
  out := pg_temp.rep(out, $a$THEN 'مفيش حساب تحويل محفوظ للمورد ده؛ اكتب رقم الحساب، أو خلّي التعاقدات تسجله في صفحة الفندق/المورد'$a$,
                          $a$THEN 'مفيش حساب تحويل محفوظ للمورد ده؛ اكتب رقم الحساب، أو خلّي التعاقدات تسجله في صفحة الفندق/المورد'
        WHEN _purpose = 'supplier_insurance' THEN 'مفيش حساب تحويل محفوظ للمورد ده؛ اكتب رقم الحساب'$a$);
  EXECUTE out;

  src := pg_get_functiondef('ops_private.tr_execute_fx'::regproc);
  out := pg_temp.rep(src, $a$k := CASE q.purpose WHEN 'customer_withdrawal' THEN 'customer_refund' WHEN 'supplier_deposit' THEN 'supplier_payment' ELSE 'expense' END;$a$,
                          $a$k := CASE q.purpose WHEN 'customer_withdrawal' THEN 'customer_refund' WHEN 'supplier_deposit' THEN 'supplier_payment'
                         WHEN 'supplier_insurance' THEN 'supplier_payment' ELSE 'expense' END;$a$);
  out := pg_temp.rep(out, $a$  ELSIF q.purpose = 'supplier_deposit' THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');$a$, $a$  ELSIF q.purpose = 'supplier_insurance' THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');
  ELSIF q.purpose = 'supplier_deposit' THEN
    PERFORM fin_private.lock_party(q.party_id, 'supplier');$a$);
  EXECUTE out;
END $do$;

-- Deducting the insurance from what we owe on bookings (finance / GM), with a reason.
CREATE TABLE public.supplier_insurance_uses (
  idempotency_key uuid PRIMARY KEY,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  amount numeric NOT NULL CHECK (amount > 0),
  items jsonb NOT NULL,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 2 AND 500),
  created_by uuid REFERENCES public.profiles(id) DEFAULT auth.uid(),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.supplier_insurance_uses ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_insurance_uses FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.supplier_insurance_apply(_key uuid, _party uuid, _currency text, _items jsonb, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u public.supplier_insurance_uses; it jsonb; rid uuid; amt numeric; left_ numeric; room numeric; d public.fin_documents; take numeric;
        total numeric := 0; cur text := upper(btrim(coalesce(_currency, ''))); why text := btrim(coalesce(_reason, '')); ref text;
        done jsonb := '[]';
BEGIN
  IF NOT public.access_can('supplier_payments.create') THEN
    RAISE EXCEPTION 'الخصم من التأمين للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _key IS NULL THEN RAISE EXCEPTION 'مفتاح العملية مفقود' USING ERRCODE = '22023'; END IF;
  SELECT * INTO u FROM public.supplier_insurance_uses WHERE idempotency_key = _key;
  IF u.idempotency_key IS NOT NULL THEN RETURN jsonb_build_object('amount', u.amount, 'items', u.items, 'replayed', true); END IF;
  IF length(why) < 2 THEN RAISE EXCEPTION 'اكتب سبب الخصم من التأمين' USING ERRCODE = '23514'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) = 0 THEN
    RAISE EXCEPTION 'اختار الحجوزات اللي هيتخصم عليها' USING ERRCODE = '22023';
  END IF;
  PERFORM fin_private.lock_party(_party, 'supplier');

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
      PERFORM fin_private.alloc(d, rid, take, 'خصم من التأمين — ' || left(why, 200));
      left_ := left_ - take;
    END LOOP;
    IF left_ > 0 THEN
      RAISE EXCEPTION 'التأمين اللي عند المورد مش مكفي (ناقص % %)', left_, cur USING ERRCODE = '23514';
    END IF;
    PERFORM ops_private.res_event(rid, 'deposit_paid', NULL, NULL, left(why, 500),
      jsonb_build_object('from', 'insurance', 'amount', amt, 'currency', cur));
    total := total + amt;
    done := done || jsonb_build_array(jsonb_build_object('reservation', rid, 'ref', ref, 'amount', amt));
  END LOOP;
  IF total = 0 THEN RAISE EXCEPTION 'اكتب مبلغ على حجز واحد على الأقل' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.supplier_insurance_uses(idempotency_key, party_id, currency, amount, items, reason)
  VALUES (_key, _party, cur, total, done, why);
  RETURN jsonb_build_object('amount', total, 'items', done, 'replayed', false);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_insurance_apply(uuid, uuid, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_insurance_apply(uuid, uuid, text, jsonb, text) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_insurance_apply(_key uuid, _party uuid, _currency text, _items jsonb, _reason text)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.supplier_insurance_apply(_key, _party, _currency, _items, _reason) $$;
REVOKE ALL ON FUNCTION public.supplier_insurance_apply(uuid, uuid, text, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_insurance_apply(uuid, uuid, text, jsonb, text) TO authenticated;

-- The profile: what we owe / what is ours with him, insurance, open requests and the insurance log.
DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure);
  out := pg_temp.rep(src, $a$'hotels', public.access_can('hotels.manage')),$a$,
    $a$'hotels', public.access_can('hotels.manage'), 'pay', public.access_can('supplier_payments.create')),$a$);
  out := pg_temp.rep(out, $a$    'stats', stats,$a$, $a$    'stats', stats,
    'insurance', CASE WHEN money THEN (
       SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c,
                'balance', fin_private.supplier_advance(_party, c),
                'overpaid', coalesce((SELECT sum(greatest(fin_private.sup_paid(x.rid, _party, c) - x.cost, 0))
                                        FROM (SELECT t.reservation_id rid, sum(t.cost_total) cost FROM public.reservation_line_totals t
                                               WHERE t.supplier_party_id = _party AND t.currency = c GROUP BY 1) x), 0)) ORDER BY c), '[]')
         FROM (SELECT DISTINCT currency c FROM public.fin_documents
                WHERE party_id = _party AND kind IN ('supplier_payment', 'supplier_refund') AND status = 'posted'
               UNION SELECT DISTINCT currency FROM public.reservation_line_totals WHERE supplier_party_id = _party) cc) END,
    'requests', CASE WHEN money THEN (
       SELECT coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'ref', q.ref, 'purpose', q.purpose, 'amount', q.amount,
                'currency', q.currency, 'status', q.status, 'created_at', q.created_at,
                'booking', (SELECT ref FROM public.reservations WHERE id = q.reservation_id)) ORDER BY q.created_at DESC), '[]')
         FROM (SELECT * FROM public.transfer_requests WHERE party_id = _party AND purpose IN ('supplier_deposit', 'supplier_insurance')
                ORDER BY created_at DESC LIMIT 30) q) END,
    'insurance_log', CASE WHEN money THEN (
       SELECT coalesce(jsonb_agg(e ORDER BY e->>'at' DESC), '[]') FROM (
         SELECT jsonb_build_object('kind', 'paid', 'at', d.created_at, 'date', d.doc_date, 'ref', d.ref, 'amount', d.amount,
                  'currency', d.currency, 'note', coalesce(nullif(d.notes, ''), d.reason, ''),
                  'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by)) e
           FROM public.fin_documents d
          WHERE d.party_id = _party AND d.kind = 'supplier_payment' AND d.status = 'posted'
            AND EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = d.id AND q.purpose = 'supplier_insurance')
         UNION ALL
         SELECT jsonb_build_object('kind', 'used', 'at', u.created_at, 'date', (u.created_at AT TIME ZONE 'Africa/Cairo')::date,
                  'ref', (SELECT string_agg(x->>'ref', '، ') FROM jsonb_array_elements(u.items) x), 'amount', u.amount,
                  'currency', u.currency, 'note', u.reason, 'by', (SELECT full_name FROM public.profiles WHERE id = u.created_by))
           FROM public.supplier_insurance_uses u WHERE u.party_id = _party
         UNION ALL
         SELECT jsonb_build_object('kind', 'back', 'at', d.created_at, 'date', d.doc_date, 'ref', d.ref, 'amount', d.amount,
                  'currency', d.currency, 'note', coalesce(d.notes, ''),
                  'account', (SELECT name FROM public.cash_accounts WHERE id = d.cash_account_id),
                  'by', (SELECT full_name FROM public.profiles WHERE id = d.created_by))
           FROM public.fin_documents d WHERE d.party_id = _party AND d.kind = 'supplier_refund' AND d.status = 'posted'
       ) z) END,$a$);
  EXECUTE out;
END $do$;
