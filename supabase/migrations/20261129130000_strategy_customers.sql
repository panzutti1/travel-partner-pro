-- «تحليل العملاء» (owner 2026-11-29, on screen): ranking of the customers, concentration and risk, who grows and who
-- shrinks against the period just before (same length, measured to the same point), and segments × services.
-- General Manager only (new permission `strategy.customers`). Clicking a customer opens a side analysis
-- (strat_private.customer_detail). Every figure is the executive page's own rule (KPI dictionary):
--   sales      = Σ sell × rate on the creation day, by creation day (KPI-01)
--   bookings   = booking keys whose first live line was created in the window (KPI-08)
--   revenue    = Σ sell × rate on the service day, by service day (KPI-04)
--   profit     = booking profit (lines with a cost) + the customer's net additions by entry day (KPI-05, K6)
--   collections= confirmed customer money by confirmation day (KPI-12, J1)
--   owed       = booking-level receivables now (KPI-14, per booking and currency, clamped) + opening / additions
--                still owed (ops_private.customer_adj_owed, customers only), shown apart — at TODAY's rate (it is
--                «عليهم دلوقتي»), so a past custom period still shows what is owed today
-- Amounts with no automatic rate of their day are left out, as on the executive page, and listed in `fx_missing`.
-- Supplier-side additions belong to no customer: returned apart so the customers' total + them = the executive profit.
-- Read only: no table, balance or existing function changes.

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'strategy.customers'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

-- the period just before, of the same length, measured to the same point (whole months → the same whole months)
CREATE OR REPLACE FUNCTION strat_private.prev_window(_from date, _to date, _asof date)
RETURNS TABLE (p0 date, p1 date) LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE pe date := _from - 1; m int;
BEGIN
  IF _from = date_trunc('month', _from)::date AND _to = (date_trunc('month', _to) + interval '1 month - 1 day')::date THEN
    m := (date_part('year', _to) * 12 + date_part('month', _to)) - (date_part('year', _from) * 12 + date_part('month', _from)) + 1;
    p0 := (_from - make_interval(months => m))::date;
  ELSE
    p0 := _from - (_to - _from + 1);
  END IF;
  p1 := CASE WHEN _asof >= _to THEN pe ELSE least((p0 + (_asof - _from))::date, pe) END;
  RETURN NEXT;
END $$;

CREATE OR REPLACE FUNCTION strat_private.customers(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date);
  d1 date := coalesce(_to, today);
  asof date; p0 date; p1 date; rows jsonb; mix jsonb; sa numeric; sa_prev numeric;
