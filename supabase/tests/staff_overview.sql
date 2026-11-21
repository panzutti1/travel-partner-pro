-- rollback-only: the employee report counts bookings after grouping, filters demo customers and a period (raises R:ok)
DO $$
DECLARE a jsonb; r jsonb; n jsonb; u uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
BEGIN
  SET LOCAL ROLE authenticated;
  PERFORM set_config('request.jwt.claims', '{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}', true);
  PERFORM set_config('request.jwt.claim.sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', true);
  a := public.staff_overview(u, null, null, true);
  r := public.staff_overview(u, null, null, false);
  n := public.staff_overview(u, current_date + 1, current_date + 2, true);
  RESET ROLE;
  -- bookings ≤ services; grouping matches the table
  IF (a->'bookings'->>'count')::int <> (SELECT count(DISTINCT coalesce(group_id, id)) FROM reservations WHERE created_by = u AND status <> 'draft')
     OR (a->'bookings'->>'services')::int <> (SELECT count(*) FROM reservations WHERE created_by = u AND status <> 'draft') THEN
    RAISE EXCEPTION 'R:count %', a->'bookings';
  END IF;
  -- demo off removes exactly the demo customers' bookings
  IF (a->'bookings'->>'count')::int - (r->'bookings'->>'count')::int <> (a->'bookings'->>'demo')::int
     OR (r->'bookings'->>'demo')::int <> 0 THEN RAISE EXCEPTION 'R:demo'; END IF;
  -- sold = the line totals of live services; avg = sold / live bookings
  IF coalesce((a->'bookings'->'money'->0->>'sold')::numeric, 0) <> coalesce((SELECT sum(t.sell_total) FROM reservation_line_totals t
        JOIN reservations x ON x.id = t.reservation_id WHERE x.created_by = u AND x.status NOT IN ('draft', 'cancelled')
        AND t.status <> 'cancelled' AND t.currency = (a->'bookings'->'money'->0->>'currency')), 0) THEN RAISE EXCEPTION 'R:sold'; END IF;
  -- an empty future period has nothing but the month series and what is "now"
  IF (n->'bookings'->>'count')::int <> 0 OR jsonb_array_length(n->'bookings'->'money') <> 0
     OR (n->'crm'->>'calls')::int <> 0 THEN RAISE EXCEPTION 'R:period %', n->'bookings'; END IF;
  -- the old one-argument call still answers
  IF (public.staff_overview(u)->'bookings'->>'count') IS NULL THEN RAISE EXCEPTION 'R:old'; END IF;
  RAISE EXCEPTION 'R:ok';
END $$;
