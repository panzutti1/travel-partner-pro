-- Two general managers (owner 2026-11-19: «momkan 2tnan yakon moder 3am ana w atef»): the unlimited approval
-- stays scoped to verified account UUIDs that also hold both leadership roles — now Moaz Wael and Atef El Beeh.
CREATE OR REPLACE FUNCTION access_private.access_can_approve(_permission text, _amount numeric, _currency text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
 SELECT _amount>=0 AND nullif(btrim(_currency),'') IS NOT NULL AND public.access_can(_permission) AND (
  (auth.uid() IN ('bb05656c-e8fd-46cb-ad56-10e4164d2dc2'::uuid, 'e4902204-e23b-4e4e-b899-d18a0564ec87'::uuid)
   AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='system_administrator')
   AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='general_manager'))
  OR EXISTS(SELECT 1 FROM public.access_approval_limits l WHERE l.user_id=auth.uid() AND l.permission=_permission AND l.currency=_currency AND l.maximum_amount>=_amount)
  OR (_currency <> 'EGP' AND EXISTS(SELECT 1 FROM public.access_approval_limits l WHERE l.user_id=auth.uid() AND l.permission=_permission
        AND l.currency='EGP' AND l.maximum_amount >= _amount * ops_private.fx_rate(_currency, (now() AT TIME ZONE 'Africa/Cairo')::date)))
 )
$function$;
