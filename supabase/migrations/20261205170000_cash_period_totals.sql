-- «أرصدة الخزائن والحسابات» redesign (owner 2026-12-05, reference screenshot + prompt): money in / out and the number of
-- movements of every account in a period, and in the period of the same length just before it (for the cards'
-- comparison). Read-only, `finance.view` like the page's other reads. Same rule as `cash_account_summary`: a transfer
-- finance hasn't confirmed (`fin_private.mv_pending`) is not counted. Balances still come from the summary, unchanged.

CREATE OR REPLACE FUNCTION fin_private.cash_period(_from date, _to date)
RETURNS TABLE(account_id uuid, inflow numeric, outflow numeric, movements bigint,
              prev_inflow numeric, prev_outflow numeric, prev_movements bigint)
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  f date := coalesce(_from, date_trunc('month', (now() AT TIME ZONE 'Africa/Cairo')::date)::date);
  t date := coalesce(_to, (now() AT TIME ZONE 'Africa/Cairo')::date);
  len int;
BEGIN
  PERFORM fin_private.require('finance.view', 'أرصدة الخزائن تحتاج صلاحية الاطلاع المالي');
  IF t < f THEN RAISE EXCEPTION 'تاريخ البداية بعد النهاية' USING ERRCODE = '22023'; END IF;
  len := t - f + 1;
  RETURN QUERY
  SELECT a.id,
         coalesce(sum(m.amount) FILTER (WHERE m.direction = 1 AND m.movement_date BETWEEN f AND t), 0),
         coalesce(sum(m.amount) FILTER (WHERE m.direction = -1 AND m.movement_date BETWEEN f AND t), 0),
         count(m.id) FILTER (WHERE m.movement_date BETWEEN f AND t),
         coalesce(sum(m.amount) FILTER (WHERE m.direction = 1 AND m.movement_date BETWEEN f - len AND f - 1), 0),
         coalesce(sum(m.amount) FILTER (WHERE m.direction = -1 AND m.movement_date BETWEEN f - len AND f - 1), 0),
         count(m.id) FILTER (WHERE m.movement_date BETWEEN f - len AND f - 1)
    FROM public.cash_accounts a
    LEFT JOIN public.fin_cash_movements m
      ON m.cash_account_id = a.id AND m.movement_date BETWEEN f - len AND t
     AND NOT fin_private.mv_pending(m.document_id)
   GROUP BY a.id;
END $function$;

REVOKE ALL ON FUNCTION fin_private.cash_period(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION fin_private.cash_period(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.fin_cash_period(_from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS TABLE(account_id uuid, inflow numeric, outflow numeric, movements bigint,
              prev_inflow numeric, prev_outflow numeric, prev_movements bigint)
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$ SELECT * FROM fin_private.cash_period(_from, _to) $function$;

REVOKE ALL ON FUNCTION public.fin_cash_period(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.fin_cash_period(date, date) TO authenticated;
