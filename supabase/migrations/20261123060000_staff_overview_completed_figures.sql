-- «تقرير الموظفين»: owner's request 2026-11-23 — sales, profit and bookings in the report count only COMPLETED bookings
-- (reservations.status = 'completed'); bookings not yet completed are counted apart. Additive only: every existing key
-- keeps its meaning, new keys carry the completed figures (bookings.done / open / money_done / kinds_done,
-- months[].bookings_done / sold_done / profit_done) so the page that is live today keeps working until it is deployed.
CREATE OR REPLACE FUNCTION ops_private.staff_overview(_user uuid, _from date, _to date, _demo boolean) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.profiles; e public.hr_employees; since date; cost boolean; out jsonb;
        d0 date := coalesce(_from, date '2000-01-01'); d1 date := coalesce(_to, date '2999-12-31');
        demo boolean := coalesce(_demo, true);
BEGIN
  IF _user IS NULL OR NOT (public.access_can('kpis.view_all') OR public.access_can('crm.manage') OR _user = auth.uid()) THEN
    RAISE EXCEPTION 'تقرير الموظف للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _user;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الموظف مش موجود' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO e FROM public.hr_employees WHERE user_id = _user;
  since := coalesce(e.hire_date, (p.created_at AT TIME ZONE 'Africa/Cairo')::date);
  cost := public.access_can('supplier_costs.view');

  WITH res_all AS (
    SELECT r.id, r.status, r.customer_party_id, coalesce(r.group_id, r.id) AS bk,
           (r.created_at AT TIME ZONE 'Africa/Cairo')::date AS day, coalesce(pa.is_demo, false) AS is_demo
      FROM public.reservations r LEFT JOIN public.parties pa ON pa.id = r.customer_party_id
     WHERE r.created_by = _user AND r.status <> 'draft' AND (demo OR NOT coalesce(pa.is_demo, false))),
  res AS (SELECT * FROM res_all WHERE day BETWEEN d0 AND d1),
  lines_all AS (
    SELECT t.reservation_id, t.currency::text AS currency, t.sell_total,
           coalesce(t.cost_total, t.sell_total) AS cost_total, ra.bk, ra.day, ra.status AS rstatus,
           CASE WHEN t.line_kind = 'stay' THEN 'hotel' WHEN t.line_kind = 'transfer' THEN 'transport'
                ELSE coalesce(x.service_kind, 'other') END AS kind
      FROM public.reservation_line_totals t JOIN res_all ra ON ra.id = t.reservation_id
      LEFT JOIN public.reservation_extras x ON t.line_kind = 'extra' AND x.id = t.line_id
     WHERE t.status <> 'cancelled' AND ra.status <> 'cancelled'),
  live AS (SELECT * FROM lines_all WHERE day BETWEEN d0 AND d1),
  done AS (SELECT * FROM live WHERE rstatus = 'completed'),
  money AS (
    SELECT l.currency, sum(l.sell_total) AS sold, sum(l.cost_total) AS costs, count(DISTINCT l.bk) AS bookings,
           (SELECT sum(fin_private.cust_due(z.reservation_id, z.currency)) FROM (SELECT DISTINCT reservation_id, currency FROM live WHERE currency = l.currency) z) AS due,
           (SELECT sum(fin_private.cust_paid(z.reservation_id, z.currency)) FROM (SELECT DISTINCT reservation_id, currency FROM live WHERE currency = l.currency) z) AS paid
      FROM live l GROUP BY l.currency),
  money_done AS (
    SELECT l.currency, sum(l.sell_total) AS sold, sum(l.cost_total) AS costs, count(DISTINCT l.bk) AS bookings,
           (SELECT sum(fin_private.cust_due(z.reservation_id, z.currency)) FROM (SELECT DISTINCT reservation_id, currency FROM done WHERE currency = l.currency) z) AS due,
           (SELECT sum(fin_private.cust_paid(z.reservation_id, z.currency)) FROM (SELECT DISTINCT reservation_id, currency FROM done WHERE currency = l.currency) z) AS paid
      FROM done l GROUP BY l.currency),
  -- what customers still owe on the bookings he follows now (owner_id), whatever the period
  owed AS (
    SELECT q.currency, sum(q.due) AS due, sum(q.paid) AS paid, count(DISTINCT q.bk) FILTER (WHERE q.due - q.paid > 0.005) AS bookings
      FROM (SELECT z.currency, coalesce(r.group_id, r.id) AS bk,
                   fin_private.cust_due(r.id, z.currency) AS due, fin_private.cust_paid(r.id, z.currency) AS paid
              FROM public.reservations r LEFT JOIN public.parties pa ON pa.id = r.customer_party_id
              JOIN (SELECT DISTINCT reservation_id, currency::text AS currency FROM public.reservation_line_totals
                     WHERE status <> 'cancelled') z ON z.reservation_id = r.id
             WHERE r.owner_id = _user AND r.status NOT IN ('draft', 'cancelled')
               AND (demo OR NOT coalesce(pa.is_demo, false))) q
     GROUP BY q.currency),
  mine_now AS (
    SELECT coalesce(r.group_id, r.id) AS bk, r.status, b.stage
      FROM public.reservations r LEFT JOIN public.parties pa ON pa.id = r.customer_party_id
      LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
     WHERE r.owner_id = _user AND r.status NOT IN ('draft', 'cancelled', 'completed')
       AND (demo OR NOT coalesce(pa.is_demo, false))),
  acts_all AS (
    SELECT a.kind, a.outcome, (a.created_at AT TIME ZONE 'Africa/Cairo')::date AS day
      FROM public.crm_activities a WHERE a.user_id = _user),
  acts AS (SELECT * FROM acts_all WHERE day BETWEEN d0 AND d1)
  SELECT jsonb_build_object(
    'period', jsonb_build_object('from', _from, 'to', _to, 'demo', demo),
    'data_from', least((SELECT min(day) FROM res_all), (SELECT min(day) FROM acts_all)),
    'profile', jsonb_build_object(
      'id', p.id, 'name', p.full_name, 'email', p.email, 'job_title', p.job_title, 'active', p.is_active,
      'avatar_path', p.avatar_path, 'since', since, 'hire_date', e.hire_date, 'employee_no', e.employee_no,
      'department', e.department, 'status', e.status, 'phone', e.phone,
      'manager', (SELECT full_name FROM public.profiles WHERE id = e.manager_id),
      'roles', coalesce((SELECT jsonb_agg(r.label_ar ORDER BY r.label_ar) FROM public.access_assignments a
                          JOIN public.access_roles r ON r.code = a.role_code WHERE a.user_id = _user), '[]'::jsonb)),
    'crm', jsonb_build_object(
      'calls', (SELECT count(*) FROM acts WHERE kind = 'call'),
      'answered', (SELECT count(*) FROM acts WHERE kind = 'call' AND outcome NOT IN ('no_answer', 'busy', 'wrong_number')),
      'interested', (SELECT count(*) FROM acts WHERE kind = 'call' AND outcome = 'interested'),
      'quotes', (SELECT count(*) FROM acts WHERE kind = 'call' AND outcome = 'quote_sent'),
      'won', (SELECT count(*) FROM acts WHERE kind = 'convert'),
      'outcomes', (SELECT coalesce(jsonb_object_agg(outcome, n), '{}'::jsonb)
                     FROM (SELECT outcome, count(*) n FROM acts WHERE kind = 'call' GROUP BY 1) t),
      'leads_added', (SELECT count(*) FROM public.crm_leads WHERE created_by = _user
                        AND (created_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN d0 AND d1),
      'reasons', (SELECT coalesce(jsonb_agg(jsonb_build_object('reason', lost_reason, 'count', n) ORDER BY n DESC), '[]'::jsonb)
                    FROM (SELECT lost_reason, count(*) n FROM public.crm_leads
                           WHERE owner_id = _user AND stage IN ('lost', 'later') AND lost_reason <> ''
                             AND (coalesce(lost_at, updated_at) AT TIME ZONE 'Africa/Cairo')::date BETWEEN d0 AND d1
                           GROUP BY 1) t),
      'stages', (SELECT coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
                   FROM (SELECT stage, count(*) n FROM public.crm_leads WHERE owner_id = _user GROUP BY 1) t),
      'due', (SELECT count(*) FROM public.crm_leads WHERE owner_id = _user AND stage NOT IN ('won', 'lost') AND next_call_at < now())),
    'bookings', jsonb_build_object(
      'count', (SELECT count(DISTINCT bk) FROM res),
      'done', (SELECT count(DISTINCT bk) FROM res WHERE status = 'completed'),
      'open', (SELECT count(DISTINCT bk) FROM res WHERE status NOT IN ('cancelled', 'completed')),
      'live', (SELECT count(DISTINCT bk) FROM res WHERE status <> 'cancelled'),
      'cancelled', (SELECT count(*) FROM (SELECT bk FROM res GROUP BY bk HAVING bool_and(status = 'cancelled')) z),
      'services', (SELECT count(*) FROM res),
      'services_cancelled', (SELECT count(*) FROM res WHERE status = 'cancelled'),
      'demo', (SELECT count(DISTINCT bk) FROM res WHERE is_demo),
      'customers', (SELECT count(DISTINCT customer_party_id) FROM res WHERE status <> 'cancelled'),
      'following', (SELECT count(DISTINCT bk) FROM mine_now),
      'waiting_supplier', (SELECT count(DISTINCT bk) FROM mine_now WHERE stage = 'hotel_confirmation'),
      'stages', (SELECT coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
                   FROM (SELECT coalesce(b.stage, 'none') stage, count(*) n FROM res
                           LEFT JOIN public.hotel_bookings b ON b.reservation_id = res.id GROUP BY 1) t),
      'kinds', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'currency', currency, 'services', n, 'sold', s,
                                                             'profit', CASE WHEN cost THEN s - c END) ORDER BY s DESC), '[]'::jsonb)
                  FROM (SELECT kind, currency, count(*) n, sum(sell_total) s, sum(cost_total) c FROM live GROUP BY 1, 2) k),
      'money', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'currency', currency, 'sold', sold, 'profit', CASE WHEN cost THEN sold - costs END,
                   'bookings', bookings, 'avg', CASE WHEN bookings > 0 THEN round(sold / bookings, 2) END,
                   'paid', coalesce(paid, 0), 'due', coalesce(due, 0)) ORDER BY sold DESC), '[]'::jsonb) FROM money),
      'kinds_done', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'currency', currency, 'services', n, 'sold', s,
                                                             'profit', CASE WHEN cost THEN s - c END) ORDER BY s DESC), '[]'::jsonb)
                  FROM (SELECT kind, currency, count(*) n, sum(sell_total) s, sum(cost_total) c FROM done GROUP BY 1, 2) k),
      'money_done', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                   'currency', currency, 'sold', sold, 'profit', CASE WHEN cost THEN sold - costs END,
                   'bookings', bookings, 'avg', CASE WHEN bookings > 0 THEN round(sold / bookings, 2) END,
                   'paid', coalesce(paid, 0), 'due', coalesce(due, 0)) ORDER BY sold DESC), '[]'::jsonb) FROM money_done),
      'owed', (SELECT coalesce(jsonb_agg(jsonb_build_object('currency', currency, 'due', due, 'paid', paid,
                                                            'left', due - paid, 'bookings', bookings)), '[]'::jsonb)
                 FROM owed WHERE due - paid > 0.005)),
    'months', coalesce((
      SELECT jsonb_agg(jsonb_build_object('month', mo,
        'calls', (SELECT count(*) FROM acts_all WHERE kind = 'call' AND date_trunc('month', day) = mo),
        'interested', (SELECT count(*) FROM acts_all WHERE kind = 'call' AND outcome = 'interested' AND date_trunc('month', day) = mo),
        'won', (SELECT count(*) FROM acts_all WHERE kind = 'convert' AND date_trunc('month', day) = mo),
        'bookings', (SELECT count(DISTINCT bk) FROM res_all WHERE date_trunc('month', day) = mo),
        'bookings_done', (SELECT count(DISTINCT bk) FROM res_all WHERE status = 'completed' AND date_trunc('month', day) = mo),
        'cancelled', (SELECT count(*) FROM (SELECT bk FROM res_all WHERE date_trunc('month', day) = mo
                                              GROUP BY bk HAVING bool_and(status = 'cancelled')) z),
        'sold', (SELECT coalesce(sum(sell_total), 0) FROM lines_all WHERE currency = 'EGP' AND date_trunc('month', day) = mo),
        'sold_done', (SELECT coalesce(sum(sell_total), 0) FROM lines_all WHERE rstatus = 'completed' AND currency = 'EGP' AND date_trunc('month', day) = mo),
        'profit_done', CASE WHEN cost THEN (SELECT coalesce(sum(sell_total - cost_total), 0) FROM lines_all
                                        WHERE rstatus = 'completed' AND currency = 'EGP' AND date_trunc('month', day) = mo) END,
        'profit', CASE WHEN cost THEN (SELECT coalesce(sum(sell_total - cost_total), 0) FROM lines_all
                                        WHERE currency = 'EGP' AND date_trunc('month', day) = mo) END,
        'present', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND check_in_at IS NOT NULL
                    AND date_trunc('month', work_date) = mo),
        'late', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND coalesce(late_min, 0) > 0
                    AND date_trunc('month', work_date) = mo)) ORDER BY mo DESC)
        FROM generate_series(date_trunc('month', greatest(since, (now() AT TIME ZONE 'Africa/Cairo')::date - interval '23 months')),
                             date_trunc('month', now() AT TIME ZONE 'Africa/Cairo'), interval '1 month') mo), '[]'::jsonb),
    'attendance', jsonb_build_object(
      'days', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND check_in_at IS NOT NULL AND work_date BETWEEN d0 AND d1),
      'late', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND coalesce(late_min, 0) > 0 AND work_date BETWEEN d0 AND d1),
      'late_min', (SELECT coalesce(sum(late_min), 0) FROM public.hr_attendance WHERE user_id = _user AND work_date BETWEEN d0 AND d1),
      'leave_days', (SELECT coalesce(sum(days), 0) FROM public.hr_leave_requests WHERE user_id = _user AND status = 'approved'
                       AND from_date BETWEEN d0 AND d1)),
    'recent', jsonb_build_object(
      'activities', coalesce((
        SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
          SELECT jsonb_build_object('at', a.created_at, 'kind', a.kind, 'outcome', a.outcome, 'note', a.note,
                                    'lead', l.company, 'lead_id', l.id) x
            FROM public.crm_activities a JOIN public.crm_leads l ON l.id = a.lead_id
           WHERE a.user_id = _user ORDER BY a.created_at DESC LIMIT 20) t), '[]'::jsonb),
      'bookings', coalesce((
        SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
          SELECT jsonb_build_object('at', r.created_at, 'id', r.id, 'ref', r.ref, 'status', r.status, 'guest', r.lead_guest,
                                    'customer', pa.name, 'demo', coalesce(pa.is_demo, false)) x
            FROM public.reservations r LEFT JOIN public.parties pa ON pa.id = r.customer_party_id
           WHERE r.created_by = _user AND r.status <> 'draft' AND (demo OR NOT coalesce(pa.is_demo, false))
           ORDER BY r.created_at DESC LIMIT 15) t), '[]'::jsonb)))
  INTO out;
  RETURN out;
END $$;
