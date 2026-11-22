-- NOT APPLIED. Waiting for the owner's approval (Phase 1 brief: no migration on the live database before review).
-- When approved: apply with apply_migration, then save it as supabase/migrations/<version>_phase1_financial_corrections.sql.
-- Phase 1 financial corrections (owner decisions 2026-11-22 on the audit «مراجعة حسابات العميل والمورد والحساب
-- الموحّد»). Read paths only, except: customer_open_dues / supplier_open_dues decide what the netting, the balance
-- use and the supplier collection may settle (B2 / decision 2-3), and the balance actions get their own permission
-- (decision 5). No table changes, no financial records written or reposted.

-- ── decision 5: applying a customer's unallocated credit is finance's, the GM's by an explicit permission ──
INSERT INTO public.access_permissions (role_code, permission)
SELECT r, 'customer_credit.apply' FROM unnest(ARRAY['finance', 'general_manager', 'system_administrator']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

-- ── helpers ──
-- customer money on a booking still waiting for finance to confirm the transfer (active allocations only:
-- a rejected transfer is reversed and its allocations released, so it never counts here)
CREATE OR REPLACE FUNCTION fin_private.cust_pending(_reservation uuid, _currency text)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a JOIN public.fin_documents d ON d.id = a.document_id
  WHERE a.reservation_id = _reservation AND a.currency = _currency AND a.status = 'active' AND a.side IN ('customer', 'direct')
    AND d.status = 'posted' AND fin_private.transfer_state(d.id) = 'pending'
$$;

-- where a cancelled booking's fees stand: approved (settled in «الإلغاء»), pending (waiting for finance / GM),
-- legacy (cancelled before the settlement workflow of 2026-11-18, never reviewed); null = not cancelled
CREATE OR REPLACE FUNCTION ops_private.cancel_state(_reservation uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN NOT (r.status = 'cancelled' OR coalesce(hb.stage, '') = 'cancelled') THEN NULL
              WHEN cs.status = 'done' THEN 'approved'
              WHEN cs.status = 'pending' THEN 'pending'
              ELSE 'legacy' END
  FROM public.reservations r
  LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
  LEFT JOIN public.cancellation_settlements cs ON cs.reservation_id = r.id
  WHERE r.id = _reservation
$$;

-- the day a booking line is recognised in the books (same rule as ops_private.ledger_targets)
CREATE OR REPLACE FUNCTION ops_private.line_sdate(_kind text, _line uuid)
RETURNS date LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE _kind WHEN 'stay' THEN (SELECT check_in FROM public.reservation_stays WHERE id = _line)
                    WHEN 'transfer' THEN (SELECT service_date FROM public.reservation_transfers WHERE id = _line)
                    WHEN 'extra' THEN (SELECT service_date FROM public.reservation_extras WHERE id = _line) END
$$;

-- ── decision 3: an APPROVED customer cancellation fee is owed; an unapproved one is not (yet) ──
CREATE OR REPLACE FUNCTION ops_private.customer_open_dues(_party uuid, _currency text)
RETURNS TABLE(reservation_id uuid, ref text, owed numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT b.reservation_id, r.ref, m.due - m.paid
  FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
  CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
  WHERE r.customer_party_id = _party AND m.currency = _currency AND r.status <> 'draft'
    AND (b.stage <> 'cancelled' OR ops_private.cancel_state(b.reservation_id) = 'approved')
    AND m.due - m.paid > 0
  ORDER BY ops_private.hb_start(b.reservation_id), r.created_at
$$;

-- ── decision 2 / B2: a supplier's cancellation fee is payable (and nettable) only once it is approved,
--    the same rule as «مستحقات الدفع» (supplier_payables) ──
CREATE OR REPLACE FUNCTION ops_private.supplier_open_dues(_party uuid, _currency text)
RETURNS TABLE(reservation_id uuid, ref text, owed numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT x.rid, r.ref, x.due - fin_private.sup_paid(x.rid, _party, _currency)
  FROM (SELECT DISTINCT t.reservation_id AS rid, fin_private.sup_due(t.reservation_id, _party, _currency) AS due
        FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party AND t.currency = _currency) x
  JOIN public.reservations r ON r.id = x.rid
  WHERE x.due IS NOT NULL AND r.status <> 'draft'
    AND coalesce(ops_private.cancel_state(x.rid), 'approved') = 'approved'
    AND x.due - fin_private.sup_paid(x.rid, _party, _currency) > 0
  ORDER BY r.created_at
$$;

-- ── decision 5: the two balance actions need customer_credit.apply (backend check, not a hidden button) ──
CREATE OR REPLACE FUNCTION ops_private.booking_use_balance(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; st text; used numeric;
BEGIN
  IF NOT public.access_can('customer_credit.apply') THEN
    RAISE EXCEPTION 'الخصم من رصيد العميل للحسابات أو المدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغي' USING ERRCODE = '23514'; END IF;
  IF coalesce(_amount, 0) <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  used := ops_private.pay_use_balance(_reservation, round(_amount, 2));
  IF used <= 0 THEN RAISE EXCEPTION 'مفيش رصيد متأكد للعميل يتخصم منه' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
  VALUES (_reservation, 'balance_used', 'خصم من رصيد العميل', jsonb_build_object('amount', used), auth.uid());
  RETURN jsonb_build_object('used', used);
END $$;

CREATE OR REPLACE FUNCTION ops_private.customer_balance_apply(_party uuid, _currency text, _amount numeric, _reservations uuid[])
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE o record; left_ numeric; used numeric := 0; got numeric; items jsonb := '[]';
BEGIN
  IF NOT public.access_can('customer_credit.apply') THEN
    RAISE EXCEPTION 'الخصم من رصيد العميل للحسابات أو المدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_amount, 0) <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '23514'; END IF;
  PERFORM fin_private.lock_party(_party, NULL);
  left_ := least(round(_amount, 2), fin_private.confirmed_credit(_party, _currency));
  IF left_ <= 0 THEN RAISE EXCEPTION 'مفيش رصيد متأكد للعميل بالعملة دي' USING ERRCODE = '23514'; END IF;
  FOR o IN SELECT * FROM ops_private.customer_open_dues(_party, _currency) d
            WHERE _reservations IS NULL OR cardinality(_reservations) = 0 OR d.reservation_id = ANY(_reservations) LOOP
    EXIT WHEN left_ <= 0.005;
    got := ops_private.pay_use_balance(o.reservation_id, least(left_, o.owed));
    IF got > 0 THEN
      used := used + got;
      left_ := left_ - got;
      items := items || jsonb_build_object('reservation_id', o.reservation_id, 'ref', o.ref, 'amount', got);
      INSERT INTO public.reservation_events (reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'balance_used', 'خصم من رصيد العميل',
              jsonb_build_object('amount', got, 'currency', _currency), auth.uid());
    END IF;
  END LOOP;
  IF used <= 0 THEN RAISE EXCEPTION 'مفيش حجوزات مفتوحة يتخصم عليها' USING ERRCODE = '23514'; END IF;
  RETURN jsonb_build_object('used', used, 'items', items);
END $$;

-- ── B1 / B5 / C4 / decisions 1, 3, 4: the customer page's money, on top of the existing profile ──
ALTER FUNCTION ops_private.customer_profile(uuid) RENAME TO customer_profile_base;
REVOKE EXECUTE ON FUNCTION ops_private.customer_profile_base(uuid) FROM PUBLIC, authenticated;

CREATE FUNCTION ops_private.customer_profile(_party uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE base jsonb; money boolean := public.access_can('supplier_costs.view'); today date := ops_private.ledger_today();
        per jsonb; m jsonb; n int; lr jsonb;
BEGIN
  base := ops_private.customer_profile_base(_party);   -- does the permission check
  SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', c.reservation_id, 'currency', c.currency, 'cancelled', c.cancelled,
           'due', c.due, 'conf', c.paid - p.pend, 'pend', p.pend, 'cst', s.cst, 'eligible', NOT c.cancelled OR s.cst = 'approved')), '[]')
    INTO lr
    FROM ops_private.customer_res(_party) c
    CROSS JOIN LATERAL (SELECT fin_private.cust_pending(c.reservation_id, c.currency) pend) p
    CROSS JOIN LATERAL (SELECT ops_private.cancel_state(c.reservation_id) cst) s;
  n := jsonb_array_length(lr);

  SELECT coalesce(jsonb_object_agg(reservation_id, jsonb_build_object(
           'paid', round(conf, 2), 'pending', round(pend, 2), 'cancel_state', cst,
           'owes', CASE WHEN eligible THEN round(greatest(0, due - conf), 2) ELSE 0 END,
           'expected', CASE WHEN eligible THEN round(greatest(0, due - conf - pend), 2) ELSE 0 END,
           'fee_unapproved', CASE WHEN eligible THEN 0 ELSE round(greatest(0, due - conf), 2) END)), '{}')
    INTO per FROM jsonb_to_recordset(lr) AS _cp(reservation_id uuid, currency text, cancelled boolean, due numeric, conf numeric, pend numeric, cst text, eligible boolean);

  WITH a AS (
    SELECT currency,
           coalesce(sum(due) FILTER (WHERE NOT cancelled), 0) sold,
           coalesce(sum(due) FILTER (WHERE cancelled AND cst = 'approved'), 0) pen,
           coalesce(sum(due) FILTER (WHERE cancelled AND cst <> 'approved'), 0) penp,
           coalesce(sum(conf), 0) conf, coalesce(sum(pend), 0) pend,
           coalesce(sum(greatest(0, due - conf)) FILTER (WHERE eligible), 0) owes,
           coalesce(sum(greatest(0, due - conf - pend)) FILTER (WHERE eligible), 0) expd,
           coalesce(sum(greatest(0, due - conf)) FILTER (WHERE NOT eligible), 0) feeo
      FROM jsonb_to_recordset(lr) AS _cp(reservation_id uuid, currency text, cancelled boolean, due numeric, conf numeric, pend numeric, cst text, eligible boolean) GROUP BY currency),
  p AS (
    SELECT t.currency::text currency,
           sum(t.sell_total - t.cost_total) FILTER (WHERE NOT c.cancelled AND t.status <> 'cancelled'
                 AND ops_private.line_sdate(t.line_kind, t.line_id) <= today) pr,
           sum(t.sell_total - t.cost_total) FILTER (WHERE NOT c.cancelled AND t.status <> 'cancelled'
                 AND coalesce(ops_private.line_sdate(t.line_kind, t.line_id) > today, true)) pe,
           sum(t.sell_total) FILTER (WHERE NOT c.cancelled AND t.status <> 'cancelled'
                 AND ops_private.line_sdate(t.line_kind, t.line_id) <= today) sr,
           sum(t.sell_total - t.cost_total) FILTER (WHERE (c.cancelled OR t.status = 'cancelled') AND c.cst = 'approved') pp
      FROM public.reservation_line_totals t JOIN jsonb_to_recordset(lr) AS c(reservation_id uuid, currency text, cancelled boolean, due numeric, conf numeric, pend numeric, cst text, eligible boolean) ON c.reservation_id = t.reservation_id
     GROUP BY 1)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'currency', a.currency, 'sold', round(a.sold, 2), 'penalties', round(a.pen, 2), 'penalties_unapproved', round(a.penp, 2),
           'paid', round(a.conf, 2), 'pending', round(a.pend, 2), 'owes', round(a.owes, 2), 'expected', round(a.expd, 2),
           'fees_unapproved_owed', round(a.feeo, 2), 'over', 0, 'sold_realized', round(coalesce(p.sr, 0), 2),
           'profit', CASE WHEN money THEN round(coalesce(p.pr, 0) + coalesce(p.pe, 0), 2) END,
           'profit_realized', CASE WHEN money THEN round(coalesce(p.pr, 0), 2) END,
           'profit_expected', CASE WHEN money THEN round(coalesce(p.pe, 0), 2) END,
           'profit_penalties', CASE WHEN money THEN round(coalesce(p.pp, 0), 2) END) ORDER BY a.currency), '[]')
    INTO m FROM a LEFT JOIN p ON p.currency = a.currency;

  RETURN base
    || jsonb_build_object('stats', (base->'stats') || jsonb_build_object('money', m, 'bookings_total', n),
                          'bookings_total', n,
                          'bookings', (SELECT coalesce(jsonb_agg(b || coalesce(per->(b->>'reservation_id'), '{}') ORDER BY o), '[]')
                                         FROM jsonb_array_elements(base->'bookings') WITH ORDINALITY e(b, o)));
