-- «المتبقي» on «كل الحجوزات»: a planned extra covers the debt with no date first (owner 2026-12-19, R26-00097:
-- 16,500 planned at the hotel on a 10,080 hotel part → 6,420 extra + 3,900 transfer debt → the sheet said 20,400).
-- The money already works that way (the extra paid becomes his balance, the auto-offset spends it on the debt);
-- the sheet only needs each booking's debt to net it. Read-only, additions only.

CREATE OR REPLACE FUNCTION ops_private.plan_debts(_ids uuid[])
RETURNS TABLE(reservation_id uuid, debt numeric)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT pl.reservation_id, x.left_
    FROM public.reservation_payment_plans pl
    CROSS JOIN LATERAL (SELECT ops_private.plan_debt_left(pl.reservation_id) AS left_) x
   WHERE pl.reservation_id = ANY(coalesce(_ids, '{}')) AND pl.debt_planned > 0 AND x.left_ > 0
     AND ops_private.res_visible(pl.reservation_id);
END $function$;

REVOKE ALL ON FUNCTION ops_private.plan_debts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.plan_debts(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_plan_debts(_ids uuid[])
RETURNS TABLE(reservation_id uuid, debt numeric)
LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT * FROM ops_private.plan_debts(_ids) $function$;

REVOKE ALL ON FUNCTION public.booking_plan_debts(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_plan_debts(uuid[]) TO authenticated, service_role;
