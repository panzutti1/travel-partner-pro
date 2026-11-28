-- «قبل ما يعمل طلب التحويل يشوف العميل دفع كام وعلى كام، اسم الشركة، الشركة دي عليها ديون … بيانات واضحة كفاية إنهم
-- يقدروا ياخدوا قرارات» (owner 2026-11-28). For «مستحقات الدفع», the new transfer request and the GM's approval card:
-- per booking, where its CUSTOMER stands — read-only, nothing stored.
--   booking: total (what he owes on it), paid (confirmed), pending transfers, what he pays the supplier directly,
--            left, the date / way of the rest, late or not;
--   customer: cash / credit (+ limit), everything he owes on all his bookings, an opening debit balance, his
--             balance with us (confirmed, unspent).
CREATE OR REPLACE FUNCTION ops_private.booking_customer_brief(_ids uuid[])
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE out jsonb := '{}'; rec record; cust jsonb := '{}'; k text; cur text; tot numeric;
BEGIN
  IF NOT (public.access_can('finance.view') OR public.access_can('transfer_requests.execute')
          OR public.access_can('transfer_requests.approve') OR public.access_can('hotel_bookings.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  FOR rec IN
    SELECT r.id, r.customer_party_id pid, p.name, p.payment_mode, p.credit_limit, r.customer_due_date, r.customer_pay_way,
           m.currency cur
      FROM public.reservations r
      JOIN public.parties p ON p.id = r.customer_party_id
      CROSS JOIN LATERAL ops_private.hb_money(r.id) m
     WHERE r.id = ANY (coalesce(_ids, '{}')) LIMIT 2000
  LOOP
    cur := rec.cur;
    k := rec.pid::text || ':' || cur;
    IF NOT cust ? k THEN
      SELECT coalesce(sum(owed), 0) INTO tot FROM ops_private.customer_open_dues(rec.pid, cur);
      cust := cust || jsonb_build_object(k, jsonb_build_object(
        'owes_all', round(tot, 2),
        'opening_debt', round(coalesce(fin_private.adj_total(rec.pid, 'customer', cur), 0), 2),
        'balance', round(greatest(coalesce(fin_private.confirmed_credit(rec.pid, cur), 0), 0), 2)));
    END IF;
    out := out || jsonb_build_object(rec.id::text, jsonb_build_object(
      'customer_id', rec.pid, 'customer', rec.name, 'mode', rec.payment_mode, 'credit_limit', rec.credit_limit,
      'currency', cur,
      'total', round(coalesce(fin_private.cust_due(rec.id, cur), 0), 2),
      'paid', round(coalesce(fin_private.cust_paid(rec.id, cur), 0), 2),
      'pending', round(coalesce(fin_private.cust_pending(rec.id, cur), 0), 2),
      'at_supplier', round(coalesce(ops_private.sup_collect_planned(rec.id), 0), 2),
      'due_date', rec.customer_due_date, 'pay_way', rec.customer_pay_way,
      'late', rec.customer_due_date IS NOT NULL AND rec.customer_due_date < ops_private.hb_today()
              AND coalesce(fin_private.cust_due(rec.id, cur), 0) - coalesce(fin_private.cust_paid(rec.id, cur), 0) > 0.005)
      || (cust->k));
  END LOOP;
  RETURN out;
END $function$;

REVOKE ALL ON FUNCTION ops_private.booking_customer_brief(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_customer_brief(uuid[]) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_customer_brief(_ids uuid[])
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$ SELECT ops_private.booking_customer_brief(_ids) $function$;

REVOKE ALL ON FUNCTION public.booking_customer_brief(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_customer_brief(uuid[]) TO authenticated;
