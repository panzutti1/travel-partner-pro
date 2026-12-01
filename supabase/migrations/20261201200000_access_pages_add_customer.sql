-- «إضافة عميل» in the side menu under «العملاء» (owner 2026-12-01: «زي إضافة مورد»). A new menu page gets its row in
-- access_pages and every role that sees it by the old rule gets it (same seeding as 20261201170000_access_pages).
-- Allowing it to an employee brings `customers.create` (the «عميل جديد» form). Additions only.
INSERT INTO public.access_pages(key, grants, show_perms) VALUES
  ('partners:/add-customer', ARRAY['customers.create']::text[], ARRAY['customers.create','hotel_bookings.manage']::text[])
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.access_role_pages(role_code, page_key)
SELECT DISTINCT g.role_code, pg.key
  FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms)
 WHERE pg.key = 'partners:/add-customer'
ON CONFLICT DO NOTHING;
