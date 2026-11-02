-- Staff names for picking a cashbox custodian (مسؤول الخزنة), and setting it.
CREATE OR REPLACE FUNCTION ops_private.staff_pick()
RETURNS TABLE(id uuid, full_name text) LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('cash_accounts.manage') OR public.access_can('users.view')) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY SELECT p.id, p.full_name FROM public.profiles p
    WHERE EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id) AND NOT coalesce(p.is_demo, false)
    ORDER BY p.full_name;
END $$;

CREATE OR REPLACE FUNCTION ops_private.cash_account_set_custodian(_account uuid, _user uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('cash_accounts.manage') THEN RAISE EXCEPTION 'إدارة الخزن للحسابات' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.cash_accounts WHERE id = _account AND kind = 'cashbox') THEN
    RAISE EXCEPTION 'مسؤول الخزنة للخزن بس' USING ERRCODE = '23514';
  END IF;
  IF _user IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = _user) THEN
    RAISE EXCEPTION 'الموظف غير موجود' USING ERRCODE = '23503';
  END IF;
  UPDATE public.cash_accounts SET custodian_id = _user WHERE id = _account;
END $$;

CREATE OR REPLACE FUNCTION public.staff_pick() RETURNS TABLE(id uuid, full_name text) LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT * FROM ops_private.staff_pick() $$;
CREATE OR REPLACE FUNCTION public.cash_account_set_custodian(_account uuid, _user uuid) RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.cash_account_set_custodian(_account, _user) $$;
REVOKE ALL ON FUNCTION ops_private.staff_pick(), ops_private.cash_account_set_custodian(uuid, uuid),
  public.staff_pick(), public.cash_account_set_custodian(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.staff_pick(), ops_private.cash_account_set_custodian(uuid, uuid),
  public.staff_pick(), public.cash_account_set_custodian(uuid, uuid) TO authenticated;