BEGIN
  IF NOT public.access_can('strategy.customers') THEN
    RAISE EXCEPTION 'تحليل العملاء للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;
  IF d1 - d0 > 731 THEN RAISE EXCEPTION 'أقصى فترة سنتين' USING ERRCODE = '22023'; END IF;
  asof := least(d1, today);
  IF asof < d0 THEN RAISE EXCEPTION 'الفترة لسه مابدأتش' USING ERRCODE = '22023'; END IF;
  SELECT w.p0, w.p1 INTO p0, p1 FROM strat_private.prev_window(d0, d1, asof) w;

  PERFORM strat_private.plan_load();

  WITH ln AS (
    SELECT customer,
           sum(sell * rate_c) FILTER (WHERE NOT cancelled AND created_day BETWEEN d0 AND asof) AS sales,
           sum(sell * rate_c) FILTER (WHERE NOT cancelled AND created_day BETWEEN p0 AND p1) AS sales_prev,
           sum(sell * rate_s) FILTER (WHERE NOT cancelled AND sdate BETWEEN d0 AND asof) AS revenue,
           sum(sell * rate_s) FILTER (WHERE NOT cancelled AND sdate BETWEEN p0 AND p1) AS revenue_prev,
           sum((sell - cost) * rate_s) FILTER (WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof) AS pb,
           sum((sell - cost) * rate_s) FILTER (WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN p0 AND p1) AS pb_prev,
           count(*) FILTER (WHERE NOT cancelled AND cost IS NULL AND sell <> 0 AND sdate BETWEEN d0 AND asof) AS missing_cost,
           min(created_day) FILTER (WHERE NOT cancelled) AS first_booking,
           max(created_day) FILTER (WHERE NOT cancelled AND created_day <= asof) AS last_booking
      FROM _pl_lines GROUP BY customer),
  bk AS (SELECT customer, bk, min(created_day) AS f FROM _pl_lines WHERE NOT cancelled GROUP BY customer, bk),
  nb AS (SELECT customer, count(*) FILTER (WHERE f BETWEEN d0 AND asof) AS n,
                count(*) FILTER (WHERE f BETWEEN p0 AND p1) AS n_prev FROM bk GROUP BY customer),
  ad AS (SELECT a.party_id AS customer,
                sum(a.amount * strat_private.fx_on(a.currency, a.entry_date)) FILTER (WHERE a.entry_date BETWEEN d0 AND asof) AS a_now,
                sum(a.amount * strat_private.fx_on(a.currency, a.entry_date)) FILTER (WHERE a.entry_date BETWEEN p0 AND p1) AS a_prev
           FROM public.party_adjustments a
          WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND a.side = 'customer'
          GROUP BY 1),
  co AS (SELECT customer,
                sum(amount * strat_private.fx_on(currency, day)) FILTER (WHERE day BETWEEN d0 AND asof) AS c,
                sum(amount * strat_private.fx_on(currency, day)) FILTER (WHERE day BETWEEN p0 AND p1) AS c_prev
           FROM _pl_money WHERE state = 'confirmed' GROUP BY customer),
  rc AS (SELECT z.customer, sum(greatest(z.due - z.paid - z.pl, 0) * strat_private.fx_on(z.currency, today)) AS owed
           FROM (SELECT l.customer, l.bk, l.currency, sum(fin_private.cust_due(l.rid, l.currency)) AS due,
                        sum(strat_private.confirmed_paid(l.rid, l.currency)) AS paid,
                        sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS pl
                   FROM (SELECT DISTINCT rid, bk, currency, customer FROM _pl_lines) l
                  WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
                  GROUP BY 1, 2, 3) z
          GROUP BY 1),
  op AS (SELECT z.party_id AS customer,
                sum(ops_private.customer_adj_owed(z.party_id, z.currency) * strat_private.fx_on(z.currency, today)) AS opening
           FROM (SELECT DISTINCT a.party_id, a.currency::text AS currency FROM public.party_adjustments a
                  WHERE a.side = 'customer' AND a.cancelled_at IS NULL) z
           JOIN public.parties pp ON pp.id = z.party_id AND pp.is_customer
          GROUP BY 1),
  ids AS (SELECT customer FROM ln UNION SELECT customer FROM ad UNION SELECT customer FROM co
          UNION SELECT customer FROM rc UNION SELECT customer FROM op)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'sales')::numeric DESC, x->>'name'), '[]'::jsonb) INTO rows FROM (
    SELECT jsonb_build_object(
             'id', p.id, 'name', p.name, 'segment', ops_private.customer_segment(p),
             'mode', coalesce(p.payment_mode, 'cash'), 'credit_limit', p.credit_limit,
             'sales', round(coalesce(ln.sales, 0), 2), 'sales_prev', round(coalesce(ln.sales_prev, 0), 2),
             'bookings', coalesce(nb.n, 0), 'bookings_prev', coalesce(nb.n_prev, 0),
             'revenue', round(coalesce(ln.revenue, 0), 2), 'revenue_prev', round(coalesce(ln.revenue_prev, 0), 2),
             'profit_booking', round(coalesce(ln.pb, 0), 2), 'additions', round(coalesce(ad.a_now, 0), 2),
             'profit', round(coalesce(ln.pb, 0) + coalesce(ad.a_now, 0), 2),
             'profit_prev', round(coalesce(ln.pb_prev, 0) + coalesce(ad.a_prev, 0), 2),
             'collections', round(coalesce(co.c, 0), 2), 'collections_prev', round(coalesce(co.c_prev, 0), 2),
             'owed', round(coalesce(rc.owed, 0) + coalesce(op.opening, 0), 2),
             'owed_bookings', round(coalesce(rc.owed, 0), 2), 'opening_owed', round(coalesce(op.opening, 0), 2),
             'missing_cost', coalesce(ln.missing_cost, 0),
             'first_booking', ln.first_booking, 'last_booking', ln.last_booking) AS x
      FROM ids JOIN public.parties p ON p.id = ids.customer AND NOT p.is_demo
      LEFT JOIN ln ON ln.customer = ids.customer LEFT JOIN nb ON nb.customer = ids.customer
      LEFT JOIN ad ON ad.customer = ids.customer LEFT JOIN co ON co.customer = ids.customer
      LEFT JOIN rc ON rc.customer = ids.customer LEFT JOIN op ON op.customer = ids.customer
     WHERE coalesce(ln.sales, 0) <> 0 OR coalesce(ln.sales_prev, 0) <> 0 OR coalesce(ln.revenue, 0) <> 0
        OR coalesce(ln.revenue_prev, 0) <> 0 OR coalesce(ad.a_now, 0) <> 0 OR coalesce(ad.a_prev, 0) <> 0
        OR coalesce(co.c, 0) <> 0 OR coalesce(co.c_prev, 0) <> 0
        OR coalesce(ln.pb, 0) <> 0 OR coalesce(ln.pb_prev, 0) <> 0 OR coalesce(nb.n, 0) <> 0 OR coalesce(nb.n_prev, 0) <> 0
        OR abs(coalesce(rc.owed, 0) + coalesce(op.opening, 0)) >= 0.01) z;

  -- segments × services in the period (booking profit only: additions belong to the account, not to a service)
  SELECT coalesce(jsonb_agg(jsonb_build_object('segment', segment, 'service', service, 'sales', round(s, 2),
           'bookings', n, 'revenue', round(r, 2), 'profit_booking', round(p, 2)) ORDER BY s DESC), '[]'::jsonb) INTO mix
    FROM (SELECT segment, service,
                 coalesce(sum(sell * rate_c) FILTER (WHERE created_day BETWEEN d0 AND asof), 0) AS s,
                 count(DISTINCT bk) FILTER (WHERE bk IN (SELECT b.bk FROM _pl_lines b WHERE NOT b.cancelled
                                                          GROUP BY b.bk HAVING min(b.created_day) BETWEEN d0 AND asof)) AS n,
                 coalesce(sum(sell * rate_s) FILTER (WHERE sdate BETWEEN d0 AND asof), 0) AS r,
                 coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) AS p
            FROM _pl_lines WHERE NOT cancelled GROUP BY 1, 2) v
   WHERE s <> 0 OR r <> 0 OR p <> 0;

  -- supplier-side additions (an expense on a supplier account): part of the company profit, of no customer
  SELECT coalesce(sum(a.amount * strat_private.fx_on(a.currency, a.entry_date)) FILTER (WHERE a.entry_date BETWEEN d0 AND asof), 0),
         coalesce(sum(a.amount * strat_private.fx_on(a.currency, a.entry_date)) FILTER (WHERE a.entry_date BETWEEN p0 AND p1), 0)
    INTO sa, sa_prev
    FROM public.party_adjustments a JOIN public.parties pp ON pp.id = a.party_id
   WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND a.side = 'supplier' AND NOT pp.is_demo;

  RETURN jsonb_build_object('from', d0, 'to', d1, 'as_of', asof, 'owed_as_of', today,
           'previous', jsonb_build_object('from', p0, 'to', p1),
           -- every currency met with no automatic rate of its day: those amounts are left out (as on the executive page)
           'fx_missing', coalesce((SELECT jsonb_agg(DISTINCT jsonb_build_object('currency', c, 'day', d)) FROM (
               SELECT currency AS c, created_day AS d FROM _pl_lines WHERE NOT cancelled AND rate_c IS NULL
                  AND (created_day BETWEEN d0 AND asof OR created_day BETWEEN p0 AND p1)
               UNION SELECT currency, sdate FROM _pl_lines WHERE NOT cancelled AND rate_s IS NULL
                  AND (sdate BETWEEN d0 AND asof OR sdate BETWEEN p0 AND p1)
               UNION SELECT currency, day FROM _pl_money WHERE state = 'confirmed'
                  AND (day BETWEEN d0 AND asof OR day BETWEEN p0 AND p1) AND strat_private.fx_on(currency, day) IS NULL
               UNION SELECT DISTINCT currency, today FROM _pl_lines WHERE strat_private.fx_on(currency, today) IS NULL
               UNION SELECT currency::text, entry_date FROM public.party_adjustments WHERE kind = 'addition' AND cancelled_at IS NULL
                  AND (entry_date BETWEEN d0 AND asof OR entry_date BETWEEN p0 AND p1)
                  AND strat_private.fx_on(currency::text, entry_date) IS NULL) m), '[]'::jsonb),
           'data_since', (SELECT min(created_day) FROM _pl_lines),
           'customers', rows, 'mix', mix,
           'supplier_additions', round(-sa, 2), 'supplier_additions_prev', round(-sa_prev, 2));
