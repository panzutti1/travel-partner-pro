-- «متابعة التحصيل» redesign (owner 2026-12-05, reference screenshot + prompt): what the new page needs beside
-- `receivables()` (unchanged), read-only, same people (`ops_private.rcv_can`):
-- * every customer's type (`ops_private.customer_segment`, the same one the strategy pages use),
-- * each open booking's creation day and the employee who sold it (coalesce(sold_by, created_by), as everywhere),
-- * confirmed customer collections per customer and currency in a period and in the period just before it
--   (`strat_private.collection_facts`, the executive page's KPI-12 rule: by confirmation day, transfers / cashbox
--   only once confirmed, netting / GM discount / hotel cash / NET accounts out, demo out).
-- Nothing is written.

CREATE OR REPLACE FUNCTION ops_private.receivables_meta(_from date, _to date)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  f date := coalesce(_from, date_trunc('month', (now() AT TIME ZONE 'Africa/Cairo')::date)::date);
  t date := coalesce(_to, (now() AT TIME ZONE 'Africa/Cairo')::date);
  len int;
BEGIN
  IF NOT ops_private.rcv_can() THEN RAISE EXCEPTION 'ليس لديك صلاحية على التحصيل' USING ERRCODE = '42501'; END IF;
  IF t < f THEN RAISE EXCEPTION 'تاريخ البداية بعد النهاية' USING ERRCODE = '22023'; END IF;
  IF t - f > 1830 THEN RAISE EXCEPTION 'الفترة أطول من 5 سنين' USING ERRCODE = '22023'; END IF;
  len := t - f + 1;
  RETURN jsonb_build_object(
    'from', f, 'to', t, 'prev_from', f - len, 'prev_to', f - 1,
    'customers', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'segment', ops_private.customer_segment(c)))
        FROM public.parties c WHERE c.is_customer), '[]'::jsonb),
    'bookings', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
               'id', r.id,
               'created_on', (r.created_at AT TIME ZONE 'Africa/Cairo')::date,
               'seller', coalesce(r.sold_by, r.created_by),
               'seller_name', p.full_name))
        FROM (SELECT DISTINCT o.reservation_id FROM ops_private.rcv_open() o) o
        JOIN public.reservations r ON r.id = o.reservation_id
        LEFT JOIN public.profiles p ON p.id = coalesce(r.sold_by, r.created_by)), '[]'::jsonb),
    'collected', coalesce((
      SELECT jsonb_agg(jsonb_build_object('customer', x.customer, 'currency', x.currency,
                                          'amount', x.now_amt, 'prev', x.prev_amt))
        FROM (SELECT cf.customer, cf.currency,
                     round(sum(cf.amount) FILTER (WHERE cf.day BETWEEN f AND t), 2) AS now_amt,
                     round(sum(cf.amount) FILTER (WHERE cf.day BETWEEN f - len AND f - 1), 2) AS prev_amt
                FROM strat_private.collection_facts() cf
               WHERE cf.state = 'confirmed' AND cf.day BETWEEN f - len AND t
               GROUP BY cf.customer, cf.currency) x), '[]'::jsonb));
END $function$;

REVOKE ALL ON FUNCTION ops_private.receivables_meta(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.receivables_meta(date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.receivables_meta(_from date DEFAULT NULL, _to date DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$ SELECT ops_private.receivables_meta(_from, _to) $function$;

REVOKE ALL ON FUNCTION public.receivables_meta(date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.receivables_meta(date, date) TO authenticated;
