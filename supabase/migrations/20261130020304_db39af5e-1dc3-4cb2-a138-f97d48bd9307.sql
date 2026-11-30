CREATE OR REPLACE FUNCTION public.is_active_member()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_active)
$$;
REVOKE EXECUTE ON FUNCTION public.is_active_member() FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_active_member() TO authenticated, service_role;

ALTER POLICY access_permissions_read ON public.access_permissions USING ((select public.is_active_member()));
ALTER POLICY access_roles_read ON public.access_roles USING ((select public.is_active_member()));
ALTER POLICY company_profile_read ON public.company_profile USING ((select public.is_active_member()));
ALTER POLICY "settings read" ON public.company_settings USING ((select public.is_active_member()));
ALTER POLICY fx_rates_read ON public.fx_rates USING ((select public.is_active_member()));
ALTER POLICY fx_settings_read ON public.fx_settings USING ((select public.is_active_member()));
ALTER POLICY hr_holidays_read ON public.hr_holidays USING ((select public.is_active_member()));
ALTER POLICY hr_cycles_read ON public.hr_review_cycles USING ((select public.is_active_member()));
ALTER POLICY service_offers_read ON public.service_offers USING ((select public.is_active_member()));
ALTER POLICY voucher_settings_read ON public.voucher_settings USING ((select public.is_active_member()));
ALTER POLICY voucher_terms_read ON public.voucher_terms USING ((select public.is_active_member()));