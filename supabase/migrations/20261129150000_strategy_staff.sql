-- «أداء الموظفين» (owner 2026-11-29, on screen): per employee sales, bookings, profit and margin (vs the period just
-- before), confirmed collections and what his customers still owe on his bookings, new customers and the services he
-- sells, and his achievement of his targets in the approved plan. The general managers appear apart («الإدارة»),
-- outside the sales staff comparison (KPI-18). Credited to who sold it, else who made the booking
-- (coalesce(sold_by, created_by) — the executive / plan rule). Clicking an employee opens a side analysis.
-- GM only (new permission `strategy.staff`). Read only.
--   sales / bookings / revenue / booking profit / collections / new customers = KPI-01, 08, 04, 05, 12, 16 for the seller
--   a booking (key) belongs to the seller of its first live line, as on «القيادة التنفيذية» (`_sm_bk`): his bookings
--   count and its owed (KPI-14, per booking and currency, clamped) are his, even when a colleague added a service to it
--   (that colleague still gets the sales / profit of the line he sold)
--   manual additions (K6) belong to an account, never to an employee: returned apart (`additions`) so
--   Σ employees' booking profit + additions = the executive realized profit.

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'strategy.staff'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

-- the employee splits of the approved plan covering `asof`, per employee: [{metric, target_cum, actual, pct, state}]
CREATE OR REPLACE FUNCTION strat_private.staff_plan(_asof date) RETURNS jsonb
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE pv uuid; prog jsonb;
BEGIN
  SELECT x.id INTO pv FROM public.strat_plan_versions x JOIN public.strat_plans p ON p.id = x.plan_id
   WHERE x.status = 'approved' AND _asof BETWEEN p.period_from AND (p.period_to + interval '1 month' - interval '1 day')::date
   ORDER BY p.period_from DESC, x.approved_at DESC LIMIT 1;
  IF pv IS NULL THEN RETURN NULL; END IF;
  prog := strat_private.plan_progress_of(pv, _asof);
  RETURN jsonb_build_object('plan_id', prog->'plan_id', 'name', prog->'name', 'version', prog->'version',
    'by_employee', coalesce((SELECT jsonb_object_agg(ref, items) FROM (
        SELECT a->>'ref' AS ref, jsonb_agg(jsonb_build_object('metric', o->>'metric', 'title', o->>'title',
                 'target_cum', a->'target_cum', 'actual', a->'actual', 'pct', a->'pct', 'state', a->'state')
                 ORDER BY o->>'metric') AS items
          FROM jsonb_array_elements(prog->'objectives') o, jsonb_array_elements(o->'allocations') a
         WHERE a->>'dim' = 'employee' GROUP BY 1) z), '{}'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION strat_private.staff(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date);
  d1 date := coalesce(_to, today);
  asof date; p0 date; p1 date; rows jsonb; plan jsonb; ad numeric; ad_prev numeric;
BEGIN
  IF NOT public.access_can('strategy.staff') THEN
    RAISE EXCEPTION 'أداء الموظفين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;
  IF d1 - d0 > 731 THEN RAISE EXCEPTION 'أقصى فترة سنتين' USING ERRCODE = '22023'; END IF;
  asof := least(d1, today);
  IF asof < d0 THEN RAISE EXCEPTION 'الفترة لسه مابدأتش' USING ERRCODE = '22023'; END IF;
  SELECT w.p0, w.p1 INTO p0, p1 FROM strat_private.prev_window(d0, d1, asof) w;

  PERFORM strat_private.plan_load();
  plan := strat_private.staff_plan(asof);

  WITH ln AS (
    SELECT seller,
           sum(sell * rate_c) FILTER (WHERE NOT cancelled AND created_day BETWEEN d0 AND asof) AS sales,
           sum(sell * rate_c) FILTER (WHERE NOT cancelled AND created_day BETWEEN p0 AND p1) AS sales_prev,
           sum(sell * rate_s) FILTER (WHERE NOT cancelled AND sdate BETWEEN d0 AND asof) AS revenue,
           sum(sell * rate_s) FILTER (WHERE NOT cancelled AND sdate BETWEEN p0 AND p1) AS revenue_prev,
           sum((sell - cost) * rate_s) FILTER (WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof) AS pb,
           sum((sell - cost) * rate_s) FILTER (WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN p0 AND p1) AS pb_prev,
           count(*) FILTER (WHERE NOT cancelled AND cost IS NULL AND sell <> 0 AND sdate BETWEEN d0 AND asof) AS missing_cost,
           count(DISTINCT customer) FILTER (WHERE NOT cancelled AND created_day BETWEEN d0 AND asof) AS customers,
           max(created_day) FILTER (WHERE NOT cancelled AND created_day <= asof) AS last_sale
      FROM _pl_lines GROUP BY seller),
  own AS (SELECT DISTINCT ON (bk) bk, seller, NOT cancelled AS live, created_day AS f FROM _pl_lines
           ORDER BY bk, cancelled, created_day, rid),
  nb AS (SELECT seller, count(*) FILTER (WHERE live AND f BETWEEN d0 AND asof) AS n,
                count(*) FILTER (WHERE live AND f BETWEEN p0 AND p1) AS n_prev FROM own GROUP BY seller),
  nc AS (SELECT seller, count(*) FILTER (WHERE created_day BETWEEN d0 AND asof) AS n,
                count(*) FILTER (WHERE created_day BETWEEN p0 AND p1) AS n_prev
           FROM (SELECT DISTINCT ON (customer) customer, seller, created_day FROM _pl_lines
                  WHERE NOT cancelled ORDER BY customer, created_day, rid) f GROUP BY seller),
  sv AS (SELECT seller, jsonb_agg(jsonb_build_object('service', service, 'sales', round(s, 2)) ORDER BY s DESC) AS services
           FROM (SELECT seller, service, sum(sell * rate_c) AS s FROM _pl_lines
                  WHERE NOT cancelled AND created_day BETWEEN d0 AND asof GROUP BY 1, 2) v WHERE s <> 0 GROUP BY seller),
  co AS (SELECT seller,
                sum(amount * strat_private.fx_on(currency, day)) FILTER (WHERE day BETWEEN d0 AND asof) AS c,
                sum(amount * strat_private.fx_on(currency, day)) FILTER (WHERE day BETWEEN p0 AND p1) AS c_prev
           FROM _pl_money WHERE state = 'confirmed' GROUP BY seller),
  -- owed per booking and currency (clamped, like the company figure), credited to the booking's owner; late = a
  -- reservation that still owes is past its own due date
  rr AS (SELECT l.rid, l.bk, l.currency,
                fin_private.cust_due(l.rid, l.currency) - strat_private.confirmed_paid(l.rid, l.currency)
                  - strat_private.planned_at_supplier(l.rid, l.currency) AS owed, r.customer_due_date AS due
           FROM (SELECT DISTINCT rid, bk, currency FROM _pl_lines) l JOIN public.reservations r ON r.id = l.rid
          WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'),
  rb AS (SELECT bk, currency, sum(owed) AS owed, bool_or(owed > 0.005 AND due < today) AS late FROM rr GROUP BY 1, 2),
  rc AS (SELECT o.seller, sum(greatest(rb.owed, 0) * strat_private.fx_on(rb.currency, today)) AS owed,
                count(DISTINCT rb.bk) FILTER (WHERE rb.owed > 0.005 AND rb.late) AS late_bookings
           FROM rb JOIN own o ON o.bk = rb.bk GROUP BY 1),
  ids AS (SELECT seller FROM ln UNION SELECT seller FROM co UNION SELECT seller FROM rc
          UNION SELECT k::uuid FROM jsonb_object_keys(coalesce(plan->'by_employee', '{}'::jsonb)) k
                 JOIN public.profiles pp ON pp.id = k::uuid AND NOT coalesce(pp.is_demo, false))
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'sales')::numeric DESC, x->>'name'), '[]'::jsonb) INTO rows FROM (
    SELECT jsonb_build_object(
             'id', ids.seller, 'name', coalesce(pr.full_name, 'مش معروف'), 'avatar', pr.avatar_path, 'job_title', pr.job_title,
             'active', coalesce(pr.is_active, false),
             'management', EXISTS (SELECT 1 FROM public.access_assignments a
                                    WHERE a.user_id = ids.seller AND a.role_code = 'general_manager'),
             'roles', (SELECT coalesce(jsonb_agg(DISTINCT a.role_code), '[]'::jsonb) FROM public.access_assignments a
                        WHERE a.user_id = ids.seller),
             'sales', round(coalesce(ln.sales, 0), 2), 'sales_prev', round(coalesce(ln.sales_prev, 0), 2),
             'bookings', coalesce(nb.n, 0), 'bookings_prev', coalesce(nb.n_prev, 0),
             'revenue', round(coalesce(ln.revenue, 0), 2), 'revenue_prev', round(coalesce(ln.revenue_prev, 0), 2),
             'profit', round(coalesce(ln.pb, 0), 2), 'profit_prev', round(coalesce(ln.pb_prev, 0), 2),
             'collections', round(coalesce(co.c, 0), 2), 'collections_prev', round(coalesce(co.c_prev, 0), 2),
             'owed', round(coalesce(rc.owed, 0), 2), 'late_bookings', coalesce(rc.late_bookings, 0),
             'new_customers', coalesce(nc.n, 0), 'new_customers_prev', coalesce(nc.n_prev, 0),
             'customers', coalesce(ln.customers, 0), 'services', coalesce(sv.services, '[]'::jsonb),
             'missing_cost', coalesce(ln.missing_cost, 0), 'last_sale', ln.last_sale,
             'targets', coalesce(plan->'by_employee'->(ids.seller::text), '[]'::jsonb)) AS x
      FROM ids LEFT JOIN public.profiles pr ON pr.id = ids.seller
      LEFT JOIN ln ON ln.seller IS NOT DISTINCT FROM ids.seller LEFT JOIN nb ON nb.seller IS NOT DISTINCT FROM ids.seller
      LEFT JOIN nc ON nc.seller IS NOT DISTINCT FROM ids.seller LEFT JOIN sv ON sv.seller IS NOT DISTINCT FROM ids.seller
      LEFT JOIN co ON co.seller IS NOT DISTINCT FROM ids.seller LEFT JOIN rc ON rc.seller IS NOT DISTINCT FROM ids.seller
     WHERE coalesce(ln.sales, 0) <> 0 OR coalesce(ln.sales_prev, 0) <> 0 OR coalesce(ln.revenue, 0) <> 0
        OR coalesce(ln.revenue_prev, 0) <> 0 OR coalesce(ln.pb, 0) <> 0 OR coalesce(ln.pb_prev, 0) <> 0
        OR coalesce(nb.n, 0) <> 0 OR coalesce(nb.n_prev, 0) <> 0 OR coalesce(co.c, 0) <> 0 OR coalesce(co.c_prev, 0) <> 0
        OR coalesce(rc.owed, 0) >= 0.01
        OR plan->'by_employee' ? coalesce(ids.seller::text, '')) z;

  -- net manual additions (customer side +, supplier side −, K6): company profit, of no employee
  SELECT coalesce(sum(CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date))
                    FILTER (WHERE a.entry_date BETWEEN d0 AND asof), 0),
         coalesce(sum(CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date))
                    FILTER (WHERE a.entry_date BETWEEN p0 AND p1), 0)
    INTO ad, ad_prev
    FROM public.party_adjustments a JOIN public.parties pp ON pp.id = a.party_id
   WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT pp.is_demo;

  RETURN jsonb_build_object('from', d0, 'to', d1, 'as_of', asof, 'owed_as_of', today,
           'previous', jsonb_build_object('from', p0, 'to', p1),
           'data_since', (SELECT min(created_day) FROM _pl_lines),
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
           'plan', CASE WHEN plan IS NULL THEN NULL ELSE plan - 'by_employee' END,
           'staff', rows, 'additions', round(ad, 2), 'additions_prev', round(ad_prev, 2));
