-- «رصيد افتتاحي» for customers and suppliers (owner 2026-11-28): a company starting on the system types what was
-- already open with each customer / supplier before it. General manager only (owner); a date with every entry
-- (default today, may be earlier, never in the future); cancellable once with a reason, never edited / deleted.
--
--   customer «عليه لينا»          (due)       → party_adjustments kind 'opening' + entry Dr 1200 party / Cr 3200 «أرصدة افتتاحية»
--   customer «ليه رصيد عندنا»     (credit)    → receipt (method «رصيد افتتاحي») into the internal NET account, unallocated
--                                               = a spendable balance like any deposit; pair: expense out of NET on 3200
--   supplier «علينا له»           (due)       → party_adjustments kind 'opening' + entry Dr 3200 / Cr 2100 party
--   supplier «لينا رصيد عنده»     (credit)    → supplier payment (method «رصيد افتتاحي») out of NET, unallocated = our
--                                               advance with him; pair: opening_balance document into NET (Cr 3200)
--   supplier «لينا تأمين عنده»    (insurance) → the same, counted in the insurance pool (ops_private.sup_pools)
-- Not income, not expense: profit never moves. A «due» opening behaves like an addition in every balance (owed,
-- covered first by money the party has on account) but is not one (profit, the additions lists).

INSERT INTO public.payment_methods(code, name_ar, kind, is_active, sort_order)
SELECT 'opening', 'رصيد افتتاحي', 'other', false, 96
WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'opening');

ALTER TABLE public.party_adjustments ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'addition';
ALTER TABLE public.party_adjustments ADD COLUMN IF NOT EXISTS entry_date date;
DO $c$ BEGIN
  ALTER TABLE public.party_adjustments ADD CONSTRAINT party_adjustments_kind CHECK (kind IN ('addition', 'opening'));
EXCEPTION WHEN duplicate_object THEN NULL; END $c$;

CREATE TABLE IF NOT EXISTS public.party_openings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key uuid NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  side text NOT NULL CHECK (side IN ('customer', 'supplier')),
  kind text NOT NULL CHECK (kind IN ('due', 'credit', 'insurance')),
  currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  opening_date date NOT NULL,
  note text NOT NULL DEFAULT '',
  adjustment_id uuid REFERENCES public.party_adjustments(id),
  document_id uuid REFERENCES public.fin_documents(id),
  pair_document_id uuid REFERENCES public.fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text,
  CHECK (NOT (side = 'customer' AND kind = 'insurance'))
);
CREATE INDEX IF NOT EXISTS party_openings_party ON public.party_openings(party_id);
ALTER TABLE public.party_openings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_openings FROM anon, authenticated;
DROP TRIGGER IF EXISTS party_openings_guard ON public.party_openings;
CREATE TRIGGER party_openings_guard BEFORE UPDATE OR DELETE ON public.party_openings
  FOR EACH ROW EXECUTE FUNCTION ops_private.party_adjust_guard();

