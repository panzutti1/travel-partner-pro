-- KPI dashboards (part b): team / person / company dashboards and public wrappers.

CREATE FUNCTION ops_private.kpi_can_see_dept(_dept text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('kpis.view_all')
      OR ops_private.kpi_group(ops_private.kpi_dept(auth.uid())) = ops_private.kpi_group(_dept)
$$;

-- one department's employees with their metrics and score for a month
CREATE FUNCTION ops_private.kpi_team(_dept text, _month date, _demo boolean) RETURNS TABLE(
  user_id uuid, full_name text, avatar_path text, job_title text, dept text, is_demo boolean,
  metrics jsonb, score numeric, rank int)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT ops_private.kpi_can_see_dept(_dept) THEN
    RAISE EXCEPTION 'مؤشرات هذه الإدارة للمدير العام وأعضاء الإدارة' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH people AS (
    SELECT p.id, p.full_name, p.avatar_path, p.job_title, ops_private.kpi_dept(p.id) AS d, p.is_demo
    FROM public.profiles p
    WHERE p.is_active AND (coalesce(_demo, true) OR NOT p.is_demo)),
  scored AS (
    SELECT pe.*, k.metrics, k.score
    FROM people pe CROSS JOIN LATERAL ops_private.kpi_card(pe.id, _month) k
    WHERE (_dept IS NULL AND pe.d IS NOT NULL) OR ops_private.kpi_group(pe.d) = ops_private.kpi_group(_dept))
  SELECT s.id, s.full_name, s.avatar_path, s.job_title, s.d, s.is_demo, s.metrics, s.score,
         (rank() OVER (ORDER BY s.score DESC NULLS LAST))::int
  FROM scored s
  ORDER BY s.score DESC NULLS LAST, s.full_name;
END $$;

-- one employee: current month metrics and the last _months months of actuals
CREATE FUNCTION ops_private.kpi_person(_user uuid, _month date, _months int) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p public.profiles; k record; d text := ops_private.kpi_dept(_user);
BEGIN
  IF NOT (_user = auth.uid() OR public.access_can('kpis.view_all')) THEN
    RAISE EXCEPTION 'تفاصيل مؤشرات الموظف لصاحبها وللمدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _user;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الموظف غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO k FROM ops_private.kpi_card(_user, _month);
  RETURN jsonb_build_object(
    'user_id', p.id, 'full_name', p.full_name, 'email', p.email, 'avatar_path', p.avatar_path, 'job_title', p.job_title,
    'dept', d, 'is_demo', p.is_demo, 'month', date_trunc('month', _month)::date, 'metrics', k.metrics, 'score', k.score,
    'history', (SELECT jsonb_agg(jsonb_build_object('month', m.mo, 'actuals', ops_private.kpi_actuals(_user, m.mo),
                       'score', (ops_private.kpi_card(_user, m.mo)).score) ORDER BY m.mo)
                FROM (SELECT (date_trunc('month', _month) - make_interval(months => g))::date AS mo
                      FROM generate_series(0, greatest(least(coalesce(_months, 6), 24), 1) - 1) g) m));
END $$;

-- the whole company for one month (EGP); _demo = include demo data
CREATE FUNCTION ops_private.company_dashboard(_month date, _demo boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE d0 date := date_trunc('month', _month)::date; demo boolean := coalesce(_demo, true); out jsonb;
BEGIN
  IF NOT public.access_can('kpis.view_all') THEN RAISE EXCEPTION 'لوحة الشركة للمدير العام' USING ERRCODE = '42501'; END IF;
  WITH res AS (     -- bookings (hotel + services) with their EGP totals
    SELECT r.id, r.created_by, r.customer_party_id, b.stage, b.kind, b.checked_in_at, b.credit_approved_at,
           (r.created_at AT TIME ZONE 'Africa/Cairo')::date AS day,
           coalesce(h.name, e.description) AS title, coalesce(s.accommodation_id, NULL) AS hotel_id,
           t.sell_total, coalesce(t.cost_total, t.sell_total) AS cost_total, t.supplier_party_id
    FROM public.reservations r
    JOIN public.hotel_bookings b ON b.reservation_id = r.id
    JOIN public.parties c ON c.id = r.customer_party_id
    JOIN public.reservation_line_totals t ON t.reservation_id = r.id AND t.line_id = coalesce(b.stay_id, b.extra_id)
    LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
    LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
    LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
    WHERE t.currency = 'EGP' AND (demo OR NOT c.is_demo)),
  live AS (SELECT * FROM res WHERE stage <> 'cancelled'),
  months AS (SELECT (d0 - make_interval(months => g))::date AS mo FROM generate_series(0, 11) g),
  money AS (       -- customer money received per day (EGP)
    SELECT dd.doc_date, al.amount, al.reservation_id
    FROM public.fin_allocations al JOIN public.fin_documents dd ON dd.id = al.document_id
    JOIN public.reservations r ON r.id = al.reservation_id JOIN public.parties c ON c.id = r.customer_party_id
    WHERE al.side IN ('customer','direct') AND al.status = 'active' AND al.currency = 'EGP' AND (demo OR NOT c.is_demo)),
  cur AS (SELECT * FROM live WHERE day >= d0 AND day < (d0 + interval '1 month')::date),
  prev AS (SELECT * FROM live WHERE day >= (d0 - interval '1 month')::date AND day < d0)
  SELECT jsonb_build_object(
    'month', d0,
    'kpis', jsonb_build_object(
      'sales', coalesce((SELECT sum(sell_total) FROM cur), 0),
      'sales_prev', coalesce((SELECT sum(sell_total) FROM prev), 0),
      'profit', coalesce((SELECT sum(sell_total - cost_total) FROM cur), 0),
      'profit_prev', coalesce((SELECT sum(sell_total - cost_total) FROM prev), 0),
      'bookings', (SELECT count(*) FROM cur),
      'bookings_prev', (SELECT count(*) FROM prev),
      'collected', coalesce((SELECT sum(amount) FROM money WHERE doc_date >= d0 AND doc_date < (d0 + interval '1 month')::date), 0),
      'collected_prev', coalesce((SELECT sum(amount) FROM money WHERE doc_date >= (d0 - interval '1 month')::date AND doc_date < d0), 0),
      'cancelled', (SELECT count(*) FROM res WHERE stage = 'cancelled' AND day >= d0 AND day < (d0 + interval '1 month')::date),
      'receivable', coalesce((SELECT sum(greatest(fin_private.cust_due(id, 'EGP') - fin_private.cust_paid(id, 'EGP'), 0)) FROM live), 0),
      'payable', coalesce((SELECT sum(greatest(coalesce(fin_private.sup_due(id, supplier_party_id, 'EGP'), 0)
                                               - fin_private.sup_paid(id, supplier_party_id, 'EGP'), 0)) FROM live), 0)),
    'trend', (SELECT jsonb_agg(jsonb_build_object('month', m.mo,
                'sales', coalesce((SELECT sum(sell_total) FROM live WHERE day >= m.mo AND day < (m.mo + interval '1 month')::date), 0),
                'profit', coalesce((SELECT sum(sell_total - cost_total) FROM live WHERE day >= m.mo AND day < (m.mo + interval '1 month')::date), 0),
                'collected', coalesce((SELECT sum(amount) FROM money WHERE doc_date >= m.mo AND doc_date < (m.mo + interval '1 month')::date), 0),
                'bookings', (SELECT count(*) FROM live WHERE day >= m.mo AND day < (m.mo + interval '1 month')::date)) ORDER BY m.mo)
              FROM months m),
    'stages', (SELECT jsonb_object_agg(st, n) FROM (SELECT stage AS st, count(*) AS n FROM res GROUP BY stage) x),
    'kinds', (SELECT jsonb_object_agg(kind, v) FROM (SELECT kind, sum(sell_total) AS v FROM cur GROUP BY kind) x),
    'top_customers', (SELECT coalesce(jsonb_agg(x ORDER BY x.sales DESC), '[]') FROM (
        SELECT p.name, sum(cur.sell_total) AS sales, count(*) AS bookings FROM cur JOIN public.parties p ON p.id = cur.customer_party_id
        GROUP BY p.name ORDER BY 2 DESC LIMIT 5) x),
    'top_products', (SELECT coalesce(jsonb_agg(x ORDER BY x.sales DESC), '[]') FROM (
        SELECT cur.title AS name, cur.kind, sum(cur.sell_total) AS sales, count(*) AS bookings FROM cur
        GROUP BY cur.title, cur.kind ORDER BY 3 DESC LIMIT 5) x),
    'cash', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'kind', a.kind, 'currency', a.currency,
                     'balance', fin_private.account_balance(a.id), 'is_demo', a.is_demo) ORDER BY a.kind, a.name), '[]')
             FROM public.cash_accounts a WHERE a.is_active AND a.code NOT LIKE 'NET-%' AND (demo OR NOT a.is_demo)),
    'pending', jsonb_build_object(
      'transfers', (SELECT count(*) FROM public.fin_transfer_checks tc JOIN public.fin_documents dd ON dd.id = tc.document_id
                    WHERE tc.status = 'pending' AND dd.status = 'posted'),
      'requests_approval', (SELECT count(*) FROM public.transfer_requests WHERE status = 'pending'),
      'requests_approval_amount', coalesce((SELECT sum(amount) FROM public.transfer_requests WHERE status = 'pending' AND currency = 'EGP'), 0),
      'requests_payment', (SELECT count(*) FROM public.transfer_requests WHERE status = 'approved'),
      'credit_holds', (SELECT count(*) FROM live WHERE stage = 'awaiting' AND credit_approved_at IS NULL
                       AND ops_private.hb_payment_block(id) LIKE '%الحد الائتماني%'),
      'arrivals_today', (SELECT count(*) FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
                         LEFT JOIN public.reservation_stays s ON s.id = b.stay_id LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
                         WHERE b.stage = 'confirmed' AND coalesce(s.check_in, e.service_date) = ops_private.hb_today())),
    'departments', (SELECT coalesce(jsonb_agg(jsonb_build_object('dept', x.d, 'people', x.n, 'score', x.sc)), '[]') FROM (
        SELECT t.dept AS d, count(*) AS n, round(avg(t.score), 0) AS sc FROM ops_private.kpi_team(NULL, d0, demo) t GROUP BY t.dept) x)
  ) INTO out;
  RETURN out;