END $$;

-- one customer, for the side panel: 12 months, services and sellers of the period, how fast he pays, open bookings
CREATE OR REPLACE FUNCTION strat_private.customer_detail(_customer uuid, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date);
  d1 date := coalesce(_to, today);
  asof date; c public.parties; months jsonb; services jsonb; sellers jsonb; pay jsonb; open jsonb; opening numeric;
BEGIN
  IF NOT public.access_can('strategy.customers') THEN
    RAISE EXCEPTION 'تحليل العملاء للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;
  IF d1 - d0 > 731 THEN RAISE EXCEPTION 'أقصى فترة سنتين' USING ERRCODE = '22023'; END IF;
  SELECT * INTO c FROM public.parties WHERE id = _customer AND NOT is_demo;
  IF c.id IS NULL THEN RAISE EXCEPTION 'العميل مش موجود' USING ERRCODE = 'P0002'; END IF;
  asof := least(d1, today);
  PERFORM strat_private.plan_load();
  DELETE FROM _pl_lines WHERE customer IS DISTINCT FROM _customer;
  DELETE FROM _pl_money WHERE customer IS DISTINCT FROM _customer;

  WITH ms AS (SELECT g::date AS mo, least((g + interval '1 month - 1 day')::date, today) AS me
                FROM generate_series(date_trunc('month', asof) - interval '11 months', date_trunc('month', asof), interval '1 month') g),
       bk AS (SELECT bk, min(created_day) AS f FROM _pl_lines WHERE NOT cancelled GROUP BY bk)
  SELECT jsonb_agg(jsonb_build_object('month', ms.mo,
           'sales', round(coalesce((SELECT sum(sell * rate_c) FROM _pl_lines WHERE NOT cancelled AND created_day BETWEEN ms.mo AND ms.me), 0), 2),
           'bookings', (SELECT count(*) FROM bk WHERE f BETWEEN ms.mo AND ms.me),
           'revenue', round(coalesce((SELECT sum(sell * rate_s) FROM _pl_lines WHERE NOT cancelled AND sdate BETWEEN ms.mo AND ms.me), 0), 2),
           'profit', round(coalesce((SELECT sum((sell - cost) * rate_s) FROM _pl_lines WHERE NOT cancelled AND cost IS NOT NULL
                                       AND sdate BETWEEN ms.mo AND ms.me), 0)
                         + coalesce((SELECT sum(a.amount * strat_private.fx_on(a.currency, a.entry_date)) FROM public.party_adjustments a
                                      WHERE a.party_id = _customer AND a.side = 'customer' AND a.kind = 'addition'
                                        AND a.cancelled_at IS NULL AND a.entry_date BETWEEN ms.mo AND ms.me), 0), 2),
           'collections', round(coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM _pl_money
                                           WHERE state = 'confirmed' AND day BETWEEN ms.mo AND ms.me), 0), 2)) ORDER BY ms.mo)
    INTO months FROM ms WHERE ms.mo <= today;

  SELECT coalesce(jsonb_agg(jsonb_build_object('service', service, 'sales', round(s, 2), 'revenue', round(r, 2),
           'profit_booking', round(p, 2)) ORDER BY s DESC), '[]'::jsonb) INTO services
    FROM (SELECT service, coalesce(sum(sell * rate_c) FILTER (WHERE created_day BETWEEN d0 AND asof), 0) AS s,
                 coalesce(sum(sell * rate_s) FILTER (WHERE sdate BETWEEN d0 AND asof), 0) AS r,
                 coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) AS p
            FROM _pl_lines WHERE NOT cancelled GROUP BY 1) v WHERE s <> 0 OR r <> 0 OR p <> 0;

  SELECT coalesce(jsonb_agg(jsonb_build_object('user_id', v.seller, 'name', pr.full_name, 'sales', round(v.s, 2), 'bookings', v.n)
           ORDER BY v.s DESC), '[]'::jsonb) INTO sellers
    FROM (SELECT seller, sum(sell * rate_c) AS s, count(DISTINCT bk) AS n FROM _pl_lines
           WHERE NOT cancelled AND created_day BETWEEN d0 AND asof GROUP BY 1) v
    LEFT JOIN public.profiles pr ON pr.id = v.seller;

  -- how fast he pays: days from the booking's creation to the confirmed money, weighted by amount, last 12 months
  SELECT jsonb_build_object('days', round(sum(m.egp * greatest(m.day - b.f, 0)) / nullif(sum(m.egp), 0)),
                            'payments', count(DISTINCT m.document_id), 'since', (asof - 365))
    INTO pay
    FROM (SELECT document_id, bk, day, amount * strat_private.fx_on(currency, day) AS egp FROM _pl_money
           WHERE state = 'confirmed' AND day BETWEEN asof - 365 AND asof) m
    JOIN (SELECT bk, min(created_day) AS f FROM _pl_lines GROUP BY bk) b ON b.bk = m.bk;

  -- open bookings now: per booking and currency, owed > 0, oldest due first
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'due_date' NULLS LAST, (x->>'owed')::numeric DESC), '[]'::jsonb) INTO open FROM (
    SELECT jsonb_build_object('rid', f.rid, 'ref', f.ref, 'currency', z.currency, 'owed', round(z.owed, 2),
             'egp', round(z.owed * strat_private.fx_on(z.currency, today), 2),
             'due_date', z.due_date, 'days_late', CASE WHEN z.due_date < today THEN today - z.due_date END) AS x
      FROM (SELECT l.bk, l.currency, sum(fin_private.cust_due(l.rid, l.currency)) - sum(strat_private.confirmed_paid(l.rid, l.currency))
                     - sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS owed,
                   min(r.customer_due_date) AS due_date
              FROM (SELECT DISTINCT rid, bk, currency FROM _pl_lines) l JOIN public.reservations r ON r.id = l.rid
             WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
             GROUP BY 1, 2) z
      CROSS JOIN LATERAL (SELECT r2.id AS rid, r2.ref FROM public.reservations r2
                           WHERE coalesce(r2.group_id, r2.id) = z.bk ORDER BY r2.created_at, r2.ref LIMIT 1) f
     WHERE z.owed > 0.005) q;

  SELECT coalesce(sum(ops_private.customer_adj_owed(_customer, z.currency) * strat_private.fx_on(z.currency, today)), 0) INTO opening
    FROM (SELECT DISTINCT a.currency::text AS currency FROM public.party_adjustments a
           WHERE a.party_id = _customer AND a.side = 'customer' AND a.cancelled_at IS NULL) z;

  RETURN jsonb_build_object('id', c.id, 'name', c.name, 'segment', ops_private.customer_segment(c),
           'mode', coalesce(c.payment_mode, 'cash'), 'credit_limit', c.credit_limit,
           'from', d0, 'to', d1, 'as_of', asof, 'owed_as_of', today,
           'months', coalesce(months, '[]'::jsonb), 'services', services, 'sellers', sellers,
           'pay', pay, 'open', open, 'opening_owed', round(opening, 2));
END $$;

CREATE OR REPLACE FUNCTION public.strategy_customers(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.customers(_from, _to) $$;
CREATE OR REPLACE FUNCTION public.strategy_customer_detail(_customer uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.customer_detail(_customer, _from, _to) $$;

REVOKE ALL ON FUNCTION strat_private.prev_window(date, date, date), strat_private.customers(date, date),
                       strat_private.customer_detail(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.customers(date, date), strat_private.customer_detail(uuid, date, date) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_customers(date, date), public.strategy_customer_detail(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_customers(date, date), public.strategy_customer_detail(uuid, date, date) TO authenticated;
