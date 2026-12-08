-- Profit per booking on the customer page (owner 2026-12-08: «اعمل migration الأول» — the «من / إلى» filter needs the
-- realized profit of the period's bookings; until now only the per-currency totals carried it). Read-only: the outer
-- `ops_private.customer_profile` adds `profit` (all its live lines: sell − cost) and `profit_realized` (lines whose
-- service started, `line_sdate` ≤ today — the same rule as `stats.money[].profit_realized`) to each booking, for
-- `supplier_costs.view` only (the rule of the money totals). Cancelled bookings get none. Guarded text replace.
DO $mig$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('ops_private.customer_profile(uuid)'::regprocedure);
  n := replace(d, $old$  RETURN jsonb_set(x, '{stats,money}', out);$old$, $new$  IF money THEN
    x := jsonb_set(x, '{bookings}', (
      SELECT coalesce(jsonb_agg(b || CASE WHEN coalesce((b->>'cancelled')::boolean, false) THEN '{}'::jsonb ELSE (
               SELECT jsonb_build_object(
                        'profit', round(coalesce(sum(t.sell_total - t.cost_total), 0), 2),
                        'profit_realized', round(coalesce(sum(t.sell_total - t.cost_total)
                          FILTER (WHERE ops_private.line_sdate(t.line_kind, t.line_id) <= ops_private.ledger_today()), 0), 2))
                 FROM public.reservation_line_totals t
                WHERE t.reservation_id = (b->>'reservation_id')::uuid AND t.status <> 'cancelled') END ORDER BY o), '[]')
        FROM jsonb_array_elements(coalesce(x->'bookings', '[]')) WITH ORDINALITY e(b, o)));
  END IF;
  RETURN jsonb_set(x, '{stats,money}', out);$new$);
  IF n = d THEN RAISE EXCEPTION 'customer_profile: anchor not found'; END IF;
  EXECUTE n;
END $mig$;
