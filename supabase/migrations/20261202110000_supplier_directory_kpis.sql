-- Cards on top of «كل الموردين» (owner 2026-12-02, same look as «كل العملاء»): per supplier what we bought from him
-- (cost per currency; `bought_done` = bookings carried out — stage checked_in / completed) for cost viewers only, and
-- `done` = bookings carried out. Guarded text replace in ops_private.supplier_directory(); read-only, nothing else changes.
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
      'owed', CASE WHEN money AND ops_private.can_payables() THEN$x$;
BEGIN
  IF position(a IN src) = 0 THEN RAISE EXCEPTION 'supplier_directory owed text not found'; END IF;
  IF position(a IN substr(src, position(a IN src) + length(a))) > 0 THEN RAISE EXCEPTION 'supplier_directory text not unique'; END IF;
  EXECUTE replace(src, a, b);
END $do$;
