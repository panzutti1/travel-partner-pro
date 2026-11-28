-- «خصم / إضافة» phase 2 (owner 2026-11-27/28): the general manager may ADD an amount to a customer's account
-- (he owes more) or a supplier's account (we owe him more), on the whole account (no booking), with a reason,
-- and cancel a wrong discount or addition. Owner's choices: on the whole account; it counts in profit (customer
-- addition = income 4940 «إيراد إضافات على العملاء», supplier addition = expense 6960 «مصروفات إضافية للموردين»);
-- a mistake can be cancelled; the papers say «إضافة» / «خصم» only.
--
-- How an addition lives (no booking, no cash): a row in `party_adjustments` + one journal entry
-- (customer: Dr 1200 party / Cr 4940; supplier: Dr 6960 / Cr 2100 party). Money the party has on account
-- (customer: confirmed unallocated balance; supplier: our unallocated advance) covers it first; the rest is
-- owed. So `confirmed_credit` (spendable / withdrawable balance) leaves out the covered part, and the reports
-- (balances, running statement, statement detail, customer / supplier profile, net position) add it.
-- Cancelling an addition posts the mirror entry; cancelling a discount reverses its two documents
-- (`fin_private.reverse`, allocations released, the NET account back to 0).

-- ---------------------------------------------------------------- books
INSERT INTO public.ledger_accounts(code, name, type, is_group, is_active, parent_id, system_key, notes)
SELECT '4940', 'إيراد إضافات على العملاء', 'revenue', false, true,
       (SELECT parent_id FROM public.ledger_accounts WHERE system_key = 'disc_received'), 'adj_income',
       'إضافة من المدير العام على حساب العميل'
WHERE NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'adj_income');
INSERT INTO public.ledger_accounts(code, name, type, is_group, is_active, parent_id, system_key, notes)
SELECT '6960', 'مصروفات إضافية للموردين', 'expense', false, true,
       (SELECT parent_id FROM public.ledger_accounts WHERE system_key = 'disc_allowed'), 'adj_expense',
       'إضافة من المدير العام على حساب المورد'
WHERE NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE system_key = 'adj_expense');

-- ---------------------------------------------------------------- additions
CREATE TABLE IF NOT EXISTS public.party_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  side text NOT NULL CHECK (side IN ('customer', 'supplier')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 1000),
  entry_id uuid REFERENCES public.ledger_entries(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  cancel_entry_id uuid REFERENCES public.ledger_entries(id)
);
CREATE INDEX IF NOT EXISTS party_adjustments_party ON public.party_adjustments(party_id, side, currency) WHERE cancelled_at IS NULL;
ALTER TABLE public.party_adjustments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_adjustments FROM anon, authenticated;

-- discounts can be cancelled too
ALTER TABLE public.party_discounts ADD COLUMN IF NOT EXISTS cancelled_at timestamptz;
ALTER TABLE public.party_discounts ADD COLUMN IF NOT EXISTS cancelled_by uuid;
ALTER TABLE public.party_discounts ADD COLUMN IF NOT EXISTS cancel_reason text;

-- both: never deleted; once written only the cancel columns may be set, once
CREATE OR REPLACE FUNCTION ops_private.party_adjust_guard()
 RETURNS trigger LANGUAGE plpgsql AS $function$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'الخصومات والإضافات مابتتمسحش — اتلغيها' USING ERRCODE = '42501'; END IF;
  IF OLD.cancelled_at IS NOT NULL OR NEW.cancelled_at IS NULL
     OR (to_jsonb(NEW) - ARRAY['cancelled_at','cancelled_by','cancel_reason','cancel_entry_id'])
        IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['cancelled_at','cancelled_by','cancel_reason','cancel_entry_id']) THEN
    RAISE EXCEPTION 'الخصومات والإضافات مابتتعدلش — ممكن تتلغي مرة واحدة بس' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $function$;
