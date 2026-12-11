-- «المركز المالي» tabs العملاء / الموردين (owner 2026-12-11): one line per customer and per supplier for the small tables.
-- READ-ONLY and additive: a new function, nothing existing changes. Same formulas as ops_private.cp_at(today), only grouped
-- by party, so the rows add up to the boxes of the page (checked by supabase/tests/company_position_parties.sql).
--   customer: debt = what he owes on bookings (sell − paid − planned collection) + his opening/additions;
--             credit = his money with us not on a booking (receipts − allocations − refunds); net = debt − credit
--   supplier: owed = bookings that STARTED (check-in) cost − paid − planned collection at supplier + opening/additions;
--             held = our money with him (payments − allocations − refunds) split into insurance + balance; net = held − owed
CREATE OR REPLACE FUNCTION ops_private.company_position_parties() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  te timestamptz := ((today + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
  cust jsonb; sup jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager')
     OR NOT public.access_can('company_position.view') THEN
    RAISE EXCEPTION 'المركز المالي للمدير العام فقط' USING ERRCODE = '42501';
  END IF;

  WITH bk AS (
    SELECT z.cp AS party_id, sum(greatest(z.due - z.paid - z.planned, 0)) AS v FROM (
      SELECT r.customer_party_id AS cp, t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
             (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
               WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
                 AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
             coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned
        FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te
       GROUP BY r.customer_party_id, t.reservation_id, t.currency) z
    GROUP BY z.cp),
  op AS (
    SELECT a.party_id, greatest(sum(a.amount), 0) AS v FROM public.party_adjustments a
     WHERE a.side = 'customer' AND a.currency = 'EGP' AND a.entry_date <= today AND a.cancelled_at IS NULL GROUP BY a.party_id),
  cr AS (
    SELECT x.party_id, greatest(x.c, 0) AS v FROM (
      SELECT d.party_id, sum(CASE d.kind WHEN 'receipt' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
        FROM public.fin_documents d
        LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                            WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
       WHERE d.currency = 'EGP' AND d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
         AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
         AND coalesce(fin_private.transfer_state(d.id), '') NOT IN ('pending', 'rejected')
       GROUP BY d.party_id) x),
  ids AS (SELECT party_id FROM bk UNION SELECT party_id FROM op UNION SELECT party_id FROM cr),
  rows AS (
    SELECT i.party_id, p.name, round(coalesce(bk.v, 0) + coalesce(op.v, 0), 2) AS debt, round(coalesce(cr.v, 0), 2) AS credit
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN bk ON bk.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id LEFT JOIN cr ON cr.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'debt', debt, 'credit', credit,
                                               'net', round(debt - credit, 2)) ORDER BY debt - credit DESC, name), '[]'::jsonb)
    INTO cust FROM rows WHERE debt <> 0 OR credit <> 0;

  WITH ow AS (
    SELECT z.sp AS party_id, sum(greatest(z.cost - z.paid - z.planned, 0)) FILTER (WHERE z.started) AS v FROM (
      SELECT t.supplier_party_id AS sp, t.reservation_id, sum(t.cost_total) AS cost,
             (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
               WHERE a.reservation_id = t.reservation_id AND a.supplier_party_id = t.supplier_party_id AND a.currency = t.currency
                 AND a.side IN ('supplier', 'direct') AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
             CASE WHEN ops_private.pay_supplier(t.reservation_id) = t.supplier_party_id
                  THEN coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) ELSE 0 END AS planned,
             EXISTS (SELECT 1 FROM public.hotel_bookings h WHERE h.reservation_id = t.reservation_id
                        AND h.checked_in_at < te AND h.stage <> 'cancelled') AS started
        FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE t.currency = 'EGP' AND t.supplier_party_id IS NOT NULL AND r.status <> 'draft' AND r.created_at < te
       GROUP BY t.reservation_id, t.supplier_party_id, t.currency
      HAVING NOT bool_or(t.cost_total IS NULL)) z
    GROUP BY z.sp),
  op AS (
    SELECT a.party_id, greatest(sum(a.amount), 0) AS v FROM public.party_adjustments a
     WHERE a.side = 'supplier' AND a.currency = 'EGP' AND a.entry_date <= today AND a.cancelled_at IS NULL GROUP BY a.party_id),
  hd AS (
    SELECT x.party_id, greatest(x.c, 0) AS v FROM (
      SELECT d.party_id, sum(CASE d.kind WHEN 'supplier_payment' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
        FROM public.fin_documents d
        LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                            WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
       WHERE d.currency = 'EGP' AND d.kind IN ('supplier_payment', 'supplier_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
         AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
       GROUP BY d.party_id) x),
  ins AS (
    SELECT p.id AS party_id, sp.insurance AS v FROM public.parties p CROSS JOIN LATERAL ops_private.sup_pools_raw(p.id, 'EGP') sp
     WHERE EXISTS (SELECT 1 FROM public.fin_documents d WHERE d.party_id = p.id AND d.kind = 'supplier_payment')),
  ids AS (SELECT party_id FROM ow UNION SELECT party_id FROM op UNION SELECT party_id FROM hd),
  rows AS (
    SELECT i.party_id, p.name, round(coalesce(ow.v, 0) + coalesce(op.v, 0), 2) AS owed, round(coalesce(hd.v, 0), 2) AS held,
           round(coalesce(ins.v, 0), 2) AS insurance
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN ow ON ow.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id
      LEFT JOIN hd ON hd.party_id = i.party_id LEFT JOIN ins ON ins.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'owed', owed, 'held', held, 'insurance', insurance,
                                               'balance', greatest(held - insurance, 0), 'net', round(held - owed, 2))
                            ORDER BY owed DESC, name), '[]'::jsonb)
    INTO sup FROM rows WHERE owed <> 0 OR held <> 0 OR insurance <> 0;

  RETURN jsonb_build_object('today', today, 'customers', cust, 'suppliers', sup);
END $f$;
REVOKE ALL ON FUNCTION ops_private.company_position_parties() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.company_position_parties() TO authenticated;

CREATE OR REPLACE FUNCTION public.company_position_parties() RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $f$ SELECT ops_private.company_position_parties() $f$;
REVOKE ALL ON FUNCTION public.company_position_parties() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_position_parties() TO authenticated;
