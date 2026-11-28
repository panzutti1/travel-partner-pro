-- Strategy measurement layer, first part (build order P8 step 3; Product Owner 2026-11-28: «اللي صفحة القيادة
-- التنفيذية محتاجاه الأول», sales credited to the seller `sold_by`, the staff report's «مكتمل» fixed now, closed
-- months frozen now). Definitions: docs/strategy/kpi-dictionary.md (KPI-01 … KPI-16, KPI-23, KPI-24) and
-- docs/strategy/technical-notes.md §1 (completion), §2 (collection dates).
--
-- Read-only on every existing table, balance, document and ledger row. The only existing function changed is
-- `ops_private.staff_overview` (its «مكتمل» figures read the new completion; every response key kept, two added).
-- New: schema `strat_private`, table `public.strat_snapshots`, permissions `strategy.view` / `strategy.restate`
-- (general_manager), RPCs `public.strategy_overview` / `public.strategy_restate_month`, one daily pg_cron job.
--
-- Rules carried by every figure: demo customers and demo employees never count; a commercial booking =
-- coalesce(group_id, id), counted once; commercial figures by booking creation day, revenue and profit by service
-- start day, collections by Finance / custodian confirmation day — all days in Africa/Cairo; EGP conversion only
-- with a rate of the same day (manual rates ignored until FX-1, K4), otherwise the amount is listed as unconverted.

CREATE SCHEMA IF NOT EXISTS strat_private;
REVOKE ALL ON SCHEMA strat_private FROM PUBLIC;

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', x FROM unnest(ARRAY['strategy.view', 'strategy.restate']) x
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

-- ── currency: the same day only (S5, T2, K4) ──────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.fx_on(_currency text, _day date) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN upper(_currency) = 'EGP' THEN 1::numeric
              ELSE (SELECT f.rate FROM public.fx_rates f
                     WHERE f.currency = upper(_currency) AND f.rate_date = _day AND f.source <> 'manual') END
$$;

-- ── one row per booked line (KPI-01 … KPI-06, KPI-24) ───────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.line_facts()
RETURNS TABLE (rid uuid, bk uuid, line_kind text, line_id uuid, currency text, sell numeric, cost numeric,
               supplier uuid, cancelled boolean, stage text, created_day date, sdate date, customer uuid,
               segment text, seller uuid, service text, rate_c numeric, rate_s numeric)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT q.*, strat_private.fx_on(q.currency, q.created_day), strat_private.fx_on(q.currency, q.sdate)
    FROM (SELECT r.id AS rid, coalesce(r.group_id, r.id) AS bk, t.line_kind, t.line_id, t.currency::text AS currency,
                 t.sell_total AS sell, t.cost_total AS cost, t.supplier_party_id AS supplier,
                 (t.status = 'cancelled' OR r.status = 'cancelled' OR coalesce(hb.stage, '') = 'cancelled') AS cancelled,
                 hb.stage, (r.created_at AT TIME ZONE 'Africa/Cairo')::date AS created_day,
                 ops_private.line_sdate(t.line_kind, t.line_id) AS sdate,
                 r.customer_party_id AS customer, ops_private.customer_segment(c) AS segment,
                 coalesce(r.sold_by, r.created_by) AS seller,
                 CASE WHEN t.line_kind = 'stay' THEN 'hotel' WHEN t.line_kind = 'transfer' THEN 'transport'
                      ELSE coalesce(nullif(x.service_kind, ''), 'other') END AS service
            FROM public.reservation_line_totals t
            JOIN public.reservations r ON r.id = t.reservation_id
            JOIN public.parties c ON c.id = r.customer_party_id
            LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
            LEFT JOIN public.reservation_extras x ON t.line_kind = 'extra' AND x.id = t.line_id
            LEFT JOIN public.profiles sp ON sp.id = coalesce(r.sold_by, r.created_by)
           WHERE r.status <> 'draft' AND NOT c.is_demo AND NOT coalesce(sp.is_demo, false)) q
$$;

-- ── customer money that is really in (KPI-10, KPI-14): pending transfers AND pending cashbox excluded (J1) ──
CREATE OR REPLACE FUNCTION strat_private.confirmed_paid(_reservation uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT coalesce(sum(al.amount), 0)
    FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
   WHERE al.reservation_id = _reservation AND al.currency::text = _currency AND al.status = 'active'
     AND al.side IN ('customer', 'direct') AND d.status = 'posted'
     AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks k
                      WHERE k.document_id = d.id AND k.status IN ('pending', 'rejected'))
$$;

-- the agreed part the customer pays the hotel / supplier directly, in the plan's own currency only
CREATE OR REPLACE FUNCTION strat_private.planned_at_supplier(_reservation uuid, _currency text) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN EXISTS (SELECT 1 FROM public.reservation_payment_plans pl
                            WHERE pl.reservation_id = _reservation AND pl.currency = _currency)
              THEN ops_private.sup_collect_planned(_reservation) ELSE 0 END
$$;

-- ── customer collections by confirmation day (KPI-12, H3, J1) ──────────────────────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.collection_facts()
RETURNS TABLE (document_id uuid, rid uuid, bk uuid, currency text, amount numeric, state text, day date,
               customer uuid, segment text, seller uuid)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT d.id, r.id, coalesce(r.group_id, r.id), al.currency::text, al.amount,
         CASE WHEN k.document_id IS NULL OR k.status = 'confirmed' THEN 'confirmed'
              WHEN k.status = 'pending' THEN 'pending_' || coalesce(k.kind, 'transfer')
              ELSE 'excluded' END,
         CASE WHEN k.document_id IS NULL THEN (coalesce(d.posted_at, d.created_at) AT TIME ZONE 'Africa/Cairo')::date
              WHEN k.status = 'confirmed' THEN (k.reviewed_at AT TIME ZONE 'Africa/Cairo')::date END,
         r.customer_party_id, ops_private.customer_segment(c), coalesce(r.sold_by, r.created_by)
    FROM public.fin_allocations al
    JOIN public.fin_documents d ON d.id = al.document_id AND d.kind = 'receipt' AND d.status = 'posted'
    JOIN public.reservations r ON r.id = al.reservation_id
    JOIN public.parties c ON c.id = r.customer_party_id
    LEFT JOIN public.profiles sp ON sp.id = coalesce(r.sold_by, r.created_by)
    LEFT JOIN public.payment_methods pm ON pm.id = d.payment_method_id
    LEFT JOIN public.cash_accounts ca ON ca.id = d.cash_account_id
    LEFT JOIN LATERAL (SELECT k1.* FROM public.fin_transfer_checks k1 WHERE k1.document_id = d.id
                        ORDER BY k1.created_at DESC LIMIT 1) k ON true
   WHERE al.side = 'customer' AND al.status = 'active' AND r.status <> 'draft'
     AND NOT c.is_demo AND NOT coalesce(sp.is_demo, false)
     AND coalesce(pm.code, '') NOT IN ('gm_discount', 'netting', 'hotel_cash')
     AND coalesce(ca.code, '') NOT LIKE 'NET-%'
