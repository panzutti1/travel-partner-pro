-- «Corporate (B2B)» menu pages (owner 2026-12-20). A new menu page gets its row in access_pages and every role that
-- sees it by the old rule gets it (same seeding as 20261201170000_access_pages). Additions only.
INSERT INTO public.access_pages(key, grants, show_perms) VALUES
  ('corp:/corporate-b2b', ARRAY['corporate.manage']::text[], ARRAY['corporate.manage']::text[]),
  ('corp:/corporate-b2b-add', ARRAY['corporate.manage']::text[], ARRAY['corporate.manage']::text[]),
  ('corp:/corporate-b2b-settings', ARRAY['corporate.manage']::text[], ARRAY['corporate.manage']::text[])
ON CONFLICT (key) DO NOTHING;

INSERT INTO public.access_role_pages(role_code, page_key)
SELECT DISTINCT g.role_code, pg.key
  FROM public.access_pages pg JOIN public.access_permissions g ON g.permission = ANY (pg.show_perms)
 WHERE pg.key IN ('corp:/corporate-b2b', 'corp:/corporate-b2b-add', 'corp:/corporate-b2b-settings')
ON CONFLICT DO NOTHING;
