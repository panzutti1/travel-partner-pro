-- «حطيت كريدت لحد 200,000 وعملت عليه 50,000 (رصيد افتتاحي) … المفروض اللي اتبقى من الكريدت 150,000 … وال50,000 دي
-- تروح على التحصيل» (owner 2026-11-29). A customer's opening balance / manual addition owed to us is a debt like a
-- booking's: it takes from his credit limit until he pays it, and finance sees it in «التحصيل». Paying it = a deposit
-- on the customer (an unallocated receipt nets against it — fin_private.confirmed_credit), so the limit comes back
-- by itself.

-- what is still owed of his opening balance / additions (the part his unallocated money doesn't cover)
CREATE OR REPLACE FUNCTION ops_private.customer_adj_owed(_party uuid, _currency text)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT round(a.adj - least(a.adj, greatest(fin_private.confirmed_credit_raw(_party, _currency), 0)), 2)
    FROM (SELECT coalesce(fin_private.adj_total(_party, 'customer', _currency), 0) AS adj) a
$function$;
REVOKE ALL ON FUNCTION ops_private.customer_adj_owed(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_adj_owed(uuid, text) TO authenticated;

-- the credit used = his open bookings + what he still owes of the opening balance
CREATE OR REPLACE FUNCTION ops_private.credit_used(_party uuid, _currency text, _exclude uuid DEFAULT NULL)
RETURNS numeric
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT coalesce((
    SELECT sum(greatest(m.due - m.paid, 0))
    FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
    CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
    WHERE r.customer_party_id = _party AND m.currency = _currency
      AND b.stage IN ('hotel_confirmation','confirmed','checked_in')
      AND (_exclude IS NULL OR b.reservation_id <> _exclude)), 0)
    + ops_private.customer_adj_owed(_party, _currency)
$function$;

DO $mig$
DECLARE d text; n text;
BEGIN
  -- check-in coverage on credit: the same
  d := pg_get_functiondef('ops_private.checkin_coverage(uuid,jsonb)'::regprocedure);
  n := replace(d, 'credit_start := greatest(coalesce(cust.credit_limit, 0) - exposure, 0);',
                  'exposure := exposure + ops_private.customer_adj_owed(cust.id, cur);
    credit_start := greatest(coalesce(cust.credit_limit, 0) - exposure, 0);');
  IF n = d THEN RAISE EXCEPTION 'checkin_coverage: anchor not found'; END IF;
  EXECUTE n;
  -- the customer position on «مستحقات الدفع»: what is still owed of the opening balance, not its full amount
  d := pg_get_functiondef('ops_private.booking_customer_brief(uuid[])'::regprocedure);
  n := replace(d, $a$'opening_debt', round(coalesce(fin_private.adj_total(rec.pid, 'customer', cur), 0), 2)$a$,
                  $a$'opening_debt', ops_private.customer_adj_owed(rec.pid, cur)$a$);
  IF n = d THEN RAISE EXCEPTION 'booking_customer_brief: anchor not found'; END IF;
  EXECUTE n;
END $mig$;

-- «التحصيل»: customers who still owe an opening balance / addition
CREATE OR REPLACE FUNCTION ops_private.customer_opening_dues()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.access_can('receipts.create') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
             'customer_id', p.id, 'customer', p.name, 'currency', x.cur, 'mode', p.payment_mode,
             'credit_limit', CASE WHEN p.payment_mode = 'credit' THEN coalesce(p.credit_limit, 0) END,
             'total', x.total, 'owed', ops_private.customer_adj_owed(p.id, x.cur),
             'since', x.since, 'reasons', x.reasons)
           ORDER BY ops_private.customer_adj_owed(p.id, x.cur) DESC)
      FROM (SELECT a.party_id, a.currency::text AS cur, sum(a.amount) AS total, min(a.entry_date) AS since,
                   string_agg(DISTINCT a.reason, ' · ') AS reasons
              FROM public.party_adjustments a
             WHERE a.side = 'customer' AND a.cancelled_at IS NULL
             GROUP BY 1, 2) x
      JOIN public.parties p ON p.id = x.party_id
     WHERE ops_private.customer_adj_owed(p.id, x.cur) > 0.005), '[]'::jsonb);
END $function$;
REVOKE ALL ON FUNCTION ops_private.customer_opening_dues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_opening_dues() TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_opening_dues()
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.customer_opening_dues() $function$;
REVOKE ALL ON FUNCTION public.customer_opening_dues() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_opening_dues() TO authenticated;
