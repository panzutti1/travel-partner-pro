-- Deferred cost-exposure finding (Supabase advisor «security_definer_view», owner 2026-11-30: «ادرس التصليح»):
-- public.reservation_line_totals ran with its owner's rights, so ANY signed-in account (even one with no role)
-- could read every booking line's sell, cost and supplier through the REST API (live check: 34 lines, cost
-- 1,870,450). As an invoker view it follows the reader's own row security: reservations he may see, and cost only
-- with supplier_costs.view (the *_costs tables' rule). The ~60 SECURITY DEFINER functions that read it run as the
-- owner and are unchanged (live check: «القيادة التنفيذية» answer identical before / after).
ALTER VIEW public.reservation_line_totals SET (security_invoker = true);
