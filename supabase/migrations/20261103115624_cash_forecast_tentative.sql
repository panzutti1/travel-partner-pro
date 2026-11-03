-- cash_forecast: mark money from provisional bookings (not confirmed yet) so the page can leave it out.
DO $$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.cash_forecast(int)'::regprocedure);
  fixed := replace(def,
    $a$'late', o.start_date < today AND pr.d IS NULL, 'promised', pr.d IS NOT NULL, 'id', o.reservation_id))$a$,
    $b$'late', o.start_date < today AND pr.d IS NULL, 'promised', pr.d IS NOT NULL, 'id', o.reservation_id,
             'tentative', o.status = 'pending_confirmation'))$b$);
  IF fixed = def THEN RAISE EXCEPTION 'cash_forecast: customer item not found'; END IF;
  EXECUTE fixed;
END $$;
