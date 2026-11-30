-- «مؤشرات الأداء» (owner 2026-11-30: «هو ما يشوفش شغل موظفين تانيين، هو بس وشغله بس»): an employee no longer reads
-- his department's team (names, scores, ranks, metrics). `kpi_team` is now for `kpis.view_all` only (GM, system
-- administrator); his own figures stay in `kpi_person` (self or view_all, unchanged).
CREATE OR REPLACE FUNCTION ops_private.kpi_can_see_dept(_dept text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT public.access_can('kpis.view_all')
$function$;
