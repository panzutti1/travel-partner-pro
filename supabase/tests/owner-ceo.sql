-- Rollback-only regression checks for the explicitly appointed CEO.
BEGIN;
DO $$
BEGIN
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id='bb05656c-e8fd-46cb-ad56-10e4164d2dc2' AND lower(email)='moazwael1997@gmail.com') THEN
  RAISE EXCEPTION 'CEO identity mismatch';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
 IF NOT public.access_can('users.roles') OR NOT public.access_can('supplier_costs.view') THEN
  RAISE EXCEPTION 'CEO does not have all defined access';
 END IF;
 IF NOT public.access_can_approve('transactions.approve',1000000000000,'EGP') THEN
  RAISE EXCEPTION 'CEO approval is incorrectly capped';
 END IF;
 IF public.access_can_approve('transactions.approve',-1,'EGP') OR public.access_can('undefined.permission') THEN
  RAISE EXCEPTION 'CEO access bypasses validation';
 END IF;
 PERFORM set_config('request.jwt.claim.sub','00000000-0000-0000-0000-000000000000',true);
 IF public.access_can('users.roles') OR public.access_can_approve('transactions.approve',1,'EGP') THEN
  RAISE EXCEPTION 'CEO access leaked to unassigned account';
 END IF;
END $$;
ROLLBACK;