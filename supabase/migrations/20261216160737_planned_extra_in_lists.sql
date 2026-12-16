-- The planned extra on the lists (owner 2026-12-16: «حجز 10,000 وعملت إنه يدفع 14,000 … المتبقي يبقى 14,000 مش
-- 10,000» in «كل الحجوزات», the summary, كشف الوصول / التسكين and the rooming sheet sent to the supplier, which shows
-- the whole amount to collect there). Read-only: the extra stays apart on the plan (20261215220642_planned_extra) and
-- the accounts keep the booking's price until it is paid. Additions + one guarded text replace.

-- what is still expected above the booking, per service (only those with some left)
CREATE OR REPLACE FUNCTION ops_private.plan_extras(_ids uuid[])
RETURNS TABLE(reservation_id uuid, extra numeric, way text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT pl.reservation_id, x.left_, pl.extra_way
    FROM public.reservation_payment_plans pl
    CROSS JOIN LATERAL (SELECT ops_private.plan_extra_left(pl.reservation_id) AS left_) x
   WHERE pl.reservation_id = ANY(coalesce(_ids, '{}')) AND pl.extra_planned > 0 AND x.left_ > 0
     AND ops_private.res_visible(pl.reservation_id);
END $$;
REVOKE ALL ON FUNCTION ops_private.plan_extras(uuid[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION ops_private.plan_extras(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_plan_extras(_ids uuid[])
RETURNS TABLE(reservation_id uuid, extra numeric, way text)
LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT * FROM ops_private.plan_extras(_ids) $$;
REVOKE ALL ON FUNCTION public.booking_plan_extras(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_plan_extras(uuid[]) TO authenticated;

-- كشف الوصول / التسكين: the extra still expected and how it is paid
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  out := replace(src, $a$      'on_arrival', coalesce(pl.arrival_amount, 0), 'arrival_account', aa.name,$a$,
    $b$      'on_arrival', coalesce(pl.arrival_amount, 0), 'arrival_account', aa.name,
      'extra', CASE WHEN coalesce(pl.extra_planned, 0) > 0 THEN ops_private.plan_extra_left(r.id) ELSE 0 END,
      'extra_way', pl.extra_way,$b$);
  IF out = src THEN RAISE EXCEPTION 'booking_manifest changed'; END IF;
  EXECUTE out;
END $patch$;