END $$;

-- one employee, for the side panel: 12 months, his customers and services of the period, his open bookings, his targets
CREATE OR REPLACE FUNCTION strat_private.staff_detail(_user uuid, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date);
  d1 date := coalesce(_to, today);
  asof date; pr public.profiles; months jsonb; customers jsonb; services jsonb; open jsonb; plan jsonb; firsts jsonb;
  mine jsonb;
BEGIN
  IF NOT public.access_can('strategy.staff') THEN
    RAISE EXCEPTION 'أداء الموظفين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;
  IF d1 - d0 > 731 THEN RAISE EXCEPTION 'أقصى فترة سنتين' USING ERRCODE = '22023'; END IF;
  SELECT * INTO pr FROM public.profiles WHERE id = _user;
  IF pr.id IS NULL THEN RAISE EXCEPTION 'الموظف مش موجود' USING ERRCODE = 'P0002'; END IF;
  asof := least(d1, today);
  IF asof < d0 THEN RAISE EXCEPTION 'الفترة لسه مابدأتش' USING ERRCODE = '22023'; END IF;
  PERFORM strat_private.plan_load();
  plan := strat_private.staff_plan(asof);
  -- his bookings = the keys whose first live line he sold (everybody's lines needed), with their customer and first day
  SELECT coalesce(jsonb_agg(jsonb_build_object('bk', bk, 'customer', customer, 'day', created_day)), '[]'::jsonb) INTO mine
    FROM (SELECT DISTINCT ON (bk) bk, seller, customer, cancelled, created_day FROM _pl_lines
           ORDER BY bk, cancelled, created_day, rid) o WHERE o.seller = _user AND NOT o.cancelled;
  -- what is still owed on the bookings he owns, per booking and currency (all their lines, whoever sold them)
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'due_date' NULLS LAST, (x->>'owed')::numeric DESC), '[]'::jsonb) INTO open FROM (
    SELECT jsonb_build_object('rid', f.rid, 'ref', f.ref, 'customer', p.name, 'currency', z.currency, 'owed', round(z.owed, 2),
             'due_date', z.due_date, 'days_late', CASE WHEN z.due_date < today THEN today - z.due_date END) AS x
      FROM (SELECT y.bk, y.currency, min(y.customer::text)::uuid AS customer, sum(y.owed) AS owed,
                   min(y.due) FILTER (WHERE y.owed > 0.005) AS due_date
              FROM (SELECT l.bk, l.currency, l.customer,
                           fin_private.cust_due(l.rid, l.currency) - strat_private.confirmed_paid(l.rid, l.currency)
                             - strat_private.planned_at_supplier(l.rid, l.currency) AS owed, r.customer_due_date AS due
                      FROM (SELECT DISTINCT rid, bk, currency, customer FROM _pl_lines) l
                      JOIN public.reservations r ON r.id = l.rid
                     WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
                       AND l.bk IN (SELECT o.bk FROM (SELECT DISTINCT ON (bk) bk, seller FROM _pl_lines
                                                       ORDER BY bk, cancelled, created_day, rid) o WHERE o.seller = _user)) y
             GROUP BY 1, 2) z
      JOIN public.parties p ON p.id = z.customer
      CROSS JOIN LATERAL (SELECT r2.id AS rid, r2.ref FROM public.reservations r2
                           WHERE coalesce(r2.group_id, r2.id) = z.bk ORDER BY r2.created_at, r2.ref LIMIT 1) f
     WHERE z.owed > 0.005) q;
  -- new customers need everybody's lines (who booked the customer first); keep them before narrowing
  SELECT coalesce(jsonb_agg(jsonb_build_object('customer', customer, 'day', created_day)), '[]'::jsonb) INTO firsts
    FROM (SELECT DISTINCT ON (customer) customer, seller, created_day FROM _pl_lines
           WHERE NOT cancelled ORDER BY customer, created_day, rid) f WHERE f.seller = _user;
  DELETE FROM _pl_lines WHERE seller IS DISTINCT FROM _user;
  DELETE FROM _pl_money WHERE seller IS DISTINCT FROM _user;

  WITH ms AS (SELECT g::date AS mo, least((g + interval '1 month - 1 day')::date, today) AS me
                FROM generate_series(date_trunc('month', asof) - interval '11 months', date_trunc('month', asof), interval '1 month') g)
  SELECT jsonb_agg(jsonb_build_object('month', ms.mo,
           'sales', round(coalesce((SELECT sum(sell * rate_c) FROM _pl_lines WHERE NOT cancelled AND created_day BETWEEN ms.mo AND ms.me), 0), 2),
           'bookings', (SELECT count(*) FROM jsonb_array_elements(mine) e WHERE (e->>'day')::date BETWEEN ms.mo AND ms.me),
           'profit', round(coalesce((SELECT sum((sell - cost) * rate_s) FROM _pl_lines WHERE NOT cancelled AND cost IS NOT NULL
                                       AND sdate BETWEEN ms.mo AND ms.me), 0), 2),
           'collections', round(coalesce((SELECT sum(amount * strat_private.fx_on(currency, day)) FROM _pl_money
                                           WHERE state = 'confirmed' AND day BETWEEN ms.mo AND ms.me), 0), 2),
           'new_customers', (SELECT count(*) FROM jsonb_array_elements(firsts) e WHERE (e->>'day')::date BETWEEN ms.mo AND ms.me))
           ORDER BY ms.mo)
    INTO months FROM ms WHERE ms.mo <= today;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', v.customer, 'name', p.name, 'segment', ops_private.customer_segment(p),
           'sales', round(v.s, 2), 'profit', round(v.pb, 2), 'bookings', v.n,
           'new', EXISTS (SELECT 1 FROM jsonb_array_elements(firsts) e
                           WHERE e->>'customer' = v.customer::text AND (e->>'day')::date BETWEEN d0 AND asof))
           ORDER BY v.s DESC), '[]'::jsonb) INTO customers
    FROM (SELECT customer, coalesce(sum(sell * rate_c) FILTER (WHERE created_day BETWEEN d0 AND asof), 0) AS s,
                 coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) AS pb,
                 (SELECT count(*) FROM jsonb_array_elements(mine) e
                   WHERE e->>'customer' = l.customer::text AND (e->>'day')::date BETWEEN d0 AND asof) AS n
            FROM _pl_lines l WHERE NOT cancelled GROUP BY 1) v
    JOIN public.parties p ON p.id = v.customer
   WHERE v.s <> 0 OR v.pb <> 0;

  SELECT coalesce(jsonb_agg(jsonb_build_object('service', service, 'sales', round(s, 2), 'revenue', round(r, 2),
           'profit', round(p, 2)) ORDER BY s DESC), '[]'::jsonb) INTO services
    FROM (SELECT service, coalesce(sum(sell * rate_c) FILTER (WHERE created_day BETWEEN d0 AND asof), 0) AS s,
                 coalesce(sum(sell * rate_s) FILTER (WHERE sdate BETWEEN d0 AND asof), 0) AS r,
                 coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL AND sdate BETWEEN d0 AND asof), 0) AS p
            FROM _pl_lines WHERE NOT cancelled GROUP BY 1) v WHERE s <> 0 OR r <> 0 OR p <> 0;

  RETURN jsonb_build_object('id', pr.id, 'name', pr.full_name, 'avatar', pr.avatar_path, 'active', pr.is_active,
           'management', EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = _user AND a.role_code = 'general_manager'),
           'from', d0, 'to', d1, 'as_of', asof, 'owed_as_of', today,
           'months', coalesce(months, '[]'::jsonb), 'customers', customers, 'services', services, 'open', open,
           'plan', CASE WHEN plan IS NULL THEN NULL ELSE plan - 'by_employee' END,
           'targets', coalesce(plan->'by_employee'->(_user::text), '[]'::jsonb));
END $$;

CREATE OR REPLACE FUNCTION public.strategy_staff(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.staff(_from, _to) $$;
CREATE OR REPLACE FUNCTION public.strategy_staff_detail(_user uuid, _from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.staff_detail(_user, _from, _to) $$;

REVOKE ALL ON FUNCTION strat_private.staff_plan(date), strat_private.staff(date, date),
                       strat_private.staff_detail(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.staff(date, date), strat_private.staff_detail(uuid, date, date) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_staff(date, date), public.strategy_staff_detail(uuid, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_staff(date, date), public.strategy_staff_detail(uuid, date, date) TO authenticated;
