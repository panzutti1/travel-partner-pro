-- «العهد» in the menu (owner 2026-12-02): page row + roles that see it by the old rule (same seeding as other pages).
INSERT INTO public.access_pages(key, grants, show_perms) VALUES
  ('finance:/custodies', ARRAY['finance.view']::text[],
   ARRAY['transfer_requests.execute','transfer_requests.approve','finance.view']::text[])
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.access_role_pages(role_code, page_key)
SELECT DISTINCT g.role_code, pg.key
  FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms)
 WHERE pg.key = 'finance:/custodies'
ON CONFLICT DO NOTHING;