-- additions only (profit, the additions lists); fin_private.adj_total keeps counting openings (balances)
CREATE OR REPLACE FUNCTION fin_private.adj_total_add(_party uuid, _side text, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT coalesce(sum(amount), 0) FROM public.party_adjustments
   WHERE party_id = _party AND side = _side AND currency = _currency AND cancelled_at IS NULL AND kind = 'addition'
$function$;

-- an opening is cancelled from its own screen, not as an addition
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.party_adjustment_cancel(text,uuid,text)'::regprocedure);
        old text := 'IF a.cancelled_at IS NOT NULL THEN RAISE EXCEPTION ''الإضافة اتلغت قبل كده'' USING ERRCODE = ''23514''; END IF;';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'party_adjustment_cancel changed'; END IF;
  EXECUTE replace(def, old, old || '
    IF a.kind = ''opening'' AND current_setting(''vx.opening'', true) IS DISTINCT FROM ''on'' THEN
      RAISE EXCEPTION ''ده رصيد افتتاحي — يتلغي من «رصيد افتتاحي»'' USING ERRCODE = ''23514'';
    END IF;');
END $mig$;

-- the additions list shows additions only
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.party_discounts_list(uuid)'::regprocedure);
        old text := 'FROM public.party_adjustments a WHERE a.party_id = _party';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'party_discounts_list changed'; END IF;
  EXECUTE replace(def, old, old || ' AND a.kind = ''addition''');
END $mig$;

-- the insurance pool counts an opening insurance like a paid insurance request
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.sup_pools(uuid,text)'::regprocedure);
        old text := 'AND EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = d.id AND q.purpose = ''supplier_insurance'')';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'sup_pools changed'; END IF;
  EXECUTE replace(def, old, 'AND (EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = d.id AND q.purpose = ''supplier_insurance'')
                      OR EXISTS (SELECT 1 FROM public.party_openings o WHERE o.document_id = d.id AND o.kind = ''insurance''))');
END $mig$;

-- the book-keeping half of a customer's opening balance is not an expense
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.expenses_overview(date,date)'::regprocedure);
        old text := 'WHERE d.kind = ''expense'' AND d.status IN (''posted'', ''reversed'')';
BEGIN
  IF position(old IN def) = 0 THEN RAISE EXCEPTION 'expenses_overview changed'; END IF;
  EXECUTE replace(def, old, old || ' AND NOT EXISTS (SELECT 1 FROM public.party_openings o WHERE o.pair_document_id = d.id)');
END $mig$;

-- what covers an addition / opening due on the supplier side is our free balance with him, never his insurance
-- (fixes phase 2 too: an insurance was spent on covering an addition)
CREATE OR REPLACE FUNCTION fin_private.adj_open(_party uuid, _side text, _currency text)
 RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT a - least(a, greatest(CASE _side WHEN 'customer' THEN fin_private.confirmed_credit_raw(_party, _currency)
                                          ELSE (SELECT b.balance FROM ops_private.sup_pools(_party, _currency) b) END, 0))
    FROM (SELECT fin_private.adj_total(_party, _side, _currency) a) x
$function$;

-- running statement: an opening due on its own date «رصيد افتتاحي»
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
  SELECT coalesce(a.entry_date, (a.created_at AT TIME ZONE 'Africa/Cairo')::date), CASE a.kind WHEN 'opening' THEN 0 ELSE 2 END, a.created_at,
         CASE a.kind WHEN 'opening' THEN 'opening_due' ELSE 'addition' END,
         CASE a.kind WHEN 'opening' THEN 'رصيد افتتاحي' ELSE 'إضافة' END,
         CASE a.kind WHEN 'opening' THEN 'رصيد افتتاحي' || CASE WHEN a.reason <> 'رصيد افتتاحي' THEN ' — ' || a.reason ELSE '' END
                     ELSE 'إضافة — ' || a.reason END,
         a.amount, 0::numeric, NULL::uuid, NULL::uuid
    FROM public.party_adjustments a
   WHERE a.party_id = _party AND a.side = _side AND a.currency = _currency AND a.cancelled_at IS NULL
$function$;

CREATE OR REPLACE FUNCTION ops_private.party_statement_detail_adj(_party uuid, _side text, _currency text, _from date, _to date)
 RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT jsonb_build_object(
    'additions', coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'date', (a.created_at AT TIME ZONE 'Africa/Cairo')::date,
                   'amount', a.amount, 'reason', a.reason) ORDER BY a.created_at) FILTER (WHERE a.kind = 'addition'), '[]'),
    'additions_total', coalesce(sum(a.amount) FILTER (WHERE a.kind = 'addition'), 0),
    'opening_due_total', coalesce(sum(a.amount) FILTER (WHERE a.kind = 'opening'), 0))
    FROM public.party_adjustments a
   WHERE a.party_id = _party AND a.side = _side AND a.currency = _currency AND a.cancelled_at IS NULL
     AND (_from IS NULL OR coalesce(a.entry_date, (a.created_at AT TIME ZONE 'Africa/Cairo')::date) >= _from)
     AND (_to IS NULL OR coalesce(a.entry_date, (a.created_at AT TIME ZONE 'Africa/Cairo')::date) <= _to)
$function$;

