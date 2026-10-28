-- KPI dashboards (part a): employee photos, demo flags, monthly targets and the KPI catalog.
--
-- * Every employee may have a photo (public `avatars` bucket, path `{user_id}/…`) and a job title.
-- * Demo data is flagged (`is_demo`) on profiles, parties, accommodations and cash accounts so dashboards can
--   show or hide it and it can be archived later without touching real records.
-- * The general manager sets a monthly target per employee and metric (`kpi_targets`); an employee's success
--   score is the average achievement of the metrics that have a target.
-- * Department = the employee's role: sales / operations (bookings), finance, purchasing (contracting),
--   general_manager (management).

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('general_manager','kpis.view_all'), ('general_manager','kpis.manage'),
  ('system_administrator','kpis.view_all'), ('system_administrator','kpis.manage')
ON CONFLICT DO NOTHING;

ALTER TABLE public.profiles ADD COLUMN avatar_path text NOT NULL DEFAULT '' CHECK (length(avatar_path) <= 300);
ALTER TABLE public.profiles ADD COLUMN job_title text NOT NULL DEFAULT '' CHECK (length(job_title) <= 120);
ALTER TABLE public.profiles ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.parties ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.accommodations ADD COLUMN is_demo boolean NOT NULL DEFAULT false;
ALTER TABLE public.cash_accounts ADD COLUMN is_demo boolean NOT NULL DEFAULT false;

-- ---------------------------------------------------------------- photos
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('avatars', 'avatars', true, 3145728, ARRAY['image/jpeg','image/png','image/webp'])
ON CONFLICT (id) DO NOTHING;
CREATE POLICY avatars_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'avatars' AND (split_part(name, '/', 1) = auth.uid()::text OR public.access_can('kpis.manage')));