DROP TRIGGER IF EXISTS party_discounts_guard ON public.party_discounts;
CREATE TRIGGER party_discounts_guard BEFORE UPDATE OR DELETE ON public.party_discounts
  FOR EACH ROW EXECUTE FUNCTION ops_private.party_adjust_guard();
DROP TRIGGER IF EXISTS party_adjustments_guard ON public.party_adjustments;
CREATE TRIGGER party_adjustments_guard BEFORE UPDATE OR DELETE ON public.party_adjustments
  FOR EACH ROW EXECUTE FUNCTION ops_private.party_adjust_guard();

-- ---------------------------------------------------------------- what an addition does to a balance
CREATE OR REPLACE FUNCTION fin_private.adj_total(_party uuid, _side text, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce(sum(amount), 0) FROM public.party_adjustments
   WHERE party_id = _party AND side = _side AND currency = _currency AND cancelled_at IS NULL
$function$;

-- the spendable / withdrawable balance before additions (= the old confirmed_credit)
ALTER FUNCTION fin_private.confirmed_credit(uuid, text) RENAME TO confirmed_credit_raw;
CREATE OR REPLACE FUNCTION fin_private.confirmed_credit(_party uuid, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT x.raw - least(fin_private.adj_total(_party, 'customer', _currency), greatest(x.raw, 0))
    FROM (SELECT fin_private.confirmed_credit_raw(_party, _currency) raw) x
$function$;

/** Additions still owed (not covered by money the party has on account). */
CREATE OR REPLACE FUNCTION fin_private.adj_open(_party uuid, _side text, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT a - least(a, greatest(CASE _side WHEN 'customer' THEN fin_private.confirmed_credit_raw(_party, _currency)
                                          ELSE fin_private.supplier_advance(_party, _currency) END, 0))
    FROM (SELECT fin_private.adj_total(_party, _side, _currency) a) x
$function$;
CREATE OR REPLACE FUNCTION fin_private.adj_covered(_party uuid, _side text, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT fin_private.adj_total(_party, _side, _currency) - fin_private.adj_open(_party, _side, _currency)
$function$;

-- ---------------------------------------------------------------- add / cancel / list
CREATE OR REPLACE FUNCTION ops_private.party_addition_add(_key uuid, _party uuid, _side text, _currency text, _amount numeric, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE p public.parties; ex public.party_adjustments; cur text := upper(btrim(coalesce(_currency, '')));
        why text := btrim(coalesce(_reason, '')); amt numeric := round(coalesce(_amount, 0), 2); eid uuid; lines jsonb;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الإضافة على حساب العميل أو المورد للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.party_adjustments WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  IF _side NOT IN ('customer', 'supplier') THEN RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023'; END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإضافة' USING ERRCODE = '23514'; END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب مبلغ الإضافة' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN RAISE EXCEPTION 'العملة غير صالحة' USING ERRCODE = '22023'; END IF;
  p := fin_private.lock_party(_party, NULL);
  IF _side = 'customer' THEN
    lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('customers'), amt, cur, p.id, NULL, NULL, 'إضافة: ' || why),
                               ops_private.ledger_line(ops_private.ledger_key('adj_income'), -amt, cur, p.id, NULL, NULL, 'إضافة على ' || p.name));
  ELSE
    lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('adj_expense'), amt, cur, p.id, NULL, NULL, 'إضافة لـ ' || p.name),
                               ops_private.ledger_line(ops_private.ledger_key('suppliers'), -amt, cur, p.id, NULL, NULL, 'إضافة: ' || why));
  END IF;
  eid := ops_private.ledger_insert(ops_private.ledger_today(), 'manual', NULL, NULL, NULL,
           CASE _side WHEN 'customer' THEN 'إضافة على حساب العميل ' ELSE 'إضافة على حساب المورد ' END || p.name || ' — ' || why,
           lines, md5('vx-adj:' || _key)::uuid);
  INSERT INTO public.party_adjustments(idempotency_key, party_id, side, currency, amount, reason, entry_id)
  VALUES (_key, p.id, _side, cur, amt, why, eid) RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_addition', 'parties', p.id, jsonb_build_object('side', _side, 'amount', amt, 'currency', cur, 'reason', why, 'entry', eid));
  RETURN to_jsonb(ex) || jsonb_build_object('duplicate', false);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_adjustment_cancel(_kind text, _id uuid, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE why text := btrim(coalesce(_reason, '')); a public.party_adjustments; d public.party_discounts; eid uuid; lines jsonb;
        first_doc uuid; second_doc uuid;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'إلغاء الخصم أو الإضافة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  IF _kind = 'addition' THEN
    SELECT * INTO a FROM public.party_adjustments WHERE id = _id;
    IF a.id IS NULL THEN RAISE EXCEPTION 'الإضافة مش موجودة' USING ERRCODE = '23503'; END IF;
    PERFORM fin_private.lock_party(a.party_id, NULL);
    SELECT * INTO a FROM public.party_adjustments WHERE id = _id FOR UPDATE;
    IF a.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'الإضافة اتلغت قبل كده' USING ERRCODE = '23514'; END IF;
    SELECT jsonb_agg(jsonb_build_object('account', l.account_id, 'amount', l.credit - l.debit, 'currency', l.currency,
                                        'base', l.base_credit - l.base_debit, 'rate', l.fx_rate, 'party', l.party_id,
                                        'memo', 'إلغاء: ' || l.memo))
      INTO lines FROM public.ledger_lines l WHERE l.entry_id = a.entry_id;
    IF lines IS NOT NULL THEN
      eid := ops_private.ledger_insert(ops_private.ledger_today(), 'manual', NULL, NULL, NULL,
               'إلغاء إضافة — ' || a.reason || ' — ' || why, lines, md5('vx-adj-cancel:' || a.id)::uuid, a.entry_id);
    END IF;
    UPDATE public.party_adjustments SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = why, cancel_entry_id = eid
     WHERE id = a.id RETURNING * INTO a;
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'party_addition_cancel', 'parties', a.party_id, jsonb_build_object('id', a.id, 'amount', a.amount, 'currency', a.currency, 'reason', why));
    RETURN to_jsonb(a);
  ELSIF _kind = 'discount' THEN
    SELECT * INTO d FROM public.party_discounts WHERE id = _id;
    IF d.id IS NULL THEN RAISE EXCEPTION 'الخصم مش موجود' USING ERRCODE = '23503'; END IF;
    PERFORM fin_private.lock_party(d.party_id, NULL);
    SELECT * INTO d FROM public.party_discounts WHERE id = _id FOR UPDATE;
    IF d.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'الخصم اتلغى قبل كده' USING ERRCODE = '23514'; END IF;
    -- the internal NET account never goes under 0: undo the side that put money in it last, first
    IF d.side = 'customer' THEN first_doc := d.pair_document_id; second_doc := d.document_id;   -- expense, then receipt
    ELSE first_doc := d.document_id; second_doc := d.pair_document_id; END IF;               -- payment, then income
    PERFORM fin_private.reverse(md5('vx-disc-cancel:' || d.id || ':1')::uuid, first_doc, 'إلغاء خصم: ' || why);
    PERFORM fin_private.reverse(md5('vx-disc-cancel:' || d.id || ':2')::uuid, second_doc, 'إلغاء خصم: ' || why);
    UPDATE public.party_discounts SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = why
     WHERE id = d.id RETURNING * INTO d;
    INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
    VALUES (auth.uid(), 'party_discount_cancel', 'parties', d.party_id, jsonb_build_object('id', d.id, 'amount', d.amount, 'currency', d.currency, 'reason', why));
    RETURN to_jsonb(d);
  END IF;
  RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023';
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_discounts_list(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_add', public.access_can('transfer_requests.approve'),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'kind', 'discount', 'side', x.side, 'currency', x.currency, 'amount', x.amount,
                       'reason', x.reason, 'ref', d.ref, 'items', x.items, 'created_at', x.created_at,
                       'by', (SELECT full_name FROM public.profiles WHERE id = x.created_by),
                       'cancelled_at', x.cancelled_at, 'cancel_reason', x.cancel_reason,
                       'cancelled_by', (SELECT full_name FROM public.profiles WHERE id = x.cancelled_by)) ORDER BY x.created_at DESC), '[]')
              FROM public.party_discounts x JOIN public.fin_documents d ON d.id = x.document_id WHERE x.party_id = _party
               AND (x.side = 'customer' OR public.access_can('supplier_costs.view'))),
    'additions', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'kind', 'addition', 'side', a.side, 'currency', a.currency,
                       'amount', a.amount, 'reason', a.reason, 'created_at', a.created_at,
                       'by', (SELECT full_name FROM public.profiles WHERE id = a.created_by),
                       'cancelled_at', a.cancelled_at, 'cancel_reason', a.cancel_reason,
                       'cancelled_by', (SELECT full_name FROM public.profiles WHERE id = a.cancelled_by)) ORDER BY a.created_at DESC), '[]')
              FROM public.party_adjustments a WHERE a.party_id = _party
               AND (a.side = 'customer' OR public.access_can('supplier_costs.view'))),
    'owed', (SELECT coalesce(jsonb_agg(jsonb_build_object('side', s.side, 'currency', s.currency, 'owed', s.owed)), '[]') FROM (
              SELECT 'customer' side, c.currency, sum(o.owed) owed
                FROM (SELECT DISTINCT t.currency FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                       WHERE r.customer_party_id = _party) c
                CROSS JOIN LATERAL ops_private.customer_open_dues(_party, c.currency) o GROUP BY c.currency
              UNION ALL
              SELECT 'supplier', c.currency, sum(o.owed)
                FROM (SELECT DISTINCT t.currency FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party) c
                CROSS JOIN LATERAL ops_private.supplier_open_dues(_party, c.currency) o
               WHERE public.access_can('supplier_costs.view') GROUP BY c.currency) s));
