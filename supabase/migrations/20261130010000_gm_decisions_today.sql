-- «مركز الموافقات» (owner 2026-11-30): the card «تمت الموافقة اليوم» = what the signed-in general manager approved
-- today (Cairo), and yesterday for the comparison. Read-only: counts decisions already recorded by the existing
-- workflows (decided_by / decided_at, reviewed_by / reviewed_at, approved_by / approved_at); changes nothing.
CREATE OR REPLACE FUNCTION ops_private.gm_decisions_today()
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE me uuid := auth.uid(); d0 date := (now() AT TIME ZONE 'Africa/Cairo')::date; out jsonb := '{}';
        dd date; n int; r int;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  FOREACH dd IN ARRAY ARRAY[d0, d0 - 1] LOOP
    WITH x(ok, at) AS (
      SELECT status IN ('approved', 'executed'), decided_at FROM public.transfer_requests WHERE decided_by = me
      UNION ALL SELECT status = 'confirmed', reviewed_at FROM public.fin_transfer_checks WHERE reviewed_by = me AND status <> 'pending'
      UNION ALL SELECT status = 'accepted', decided_at FROM public.supplier_bill_lines WHERE decided_by = me
      UNION ALL SELECT status = 'approved', decided_at FROM public.price_approvals WHERE decided_by = me AND status IN ('approved', 'rejected')
      UNION ALL SELECT true, decided_at FROM public.cancellation_settlements WHERE decided_by = me AND status = 'done'
      UNION ALL SELECT true, decided_at FROM public.booking_overpaid WHERE decided_by = me AND status <> 'pending'
      UNION ALL SELECT status = 'approved', decided_at FROM public.checkin_exception_requests WHERE decided_by = me AND status IN ('approved', 'rejected')
      UNION ALL SELECT status = 'approved', decided_at FROM public.room_noshow_requests WHERE decided_by = me AND status <> 'pending'
      UNION ALL SELECT status = 'approved', decided_at FROM public.room_early_exit_requests WHERE decided_by = me AND status <> 'pending'
      UNION ALL SELECT status = 'approved', decided_at FROM public.hr_leave_requests WHERE decided_by = me AND status IN ('approved', 'rejected')
      UNION ALL SELECT true, approved_at FROM public.budgets WHERE approved_by = me AND approved_at IS NOT NULL
    )
    SELECT count(*) FILTER (WHERE ok), count(*) FILTER (WHERE NOT ok) INTO n, r
      FROM x WHERE at IS NOT NULL AND (at AT TIME ZONE 'Africa/Cairo')::date = dd;
    out := out || jsonb_build_object(CASE WHEN dd = d0 THEN 'today' ELSE 'yesterday' END, n,
                                     CASE WHEN dd = d0 THEN 'rejected_today' ELSE 'rejected_yesterday' END, r);
  END LOOP;
  RETURN out;
END $function$;

CREATE OR REPLACE FUNCTION public.gm_decisions_today()
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $function$ SELECT ops_private.gm_decisions_today() $function$;
REVOKE ALL ON FUNCTION public.gm_decisions_today() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.gm_decisions_today() TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.gm_decisions_today() TO authenticated;