CREATE FUNCTION ops_private.profile_set_avatar(_user uuid, _path text, _job_title text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE u uuid := coalesce(_user, auth.uid());
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  IF u <> auth.uid() AND NOT public.access_can('kpis.manage') THEN
    RAISE EXCEPTION 'تغيير صورة موظف آخر للمدير العام' USING ERRCODE = '42501';
  END IF;
  IF _path IS NOT NULL AND _path <> '' AND split_part(_path, '/', 1) <> u::text AND _path NOT LIKE 'static:%' THEN
    RAISE EXCEPTION 'مسار الصورة غير صالح' USING ERRCODE = '22023';
  END IF;
  UPDATE public.profiles SET avatar_path = coalesce(_path, avatar_path),
         job_title = CASE WHEN _job_title IS NULL THEN job_title ELSE left(btrim(_job_title), 120) END
   WHERE id = u;
  IF NOT FOUND THEN RAISE EXCEPTION 'الموظف غير موجود' USING ERRCODE = '23503'; END IF;
END $$;

-- ---------------------------------------------------------------- departments & metrics
CREATE FUNCTION ops_private.kpi_dept(_user uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT role_code FROM public.access_assignments
  WHERE user_id = _user AND role_code IN ('sales','operations','finance','purchasing','general_manager')
  ORDER BY array_position(ARRAY['sales','operations','finance','purchasing','general_manager'], role_code)
  LIMIT 1
$$;

-- metric catalog: department group, key, label, unit (count|money|percent|hours), lower is better
CREATE FUNCTION ops_private.kpi_catalog() RETURNS TABLE(grp text, key text, label text, unit text, lower_better boolean, ord int)
LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  VALUES
    ('booking','bookings','عدد الحجوزات','count',false,1),
    ('booking','sales','قيمة المبيعات','money',false,2),
    ('booking','profit','الربح','money',false,3),
    ('booking','collected','المحصَّل','money',false,4),
    ('booking','collection_rate','نسبة التحصيل','percent',false,5),
    ('booking','completed','حجوزات منفذة','count',false,6),
    ('finance','receipts','سندات القبض','money',false,1),
    ('finance','verified','تحويلات تمت مراجعتها','count',false,2),
    ('finance','verify_hours','متوسط زمن المراجعة (ساعة)','hours',true,3),
    ('finance','requests_paid','طلبات تحويل منفذة','count',false,4),
    ('contracting','suppliers','موردون جدد','count',false,1),
    ('contracting','hotels','فنادق جديدة','count',false,2),
    ('contracting','seasons','مواسم أسعار','count',false,3),
    ('management','approvals','قرارات طلبات التحويل','count',false,1),
    ('management','credit_approvals','موافقات تجاوز الائتمان','count',false,2),
    ('management','decision_hours','متوسط زمن القرار (ساعة)','hours',true,3)
$$;

CREATE FUNCTION ops_private.kpi_group(_dept text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _dept WHEN 'sales' THEN 'booking' WHEN 'operations' THEN 'booking' WHEN 'finance' THEN 'finance'
                    WHEN 'purchasing' THEN 'contracting' WHEN 'general_manager' THEN 'management' END
$$;

CREATE TABLE public.kpi_targets (
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  month date NOT NULL CHECK (extract(day FROM month) = 1),
  metric text NOT NULL CHECK (length(metric) <= 40),
  target numeric(14,2) CHECK (target IS NULL OR target > 0),  -- NULL = target cleared
  created_at timestamptz NOT NULL DEFAULT now(), created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(), updated_by uuid,
  PRIMARY KEY (user_id, month, metric)
);
ALTER TABLE public.kpi_targets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.kpi_targets FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.kpi_targets TO authenticated;
GRANT ALL ON public.kpi_targets TO service_role;
CREATE POLICY kpi_targets_read ON public.kpi_targets FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.access_can('kpis.view_all'));
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.kpi_targets FOR EACH ROW EXECUTE FUNCTION md_private.stamp();

CREATE FUNCTION ops_private.kpi_set_target(_user uuid, _month date, _metric text, _target numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE m date := date_trunc('month', _month)::date; g text := ops_private.kpi_group(ops_private.kpi_dept(_user));
BEGIN
  IF NOT public.access_can('kpis.manage') THEN RAISE EXCEPTION 'تحديد الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM ops_private.kpi_catalog() c WHERE c.grp = g AND c.key = _metric) THEN
    RAISE EXCEPTION 'هذا المؤشر لا يخص إدارة الموظف' USING ERRCODE = '22023';
  END IF;
  IF _target IS NOT NULL AND _target < 0 THEN RAISE EXCEPTION 'الهدف لا يكون سالبًا' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.kpi_targets(user_id, month, metric, target)
  VALUES (_user, m, _metric, CASE WHEN _target > 0 THEN round(_target, 2) END)
  ON CONFLICT (user_id, month, metric) DO UPDATE SET target = EXCLUDED.target;
END $$;

-- actual values of one employee for one month (EGP for money)
CREATE FUNCTION ops_private.kpi_actuals(_user uuid, _month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE m0 timestamptz := (date_trunc('month', _month)::date)::timestamp AT TIME ZONE 'Africa/Cairo';
        m1 timestamptz := ((date_trunc('month', _month) + interval '1 month')::date)::timestamp AT TIME ZONE 'Africa/Cairo';
        d0 date := date_trunc('month', _month)::date; d1 date := (date_trunc('month', _month) + interval '1 month')::date;
        g text := ops_private.kpi_group(ops_private.kpi_dept(_user)); out jsonb := '{}';
        due numeric; paid numeric;
BEGIN
  IF g = 'booking' THEN
    WITH mine AS (
      SELECT r.id FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id
      WHERE r.created_by = _user AND r.created_at >= m0 AND r.created_at < m1 AND b.stage <> 'cancelled'),
    lines AS (
      SELECT t.* FROM public.reservation_line_totals t JOIN mine ON mine.id = t.reservation_id
      WHERE t.currency = 'EGP' AND t.status <> 'cancelled')
    SELECT jsonb_build_object(
      'bookings', (SELECT count(*) FROM mine),
      'sales', coalesce((SELECT sum(sell_total) FROM lines), 0),
      'profit', coalesce((SELECT sum(sell_total - coalesce(cost_total, sell_total)) FROM lines), 0),
      'collected', coalesce((SELECT sum(al.amount) FROM public.fin_allocations al
                             JOIN public.fin_documents d ON d.id = al.document_id
                             JOIN public.reservations r ON r.id = al.reservation_id
                             WHERE r.created_by = _user AND al.side IN ('customer','direct') AND al.status = 'active'
                               AND al.currency = 'EGP' AND d.doc_date >= d0 AND d.doc_date < d1), 0),
      'completed', (SELECT count(*) FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
                    WHERE r.created_by = _user AND b.checked_in_at >= m0 AND b.checked_in_at < m1))
    INTO out;
    SELECT coalesce(sum(fin_private.cust_due(r.id, 'EGP')), 0), coalesce(sum(fin_private.cust_paid(r.id, 'EGP')), 0)
      INTO due, paid
      FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id
     WHERE r.created_by = _user AND r.created_at >= m0 AND r.created_at < m1 AND b.stage <> 'cancelled';
    out := out || jsonb_build_object('collection_rate', CASE WHEN due > 0 THEN round(100 * paid / due, 1) ELSE NULL END);
  ELSIF g = 'finance' THEN
    SELECT jsonb_build_object(
      'receipts', coalesce((SELECT sum(amount) FROM public.fin_documents WHERE created_by = _user AND kind = 'receipt'
                            AND status IN ('posted','reversed') AND currency = 'EGP' AND doc_date >= d0 AND doc_date < d1), 0),
      'verified', (SELECT count(*) FROM public.fin_transfer_checks WHERE reviewed_by = _user AND reviewed_at >= m0 AND reviewed_at < m1),
      'verify_hours', (SELECT round(avg(extract(epoch FROM reviewed_at - created_at) / 3600)::numeric, 1) FROM public.fin_transfer_checks
                       WHERE reviewed_by = _user AND reviewed_at >= m0 AND reviewed_at < m1),
      'requests_paid', (SELECT count(*) FROM public.transfer_requests WHERE executed_by = _user AND executed_at >= m0 AND executed_at < m1))
    INTO out;
  ELSIF g = 'contracting' THEN
    SELECT jsonb_build_object(
      'suppliers', (SELECT count(*) FROM public.parties WHERE created_by = _user AND is_supplier AND created_at >= m0 AND created_at < m1),
      'hotels', (SELECT count(*) FROM public.accommodations WHERE created_by = _user AND created_at >= m0 AND created_at < m1),
      'seasons', (SELECT count(*) FROM public.stay_rates WHERE created_by = _user AND created_at >= m0 AND created_at < m1))
    INTO out;
  ELSIF g = 'management' THEN
    SELECT jsonb_build_object(
      'approvals', (SELECT count(*) FROM public.transfer_requests WHERE decided_by = _user AND status <> 'cancelled' AND decided_at >= m0 AND decided_at < m1),
      'credit_approvals', (SELECT count(*) FROM public.hotel_bookings WHERE credit_approved_by = _user AND credit_approved_at >= m0 AND credit_approved_at < m1),
      'decision_hours', (SELECT round(avg(extract(epoch FROM decided_at - created_at) / 3600)::numeric, 1) FROM public.transfer_requests
                         WHERE decided_by = _user AND status <> 'cancelled' AND decided_at >= m0 AND decided_at < m1))
    INTO out;
  END IF;
  RETURN out;
END $$;

-- metrics with targets and achievement (%) for one employee/month, plus the success score
CREATE FUNCTION ops_private.kpi_card(_user uuid, _month date, OUT metrics jsonb, OUT score numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g text := ops_private.kpi_group(ops_private.kpi_dept(_user)); a jsonb := ops_private.kpi_actuals(_user, _month);
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'unit', c.unit, 'lower_better', c.lower_better,
           'actual', a -> c.key, 'target', t.target, 'pct', x.pct) ORDER BY c.ord), '[]'),
         round(avg(least(x.pct, 150)), 0)
    INTO metrics, score
    FROM ops_private.kpi_catalog() c
    LEFT JOIN public.kpi_targets t ON t.user_id = _user AND t.month = date_trunc('month', _month)::date AND t.metric = c.key
    CROSS JOIN LATERAL (SELECT CASE
        WHEN t.target IS NULL OR jsonb_typeof(a -> c.key) IS DISTINCT FROM 'number' THEN NULL
        WHEN c.lower_better THEN CASE WHEN (a ->> c.key)::numeric <= 0 THEN 150 ELSE round(100 * t.target / (a ->> c.key)::numeric, 0) END
        ELSE round(100 * (a ->> c.key)::numeric / t.target, 0) END AS pct) x
   WHERE c.grp = g;
END $$;
