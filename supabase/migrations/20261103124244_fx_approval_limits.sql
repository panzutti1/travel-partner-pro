-- Approval limits are set per currency; a limit in pounds now also covers other currencies at today's rate
-- (so a manager with an EGP limit can approve a dollar document without a separate dollar limit).
CREATE OR REPLACE FUNCTION access_private.access_can_approve(_permission text, _amount numeric, _currency text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT _amount>=0 AND nullif(btrim(_currency),'') IS NOT NULL AND public.access_can(_permission) AND (
  (auth.uid()='bb05656c-e8fd-46cb-ad56-10e4164d2dc2'::uuid AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='system_administrator') AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='general_manager'))
  OR EXISTS(SELECT 1 FROM public.access_approval_limits l WHERE l.user_id=auth.uid() AND l.permission=_permission AND l.currency=_currency AND l.maximum_amount>=_amount)
  OR (_currency <> 'EGP' AND EXISTS(SELECT 1 FROM public.access_approval_limits l WHERE l.user_id=auth.uid() AND l.permission=_permission
        AND l.currency='EGP' AND l.maximum_amount >= _amount * ops_private.fx_rate(_currency, (now() AT TIME ZONE 'Africa/Cairo')::date)))
 )
$function$;