END $function$;

CREATE OR REPLACE FUNCTION public.party_addition_add(_key uuid, _party uuid, _side text, _currency text, _amount numeric, _reason text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $function$ SELECT ops_private.party_addition_add(_key, _party, _side, _currency, _amount, _reason) $function$;
CREATE OR REPLACE FUNCTION public.party_adjustment_cancel(_kind text, _id uuid, _reason text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $function$ SELECT ops_private.party_adjustment_cancel(_kind, _id, _reason) $function$;
REVOKE ALL ON FUNCTION public.party_addition_add(uuid, uuid, text, text, numeric, text), public.party_adjustment_cancel(text, uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_addition_add(uuid, uuid, text, text, numeric, text), public.party_adjustment_cancel(text, uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_addition_add(uuid, uuid, text, text, numeric, text), ops_private.party_adjustment_cancel(text, uuid, text) TO authenticated;

-- ---------------------------------------------------------------- reports
-- running statement (both sides): an addition is a charge «إضافة — <reason>»
CREATE OR REPLACE FUNCTION fin_private.statement_entries(_party uuid, _side text, _currency text)
 RETURNS TABLE(d date, ord integer, ts timestamp with time zone, typ text, ref text, descr text, charge numeric, payment numeric, rid uuid, did uuid)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT * FROM fin_private.statement_entries_base(_party, _side, _currency)
  UNION ALL
  SELECT coalesce(ops_private.hb_start(r.id), r.created_at::date), 3, r.created_at, 'direct_payment', r.ref,
         CASE WHEN _side = 'customer' THEN 'سداد مباشر لدى مقدم الخدمة — يُسجَّل عند تنفيذ الخدمة'
              ELSE 'حصّله المورد من العميل مباشرة — الزيادة عن تكلفته لينا عنده — يُسجَّل عند تنفيذ الخدمة' END,
         0::numeric, x.v, r.id, NULL::uuid
    FROM public.reservations r
    JOIN public.reservation_payment_plans pl ON pl.reservation_id = r.id AND pl.currency = _currency
    CROSS JOIN LATERAL (SELECT ops_private.sup_collect_planned(r.id) AS v) x
   WHERE r.status <> 'draft' AND x.v > 0.005
     AND ((_side = 'customer' AND r.customer_party_id = _party)
          OR (_side = 'supplier' AND ops_private.pay_supplier(r.id) = _party))
  UNION ALL
  SELECT (a.created_at AT TIME ZONE 'Africa/Cairo')::date, 2, a.created_at, 'addition', 'إضافة', 'إضافة — ' || a.reason,
         a.amount, 0::numeric, NULL::uuid, NULL::uuid
    FROM public.party_adjustments a
   WHERE a.party_id = _party AND a.side = _side AND a.currency = _currency AND a.cancelled_at IS NULL
$function$;

-- statement detail (papers / Excel): the active additions apart
CREATE OR REPLACE FUNCTION ops_private.party_statement_detail_adj(_party uuid, _side text, _currency text, _from date, _to date)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object('additions', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'date', (a.created_at AT TIME ZONE 'Africa/Cairo')::date,
                              'amount', a.amount, 'reason', a.reason) ORDER BY a.created_at), '[]'),
                            'additions_total', coalesce(sum(a.amount), 0))
    FROM public.party_adjustments a
   WHERE a.party_id = _party AND a.side = _side AND a.currency = _currency AND a.cancelled_at IS NULL
     AND (_from IS NULL OR (a.created_at AT TIME ZONE 'Africa/Cairo')::date >= _from)
     AND (_to IS NULL OR (a.created_at AT TIME ZONE 'Africa/Cairo')::date <= _to)
$function$;
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
        old text := 'RETURN d || jsonb_build_object(''bookings'', out_b,';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'party_statement_detail changed — add the additions by hand'; END IF;
  EXECUTE replace(def, old, 'RETURN d || ops_private.party_statement_detail_adj(_party, _side, _currency, _from, _to) || jsonb_build_object(''bookings'', out_b,');
END $mig$;

-- balances (/balances list and a party's balances)
ALTER FUNCTION fin_private.party_balances(uuid) RENAME TO party_balances_base;
CREATE OR REPLACE FUNCTION fin_private.party_balances(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b jsonb := fin_private.party_balances_base(_party); sd text; arr jsonb; e jsonb; out jsonb; c text; adj numeric; cov numeric;
BEGIN
  FOREACH sd IN ARRAY ARRAY['customer', 'supplier'] LOOP
    arr := b->sd;
    CONTINUE WHEN arr IS NULL OR jsonb_typeof(arr) <> 'array';
    out := '[]';
    FOR c IN SELECT x->>'currency' FROM jsonb_array_elements(arr) x
             UNION SELECT a.currency FROM public.party_adjustments a WHERE a.party_id = _party AND a.side = sd AND a.cancelled_at IS NULL LOOP
      SELECT x INTO e FROM jsonb_array_elements(arr) x WHERE x->>'currency' = c;
      adj := fin_private.adj_total(_party, sd, c);
      cov := fin_private.adj_covered(_party, sd, c);
      IF e IS NULL THEN
        e := CASE sd WHEN 'customer' THEN jsonb_build_object('currency', c, 'charged', 0, 'received', 0, 'allocated', 0, 'unallocated_credit', 0,
                                                              'refunded', 0, 'remaining', 0, 'net_balance', 0, 'pending_transfers', 0)
                       ELSE jsonb_build_object('currency', c, 'owed', 0, 'pending_cost_lines', 0, 'paid', 0, 'allocated', 0,
                                               'unallocated_advance', 0, 'refunded', 0, 'remaining', 0, 'net_balance', 0) END;
      END IF;
      e := e || jsonb_build_object('additions', adj, 'additions_open', adj - cov,
                                   'net_balance', coalesce((e->>'net_balance')::numeric, 0) + adj);
      IF sd = 'customer' THEN e := e || jsonb_build_object('unallocated_credit', coalesce((e->>'unallocated_credit')::numeric, 0) - cov);
      ELSE e := e || jsonb_build_object('unallocated_advance', coalesce((e->>'unallocated_advance')::numeric, 0) - cov); END IF;
      out := out || jsonb_build_array(e);
    END LOOP;
    b := jsonb_set(b, ARRAY[sd], out);
  END LOOP;
  RETURN b;
END $function$;

ALTER FUNCTION fin_private.balances_list(text, text, boolean) RENAME TO balances_list_base;
CREATE OR REPLACE FUNCTION fin_private.balances_list(_side text, _q text, _only_open boolean)
 RETURNS TABLE(party_id uuid, code text, name text, currency text, charged numeric, settled numeric, unallocated numeric, remaining numeric, net_balance numeric, pending_cost_lines bigint)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  WITH b AS (SELECT * FROM fin_private.balances_list_base(_side, _q, false)),
  ad AS (SELECT a.party_id p, a.currency c, sum(a.amount) amt FROM public.party_adjustments a
          WHERE a.side = _side AND a.cancelled_at IS NULL GROUP BY 1, 2),
  k AS (SELECT b.party_id p, b.currency c FROM b UNION SELECT ad.p, ad.c FROM ad
          JOIN public.parties pt ON pt.id = ad.p
         WHERE btrim(coalesce(_q, '')) = '' OR pt.name_key LIKE '%' || public.md_like_escape(public.md_name_key(_q)) || '%'
            OR pt.code ILIKE '%' || public.md_like_escape(btrim(_q)) || '%')
  SELECT pt.id, pt.code, pt.name, k.c,
         coalesce(b.charged, 0) + coalesce(ad.amt, 0), coalesce(b.settled, 0),
         coalesce(b.unallocated, 0) - coalesce(fin_private.adj_covered(k.p, _side, k.c), 0),
         coalesce(b.remaining, 0) + coalesce(ad.amt, 0), coalesce(b.net_balance, 0) + coalesce(ad.amt, 0), coalesce(b.pending_cost_lines, 0)
    FROM k JOIN public.parties pt ON pt.id = k.p
    LEFT JOIN b ON b.party_id = k.p AND b.currency = k.c
    LEFT JOIN ad ON ad.p = k.p AND ad.c = k.c
   WHERE NOT coalesce(_only_open, false) OR coalesce(b.net_balance, 0) + coalesce(ad.amt, 0) <> 0 OR coalesce(b.pending_cost_lines, 0) > 0
   ORDER BY pt.name, k.c
$function$;

-- customer page: owed and profit with the additions; the list of active additions
ALTER FUNCTION ops_private.customer_profile(uuid) RENAME TO customer_profile_p1;
CREATE OR REPLACE FUNCTION ops_private.customer_profile(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE x jsonb := ops_private.customer_profile_p1(_party); m jsonb; out jsonb := '[]'; e jsonb; c text; adj numeric; op numeric;
        money boolean := public.access_can('supplier_costs.view');
BEGIN
  m := x->'stats'->'money';
  IF m IS NULL OR jsonb_typeof(m) <> 'array' THEN RETURN x; END IF;
  FOR c IN SELECT y->>'currency' FROM jsonb_array_elements(m) y
           UNION SELECT a.currency FROM public.party_adjustments a WHERE a.party_id = _party AND a.side = 'customer' AND a.cancelled_at IS NULL LOOP
    SELECT y INTO e FROM jsonb_array_elements(m) y WHERE y->>'currency' = c;
    e := coalesce(e, jsonb_build_object('currency', c, 'sold', 0, 'penalties', 0, 'penalties_unapproved', 0, 'paid', 0, 'pending', 0,
                                        'owes', 0, 'expected', 0, 'fees_unapproved_owed', 0, 'over', 0, 'sold_realized', 0));
    adj := fin_private.adj_total(_party, 'customer', c);
    op := fin_private.adj_open(_party, 'customer', c);
    e := e || jsonb_build_object('additions', adj, 'additions_open', op,
                                 'owes', coalesce((e->>'owes')::numeric, 0) + op,
                                 'expected', coalesce((e->>'expected')::numeric, 0) + op);
    IF money THEN
      e := e || jsonb_build_object('profit', coalesce((e->>'profit')::numeric, 0) + adj,
                                   'profit_realized', coalesce((e->>'profit_realized')::numeric, 0) + adj);
    END IF;
    out := out || jsonb_build_array(e);
  END LOOP;
  RETURN jsonb_set(x, '{stats,money}', out);
END $function$;

-- supplier page: the active additions per currency (what we owe him on top of his bookings)
ALTER FUNCTION ops_private.supplier_profile(uuid) RENAME TO supplier_profile_p3;
CREATE OR REPLACE FUNCTION ops_private.supplier_profile(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE x jsonb := ops_private.supplier_profile_p3(_party);
BEGIN
  IF NOT public.access_can('supplier_costs.view') THEN RETURN x; END IF;
  RETURN x || jsonb_build_object('additions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c.currency, 'total', fin_private.adj_total(_party, 'supplier', c.currency),
                                                 'open', fin_private.adj_open(_party, 'supplier', c.currency)) ORDER BY c.currency), '[]')
      FROM (SELECT DISTINCT a.currency FROM public.party_adjustments a
             WHERE a.party_id = _party AND a.side = 'supplier' AND a.cancelled_at IS NULL) c));
END $function$;

-- one account for a customer who is also a supplier: additions move the net
ALTER FUNCTION ops_private.party_net(uuid) RENAME TO party_net_p1;
CREATE OR REPLACE FUNCTION ops_private.party_net(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b jsonb := ops_private.party_net_p1(_party); cur jsonb; out jsonb := '[]'; c text; co numeric; so numeric; sc numeric; dn numeric;
BEGIN
  IF b->'currencies' IS NULL OR jsonb_typeof(b->'currencies') <> 'array' THEN RETURN b; END IF;
  FOR cur IN SELECT * FROM jsonb_array_elements(b->'currencies') LOOP
    c := cur->>'currency';
    co := fin_private.adj_open(_party, 'customer', c);   -- the covered part already left his balance (confirmed_credit)
    so := fin_private.adj_open(_party, 'supplier', c);
    sc := fin_private.adj_covered(_party, 'supplier', c);
    dn := co - so - sc;
    out := out || jsonb_build_array(cur || jsonb_build_object(
      'cust_owes', coalesce((cur->>'cust_owes')::numeric, 0) + co,
      'sup_owed', coalesce((cur->>'sup_owed')::numeric, 0) + so,
      'our_balance', coalesce((cur->>'our_balance')::numeric, 0) - sc,
      'cust_additions', fin_private.adj_total(_party, 'customer', c),
      'sup_additions', fin_private.adj_total(_party, 'supplier', c),
      'net', round(coalesce((cur->>'net')::numeric, 0) + dn, 2),
      'net_expected', round(coalesce((cur->>'net_expected')::numeric, (cur->>'net')::numeric, 0) + dn, 2)));
  END LOOP;
  RETURN jsonb_set(b, '{currencies}', out);
END $function$;

GRANT EXECUTE ON FUNCTION fin_private.confirmed_credit(uuid, text), fin_private.party_balances(uuid),
  fin_private.balances_list(text, text, boolean) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION ops_private.customer_profile(uuid) TO authenticated;
