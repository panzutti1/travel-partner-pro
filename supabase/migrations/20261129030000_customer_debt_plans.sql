-- «متابعة التحصيل»: split what a customer owes into instalments (owner 2026-11-29: «ممكن أقسطها له … على كم مرحلة
-- وكل مرحلة إمتى … وتحتها كل قسط وميعاده جه ولا لا … وخانة تسجيل الدفع … تروح للحسابات تأكد التحويل … ولما
-- الحسابات تأكد تتشال من الإجمالي ومن القسط ومن صفحة العميل، كل حاجة تأثر مع بعض»).
--  • a plan covers the customer's WHOLE debt in one currency at the time it is made (bookings + opening balance), as
--    dated instalments that add up to it; a new plan replaces the old one (kept, `replaced_at`).
--  • paying stays the ONE way money comes in: «تسجيل الدفع» = `customer_payment_record(…, 'debt')` → waits for
--    finance / the cashbox → once confirmed it pays his bookings (deposit_pay_debts) and the rest nets his opening
--    balance (confirmed_credit) — so the customer page, the statement and «متابعة التحصيل» all move together.
--  • the instalments' state is computed, never stored: confirmed money received since the plan was made fills them
--    oldest first → paid / partial / due / late.
CREATE TABLE IF NOT EXISTS public.customer_debt_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  total numeric(14,2) NOT NULL CHECK (total > 0),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  created_by uuid DEFAULT auth.uid(),
  replaced_at timestamptz,
  replaced_by uuid
);
CREATE TABLE IF NOT EXISTS public.customer_debt_plan_items (
  plan_id uuid NOT NULL REFERENCES public.customer_debt_plans(id),
  seq int NOT NULL CHECK (seq > 0),
  due_date date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (plan_id, seq)
);
CREATE INDEX IF NOT EXISTS customer_debt_plans_party ON public.customer_debt_plans(party_id, currency) WHERE replaced_at IS NULL;
ALTER TABLE public.customer_debt_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_debt_plan_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_debt_plans, public.customer_debt_plan_items FROM anon, authenticated;

-- what the customer owes now in a currency (the «متابعة التحصيل» rows: bookings + opening balance)
CREATE OR REPLACE FUNCTION ops_private.customer_owed_now(_party uuid, _currency text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT round(coalesce(sum((x->>'outstanding')::numeric), 0), 2)
    FROM jsonb_array_elements(coalesce(ops_private.receivables(), '[]'::jsonb)) x
   WHERE x->>'customer_id' = _party::text AND x->>'currency' = _currency
$function$;

-- confirmed money in from the customer since a moment (receipts posted, not waiting for / refused by finance)
CREATE OR REPLACE FUNCTION ops_private.customer_paid_since(_party uuid, _currency text, _since timestamptz)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT round(coalesce(sum(d.amount), 0), 2)
    FROM public.fin_documents d
    LEFT JOIN public.payment_methods m ON m.id = d.payment_method_id
   WHERE d.party_id = _party AND d.currency = _currency AND d.kind = 'receipt' AND d.status = 'posted'
     AND d.created_at >= _since AND coalesce(m.code, '') <> 'opening'
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks t WHERE t.document_id = d.id AND t.status <> 'confirmed')
$function$;

CREATE OR REPLACE FUNCTION ops_private.customer_debt_plan_set(_party uuid, _currency text, _items jsonb, _note text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE cur text := upper(btrim(coalesce(_currency, ''))); owed numeric; tot numeric := 0; it jsonb; n int := 0;
        pid uuid; dd date; amt numeric; prev date;
BEGIN
  IF NOT ops_private.rcv_can() THEN
    RAISE EXCEPTION 'تقسيط المديونية للحسابات' USING ERRCODE = '42501';
  END IF;
  PERFORM fin_private.lock_party(_party, NULL);
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) < 1 THEN
    RAISE EXCEPTION 'اكتب الأقساط' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_items) > 36 THEN RAISE EXCEPTION 'أقصى حاجة 36 قسط' USING ERRCODE = '22023'; END IF;
  owed := ops_private.customer_owed_now(_party, cur);
  IF owed <= 0 THEN RAISE EXCEPTION 'العميل مش عليه فلوس بالعملة دي' USING ERRCODE = '23514'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    BEGIN
      dd := (it->>'date')::date; amt := round((it->>'amount')::numeric, 2);
    EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'القسط % مش مكتوب صح', n USING ERRCODE = '22023';
    END;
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

