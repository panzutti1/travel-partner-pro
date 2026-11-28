-- Owner 2026-11-29 on the plan / alerts follow-ups:
--  «اعمله زي صفحة القيادة التنفيذية بالظبط»: the plan's realized profit and margin are now the executive page's figures —
--   booking profit + net manual additions (K6), margin over recognized revenue (strat_private.plan_actual).
--  «صلّح ده»: the debt alert counts what a credit customer still owes of his opening balance / additions
--   (ops_private.customer_adj_owed, the same rule as ops_private.credit_used) against his credit limit; `opening_owed`
--   shows that part. Only these two parts change; everything else is the function as it was.
CREATE OR REPLACE FUNCTION strat_private.plan_actual(_metric text, _dim text, _ref text, _from date, _to date, _asof date)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE t date := least(_to, _asof); r numeric; p numeric;
BEGIN
  IF t < _from THEN RETURN 0; END IF;
  IF _metric = 'sales' THEN
    SELECT coalesce(sum(sell * rate_c), 0) INTO r FROM _pl_lines
     WHERE NOT cancelled AND created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
  ELSIF _metric = 'bookings' THEN
    SELECT count(*) INTO r FROM (
      SELECT bk FROM _pl_lines
       WHERE NOT cancelled
         AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
              OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref))
       GROUP BY bk HAVING min(created_day) BETWEEN _from AND t) z;
  ELSIF _metric IN ('profit', 'margin') THEN
    -- exactly like «القيادة التنفيذية» (owner 2026-11-29): realized profit = booking profit (lines with a cost) + net
    -- manual additions on the accounts (K6, by entry day; customer side +, supplier side −); margin = that ÷ recognized
    -- revenue (every live line started in the window). Additions belong to a party, so they count for the company,
    -- a customer and a customer type — not for an employee or a service.
    SELECT coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL), 0), coalesce(sum(sell * rate_s), 0)
      INTO p, r FROM _pl_lines
     WHERE NOT cancelled AND sdate BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
    IF _dim IS NULL OR _dim IN ('customer', 'segment') THEN
      p := p + coalesce((SELECT sum(CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date))
                           FROM public.party_adjustments a JOIN public.parties pp ON pp.id = a.party_id
                          WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT pp.is_demo
                            AND a.entry_date BETWEEN _from AND t
                            AND (_dim IS NULL OR (_dim = 'customer' AND a.party_id::text = _ref)
                                 OR (_dim = 'segment' AND ops_private.customer_segment(pp) = _ref))), 0);
    END IF;
    IF _metric = 'profit' THEN RETURN p; END IF;
    RETURN CASE WHEN r > 0 THEN round(100 * p / r, 2) END;
  ELSIF _metric = 'collections' THEN
    SELECT coalesce(sum(amount * strat_private.fx_on(currency, day)), 0) INTO r FROM _pl_money
     WHERE state = 'confirmed' AND day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref));
  ELSIF _metric = 'receivables' THEN
    -- balance now, booking level like measure() (per booking key and currency, then clamped), J1 / K1
    SELECT coalesce(sum(greatest(z.due - z.paid - z.pl, 0) * strat_private.fx_on(z.currency, _asof)), 0) INTO r
      FROM (SELECT l.bk, l.currency, sum(fin_private.cust_due(l.rid, l.currency)) AS due,
                   sum(strat_private.confirmed_paid(l.rid, l.currency)) AS paid,
                   sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS pl
              FROM (SELECT DISTINCT rid, bk, currency, customer, segment FROM _pl_lines) l
             WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
               AND (_dim IS NULL OR (_dim = 'segment' AND l.segment = _ref) OR (_dim = 'customer' AND l.customer::text = _ref))
             GROUP BY 1, 2) z;
  ELSIF _metric = 'new_customers' THEN
    SELECT count(*) INTO r FROM (
      SELECT DISTINCT ON (customer) customer, seller, segment, created_day FROM _pl_lines
       WHERE NOT cancelled ORDER BY customer, created_day, rid) f
     WHERE f.created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND f.seller::text = _ref) OR (_dim = 'segment' AND f.segment = _ref));
  END IF;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION strat_private.alerts(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  asof date := least(coalesce(_to, today), today);
  d0 date := date_trunc('month', asof)::date;
  -- the period before: the same number of days just before the month (month to date vs the previous month to the same day)
  p1 date := (d0 - interval '1 month')::date;
  p1_end date := least((p1 + (asof - d0))::date, (d0 - 1));
  s1 jsonb; s2 jsonb; s3 jsonb; s4 jsonb; pv uuid; prog jsonb; below numeric;
  inactive int; lookback int; min_b int; grace int; min_amt numeric; drop_pts numeric; min_rev numeric;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'التنبيهات التنفيذية للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  inactive := strat_private.alert_setting('stopped_customer', 'inactive_days', 45);
  lookback := strat_private.alert_setting('stopped_customer', 'lookback_days', 180);
  min_b := strat_private.alert_setting('stopped_customer', 'min_bookings', 2);
  grace := strat_private.alert_setting('debt', 'grace_days', 0);
  min_amt := strat_private.alert_setting('debt', 'min_amount', 1000);
  drop_pts := strat_private.alert_setting('falling_margin', 'drop_points', 5);
  min_rev := strat_private.alert_setting('falling_margin', 'min_revenue', 50000);
  below := strat_private.alert_setting('delayed_target', 'below_pct', 80);

  IF EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('pg_temp._al_lines')
                AND relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'alerts: unexpected scratch table' USING ERRCODE = '42501';
  END IF;
  CREATE TEMP TABLE IF NOT EXISTS _al_lines ON COMMIT DROP AS SELECT * FROM strat_private.line_facts() LIMIT 0;
  TRUNCATE _al_lines; INSERT INTO _al_lines SELECT * FROM strat_private.line_facts();

  -- 1. customer companies that stopped booking: booked at least `min_bookings` times in the `lookback_days`
  --    before their last booking, and nothing for `inactive_days` since
  WITH lc AS (SELECT customer, max(created_day) AS last_day FROM _al_lines
               WHERE NOT cancelled AND segment <> 'individual' AND created_day <= asof GROUP BY customer),
       c AS (SELECT l.customer, min(l.segment) AS segment, lc.last_day,
                    count(DISTINCT l.bk) FILTER (WHERE l.created_day > lc.last_day - lookback) AS n,
                    sum(l.sell * l.rate_c) AS sales
               FROM _al_lines l JOIN lc ON lc.customer = l.customer
              WHERE NOT l.cancelled AND l.created_day <= asof
              GROUP BY l.customer, lc.last_day)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'days')::int DESC), '[]'::jsonb) INTO s1 FROM (
    SELECT jsonb_build_object('customer_id', c.customer, 'customer', p.name, 'segment', c.segment,
             'last_booking', c.last_day, 'days', asof - c.last_day, 'bookings', c.n,
             'sales', round(c.sales, 2)) AS x
      FROM c JOIN public.parties p ON p.id = c.customer AND p.status = 'active'
     WHERE asof - c.last_day >= inactive AND c.n >= min_b) z;

  -- 2. debt: owed now per customer (confirmed paid money only), what is past its due date, and the credit limit
  -- credit customers: what is still owed of the opening balance / additions takes from the limit too (owner 2026-11-29)
  WITH per AS (
    SELECT l.customer, l.bk, l.rid, l.currency,
           fin_private.cust_due(l.rid, l.currency) - strat_private.confirmed_paid(l.rid, l.currency)
             - strat_private.planned_at_supplier(l.rid, l.currency) AS owed
      FROM (SELECT DISTINCT rid, bk, currency, customer FROM _al_lines) l
     WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'),
  bk AS (
    SELECT per.customer,
           sum(greatest(per.owed, 0) * strat_private.fx_on(per.currency, asof)) AS owed,
           sum(greatest(per.owed, 0) * strat_private.fx_on(per.currency, asof))
             FILTER (WHERE r.customer_due_date IS NOT NULL AND r.customer_due_date + grace < asof) AS overdue,
           min(r.customer_due_date) FILTER (WHERE per.owed > 0.005 AND r.customer_due_date + grace < asof) AS oldest_due,
           count(DISTINCT per.bk) FILTER (WHERE per.owed > 0.005 AND r.customer_due_date + grace < asof) AS overdue_bookings
      FROM per JOIN public.reservations r ON r.id = per.rid
     GROUP BY per.customer),
  op AS (
    SELECT z.party_id AS customer,
           sum(ops_private.customer_adj_owed(z.party_id, z.currency) * strat_private.fx_on(z.currency, asof)) AS opening
      FROM (SELECT DISTINCT a.party_id, a.currency::text AS currency FROM public.party_adjustments a
             WHERE a.side = 'customer' AND a.cancelled_at IS NULL) z
      JOIN public.parties pp ON pp.id = z.party_id AND NOT pp.is_demo
     GROUP BY 1),
  cust AS (
    SELECT coalesce(bk.customer, op.customer) AS customer, coalesce(bk.owed, 0) AS booked,
           coalesce(op.opening, 0) AS opening, coalesce(bk.owed, 0) + coalesce(op.opening, 0) AS owed,
           bk.overdue, bk.oldest_due, coalesce(bk.overdue_bookings, 0) AS overdue_bookings
      FROM bk FULL JOIN op ON op.customer = bk.customer)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'owed')::numeric DESC), '[]'::jsonb) INTO s2 FROM (
    SELECT jsonb_build_object('customer_id', c.customer, 'customer', p.name, 'segment', ops_private.customer_segment(p),
             'mode', coalesce(p.payment_mode, 'cash'), 'credit_limit', p.credit_limit,
             'owed', round(c.owed, 2), 'opening_owed', round(c.opening, 2),
             'overdue', round(coalesce(c.overdue, 0), 2), 'oldest_due', c.oldest_due,
             'overdue_bookings', c.overdue_bookings,
             'over_limit', coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit,
             'reason', CASE WHEN coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit
                                 AND coalesce(c.overdue, 0) > 0 THEN 'over_limit_and_overdue'
                            WHEN coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit
                                 THEN 'over_limit'
                            ELSE 'overdue' END) AS x
      FROM cust c JOIN public.parties p ON p.id = c.customer AND NOT p.is_demo
     WHERE c.owed >= min_amt
       AND ((coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit)
            OR coalesce(c.overdue, 0) >= min_amt)) z;
  SELECT x.id INTO pv FROM public.strat_plan_versions x JOIN public.strat_plans p ON p.id = x.plan_id
   WHERE x.status = 'approved' AND asof BETWEEN p.period_from AND (p.period_to + interval '1 month' - interval '1 day')::date
   ORDER BY p.period_from DESC, x.approved_at DESC LIMIT 1;
  s3 := '[]'::jsonb;
  IF pv IS NOT NULL THEN
    PERFORM strat_private.plan_load();
    prog := strat_private.plan_progress_of(pv, asof);
    SELECT coalesce(jsonb_agg(z.x ORDER BY (z.x->>'pct')::numeric), '[]'::jsonb) INTO s3 FROM (
      SELECT jsonb_build_object('plan_id', prog->'plan_id', 'plan', prog->>'name', 'metric', o->>'metric', 'title', o->>'title',
               'dim', NULL, 'ref', NULL, 'label', NULL, 'target_cum', o->'target_cum', 'actual', o->'actual', 'pct', o->'pct') AS x
        FROM jsonb_array_elements(prog->'objectives') o
       WHERE o->>'state' = 'measured' AND (o->>'pct')::numeric < below
      UNION ALL
      SELECT jsonb_build_object('plan_id', prog->'plan_id', 'plan', prog->>'name', 'metric', o->>'metric', 'title', o->>'title',
               'dim', a->>'dim', 'ref', a->>'ref', 'label', a->>'label', 'target_cum', a->'target_cum', 'actual', a->'actual',
               'pct', a->'pct')
        FROM jsonb_array_elements(prog->'objectives') o, jsonb_array_elements(o->'allocations') a
       WHERE a->>'state' = 'measured' AND (a->>'pct')::numeric < below) z;
  END IF;

  -- 4. falling margin: realized margin month to date vs the previous month to the same day, company and per segment
  WITH cur AS (SELECT segment, sum(sell * rate_s) AS rev, sum((sell - cost) * rate_s) AS profit FROM _al_lines
                WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof GROUP BY ROLLUP (segment)),
       prv AS (SELECT segment, sum(sell * rate_s) AS rev, sum((sell - cost) * rate_s) AS profit FROM _al_lines
                WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN p1 AND p1_end GROUP BY ROLLUP (segment))
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'drop')::numeric DESC), '[]'::jsonb) INTO s4 FROM (
    SELECT jsonb_build_object('segment', coalesce(c.segment, 'company'),
             'margin', round(100 * c.profit / c.rev, 1), 'previous', round(100 * p.profit / p.rev, 1),
             'drop', round(100 * p.profit / p.rev - 100 * c.profit / c.rev, 1),
             'revenue', round(c.rev, 2), 'previous_revenue', round(p.rev, 2),
             'from', d0, 'to', asof, 'previous_from', p1, 'previous_to', p1_end) AS x
      FROM cur c JOIN prv p ON p.segment IS NOT DISTINCT FROM c.segment
     WHERE c.rev >= min_rev AND p.rev >= min_rev
       AND 100 * p.profit / p.rev - 100 * c.profit / c.rev >= drop_pts) z;

  RETURN jsonb_build_object('as_of', asof, 'computed_at', now(),
    'settings', (SELECT jsonb_object_agg(kind, jsonb_build_object('settings', settings, 'enabled', enabled,
                    'updated_at', updated_at, 'by', (SELECT full_name FROM public.profiles WHERE id = updated_by)))
                   FROM public.strat_alert_settings),
    'stopped_customer', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'stopped_customer') IS NOT FALSE THEN s1 ELSE '[]'::jsonb END,
    'debt', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'debt') IS NOT FALSE THEN s2 ELSE '[]'::jsonb END,
    'delayed_target', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'delayed_target') IS NOT FALSE THEN s3 ELSE '[]'::jsonb END,
    'delayed_target_active', pv IS NOT NULL,
    'falling_margin', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'falling_margin') IS NOT FALSE THEN s4 ELSE '[]'::jsonb END);
END $$;
