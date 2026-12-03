-- «أرصدة العملاء والائتمان» left the side menu (owner 2026-12-03: «ممكن نشيل الصفحة دي مالهاش لازمة»). The menu and
-- `access_pages` must list the same pages (src/test/access-pages.test.ts), so its row goes, with the roles' ticks on it.
-- No permission is lost: every role that had it ticked keeps finance.view from its own permissions or another ticked
-- page (checked 2026-12-03: reservations_manager also has «الشيكات», «إيصالات…», «تحصيل الحجوزات»). The page itself
-- stays reachable from the «over the credit limit» links. Nothing else changes.
DELETE FROM public.access_user_pages WHERE page_key = 'finance:/customer-accounts';
DELETE FROM public.access_role_pages WHERE page_key = 'finance:/customer-accounts';
DELETE FROM public.access_pages WHERE key = 'finance:/customer-accounts';
