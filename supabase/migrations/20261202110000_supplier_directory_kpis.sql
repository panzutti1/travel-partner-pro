-- Cards on top of «كل الموردين» (owner 2026-12-02, same look as «كل العملاء»): per supplier what we bought from him
-- (cost per currency; `bought_done` = bookings carried out — stage checked_in / completed) for cost viewers only, and
-- `done` = bookings carried out; what we owe split the same way (`owed_done` on bookings carried out, `owed_open` =
-- opening balances / additions, the rest = bookings not carried out yet; owner: «كل حاجة زي الحجوزات»).
-- Guarded text replaces in ops_private.supplier_directory(); read-only, nothing else changes.
DO $do$
DECLARE src text := pg_get_functiondef('ops_private.supplier_directory()'::regprocedure);
  a text := $x$      'owed', CASE WHEN money AND ops_private.can_payables() THEN$x$;
  b text := $x$      'done', (SELECT count(DISTINCT l.reservation_id) FROM lines l WHERE l.sid = p.id AND l.status <> 'cancelled'
                 AND l.stage IN ('checked_in', 'completed')),
      'bought', CASE WHEN money THEN (SELECT coalesce(jsonb_object_agg(x.currency, x.s), '{}') FROM (
                   SELECT l.currency, round(sum(l.cost_total), 2) s FROM lines l
                    WHERE l.sid = p.id AND l.status <> 'cancelled' AND l.cost_total IS NOT NULL GROUP BY 1) x) END,
      'bought_done', CASE WHEN money THEN (SELECT coalesce(jsonb_object_agg(x.currency, x.s), '{}') FROM (
                   SELECT l.currency, round(sum(l.cost_total), 2) s FROM lines l
                    WHERE l.sid = p.id AND l.status <> 'cancelled' AND l.cost_total IS NOT NULL
                      AND l.stage IN ('checked_in', 'completed') GROUP BY 1) x) END,
      'owed_done', CASE WHEN money AND ops_private.can_payables() THEN (SELECT coalesce(jsonb_object_agg(x.currency, x.s), '{}') FROM (
                   SELECT y.currency, round(sum(y.remaining), 2) s FROM pay y
                    WHERE y.supplier_id = p.id AND y.stage IN ('checked_in', 'completed') GROUP BY 1 HAVING sum(y.remaining) > 0.005) x) END,
      'owed_open', CASE WHEN money AND ops_private.can_payables() THEN (SELECT coalesce(jsonb_object_agg(x.currency, x.s), '{}') FROM (
                   SELECT a.currency::text currency, fin_private.adj_open(p.id, 'supplier', a.currency::text) s
                     FROM (SELECT DISTINCT currency FROM public.party_adjustments
                            WHERE party_id = p.id AND side = 'supplier' AND cancelled_at IS NULL) a) x WHERE x.s > 0.005) END,
      'owed', CASE WHEN money AND ops_private.can_payables() THEN$x$;
  c text := $x$  ), owed AS ($x$;
  d text := $x$  ), pay AS (
    SELECT u.supplier_id, u.currency, u.remaining, u.stage FROM ops_private.supplier_payables() u
     WHERE money AND ops_private.can_payables()
  ), owed AS ($x$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'supplier_directory owed text not found'; END IF;
  IF position(a IN substr(src, position(a IN src) + length(a))) > 0 THEN RAISE EXCEPTION 'supplier_directory text not unique'; END IF;
  IF position(c IN src) = 0 THEN RAISE EXCEPTION 'supplier_directory owed CTE not found'; END IF;
  EXECUTE replace(replace(src, a, b), c, d);
END $do$;