-- ending a plan (back to one amount)
CREATE OR REPLACE FUNCTION ops_private.customer_debt_plan_end(_party uuid, _currency text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.rcv_can() THEN
    RAISE EXCEPTION 'تقسيط المديونية للحسابات' USING ERRCODE = '42501';
  END IF;
  UPDATE public.customer_debt_plans SET replaced_at = now(), replaced_by = auth.uid()
   WHERE party_id = _party AND currency = upper(btrim(_currency)) AND replaced_at IS NULL;
END $function$;

-- every live plan with its instalments' state
CREATE OR REPLACE FUNCTION ops_private.customer_debt_plans()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE out jsonb := '[]'; p public.customer_debt_plans; paid numeric; left_ numeric; items jsonb; i record;
        got numeric; today date := ops_private.hb_today(); st text;
BEGIN
  IF NOT ops_private.rcv_can() THEN RETURN '[]'; END IF;
  FOR p IN SELECT * FROM public.customer_debt_plans WHERE replaced_at IS NULL ORDER BY created_at LOOP
    paid := ops_private.customer_paid_since(p.party_id, p.currency, p.created_at);
    left_ := paid; items := '[]';
    FOR i IN SELECT * FROM public.customer_debt_plan_items WHERE plan_id = p.id ORDER BY seq LOOP
      got := least(i.amount, greatest(left_, 0));
      left_ := left_ - got;
      st := CASE WHEN got >= i.amount - 0.005 THEN 'paid'
                 WHEN i.due_date < today THEN 'late'
                 WHEN got > 0 THEN 'partial'
                 WHEN i.due_date = today THEN 'due'
                 ELSE 'upcoming' END;
      items := items || jsonb_build_object('seq', i.seq, 'date', i.due_date, 'amount', i.amount, 'paid', round(got, 2),
                                           'left', round(i.amount - got, 2), 'state', st);
    END LOOP;
    out := out || jsonb_build_object('id', p.id, 'party_id', p.party_id, 'currency', p.currency, 'total', p.total,
                                     'paid', least(paid, p.total), 'note', p.note, 'created_at', p.created_at,
                                     'owed_now', ops_private.customer_owed_now(p.party_id, p.currency), 'items', items);
  END LOOP;
  RETURN out;
END $function$;

REVOKE ALL ON FUNCTION ops_private.customer_owed_now(uuid, text), ops_private.customer_paid_since(uuid, text, timestamptz) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.customer_debt_plan_set(uuid, text, jsonb, text), ops_private.customer_debt_plan_end(uuid, text), ops_private.customer_debt_plans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_debt_plan_set(uuid, text, jsonb, text), ops_private.customer_debt_plan_end(uuid, text), ops_private.customer_debt_plans() TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_debt_plan_set(_party uuid, _currency text, _items jsonb, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_debt_plan_set(_party, _currency, _items, _note) $function$;
CREATE OR REPLACE FUNCTION public.customer_debt_plan_end(_party uuid, _currency text)
RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_debt_plan_end(_party, _currency) $function$;
CREATE OR REPLACE FUNCTION public.customer_debt_plans()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_debt_plans() $function$;
REVOKE ALL ON FUNCTION public.customer_debt_plan_set(uuid, text, jsonb, text), public.customer_debt_plan_end(uuid, text), public.customer_debt_plans() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_debt_plan_set(uuid, text, jsonb, text), public.customer_debt_plan_end(uuid, text), public.customer_debt_plans() TO authenticated;