END $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'ops_private.profile_set_avatar(uuid, text, text)', 'ops_private.kpi_dept(uuid)', 'ops_private.kpi_catalog()',
    'ops_private.kpi_group(text)', 'ops_private.kpi_set_target(uuid, date, text, numeric)', 'ops_private.kpi_actuals(uuid, date)',
    'ops_private.kpi_card(uuid, date)', 'ops_private.kpi_can_see_dept(text)', 'ops_private.kpi_team(text, date, boolean)',
    'ops_private.kpi_person(uuid, date, integer)', 'ops_private.company_dashboard(date, boolean)']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;

CREATE FUNCTION public.profile_set_avatar(_path text, _user uuid DEFAULT NULL, _job_title text DEFAULT NULL) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.profile_set_avatar(_user, _path, _job_title) $$;
CREATE FUNCTION public.kpi_set_target(_user uuid, _month date, _metric text, _target numeric) RETURNS void
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.kpi_set_target(_user, _month, _metric, _target) $$;
CREATE FUNCTION public.kpi_team(_dept text DEFAULT NULL, _month date DEFAULT NULL, _demo boolean DEFAULT true) RETURNS TABLE(
  user_id uuid, full_name text, avatar_path text, job_title text, dept text, is_demo boolean, metrics jsonb, score numeric, rank int)
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT * FROM ops_private.kpi_team(_dept, coalesce(_month, ops_private.hb_today()), _demo) $$;
CREATE FUNCTION public.kpi_person(_user uuid DEFAULT NULL, _month date DEFAULT NULL, _months int DEFAULT 6) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.kpi_person(coalesce(_user, auth.uid()), coalesce(_month, ops_private.hb_today()), _months) $$;
CREATE FUNCTION public.company_dashboard(_month date DEFAULT NULL, _demo boolean DEFAULT true) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path = public
AS $$ SELECT ops_private.company_dashboard(coalesce(_month, ops_private.hb_today()), _demo) $$;
CREATE FUNCTION public.kpi_my_dept() RETURNS text
LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$ SELECT ops_private.kpi_dept(auth.uid()) $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['public.profile_set_avatar(text, uuid, text)', 'public.kpi_set_target(uuid, date, text, numeric)',
    'public.kpi_team(text, date, boolean)', 'public.kpi_person(uuid, date, integer)', 'public.company_dashboard(date, boolean)',
    'public.kpi_my_dept()']
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated, service_role', f);
  END LOOP;
END $$;
