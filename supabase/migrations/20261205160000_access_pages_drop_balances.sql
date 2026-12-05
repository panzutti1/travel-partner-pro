-- «كشوف الحساب» left «المحاسبة والتقارير» (owner 2026-12-05: «مالهاش لازمة»). The menu and `access_pages` must list
-- the same pages (src/test/access-pages.test.ts), so its row goes, with the ticks on it (only general_manager and
-- system_administrator had it, and both keep statements.view from their own permissions; no employee had it allowed).
-- The page itself stays: «عرض كشف حساب» in «متابعة التحصيل» and the customer accounts links still open it.
DELETE FROM public.access_user_pages WHERE page_key = 'books:/balances';
DELETE FROM public.access_role_pages WHERE page_key = 'books:/balances';
DELETE FROM public.access_pages WHERE key = 'books:/balances';
