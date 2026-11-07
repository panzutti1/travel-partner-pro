-- Production owner bootstrap: skipped on a fresh database where that account doesn't exist.
DO $$
DECLARE owner_id uuid;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM auth.users WHERE lower(email)='moazwael1997@gmail.com') THEN RETURN; END IF;
 SELECT id INTO STRICT owner_id FROM auth.users WHERE lower(email)='moazwael1997@gmail.com';
 IF owner_id <> 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'::uuid THEN RAISE EXCEPTION 'Owner identity mismatch'; END IF;
 UPDATE public.profiles SET is_active=true WHERE id=owner_id;
 IF NOT FOUND THEN RAISE EXCEPTION 'Owner profile missing'; END IF;
 INSERT INTO public.access_assignments(user_id,role_code) VALUES(owner_id,'system_administrator'),(owner_id,'general_manager') ON CONFLICT DO NOTHING;
 INSERT INTO public.access_permissions(role_code,permission) SELECT DISTINCT 'system_administrator',permission FROM public.access_permissions ON CONFLICT DO NOTHING;
 INSERT INTO public.audit_log(actor_id,action,entity,entity_id,details) VALUES(owner_id,'owner_ceo_access_granted','profile',owner_id,jsonb_build_object('roles',jsonb_build_array('system_administrator','general_manager'),'scope','defined permissions; quarantined modules remain blocked','approval_limit','unlimited for verified owner'));
END $$;
CREATE OR REPLACE FUNCTION access_private.access_can_approve(_permission text,_amount numeric,_currency text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public AS $$
 SELECT _amount>=0 AND nullif(btrim(_currency),'') IS NOT NULL AND public.access_can(_permission) AND (
  (auth.uid()='bb05656c-e8fd-46cb-ad56-10e4164d2dc2'::uuid AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='system_administrator') AND EXISTS(SELECT 1 FROM public.access_assignments WHERE user_id=auth.uid() AND role_code='general_manager'))
  OR EXISTS(SELECT 1 FROM public.access_approval_limits l WHERE l.user_id=auth.uid() AND l.permission=_permission AND l.currency=_currency AND l.maximum_amount>=_amount)
 )
$$;
REVOKE ALL ON FUNCTION access_private.access_can_approve(text,numeric,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION access_private.access_can_approve(text,numeric,text) TO authenticated,service_role;
DO $$
DECLARE previous_sub text := current_setting('request.jwt.claim.sub',true);
BEGIN
 IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id='bb05656c-e8fd-46cb-ad56-10e4164d2dc2') THEN RETURN; END IF;
 PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
 IF NOT public.access_can('users.roles') OR NOT public.access_can('supplier_costs.view') OR NOT public.access_can_approve('transactions.approve',1000000000000,'EGP') THEN RAISE EXCEPTION 'CEO full access assertion failed'; END IF;
 IF public.access_can_approve('transactions.approve',-1,'EGP') OR public.access_can_approve('transactions.approve',1,'') OR public.access_can('undefined.permission') THEN RAISE EXCEPTION 'CEO safeguards assertion failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 IF public.access_can('users.roles') OR public.access_can_approve('transactions.approve',1,'EGP') THEN RAISE EXCEPTION 'Unassigned user access assertion failed'; END IF;
 PERFORM set_config('request.jwt.claim.sub',coalesce(previous_sub,''),true);
END $$;