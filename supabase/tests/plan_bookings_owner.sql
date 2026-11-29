-- plan target «عدد الحجوزات» per employee (migration 20261129160000): rollback-only.
-- B1 the company count is unchanged and equals «القيادة التنفيذية»; B2 Σ employees = the company (each key once)
DO $t$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; d0 date := date_trunc('month', today)::date;
  co numeric; se numeric;
BEGIN
  PERFORM strat_private.plan_load();
  co := strat_private.plan_actual('bookings', NULL, NULL, d0, today, today);
  IF co <> (strat_private.measure(d0, today, today, false, false)->>'bookings_count')::numeric THEN RAISE EXCEPTION 'B1 %', co; END IF;
  SELECT sum(strat_private.plan_actual('bookings', 'employee', s::text, d0, today, today)) INTO se
    FROM (SELECT DISTINCT seller AS s FROM _pl_lines WHERE seller IS NOT NULL) z;
  IF se <> co THEN RAISE EXCEPTION 'B2 employees % vs company %', se, co; END IF;
  RAISE EXCEPTION 'R:B1,B2 ok | company % employees %', co, se;
END $t$;