END $$;
REVOKE EXECUTE ON FUNCTION ops_private.customer_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.customer_profile(uuid) TO authenticated;

-- ── C1 / C2 / decisions 2, 4, 6: the supplier page — one booking row per reservation, penalties apart ──
ALTER FUNCTION ops_private.supplier_profile(uuid) RENAME TO supplier_profile_base;
REVOKE EXECUTE ON FUNCTION ops_private.supplier_profile_base(uuid) FROM PUBLIC, authenticated;

CREATE FUNCTION ops_private.supplier_profile(_party uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE base jsonb; money boolean := public.access_can('supplier_costs.view'); today date := ops_private.ledger_today();
        book jsonb; kinds jsonb; mon jsonb; pen jsonb; n int; lr jsonb;
BEGIN
  base := ops_private.supplier_profile_base(_party);   -- does the permission check
  SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', t.reservation_id, 'line_kind', t.line_kind, 'line_id', t.line_id,
           'currency', t.currency, 'status', t.status, 'sell', t.sell_total, 'cost', t.cost_total,
           'kind', CASE WHEN t.line_kind = 'stay' THEN 'hotel' ELSE (SELECT e.service_kind FROM public.reservation_extras e WHERE e.id = t.line_id) END,
           'title', CASE WHEN t.line_kind = 'stay' THEN (SELECT a.name FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id WHERE s.id = t.line_id)
                         ELSE (SELECT e.description FROM public.reservation_extras e WHERE e.id = t.line_id) END,
           'sdate', ops_private.line_start(t.line_kind, t.line_id),
           'edate', CASE WHEN t.line_kind = 'stay' THEN (SELECT s.check_out FROM public.reservation_stays s WHERE s.id = t.line_id) END,
           'cs', ops_private.cancel_state(t.reservation_id),
           'realized', ops_private.line_sdate(t.line_kind, t.line_id) <= today)), '[]')
    INTO lr
    FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id AND r.status <> 'draft'
   WHERE t.supplier_party_id = _party;
  SELECT count(DISTINCT x->>'reservation_id') INTO n FROM jsonb_array_elements(lr) x;

  -- one row per reservation and currency: the payment is recorded per reservation, so it is shown once
  WITH g AS (
    SELECT l.reservation_id, l.currency, min(l.sdate) s, max(l.edate) e, sum(l.sell) sell, sum(l.cost) cost, count(*) lines,
           string_agg(DISTINCT l.title, ' + ') title, (array_agg(l.kind ORDER BY l.sdate))[1] kind, bool_and(l.status = 'cancelled') lc
      FROM jsonb_to_recordset(lr) AS l(reservation_id uuid, line_kind text, line_id uuid, currency text, status text, sell numeric, cost numeric, kind text, title text, sdate date, edate date, cs text, realized boolean) GROUP BY 1, 2
     ORDER BY min(l.sdate) DESC NULLS LAST LIMIT 200)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'reservation_id', g.reservation_id, 'ref', r.ref, 'kind', g.kind, 'title', g.title, 'lines', g.lines,
           'customer', (SELECT name FROM public.parties WHERE id = r.customer_party_id), 'guest', r.lead_guest,
           'start', g.s, 'end', g.e, 'stage', coalesce(hb.stage, r.status), 'cancelled', r.status = 'cancelled' OR g.lc OR hb.stage = 'cancelled',
           'cancel_state', ops_private.cancel_state(g.reservation_id),
           'currency', g.currency, 'sell', g.sell, 'cost', CASE WHEN money THEN g.cost END,
           'paid', CASE WHEN money THEN fin_private.sup_paid(g.reservation_id, _party, g.currency) END)
           ORDER BY g.s DESC NULLS LAST, r.ref DESC), '[]')
    INTO book
    FROM g JOIN public.reservations r ON r.id = g.reservation_id LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = g.reservation_id;

  SELECT coalesce(jsonb_object_agg(kind, c), '{}') INTO kinds
    FROM (SELECT l.kind, count(DISTINCT l.reservation_id) c FROM jsonb_to_recordset(lr) AS l(reservation_id uuid, line_kind text, line_id uuid, currency text, status text, sell numeric, cost numeric, kind text, title text, sdate date, edate date, cs text, realized boolean)
           WHERE l.cs IS NULL GROUP BY 1) k;

  WITH m AS (
    SELECT l.currency,
           sum(l.sell) FILTER (WHERE cs IS NULL) s, sum(l.cost) FILTER (WHERE cs IS NULL) c,
           sum(l.sell - l.cost) FILTER (WHERE cs IS NULL AND l.realized) pr,
           sum(l.sell - l.cost) FILTER (WHERE cs IS NULL AND NOT coalesce(l.realized, false)) pe,
           sum(l.cost) FILTER (WHERE cs = 'approved') pa, sum(l.cost) FILTER (WHERE cs IN ('pending', 'legacy')) pu
      FROM jsonb_to_recordset(lr) AS l(reservation_id uuid, line_kind text, line_id uuid, currency text, status text, sell numeric, cost numeric, kind text, title text, sdate date, edate date, cs text, realized boolean) GROUP BY 1)
  SELECT coalesce(jsonb_agg(jsonb_build_object('currency', m.currency, 'sell', coalesce(m.s, 0),
           'cost', CASE WHEN money THEN coalesce(m.c, 0) END,
           'profit', CASE WHEN money THEN coalesce(m.s, 0) - coalesce(m.c, 0) END,
           'profit_realized', CASE WHEN money THEN round(coalesce(m.pr, 0), 2) END,
           'profit_expected', CASE WHEN money THEN round(coalesce(m.pe, 0), 2) END,
           'penalties', CASE WHEN money THEN round(coalesce(m.pa, 0), 2) END,
           'penalties_unapproved', CASE WHEN money THEN round(coalesce(m.pu, 0), 2) END) ORDER BY m.currency), '[]')
    INTO mon FROM m;

  -- every cancelled booking with a fee towards this supplier: registered, approved / adjusted / waived, paid, owed
  IF money THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object(
             'reservation_id', x.rid, 'ref', r.ref, 'currency', x.cur, 'title', x.title,
             'state', CASE WHEN x.st <> 'approved' THEN x.st
                           WHEN cs.proposed_supplier_fee IS NULL OR round(cs.proposed_supplier_fee, 2) = round(x.cost, 2) THEN 'approved'
                           WHEN x.cost = 0 THEN 'waived' ELSE 'adjusted' END,
             'registered', round(coalesce(cs.proposed_supplier_fee, x.cost), 2),
             'final', CASE WHEN x.st = 'approved' THEN round(x.cost, 2) END,
             'paid', fin_private.sup_paid(x.rid, _party, x.cur),
             'owed', round(greatest(0, x.cost - fin_private.sup_paid(x.rid, _party, x.cur)), 2),
             'cancelled_at', r.cancelled_at, 'decided_at', cs.decided_at) ORDER BY r.cancelled_at DESC NULLS LAST), '[]')
      INTO pen
      FROM (SELECT l.reservation_id rid, l.currency cur, sum(l.cost) cost, string_agg(DISTINCT l.title, ' + ') title,
                   min(l.cs) st
              FROM jsonb_to_recordset(lr) AS l(reservation_id uuid, line_kind text, line_id uuid, currency text, status text, sell numeric, cost numeric, kind text, title text, sdate date, edate date, cs text, realized boolean) GROUP BY 1, 2) x
      JOIN public.reservations r ON r.id = x.rid
      LEFT JOIN public.cancellation_settlements cs ON cs.reservation_id = x.rid
     WHERE x.st IS NOT NULL AND (x.cost > 0 OR coalesce(cs.proposed_supplier_fee, 0) > 0);
  END IF;

  RETURN base || jsonb_build_object(
    'bookings', book, 'bookings_total', n, 'penalties', pen,
    'stats', (base->'stats') || jsonb_build_object('by_kind', kinds, 'money', mon, 'bookings_total', n));
