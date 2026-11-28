-- «مكافأة / خصم لموظف مع كتابة السبب — اللي يقدر يعمل كده المدير العام بس» (owner 2026-11-28).
-- A bonus or a deduction entered by hand (from «الموارد البشرية» or «المرتبات») needs payroll.approve — the
-- general manager. Unchanged: allowances (بدل) stay with whoever runs payroll (finance), and the deductions
-- «حضور → مرتبات» computes from attendance keep going through ops_private.payroll_adjust directly, so finance can
-- still apply them. The reason was already required.

CREATE OR REPLACE FUNCTION ops_private.payroll_adjust_by_hand(_user uuid, _month date, _kind text, _amount numeric,
  _reason text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF _kind IN ('bonus', 'deduction') AND NOT public.access_can('payroll.approve') THEN
    RAISE EXCEPTION 'المكافأة والخصم للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.payroll_adjust(_user, _month, _kind, _amount, _reason);
END $function$;

REVOKE ALL ON FUNCTION ops_private.payroll_adjust_by_hand(uuid, date, text, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.payroll_adjust_by_hand(uuid, date, text, numeric, text) TO authenticated;

-- the app's entry point now goes through the check
CREATE OR REPLACE FUNCTION public.payroll_adjust(_user uuid, _month date, _kind text, _amount numeric, _reason text)
RETURNS uuid
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.payroll_adjust_by_hand(_user, _month, _kind, _amount, _reason) $function$;

-- cancelling one is the same power: a bonus / deduction entered by hand is cancelled by the general manager only
-- (the attendance ones — reason «حضور: …» — stay with finance, like applying them)
DO $mig$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('ops_private.payroll_adjust_cancel(uuid)'::regprocedure);
  n := replace(d, $a$  UPDATE public.payroll_adjustments SET cancelled_at = now()$a$,
$a$  IF pa.kind IN ('bonus', 'deduction') AND pa.reason NOT LIKE 'حضور:%' AND NOT public.access_can('payroll.approve') THEN
    RAISE EXCEPTION 'إلغاء المكافأة أو الخصم للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  UPDATE public.payroll_adjustments SET cancelled_at = now()$a$);
  IF n = d THEN RAISE EXCEPTION 'payroll_adjust_cancel: anchor not found'; END IF;
  EXECUTE n;
END $mig$;
