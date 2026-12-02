-- «كل العملاء والموردين» (owner 2026-12-02): one sheet for both sides, cards on top. Data = the two existing directories;
-- the customers' one adds `owes_done` (what customers still owe on bookings carried out — stage checked_in / completed),
-- so the «لينا» card splits like every other card (owner: «كل حاجة زي الحجوزات»). Read-only guarded text replace.
-- Plus the menu page row (same seeding as the other pages).
DO $mig$
DECLARE def text := pg_get_functiondef('ops_private.customer_directory()'::regprocedure);
        anchor text := '''balance'', greatest(fin_private.confirmed_credit(c.id, c.default_currency), 0),';
BEGIN
  IF position('''owes_done''' IN def) > 0 THEN RETURN; END IF;
  IF position(anchor IN def) = 0 THEN RAISE EXCEPTION 'customer_directory changed: anchor not found'; END IF;
  def := replace(def, anchor,
    '''owes_done'', (SELECT coalesce(jsonb_object_agg(cur, s), ''{}'') FROM (SELECT r.currency cur, sum(greatest(0, r.due - r.paid)) s FROM r WHERE r.party = c.id AND NOT r.cancelled AND r.stage IN (''checked_in'', ''completed'') GROUP BY 1 HAVING sum(greatest(0, r.due - r.paid)) > 0.005) z),
      ' || anchor);
  EXECUTE def;
END $mig$;

INSERT INTO public.access_pages(key, grants, show_perms) VALUES
  ('partners:/partners', ARRAY['customers.view']::text[],
   ARRAY['customers.view','suppliers.view','hotel_bookings.manage','receipts.create','finance.view','hotels.manage']::text[])
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.access_role_pages(role_code, page_key)
SELECT DISTINCT g.role_code, pg.key
  FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms)
 WHERE pg.key = 'partners:/partners'
ON CONFLICT DO NOTHING;
