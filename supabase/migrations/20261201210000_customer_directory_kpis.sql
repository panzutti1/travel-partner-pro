-- «كل العملاء»: totals on top of the sheet (owner 2026-12-01). The directory adds, per customer, what the cards need:
--   sold_done  = sales of bookings already carried out (stage checked_in / completed — nothing can change them any more);
--                the rest of `sold` (live bookings) is the «متوقعة» part
--   done       = bookings carried out;   cancelled = cancelled bookings
-- Read-only, additions only: the function body gets three keys before 'balance' (guarded text replace).
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.customer_directory()'::regprocedure);
        anchor text := '''balance'', greatest(fin_private.confirmed_credit(c.id, c.default_currency), 0),';
BEGIN
  IF position('''sold_done''' IN def) > 0 THEN RETURN; END IF;
  IF position(anchor IN def) = 0 THEN RAISE EXCEPTION 'customer_directory changed: anchor not found'; END IF;
  def := replace(def, anchor,
    '''sold_done'', (SELECT coalesce(jsonb_object_agg(cur, s), ''{}'') FROM (SELECT r.currency cur, sum(r.due) s FROM r WHERE r.party = c.id AND NOT r.cancelled AND r.stage IN (''checked_in'', ''completed'') GROUP BY 1) z),
      ''done'', (SELECT count(DISTINCT r.id) FROM r WHERE r.party = c.id AND NOT r.cancelled AND r.stage IN (''checked_in'', ''completed'')),
      ''cancelled'', (SELECT count(DISTINCT r.id) FROM r WHERE r.party = c.id AND r.cancelled),
      ' || anchor);
  EXECUTE def;
END $mig$;
