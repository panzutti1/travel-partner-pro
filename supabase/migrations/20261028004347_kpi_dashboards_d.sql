-- KPI team list: a department tab shows only that department (sales and operations share metrics, not people).

-- one department's employees with their metrics and score for a month
CREATE OR REPLACE FUNCTION ops_private.kpi_team(_dept text, _month date, _demo boolean) RETURNS TABLE(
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
    WHERE (_dept IS NULL AND pe.d IS NOT NULL) OR pe.d = _dept)
  SELECT s.id, s.full_name, s.avatar_path, s.job_title, s.d, s.is_demo, s.metrics, s.score,
         (rank() OVER (ORDER BY s.score DESC NULLS LAST))::int
  FROM scored s
  ORDER BY s.score DESC NULLS LAST, s.full_name;
END $$;
