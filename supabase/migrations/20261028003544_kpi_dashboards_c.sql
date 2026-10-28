-- KPI score: metrics without a target do not count (least() ignores NULLs, so they used to count as 150%).

-- metrics with targets and achievement (%) for one employee/month, plus the success score
CREATE OR REPLACE FUNCTION ops_private.kpi_card(_user uuid, _month date, OUT metrics jsonb, OUT score numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g text := ops_private.kpi_group(ops_private.kpi_dept(_user)); a jsonb := ops_private.kpi_actuals(_user, _month);
BEGIN
  SELECT coalesce(jsonb_agg(jsonb_build_object('key', c.key, 'label', c.label, 'unit', c.unit, 'lower_better', c.lower_better,
           'actual', a -> c.key, 'target', t.target, 'pct', x.pct) ORDER BY c.ord), '[]'),
         round(avg(CASE WHEN x.pct IS NOT NULL THEN least(x.pct, 150) END), 0)
    INTO metrics, score
    FROM ops_private.kpi_catalog() c
    LEFT JOIN public.kpi_targets t ON t.user_id = _user AND t.month = date_trunc('month', _month)::date AND t.metric = c.key
    CROSS JOIN LATERAL (SELECT CASE
        WHEN t.target IS NULL OR jsonb_typeof(a -> c.key) IS DISTINCT FROM 'number' THEN NULL
        WHEN c.lower_better THEN CASE WHEN (a ->> c.key)::numeric <= 0 THEN 150 ELSE round(100 * t.target / (a ->> c.key)::numeric, 0) END
        ELSE round(100 * (a ->> c.key)::numeric / t.target, 0) END AS pct) x
   WHERE c.grp = g;
END $$;