$$;

-- ── H1 / K2 / K5: completion of one commercial booking, computed, never stored ─────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.booking_completion(_bk uuid)
RETURNS TABLE (live boolean, ops_done boolean, fin_settled boolean, open_reasons text[])
LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE n_live int; n_exec int; why text[] := '{}'; c record; s jsonb;
BEGIN
  -- executed from actual events only (K5): hotel = checked in and checked out; round trip = return leg done
  SELECT count(*) FILTER (WHERE NOT x.cancelled), count(*) FILTER (WHERE NOT x.cancelled AND x.executed)
    INTO n_live, n_exec
    FROM (SELECT (r.status = 'cancelled' OR coalesce(b.stage, '') = 'cancelled') AS cancelled,
                 coalesce(b.stage = 'checked_in' AND CASE
                   WHEN b.kind = 'hotel' OR e.service_kind = 'hotel'
                     THEN b.checked_out_at IS NOT NULL AND b.checked_out_at <= now()
                   WHEN nullif(e.details->>'return_date', '') IS NOT NULL THEN b.return_in_at IS NOT NULL
                   ELSE true END, false) AS executed
            FROM public.reservations r
            LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
            LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
           WHERE coalesce(r.group_id, r.id) = _bk AND r.status <> 'draft') x;
  IF coalesce(n_live, 0) = 0 THEN
    RETURN QUERY SELECT false, false, false, ARRAY['cancelled']::text[];
    RETURN;
  END IF;

  -- 1. customer: due − confirmed paid = 0 in every currency, no pending check on its money
  IF EXISTS (
    SELECT 1 FROM (
      SELECT z.cur, sum(fin_private.cust_due(r.id, z.cur)) AS due, sum(strat_private.confirmed_paid(r.id, z.cur)) AS paid
        FROM public.reservations r
        CROSS JOIN LATERAL (SELECT t.currency::text AS cur FROM public.reservation_line_totals t WHERE t.reservation_id = r.id
                            UNION SELECT al.currency::text FROM public.fin_allocations al
                                   WHERE al.reservation_id = r.id AND al.status = 'active') z
       WHERE coalesce(r.group_id, r.id) = _bk AND r.status <> 'draft'
       GROUP BY z.cur) q
     WHERE abs(q.due - q.paid) > 0.005) THEN
    why := why || 'customer_balance'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.fin_allocations al
               JOIN public.fin_transfer_checks k ON k.document_id = al.document_id
               JOIN public.reservations r ON r.id = al.reservation_id
              WHERE coalesce(r.group_id, r.id) = _bk AND al.status = 'active'
                AND al.side IN ('customer', 'direct') AND k.status = 'pending') THEN
    why := why || 'pending_check'::text;
  END IF;

  -- 2. every supplier and currency: the one settlement number (J2) is 0 both ways, nothing planned left
  FOR c IN
    SELECT t.supplier_party_id AS sup, t.currency::text AS cur,
           bool_or(NOT (t.status = 'cancelled' OR r.status = 'cancelled' OR coalesce(b.stage, '') = 'cancelled')) AS has_live
      FROM public.reservation_line_totals t
      JOIN public.reservations r ON r.id = t.reservation_id
      LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
     WHERE coalesce(r.group_id, r.id) = _bk AND r.status <> 'draft' AND t.supplier_party_id IS NOT NULL
     GROUP BY 1, 2
  LOOP
    s := ops_private.group_settle_core(_bk, c.sup, c.cur);
    IF s->>'status' = 'no_supplier_services' THEN
      IF c.has_live THEN why := why || 'supplier_not_sent'::text; END IF;
    ELSIF s->>'status' <> 'ok' THEN
      why := why || (s->>'status');
    ELSIF coalesce((s->>'supplier_payable')::numeric, 0) > 0.005 OR coalesce((s->>'our_credit')::numeric, 0) > 0.005
       OR coalesce((s->>'direct_collection_planned')::numeric, 0) > 0.005 THEN
      why := why || 'supplier_balance'::text;
    END IF;
  END LOOP;

  -- 3. cancellations decided; 4. no open transfer request; 5. no supplier money due back
  IF EXISTS (SELECT 1 FROM public.reservations r WHERE coalesce(r.group_id, r.id) = _bk AND r.status <> 'draft'
                AND ops_private.cancel_state(r.id) = 'pending') THEN
    why := why || 'cancellation_pending'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.transfer_requests q JOIN public.reservations r ON r.id = q.reservation_id
              WHERE coalesce(r.group_id, r.id) = _bk AND q.status IN ('pending', 'approved')) THEN
    why := why || 'request_open'::text;
  END IF;
  IF EXISTS (SELECT 1 FROM public.transfer_requests q JOIN public.reservations r ON r.id = q.reservation_id
              WHERE coalesce(r.group_id, r.id) = _bk AND ops_private.tr_refund_due(q)) THEN
    why := why || 'supplier_refund_due'::text;
  END IF;

  RETURN QUERY SELECT true, n_exec = n_live, cardinality(why) = 0, why;
END $$;

-- ── the measurement itself ─────────────────────────────────────────────────────────────────────────────────
-- _profit / _fin: when false, those values are not computed (T5). The caller decides from the viewer's roles.
CREATE OR REPLACE FUNCTION strat_private.measure(_from date, _to date, _asof date, _profit boolean, _fin boolean)
RETURNS jsonb
LANGUAGE plpgsql VOLATILE SET search_path TO 'public' AS $$
DECLARE
  d0 date := _from; d1 date := _to; asof date := least(_asof, _to); out jsonb; sec jsonb;