END $$;
REVOKE EXECUTE ON FUNCTION ops_private.supplier_profile(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_profile(uuid) TO authenticated;

-- ── decisions 1, 2, 3 / C3: the unified account names every part apart ──
CREATE OR REPLACE FUNCTION ops_private.party_net(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; out jsonb; counts jsonb;
BEGIN
  IF NOT ((public.access_can('finance.view') OR public.access_can('transfer_requests.approve'))
          AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'صافي حساب العميل والمورد للحسابات والمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  WITH c AS (SELECT r.id FROM public.reservations r WHERE r.customer_party_id = _party AND r.status <> 'draft'
                AND ops_private.cancel_state(r.id) IS NULL),
       s AS (SELECT DISTINCT t.reservation_id id FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
              WHERE t.supplier_party_id = _party AND r.status <> 'draft' AND ops_private.cancel_state(r.id) IS NULL)
  SELECT jsonb_build_object('customer', (SELECT count(*) FROM c), 'supplier', (SELECT count(*) FROM s),
                            'distinct', (SELECT count(*) FROM (SELECT id FROM c UNION SELECT id FROM s) u))
    INTO counts;
  WITH cur AS (
    SELECT DISTINCT c FROM (
      SELECT t.currency::text c FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE r.customer_party_id = _party
      UNION SELECT t.currency::text FROM public.reservation_line_totals t WHERE t.supplier_party_id = _party
      UNION SELECT d.currency::text FROM public.fin_documents d WHERE d.party_id = _party
    ) x WHERE c IS NOT NULL),
  v AS (
    SELECT c AS currency,
           coalesce((SELECT sum(owed) FROM ops_private.customer_open_dues(_party, c)), 0) AS open_owes,
           coalesce((SELECT sum(a.amount) FROM public.fin_allocations a
                       JOIN public.fin_documents d ON d.id = a.document_id
                       JOIN public.reservations r ON r.id = a.reservation_id
                      WHERE r.customer_party_id = _party AND a.side = 'customer' AND a.status = 'active'
                        AND a.currency = c AND d.status = 'posted' AND r.status NOT IN ('draft', 'cancelled')
                        AND fin_private.transfer_state(d.id) = 'pending'), 0) AS cust_pending,
           greatest(coalesce(fin_private.confirmed_credit(_party, c), 0), 0) AS cust_credit,
           coalesce((SELECT sum(owed) FROM ops_private.supplier_open_dues(_party, c)), 0) AS sup_owed,
           coalesce((SELECT sum(greatest(0, m.due - m.paid)) FROM public.reservations r
                       CROSS JOIN LATERAL ops_private.hb_money(r.id) m
                      WHERE r.customer_party_id = _party AND m.currency = c AND r.status <> 'draft'
                        AND ops_private.cancel_state(r.id) IN ('pending', 'legacy')), 0) AS cust_fees_unapproved,
           coalesce((SELECT sum(greatest(0, fin_private.sup_due(x.rid, _party, c) - fin_private.sup_paid(x.rid, _party, c)))
                       FROM (SELECT DISTINCT t.reservation_id rid FROM public.reservation_line_totals t
                              JOIN public.reservations r ON r.id = t.reservation_id
                             WHERE t.supplier_party_id = _party AND t.currency = c AND r.status <> 'draft'
                               AND ops_private.cancel_state(r.id) IN ('pending', 'legacy')) x), 0) AS sup_fees_unapproved,
           (SELECT balance FROM ops_private.sup_pools(_party, c)) AS our_balance,
           (SELECT insurance FROM ops_private.sup_pools(_party, c)) AS our_insurance
      FROM cur),
  w AS (SELECT *, open_owes + cust_pending AS cust_owes FROM v)
  SELECT jsonb_build_object(
    'party', jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code,
                                'is_customer', p.is_customer, 'is_supplier', p.is_supplier),
    'can_net', public.access_can('receipts.create') AND public.access_can('supplier_payments.create'),
    'counts', counts,
    'currencies', coalesce(jsonb_agg(jsonb_build_object(
        'currency', currency,
        'cust_owes', round(cust_owes, 2),
        'cust_pending', round(cust_pending, 2),
        'cust_expected', round(open_owes, 2),
        'cust_credit', round(cust_credit, 2),
        'cust_fees_unapproved', round(cust_fees_unapproved, 2),
        'sup_owed', round(sup_owed, 2),
        'sup_fees_unapproved', round(sup_fees_unapproved, 2),
        'our_balance', round(coalesce(our_balance, 0), 2),
        'our_insurance', round(coalesce(our_insurance, 0), 2),
        'net', round(cust_owes + coalesce(our_balance, 0) - sup_owed - cust_credit, 2),
        'nettable', round(least(open_owes, sup_owed), 2))
      ORDER BY currency) FILTER (WHERE cust_owes + cust_credit + sup_owed + coalesce(our_balance, 0) + coalesce(our_insurance, 0)
                                       + cust_fees_unapproved + sup_fees_unapproved > 0.005),
      '[]'::jsonb))
  INTO out FROM w;
  RETURN out;
END $$;

-- ── decision 5, owner 2026-11-22 («خد القرار انت»): at booking creation the booking team may still spend the
--    customer's confirmed balance on the NEW booking only (ub_pay, unchanged); spending it on a booking that
--    already exists («الدفع» on the booking page = booking_group_pay) needs customer_credit.apply ──
ALTER FUNCTION ops_private.booking_group_pay(uuid, uuid, jsonb) RENAME TO booking_group_pay_base;
REVOKE EXECUTE ON FUNCTION ops_private.booking_group_pay_base(uuid, uuid, jsonb) FROM PUBLIC, authenticated;
CREATE FUNCTION ops_private.booking_group_pay(_key uuid, _reservation uuid, _payment jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF jsonb_typeof(_payment->'use_balance') = 'object'
     AND EXISTS (SELECT 1 FROM jsonb_each_text(_payment->'use_balance') e WHERE coalesce(nullif(e.value, '')::numeric, 0) > 0)
     AND NOT public.access_can('customer_credit.apply') THEN
    RAISE EXCEPTION 'الخصم من رصيد العميل على حجز موجود للحسابات أو المدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.booking_group_pay_base(_key, _reservation, _payment);
END $$;
REVOKE EXECUTE ON FUNCTION ops_private.booking_group_pay(uuid, uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.booking_group_pay(uuid, uuid, jsonb) TO authenticated;