-- customer page: what he owes counts openings; profit counts additions only
CREATE OR REPLACE FUNCTION ops_private.customer_profile(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE x jsonb := ops_private.customer_profile_p1(_party); m jsonb; out jsonb := '[]'; e jsonb; c text; adj numeric; op numeric; opn numeric;
        money boolean := public.access_can('supplier_costs.view');
BEGIN
  m := x->'stats'->'money';
  IF m IS NULL OR jsonb_typeof(m) <> 'array' THEN RETURN x; END IF;
  FOR c IN SELECT y->>'currency' FROM jsonb_array_elements(m) y
           UNION SELECT a.currency FROM public.party_adjustments a WHERE a.party_id = _party AND a.side = 'customer' AND a.cancelled_at IS NULL LOOP
    SELECT y INTO e FROM jsonb_array_elements(m) y WHERE y->>'currency' = c;
    e := coalesce(e, jsonb_build_object('currency', c, 'sold', 0, 'penalties', 0, 'penalties_unapproved', 0, 'paid', 0, 'pending', 0,
                                        'owes', 0, 'expected', 0, 'fees_unapproved_owed', 0, 'over', 0, 'sold_realized', 0));
    adj := fin_private.adj_total_add(_party, 'customer', c);
    opn := fin_private.adj_total(_party, 'customer', c) - adj;
    op := fin_private.adj_open(_party, 'customer', c);
    e := e || jsonb_build_object('additions', adj, 'opening_due', opn, 'additions_open', op,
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

CREATE OR REPLACE FUNCTION ops_private.supplier_profile(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE x jsonb := ops_private.supplier_profile_p3(_party);
BEGIN
  IF NOT public.access_can('supplier_costs.view') THEN RETURN x; END IF;
  RETURN x || jsonb_build_object('additions', (
    SELECT coalesce(jsonb_agg(jsonb_build_object('currency', c.currency, 'total', fin_private.adj_total_add(_party, 'supplier', c.currency),
                                                 'opening_due', fin_private.adj_total(_party, 'supplier', c.currency)
                                                                - fin_private.adj_total_add(_party, 'supplier', c.currency),
                                                 'open', fin_private.adj_open(_party, 'supplier', c.currency)) ORDER BY c.currency), '[]')
      FROM (SELECT DISTINCT a.currency FROM public.party_adjustments a
             WHERE a.party_id = _party AND a.side = 'supplier' AND a.cancelled_at IS NULL) c));
END $function$;

-- ---------------------------------------------------------------- add / cancel / list
CREATE OR REPLACE FUNCTION ops_private.party_opening_add(_key uuid, _party uuid, _side text, _kind text, _currency text,
                                                         _amount numeric, _date date, _note text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE p public.parties; ex public.party_openings; cur text := upper(btrim(coalesce(_currency, '')));
        why text := left(btrim(coalesce(_note, '')), 1000); amt numeric := round(coalesce(_amount, 0), 2);
        dd date := coalesce(_date, (now() AT TIME ZONE 'Africa/Cairo')::date);
        acc public.cash_accounts; m uuid; d public.fin_documents; pair public.fin_documents; adj public.party_adjustments;
        eid uuid; lines jsonb; pkey uuid := md5(_key::text || ':opening-pair')::uuid; label text;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'الرصيد الافتتاحي للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO ex FROM public.party_openings WHERE idempotency_key = _key;
  IF ex.id IS NOT NULL THEN RETURN to_jsonb(ex) || jsonb_build_object('duplicate', true); END IF;
  IF _side NOT IN ('customer', 'supplier') OR _kind NOT IN ('due', 'credit', 'insurance') OR (_side = 'customer' AND _kind = 'insurance') THEN
    RAISE EXCEPTION 'نوع غير صالح' USING ERRCODE = '22023';
  END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN RAISE EXCEPTION 'العملة غير صالحة' USING ERRCODE = '22023'; END IF;
  PERFORM fin_private.check_date(dd);
  p := fin_private.lock_party(_party, NULL);
  label := 'رصيد افتتاحي' || CASE WHEN why <> '' THEN ' — ' || why ELSE '' END;

  IF _kind = 'due' THEN
    IF _side = 'customer' THEN
      lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('customers'), amt, cur, p.id, NULL, NULL, label),
                                 ops_private.ledger_line(ops_private.ledger_key('opening'), -amt, cur, NULL, NULL, NULL, 'رصيد افتتاحي — ' || p.name));
    ELSE
      lines := jsonb_build_array(ops_private.ledger_line(ops_private.ledger_key('opening'), amt, cur, NULL, NULL, NULL, 'رصيد افتتاحي — ' || p.name),
                                 ops_private.ledger_line(ops_private.ledger_key('suppliers'), -amt, cur, p.id, NULL, NULL, label));
    END IF;
    eid := ops_private.ledger_insert(dd, 'manual', NULL, NULL, NULL,
             CASE _side WHEN 'customer' THEN 'رصيد افتتاحي — على العميل ' ELSE 'رصيد افتتاحي — للمورد ' END || p.name
             || CASE WHEN why <> '' THEN ' — ' || why ELSE '' END, lines, md5('vx-opening:' || _key)::uuid);
    INSERT INTO public.party_adjustments(idempotency_key, party_id, side, currency, amount, reason, entry_id, kind, entry_date)
    VALUES (md5('vx-opening-adj:' || _key)::uuid, p.id, _side, cur, amt, CASE WHEN why = '' THEN 'رصيد افتتاحي' ELSE why END, eid, 'opening', dd)
    RETURNING * INTO adj;
  ELSE
    SELECT id INTO m FROM public.payment_methods WHERE code = 'opening';
    SELECT * INTO acc FROM public.cash_accounts WHERE code = 'NET-' || cur;
    IF acc.id IS NULL THEN
      INSERT INTO public.cash_accounts(code, name, kind, currency, notes)
      VALUES ('NET-' || cur, 'حساب المقاصة الداخلي (' || cur || ')', 'bank', cur, 'حساب داخلي للمقاصة بين العميل والمورد؛ رصيده صفر دائمًا')
      RETURNING * INTO acc;
    END IF;
    acc := fin_private.lock_account(acc.id);
    IF _side = 'customer' THEN
      d := fin_private.insert_doc(_key, 'receipt', 'posted', p.id, NULL, acc.id, NULL, m, cur, amt, dd, '', '', label, 'رصيد افتتاحي', '[]', NULL);
      PERFORM fin_private.move(d.id, acc, 1::smallint, amt, dd);
      INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                       notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id, receipt_path)
      VALUES (fin_private.next_ref('EX'), 'expense', 'posted', acc.id, cur, amt, dd, '', left(p.name, 200),
              'رصيد افتتاحي للعميل ' || p.name || ' (' || d.ref || ')', 'رصيد افتتاحي', '[]', pkey, now(), auth.uid(),
              ops_private.ledger_key('opening'), '')
      RETURNING * INTO pair;
      PERFORM fin_private.move(pair.id, acc, (-1)::smallint, amt, dd);
    ELSE
      pair := fin_private.insert_doc(pkey, 'opening_balance', 'posted', NULL, NULL, acc.id, NULL, NULL, cur, amt, dd, '', left(p.name, 200),
                                     'رصيد افتتاحي للمورد ' || p.name, 'رصيد افتتاحي', '[]', NULL);
      PERFORM fin_private.move(pair.id, acc, 1::smallint, amt, dd);
      d := fin_private.insert_doc(_key, 'supplier_payment', 'posted', p.id, NULL, acc.id, NULL, m, cur, amt, dd, '', '',
                                  CASE _kind WHEN 'insurance' THEN 'تأمين — ' ELSE '' END || label, 'رصيد افتتاحي', '[]', NULL);
      PERFORM fin_private.move(d.id, acc, (-1)::smallint, amt, dd);
    END IF;
  END IF;

  INSERT INTO public.party_openings(idempotency_key, party_id, side, kind, currency, amount, opening_date, note, adjustment_id, document_id, pair_document_id)
  VALUES (_key, p.id, _side, _kind, cur, amt, dd, why, adj.id, d.id, pair.id) RETURNING * INTO ex;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_opening', 'parties', p.id,
          jsonb_build_object('side', _side, 'kind', _kind, 'amount', amt, 'currency', cur, 'date', dd, 'note', why));
  RETURN to_jsonb(ex) || jsonb_build_object('duplicate', false);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_opening_cancel(_id uuid, _reason text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE why text := btrim(coalesce(_reason, '')); o public.party_openings;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'إلغاء الرصيد الافتتاحي للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF why = '' THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '23514'; END IF;
  SELECT * INTO o FROM public.party_openings WHERE id = _id;
  IF o.id IS NULL THEN RAISE EXCEPTION 'الرصيد الافتتاحي مش موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(o.party_id, NULL);
  SELECT * INTO o FROM public.party_openings WHERE id = _id FOR UPDATE;
  IF o.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'الرصيد الافتتاحي ده اتلغى قبل كده' USING ERRCODE = '23514'; END IF;
  IF o.kind = 'due' THEN
    PERFORM set_config('vx.opening', 'on', true);
    PERFORM ops_private.party_adjustment_cancel('addition', o.adjustment_id, why);
    PERFORM set_config('vx.opening', '', true);
  ELSIF o.side = 'customer' THEN
    -- the internal account never goes under 0: undo the money that left it first
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':1')::uuid, o.pair_document_id, 'إلغاء رصيد افتتاحي: ' || why);
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':2')::uuid, o.document_id, 'إلغاء رصيد افتتاحي: ' || why);
  ELSE
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':1')::uuid, o.document_id, 'إلغاء رصيد افتتاحي: ' || why);
    PERFORM fin_private.reverse(md5('vx-opening-cancel:' || o.id || ':2')::uuid, o.pair_document_id, 'إلغاء رصيد افتتاحي: ' || why);
  END IF;
  UPDATE public.party_openings SET cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = why WHERE id = o.id RETURNING * INTO o;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_opening_cancel', 'parties', o.party_id,
          jsonb_build_object('id', o.id, 'kind', o.kind, 'amount', o.amount, 'currency', o.currency, 'reason', why));
  RETURN to_jsonb(o);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_openings_list(_party uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF NOT (public.access_can('statements.view') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'can_add', public.access_can('transfer_requests.approve'),
    'items', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'side', o.side, 'kind', o.kind, 'currency', o.currency,
                       'amount', o.amount, 'date', o.opening_date, 'note', o.note, 'created_at', o.created_at,
                       'ref', (SELECT d.ref FROM public.fin_documents d WHERE d.id = o.document_id),
                       'used', CASE WHEN o.kind <> 'due' AND o.cancelled_at IS NULL
                                    THEN (SELECT coalesce(sum(al.amount), 0) FROM public.fin_allocations al
                                           WHERE al.document_id = o.document_id AND al.status = 'active') END,
                       'by', (SELECT full_name FROM public.profiles WHERE id = o.created_by),
                       'cancelled_at', o.cancelled_at, 'cancel_reason', o.cancel_reason,
                       'cancelled_by', (SELECT full_name FROM public.profiles WHERE id = o.cancelled_by))
                     ORDER BY o.opening_date DESC, o.created_at DESC), '[]')
              FROM public.party_openings o WHERE o.party_id = _party
               AND (o.side = 'customer' OR public.access_can('supplier_costs.view'))));
END $function$;

CREATE OR REPLACE FUNCTION public.party_opening_add(_key uuid, _party uuid, _side text, _kind text, _currency text, _amount numeric, _date date, _note text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $function$ SELECT ops_private.party_opening_add(_key, _party, _side, _kind, _currency, _amount, _date, _note) $function$;
CREATE OR REPLACE FUNCTION public.party_opening_cancel(_id uuid, _reason text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $function$ SELECT ops_private.party_opening_cancel(_id, _reason) $function$;
CREATE OR REPLACE FUNCTION public.party_openings_list(_party uuid)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $function$ SELECT ops_private.party_openings_list(_party) $function$;
REVOKE ALL ON FUNCTION public.party_opening_add(uuid, uuid, text, text, text, numeric, date, text), public.party_opening_cancel(uuid, text),
  public.party_openings_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_opening_add(uuid, uuid, text, text, text, numeric, date, text), public.party_opening_cancel(uuid, text),
  public.party_openings_list(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_opening_add(uuid, uuid, text, text, text, numeric, date, text), ops_private.party_opening_cancel(uuid, text),
  ops_private.party_openings_list(uuid), ops_private.customer_profile(uuid) TO authenticated;