BEGIN
  IF d0 IS NULL OR d1 IS NULL OR d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;

  -- scratch tables: never reuse one somebody else made (it could carry triggers); ours are emptied each call
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN (to_regclass('pg_temp._sm_lines'), to_regclass('pg_temp._sm_money'),
                                                  to_regclass('pg_temp._sm_bk'))
                AND relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'measure: unexpected scratch table' USING ERRCODE = '42501';
  END IF;
  CREATE TEMP TABLE IF NOT EXISTS _sm_lines ON COMMIT DROP AS SELECT * FROM strat_private.line_facts() LIMIT 0;
  CREATE TEMP TABLE IF NOT EXISTS _sm_money ON COMMIT DROP AS SELECT * FROM strat_private.collection_facts() LIMIT 0;
  CREATE TEMP TABLE IF NOT EXISTS _sm_bk (bk uuid PRIMARY KEY, first_day date, customer uuid, segment text, seller uuid,
                            live boolean, ops_done boolean, fin_settled boolean, reasons text[]) ON COMMIT DROP;
  TRUNCATE _sm_lines, _sm_money, _sm_bk;
  INSERT INTO _sm_lines SELECT * FROM strat_private.line_facts();
  INSERT INTO _sm_money SELECT * FROM strat_private.collection_facts();
  -- a booking dates from its first service that is not cancelled (KPI-08)
  INSERT INTO _sm_bk (bk, first_day, customer, segment, seller, live)
  SELECT DISTINCT ON (l.bk) l.bk,
         coalesce(min(l.created_day) FILTER (WHERE NOT l.cancelled) OVER (PARTITION BY l.bk), min(l.created_day) OVER (PARTITION BY l.bk)),
         l.customer, l.segment, l.seller, bool_or(NOT l.cancelled) OVER (PARTITION BY l.bk)
    FROM _sm_lines l ORDER BY l.bk, l.cancelled, l.created_day, l.rid;
  ANALYZE _sm_lines; ANALYZE _sm_money;

  -- ── commercial (creation day) ──
  WITH cur AS (SELECT * FROM _sm_lines WHERE created_day BETWEEN d0 AND d1)
  SELECT jsonb_build_object(
    'commercial_sales', coalesce((SELECT sum(sell * rate_c) FROM cur WHERE NOT cancelled), 0),
    'supplier_confirmed_sales', coalesce((SELECT sum(sell * rate_c) FROM cur WHERE NOT cancelled AND stage IN ('confirmed', 'checked_in')), 0),
    'sales_pending_supplier', coalesce((SELECT sum(sell * rate_c) FROM cur WHERE NOT cancelled AND coalesce(stage, '') NOT IN ('confirmed', 'checked_in')), 0),
    'bookings_count', (SELECT count(*) FROM _sm_bk WHERE live AND first_day BETWEEN d0 AND d1),
    'services_count', (SELECT count(DISTINCT rid) FROM cur WHERE NOT cancelled),
    'sales_cancelled', coalesce((SELECT sum(cs.sell * strat_private.fx_on(cs.currency, x.created_day))
                                   FROM (SELECT DISTINCT rid, created_day FROM cur WHERE cancelled) x
                                   JOIN public.cancellation_settlements cs ON cs.reservation_id = x.rid), 0),
    'cancelled_services', (SELECT count(DISTINCT rid) FROM cur WHERE cancelled
                             AND rid NOT IN (SELECT rid FROM cur WHERE NOT cancelled)),
    'cancelled_without_value', (SELECT count(DISTINCT x.rid) FROM cur x WHERE x.cancelled
                                  AND x.rid NOT IN (SELECT rid FROM cur WHERE NOT cancelled)
                                  AND NOT EXISTS (SELECT 1 FROM public.cancellation_settlements cs WHERE cs.reservation_id = x.rid)),
    'new_customers', (SELECT count(*) FROM (SELECT customer, min(created_day) AS f FROM _sm_lines WHERE NOT cancelled GROUP BY customer) z
                       WHERE z.f BETWEEN d0 AND d1),
    'unconverted', coalesce((SELECT jsonb_agg(jsonb_build_object('currency', currency, 'amount', a))
                               FROM (SELECT currency, sum(sell) a FROM cur WHERE NOT cancelled AND rate_c IS NULL GROUP BY 1) u), '[]'::jsonb)
  ) INTO out;

  -- completion of the bookings created in the period (KPI-09 … KPI-11)
  UPDATE _sm_bk b SET ops_done = c.ops_done, fin_settled = c.fin_settled, reasons = c.open_reasons
    FROM (SELECT x.bk, y.* FROM _sm_bk x CROSS JOIN LATERAL strat_private.booking_completion(x.bk) y
           WHERE x.live AND x.first_day BETWEEN d0 AND d1) c
   WHERE b.bk = c.bk;
  out := out || jsonb_build_object('completion', (
    SELECT jsonb_build_object('bookings', count(*),
             'ops_done', count(*) FILTER (WHERE ops_done),
             'fin_settled', CASE WHEN _fin THEN count(*) FILTER (WHERE fin_settled) END,
             'completed', CASE WHEN _fin THEN count(*) FILTER (WHERE ops_done AND fin_settled) END,
             'open_reasons', CASE WHEN _fin THEN (SELECT coalesce(jsonb_object_agg(r, n), '{}'::jsonb)
                                                   FROM (SELECT unnest(reasons) r, count(*) n FROM _sm_bk
                                                          WHERE live AND first_day BETWEEN d0 AND d1 GROUP BY 1) z) END)
      FROM _sm_bk WHERE live AND first_day BETWEEN d0 AND d1));

  -- requested prices still waiting (K3): counts only, General Manager page
  out := out || jsonb_build_object('requested_pending', jsonb_build_object(
    'held_sells', (SELECT count(*) FROM public.price_held_sells h JOIN public.reservations r ON r.id = h.reservation_id
                    JOIN public.parties c ON c.id = r.customer_party_id WHERE h.status = 'held' AND NOT c.is_demo),
    'price_approvals', (SELECT count(*) FROM public.price_approvals a JOIN public.reservations r ON r.id = a.reservation_id
                         JOIN public.parties c ON c.id = r.customer_party_id
                        WHERE a.status = 'pending' AND coalesce(a.kind, '') <> 'amend' AND NOT c.is_demo),
    'amend_approvals', (SELECT count(*) FROM public.price_approvals a JOIN public.reservations r ON r.id = a.reservation_id
                         JOIN public.parties c ON c.id = r.customer_party_id
                        WHERE a.status = 'pending' AND a.kind = 'amend' AND NOT c.is_demo)));

  -- ── profit (service start day) ──
  IF _profit THEN
    WITH rec AS (SELECT * FROM _sm_lines WHERE NOT cancelled AND sdate BETWEEN d0 AND asof),
         exp AS (SELECT * FROM _sm_lines WHERE NOT cancelled AND sdate > asof AND sdate <= d1),
         adds AS (SELECT a.side, a.amount * strat_private.fx_on(a.currency, a.entry_date) AS egp, a.currency, a.amount
                    FROM public.party_adjustments a JOIN public.parties p ON p.id = a.party_id
                   WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT p.is_demo
                     AND a.entry_date BETWEEN d0 AND asof)
    SELECT jsonb_build_object(
      'profit_booking', coalesce((SELECT sum((sell - cost) * rate_s) FROM rec WHERE cost IS NOT NULL), 0),
      'additions_net', coalesce((SELECT sum(CASE WHEN side = 'customer' THEN egp ELSE -egp END) FROM adds), 0),
      'profit_expected', coalesce((SELECT sum((sell - cost) * rate_s) FROM exp WHERE cost IS NOT NULL), 0),
      'cost_coverage', (SELECT CASE WHEN sum(sell * rate_s) > 0
                                    THEN round(100 * sum(sell * rate_s) FILTER (WHERE cost IS NOT NULL) / sum(sell * rate_s), 1) END
                          FROM (SELECT * FROM rec UNION ALL SELECT * FROM exp) z),
      'missing_cost_lines', (SELECT count(*) FROM (SELECT * FROM rec UNION ALL SELECT * FROM exp) z WHERE cost IS NULL AND sell <> 0),
      'cancel_net_impact', coalesce((SELECT sum((coalesce(cs.proposed_customer_fee, 0) - coalesce(cs.proposed_supplier_fee, 0))
                                               * strat_private.fx_on(cs.currency, (cs.decided_at AT TIME ZONE 'Africa/Cairo')::date))
                                       FROM public.cancellation_settlements cs
                                       JOIN public.reservations r ON r.id = cs.reservation_id
                                       JOIN public.parties c ON c.id = r.customer_party_id
                                      WHERE cs.status = 'done' AND NOT c.is_demo
                                        AND (cs.decided_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN d0 AND asof), 0),
      'cancel_pending', (SELECT count(*) FROM public.cancellation_settlements cs JOIN public.reservations r ON r.id = cs.reservation_id
                          JOIN public.parties c ON c.id = r.customer_party_id WHERE cs.status = 'pending' AND NOT c.is_demo),
      'unconverted', coalesce((SELECT jsonb_agg(jsonb_build_object('currency', currency, 'amount', a))
                                 FROM (SELECT currency, sum(sell) a FROM (SELECT * FROM rec UNION ALL SELECT * FROM exp) z
                                        WHERE rate_s IS NULL GROUP BY 1) u), '[]'::jsonb)
    ) INTO sec;
    sec := sec || jsonb_build_object('profit_realized', (sec->>'profit_booking')::numeric + (sec->>'additions_net')::numeric);
    out := out || jsonb_build_object('profit', sec);
  END IF;

  -- ── financial ──
  IF _fin THEN
    -- recognized revenue, collections, collection rate of the period's bookings
    SELECT jsonb_build_object(
      'revenue_recognized', coalesce((SELECT sum(sell * rate_s) FROM _sm_lines WHERE NOT cancelled AND sdate BETWEEN d0 AND asof), 0),
      'collections_confirmed', coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM _sm_money
                                          WHERE state = 'confirmed' AND day BETWEEN d0 AND asof), 0),
      'pending_transfer', coalesce((SELECT sum(amount * strat_private.fx_on(currency, asof)) FROM _sm_money WHERE state = 'pending_transfer'), 0),
      'pending_cashbox', coalesce((SELECT sum(amount * strat_private.fx_on(currency, asof)) FROM _sm_money WHERE state = 'pending_cashbox'), 0),
      'collection_rate', (
        SELECT jsonb_build_object('collected', n, 'owed_to_us', dd,
                                  'rate', CASE WHEN dd > 0 THEN round(100 * n / dd, 1) END)
          FROM (SELECT coalesce((SELECT sum(m.amount * strat_private.fx_on(m.currency, m.day)) FROM _sm_money m
                                  JOIN _sm_bk b ON b.bk = m.bk
                                 WHERE b.live AND b.first_day BETWEEN d0 AND d1 AND m.state = 'confirmed' AND m.day <= asof), 0) AS n,
                       coalesce((SELECT sum((fin_private.cust_due(z.rid, z.currency)
                                             - coalesce((SELECT sum(al.amount) FROM public.fin_allocations al
                                                          JOIN public.fin_documents d ON d.id = al.document_id
                                                         WHERE al.reservation_id = z.rid AND al.currency::text = z.currency
                                                           AND al.status = 'active' AND al.side = 'direct' AND d.status = 'posted'), 0)
                                             - strat_private.planned_at_supplier(z.rid, z.currency)) * strat_private.fx_on(z.currency, z.created_day))
                                  FROM (SELECT DISTINCT l.rid, l.currency, l.created_day FROM _sm_lines l JOIN _sm_bk b ON b.bk = l.bk
                                         WHERE b.live AND b.first_day BETWEEN d0 AND d1
                                           AND coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved') z), 0) AS dd) q)
    ) INTO sec;
    out := out || jsonb_build_object('finance', sec);

    -- customer receivables now (KPI-14) and the whole account (K1)
    -- a cancelled service whose fee is not approved yet is not owed (T4): left out, its fee listed apart
    WITH fx AS (SELECT DISTINCT rid, bk, currency, coalesce(ops_private.cancel_state(rid), 'approved') AS cst FROM _sm_lines),
    per AS (
      SELECT l.bk, l.currency,
             sum(fin_private.cust_due(l.rid, l.currency)) AS due,
             sum(strat_private.confirmed_paid(l.rid, l.currency)) AS paid,
             sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS planned
        FROM fx l WHERE l.cst = 'approved' GROUP BY 1, 2),
    acct AS (
      SELECT p.id, z.cur,
             coalesce((SELECT sum(a.amount) FROM public.party_adjustments a WHERE a.party_id = p.id AND a.side = 'customer'
                        AND a.currency = z.cur AND a.cancelled_at IS NULL AND a.kind = 'opening'), 0) AS o,
             coalesce((SELECT sum(a.amount) FROM public.party_adjustments a WHERE a.party_id = p.id AND a.side = 'customer'
                        AND a.currency = z.cur AND a.cancelled_at IS NULL AND a.kind = 'addition'), 0) AS a,
             fin_private.adj_open(p.id, 'customer', z.cur) AS n,
             fin_private.adj_covered(p.id, 'customer', z.cur) AS c,
             greatest(fin_private.confirmed_credit(p.id, z.cur), 0) AS f
        FROM public.parties p
        CROSS JOIN LATERAL (SELECT a.currency AS cur FROM public.party_adjustments a WHERE a.party_id = p.id AND a.side = 'customer'
                            UNION SELECT d.currency::text FROM public.fin_documents d WHERE d.party_id = p.id AND d.kind = 'receipt') z
       WHERE p.is_customer AND NOT p.is_demo)
    SELECT jsonb_build_object(
      'as_of', (now() AT TIME ZONE 'Africa/Cairo')::date,
      'booking_level', coalesce((SELECT sum(greatest(due - paid - planned, 0) * strat_private.fx_on(currency, asof)) FROM per), 0),
      'paid_at_supplier_planned', coalesce((SELECT sum(planned * strat_private.fx_on(currency, asof)) FROM per), 0),
      'fees_not_approved', coalesce((SELECT sum(fin_private.cust_due(rid, currency) * strat_private.fx_on(currency, asof))
                                       FROM fx WHERE cst <> 'approved'), 0),
      'openings_open', coalesce((SELECT sum(least(o, n) * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'additions_open', coalesce((SELECT sum((n - least(o, n)) * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'openings', coalesce((SELECT sum(o * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'additions', coalesce((SELECT sum(a * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'covered', coalesce((SELECT sum(c * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'adjustments_open', coalesce((SELECT sum(n * strat_private.fx_on(cur, asof)) FROM acct), 0),
      'free_credit', coalesce((SELECT sum(f * strat_private.fx_on(cur, asof)) FROM acct), 0)
    ) INTO sec;
    sec := sec || jsonb_build_object(
      'whole_account', (sec->>'booking_level')::numeric + (sec->>'adjustments_open')::numeric - (sec->>'free_credit')::numeric);
    sec := sec || jsonb_build_object('difference', (sec->>'whole_account')::numeric - (sec->>'booking_level')::numeric);
    out := out || jsonb_build_object('receivables', sec);

    -- confirmed liquidity (KPI-23): the three balances never shown as one
    out := out || jsonb_build_object('cash', (
      SELECT jsonb_build_object(
        'accounting', coalesce(sum(x.book * strat_private.fx_on(x.cur, asof)), 0),
        'operational', coalesce(sum(x.op * strat_private.fx_on(x.cur, asof)), 0),
        'pending_cashbox', coalesce(sum(x.pend_box * strat_private.fx_on(x.cur, asof)), 0),
        'confirmed', coalesce(sum((x.op - x.pend_box) * strat_private.fx_on(x.cur, asof)), 0),
        'accounts', coalesce(jsonb_agg(jsonb_build_object('id', x.id, 'name', x.name, 'kind', x.kind, 'currency', x.cur,
                                        'confirmed', x.op - x.pend_box, 'pending_cashbox', x.pend_box,
                                        'pending_transfer', x.book - x.op) ORDER BY x.kind, x.name), '[]'::jsonb))
        FROM (SELECT a.id, a.name, a.kind, a.currency::text AS cur,
                     fin_private.account_balance_all(a.id) AS book, fin_private.account_balance(a.id) AS op,
                     coalesce((SELECT sum(m.direction * m.amount) FROM public.fin_cash_movements m
                                JOIN public.fin_transfer_checks k ON k.document_id = m.document_id
                               WHERE m.cash_account_id = a.id AND k.kind = 'cashbox' AND k.status = 'pending'), 0) AS pend_box
                FROM public.cash_accounts a
               WHERE a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%') x));
  END IF;

  -- supplier payables (KPI-15): cost data → profit class
  IF _profit THEN
    WITH k AS (SELECT DISTINCT l.bk, l.supplier, l.currency FROM _sm_lines l
                JOIN public.parties sp ON sp.id = l.supplier WHERE NOT sp.is_demo),
         s AS (SELECT k.currency, ops_private.group_settle_core(k.bk, k.supplier, k.currency) AS j FROM k),
         pool AS (SELECT p.id, z.cur, pl.balance, pl.insurance,
                         fin_private.adj_covered(p.id, 'supplier', z.cur) AS c, fin_private.adj_open(p.id, 'supplier', z.cur) AS n
                    FROM public.parties p
                    CROSS JOIN LATERAL (SELECT d.currency::text AS cur FROM public.fin_documents d
                                         WHERE d.party_id = p.id AND d.kind = 'supplier_payment' AND d.status = 'posted'
                                        UNION SELECT a.currency FROM public.party_adjustments a WHERE a.party_id = p.id AND a.side = 'supplier') z
                    CROSS JOIN LATERAL ops_private.sup_pools(p.id, z.cur) pl
                   WHERE p.is_supplier AND NOT p.is_demo)
    SELECT jsonb_build_object(
      'as_of', (now() AT TIME ZONE 'Africa/Cairo')::date,
      'booking_level', coalesce((SELECT sum((j->>'supplier_payable')::numeric * strat_private.fx_on(currency, asof)) FROM s WHERE j->>'status' = 'ok'), 0),
      'our_credit_on_bookings', coalesce((SELECT sum((j->>'our_credit')::numeric * strat_private.fx_on(currency, asof)) FROM s WHERE j->>'status' = 'ok'), 0),
      'customer_pays_supplier_planned', coalesce((SELECT sum((j->>'direct_collection_planned')::numeric * strat_private.fx_on(currency, asof)) FROM s WHERE j->>'status' = 'ok'), 0),
      'requests_open', coalesce((SELECT sum((j->>'requests_open')::numeric * strat_private.fx_on(currency, asof)) FROM s WHERE j->>'status' = 'ok'), 0),
      'incomplete_cost', (SELECT count(*) FROM s WHERE j->>'status' = 'incomplete_cost'),
      'mixed_customers', (SELECT count(*) FROM s WHERE j->>'status' = 'mixed_customers'),
      'free_balance', coalesce((SELECT sum((balance - c) * strat_private.fx_on(cur, asof)) FROM pool), 0),
      'insurance', coalesce((SELECT sum(insurance * strat_private.fx_on(cur, asof)) FROM pool), 0),
      'refunds_due', coalesce((SELECT sum(ops_private.tr_refund_amount(q) * strat_private.fx_on(q.currency::text, asof))
                                 FROM public.transfer_requests q JOIN public.parties p ON p.id = q.party_id
                                WHERE ops_private.tr_refund_due(q) AND NOT p.is_demo), 0),
      'adjustments_open', coalesce((SELECT sum(n * strat_private.fx_on(cur, asof)) FROM pool), 0),
      'payments_pending', coalesce((SELECT sum(d.amount * strat_private.fx_on(d.currency::text, asof)) FROM public.fin_documents d
                                      JOIN public.fin_transfer_checks t ON t.document_id = d.id
                                      JOIN public.parties p ON p.id = d.party_id
                                     WHERE d.kind = 'supplier_payment' AND d.status = 'posted' AND t.status = 'pending' AND NOT p.is_demo), 0)
    ) INTO sec;
    sec := sec || jsonb_build_object(
      'whole_account', (sec->>'booking_level')::numeric + (sec->>'adjustments_open')::numeric - (sec->>'free_balance')::numeric);
    sec := sec || jsonb_build_object('difference', (sec->>'whole_account')::numeric - (sec->>'booking_level')::numeric);
    out := out || jsonb_build_object('payables', sec);
  END IF;

  -- ── dimensions: business segment, seller, service type, top customers ──
  out := out || jsonb_build_object(
    'by_segment', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'segment', s.segment,
        'sales', coalesce((SELECT sum(sell * rate_c) FROM _sm_lines WHERE segment = s.segment AND NOT cancelled AND created_day BETWEEN d0 AND d1), 0),
        'bookings', (SELECT count(*) FROM _sm_bk WHERE segment = s.segment AND live AND first_day BETWEEN d0 AND d1),
        'customers', (SELECT count(DISTINCT customer) FROM _sm_lines WHERE segment = s.segment AND NOT cancelled AND created_day BETWEEN d0 AND d1),
        'profit_booking', CASE WHEN _profit THEN coalesce((SELECT sum((sell - cost) * rate_s) FROM _sm_lines WHERE segment = s.segment
                                 AND NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) END,
        'collections', CASE WHEN _fin THEN coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM _sm_money
                                 WHERE segment = s.segment AND state = 'confirmed' AND day BETWEEN d0 AND asof), 0) END)
        ORDER BY s.segment), '[]'::jsonb)
      FROM (SELECT unnest(ARRAY['travel_agency', 'staff_travel', 'authority', 'individual', 'unclassified']) AS segment) s),
    'by_seller', (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'sales')::numeric DESC), '[]'::jsonb) FROM (
      SELECT jsonb_build_object('user_id', u.seller, 'name', pr.full_name,
        'sales', coalesce((SELECT sum(sell * rate_c) FROM _sm_lines WHERE seller = u.seller AND NOT cancelled AND created_day BETWEEN d0 AND d1), 0),
        'bookings', (SELECT count(*) FROM _sm_bk WHERE seller = u.seller AND live AND first_day BETWEEN d0 AND d1),
        'new_customers', (SELECT count(*) FROM (SELECT DISTINCT ON (customer) customer, seller, created_day FROM _sm_lines
                                                  WHERE NOT cancelled ORDER BY customer, created_day, rid) f
                           WHERE f.seller = u.seller AND f.created_day BETWEEN d0 AND d1),
        'profit_booking', CASE WHEN _profit THEN coalesce((SELECT sum((sell - cost) * rate_s) FROM _sm_lines WHERE seller = u.seller
                                 AND NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) END,
        'collections', CASE WHEN _fin THEN coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM _sm_money
                                 WHERE seller = u.seller AND state = 'confirmed' AND day BETWEEN d0 AND asof), 0) END) AS x
        FROM (SELECT DISTINCT seller FROM _sm_lines WHERE created_day BETWEEN d0 AND d1
              UNION SELECT DISTINCT seller FROM _sm_money WHERE state = 'confirmed' AND day BETWEEN d0 AND asof) u
        LEFT JOIN public.profiles pr ON pr.id = u.seller) z),
    'by_service', (SELECT coalesce(jsonb_agg(jsonb_build_object('service', service, 'sales', s,
                     'profit_booking', CASE WHEN _profit THEN p END) ORDER BY s DESC), '[]'::jsonb)
                     FROM (SELECT service,
                                  coalesce(sum(sell * rate_c) FILTER (WHERE created_day BETWEEN d0 AND d1), 0) AS s,
                                  coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) AS p
                             FROM _sm_lines WHERE NOT cancelled GROUP BY service) v
                    WHERE s <> 0 OR p <> 0),
    'top_customers', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', t.customer, 'name', pa.name, 'segment', t.segment,
                         'sales', t.s, 'bookings', t.n) ORDER BY t.s DESC), '[]'::jsonb)
                        FROM (SELECT customer, segment, sum(sell * rate_c) AS s, count(DISTINCT bk) AS n FROM _sm_lines
                               WHERE NOT cancelled AND created_day BETWEEN d0 AND d1 GROUP BY 1, 2 ORDER BY 3 DESC NULLS LAST LIMIT 10) t
                        JOIN public.parties pa ON pa.id = t.customer));

  -- every currency met with no rate of its day (collections by their day, balances by the reporting day)
  out := out || jsonb_build_object('fx_missing', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('currency', c, 'day', d)) FROM (
      SELECT currency c, day d FROM _sm_money WHERE state = 'confirmed' AND day BETWEEN d0 AND asof
      UNION SELECT currency, asof FROM _sm_lines
      UNION SELECT currency::text, asof FROM public.cash_accounts WHERE is_active AND NOT is_demo AND code NOT LIKE 'NET-%'
      UNION SELECT currency, entry_date FROM public.party_adjustments WHERE kind = 'addition' AND cancelled_at IS NULL AND entry_date BETWEEN d0 AND asof
    ) m WHERE strat_private.fx_on(c, d) IS NULL), '[]'::jsonb));
  RETURN jsonb_build_object('from', d0, 'to', d1, 'as_of', asof,
                            'data_since', (SELECT min(created_day) FROM _sm_lines),
                            'quality', CASE WHEN jsonb_array_length(out->'unconverted') > 0
                                              OR jsonb_array_length(out->'fx_missing') > 0
                                              OR jsonb_array_length(coalesce(out->'profit'->'unconverted', '[]')) > 0
                                              OR coalesce((out->'profit'->>'missing_cost_lines')::int, 0) > 0
                                            THEN 'partial' ELSE 'complete' END) || out;
END $$;

-- ── closed months, frozen (S6 «Refresh») ──────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.strat_snapshots (
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  version int NOT NULL CHECK (version > 0),
  data jsonb NOT NULL,
  frozen_at timestamptz NOT NULL DEFAULT now(),
  frozen_by uuid REFERENCES public.profiles(id),
  reason text,
  PRIMARY KEY (month, version)
);
COMMENT ON TABLE public.strat_snapshots IS 'أرقام الشهور المقفولة (طبقة القياس): نسخة 1 تلقائية بعد نهاية الشهر، وأي إعادة حساب نسخة جديدة بسبب — القديم يفضل موجود';
ALTER TABLE public.strat_snapshots ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_snapshots FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION strat_private.month_figures(_month date) RETURNS jsonb
LANGUAGE sql VOLATILE SET search_path TO 'public' AS $$
  SELECT strat_private.measure(date_trunc('month', _month)::date,
                               (date_trunc('month', _month) + interval '1 month - 1 day')::date,
                               (date_trunc('month', _month) + interval '1 month - 1 day')::date, true, true)
$$;

-- every closed month (Cairo) since the first real booking gets version 1 once; safe to run any time.
-- Balances in a snapshot (receivables, payables, cash, completion, pending counts) are as of the moment it was
-- taken (`receivables.as_of`, `frozen_at`), not as of the month end — the flows (sales, revenue, profit,
-- collections) are the month's own. A restatement months later therefore carries that day's balances.
CREATE OR REPLACE FUNCTION strat_private.freeze_due() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date; first_m date; this_m date := date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date; n int := 0;
BEGIN
  SELECT date_trunc('month', min(created_day))::date INTO first_m FROM strat_private.line_facts();
  IF first_m IS NULL THEN RETURN 0; END IF;
  FOR m IN SELECT g::date FROM generate_series(first_m, this_m - interval '1 month', interval '1 month') g LOOP
    IF NOT EXISTS (SELECT 1 FROM public.strat_snapshots WHERE month = m) THEN
      INSERT INTO public.strat_snapshots (month, version, data, reason)
      VALUES (m, 1, strat_private.month_figures(m), 'إقفال الشهر');
      n := n + 1;
    END IF;
  END LOOP;
  RETURN n;
END $$;

-- ── what the screens call ─────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.overview(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  gm boolean := EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager');
  see_profit boolean := public.access_can('supplier_costs.view');
  see_fin boolean := public.access_can('finance.view') OR gm;
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date); d1 date := coalesce(_to, today);
  snap public.strat_snapshots; out jsonb; trend jsonb; m date;
BEGIN
  IF NOT public.access_can('strategy.view') THEN
    RAISE EXCEPTION 'مركز القيادة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;

  -- one closed month → its frozen figures (latest version)
  IF d0 = date_trunc('month', d0)::date AND d1 = (d0 + interval '1 month - 1 day')::date AND d0 < date_trunc('month', today)::date THEN
    SELECT * INTO snap FROM public.strat_snapshots WHERE month = d0 ORDER BY version DESC LIMIT 1;
  END IF;
  IF snap.month IS NOT NULL THEN
    out := snap.data || jsonb_build_object('source', 'snapshot', 'version', snap.version, 'frozen_at', snap.frozen_at,
             'versions', (SELECT jsonb_agg(jsonb_build_object('version', version, 'frozen_at', frozen_at, 'reason', reason,
                                    'by', (SELECT full_name FROM public.profiles WHERE id = frozen_by)) ORDER BY version)
                            FROM public.strat_snapshots WHERE month = d0));
  ELSE
    out := strat_private.measure(d0, d1, least(d1, today), see_profit, see_fin) || jsonb_build_object('source', 'live');
  END IF;

  -- what this viewer may not see is removed, not just hidden (T5)
  IF NOT see_profit THEN
    out := out - 'profit' - 'payables';
    out := jsonb_set(out, '{by_segment}', coalesce((SELECT jsonb_agg(e - 'profit_booking') FROM jsonb_array_elements(out->'by_segment') e), '[]'));
    out := jsonb_set(out, '{by_seller}', coalesce((SELECT jsonb_agg(e - 'profit_booking') FROM jsonb_array_elements(out->'by_seller') e), '[]'));
    out := jsonb_set(out, '{by_service}', coalesce((SELECT jsonb_agg(e - 'profit_booking') FROM jsonb_array_elements(out->'by_service') e), '[]'));
  END IF;
  IF NOT see_fin THEN
    out := out - 'finance' - 'receivables' - 'cash';
    out := jsonb_set(out, '{completion}', (out->'completion') - 'fin_settled' - 'completed' - 'open_reasons');
    out := jsonb_set(out, '{by_segment}', coalesce((SELECT jsonb_agg(e - 'collections') FROM jsonb_array_elements(out->'by_segment') e), '[]'));
    out := jsonb_set(out, '{by_seller}', coalesce((SELECT jsonb_agg(e - 'collections') FROM jsonb_array_elements(out->'by_seller') e), '[]'));
  END IF;
  IF NOT gm THEN out := out - 'requested_pending'; END IF;

  -- the last 12 months: closed months from their snapshot, the others live
  -- the last 12 months, five numbers each: closed months from their snapshot, the others from the facts once
  WITH lf AS (SELECT * FROM strat_private.line_facts()),
       mf AS (SELECT * FROM strat_private.collection_facts() WHERE state = 'confirmed'),
       bk AS (SELECT bk, min(created_day) FILTER (WHERE NOT cancelled) AS f FROM lf GROUP BY bk),
       ad AS (SELECT a.entry_date, CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date) AS egp
                FROM public.party_adjustments a JOIN public.parties p ON p.id = a.party_id
               WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT p.is_demo),
       ms AS (SELECT g::date AS mo, (g + interval '1 month - 1 day')::date AS me
                FROM generate_series(date_trunc('month', d1) - interval '11 months', date_trunc('month', d1), interval '1 month') g)
  SELECT jsonb_agg(x ORDER BY x->>'month') INTO trend FROM (
    SELECT CASE WHEN s.data IS NOT NULL THEN jsonb_build_object('month', ms.mo, 'source', 'snapshot',
                  'sales', (s.data->>'commercial_sales')::numeric, 'bookings', (s.data->>'bookings_count')::int,
                  'profit_realized', CASE WHEN see_profit THEN (s.data->'profit'->>'profit_realized')::numeric END,
                  'revenue', CASE WHEN see_fin THEN (s.data->'finance'->>'revenue_recognized')::numeric END,
                  'collections', CASE WHEN see_fin THEN (s.data->'finance'->>'collections_confirmed')::numeric END)
           ELSE jsonb_build_object('month', ms.mo, 'source', 'live',
                  'sales', coalesce((SELECT sum(sell * rate_c) FROM lf WHERE NOT cancelled AND created_day BETWEEN ms.mo AND ms.me), 0),
                  'bookings', (SELECT count(*) FROM bk WHERE f BETWEEN ms.mo AND ms.me),
                  'profit_realized', CASE WHEN see_profit THEN
                      coalesce((SELECT sum((sell - cost) * rate_s) FROM lf WHERE NOT cancelled AND cost IS NOT NULL
                                 AND sdate BETWEEN ms.mo AND least(ms.me, today)), 0)
                    + coalesce((SELECT sum(egp) FROM ad WHERE entry_date BETWEEN ms.mo AND least(ms.me, today)), 0) END,
                  'revenue', CASE WHEN see_fin THEN coalesce((SELECT sum(sell * rate_s) FROM lf WHERE NOT cancelled
                                 AND sdate BETWEEN ms.mo AND least(ms.me, today)), 0) END,
                  'collections', CASE WHEN see_fin THEN coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM mf
                                 WHERE day BETWEEN ms.mo AND least(ms.me, today)), 0) END) END AS x
      FROM ms
      LEFT JOIN LATERAL (SELECT data FROM public.strat_snapshots WHERE month = ms.mo ORDER BY version DESC LIMIT 1) s ON true
     WHERE ms.mo <= today AND (s.data IS NOT NULL OR ms.me >= (SELECT min(created_day) FROM lf))) t;
  RETURN out || jsonb_build_object('trend', coalesce(trend, '[]'::jsonb),
                                   'viewer', jsonb_build_object('profit', see_profit, 'finance', see_fin, 'general_manager', gm));
END $$;

-- a closed month recalculated on purpose: new version with a reason, the old one stays (S6, P7 spirit)
CREATE OR REPLACE FUNCTION strat_private.restate_month(_month date, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', _month)::date; v int;
BEGIN
  IF NOT public.access_can('strategy.restate') THEN
    RAISE EXCEPTION 'إعادة حساب شهر مقفول للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF m >= date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date THEN
    RAISE EXCEPTION 'الشهر لسه مفتوح — أرقامه بتتحسب مباشرة' USING ERRCODE = '22023';
  END IF;
  IF length(trim(coalesce(_reason, ''))) < 5 THEN RAISE EXCEPTION 'اكتب سبب إعادة الحساب' USING ERRCODE = '22023'; END IF;
  SELECT coalesce(max(version), 0) + 1 INTO v FROM public.strat_snapshots WHERE month = m;
  INSERT INTO public.strat_snapshots (month, version, data, frozen_by, reason)
  VALUES (m, v, strat_private.month_figures(m), auth.uid(), trim(_reason));
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_restate', 'strat_snapshots', NULL, jsonb_build_object('month', m, 'version', v, 'reason', trim(_reason)));
  RETURN jsonb_build_object('month', m, 'version', v);
END $$;

CREATE OR REPLACE FUNCTION public.strategy_overview(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.overview(_from, _to) $$;
CREATE OR REPLACE FUNCTION public.strategy_restate_month(_month date, _reason text) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.restate_month(_month, _reason) $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA strat_private FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA strat_private TO authenticated;
GRANT EXECUTE ON FUNCTION strat_private.overview(date, date), strat_private.restate_month(date, text) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_overview(date, date), public.strategy_restate_month(date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_overview(date, date), public.strategy_restate_month(date, text) TO authenticated;

-- daily, idempotent: a missed night catches up the next one
DO $cron$ BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'vx-strategy-freeze';
  PERFORM cron.schedule('vx-strategy-freeze', '20 0 * * *', 'SELECT strat_private.freeze_due()');
END $cron$;

-- ── staff report: «مكتمل» from the new completion (owner 2026-11-28 «صلحها دلوقتي») ─────────────────────
-- Same keys; «مكتمل» = مكتمل ومسوّى (H1: executed AND settled). Added: bookings.ops_done / bookings.fin_settled.
-- `reservations.status` is no longer read for it and is never written.
DO $do$
DECLARE s text; n text; f text := 'ops_private.staff_overview(uuid,date,date,boolean)';
BEGIN
  s := pg_get_functiondef(f::regprocedure);
  n := replace(s, $a$  done AS (SELECT * FROM live WHERE rstatus = 'completed'),$a$,
    $a$  comp AS (SELECT b.bk, c.ops_done, c.fin_settled
                 FROM (SELECT DISTINCT bk FROM res_all) b CROSS JOIN LATERAL strat_private.booking_completion(b.bk) c),
  done AS (SELECT * FROM live WHERE bk IN (SELECT bk FROM comp WHERE ops_done AND fin_settled)),$a$);
  n := replace(n, $a$      'done', (SELECT count(DISTINCT bk) FROM res WHERE status = 'completed'),$a$,
    $a$      'done', (SELECT count(DISTINCT bk) FROM res WHERE bk IN (SELECT bk FROM comp WHERE ops_done AND fin_settled)),
      'ops_done', (SELECT count(DISTINCT bk) FROM res WHERE bk IN (SELECT bk FROM comp WHERE ops_done)),
      'fin_settled', (SELECT count(DISTINCT bk) FROM res WHERE bk IN (SELECT bk FROM comp WHERE fin_settled)),$a$);
  n := replace(n, $a$      'open', (SELECT count(DISTINCT bk) FROM res WHERE status NOT IN ('cancelled', 'completed')),$a$,
    $a$      'open', (SELECT count(DISTINCT bk) FROM res WHERE status <> 'cancelled'
                 AND bk NOT IN (SELECT bk FROM comp WHERE ops_done AND fin_settled)),$a$);
  n := replace(n, $a$FROM res_all WHERE status = 'completed' AND date_trunc$a$,
                  $a$FROM res_all WHERE bk IN (SELECT bk FROM comp WHERE ops_done AND fin_settled) AND date_trunc$a$);
  n := replace(n, $a$WHERE rstatus = 'completed' AND currency = 'EGP'$a$,
                  $a$WHERE bk IN (SELECT bk FROM comp WHERE ops_done AND fin_settled) AND currency = 'EGP'$a$);
  IF position('comp AS (' in n) = 0 OR position($a$'ops_done', (SELECT$a$ in n) = 0
     OR position('rstatus = ''completed''' in n) > 0 OR position('status = ''completed''),' in n) > 0
     OR position('FROM res_all WHERE status = ''completed''' in n) > 0
     OR position($a$FROM res WHERE status NOT IN ('cancelled', 'completed')$a$ in n) > 0 THEN
    RAISE EXCEPTION 'staff_overview not patched';
  END IF;
  EXECUTE n;
END $do$;
