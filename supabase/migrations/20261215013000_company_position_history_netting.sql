-- «المقاصة» on the history of «المركز المالي» (owner 2026-12-15: «نعملها هي كمان بعد المقاصة عشان ما نتلغبطش»).
-- For a past day: what each customer owed (started bookings left + opening / additions) against his money with us
-- (free credit + prepaid on bookings not started), the same rules as `cp_at` but per customer, and returns the sum
-- of min(owed, money) = the amount the overview's netting takes off BOTH sides that day. READ-ONLY; `cp_at` and every
-- other function are unchanged.
CREATE OR REPLACE FUNCTION ops_private.cp_cust_offset_at(_d date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  WITH te AS (SELECT ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo') AS te),
  z AS (
    SELECT r.customer_party_id AS pid, t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
           (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a, te
             WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
               AND a.created_at < te.te AND (a.released_at IS NULL OR a.released_at >= te.te)) AS paid,
           coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned,
           bool_and(t.status = 'cancelled') AS all_canc,
           (coalesce(min(ops_private.line_start(t.line_kind, t.line_id)) FILTER (WHERE t.status <> 'cancelled'), _d) <= _d
            OR EXISTS (SELECT 1 FROM public.hotel_bookings h, te WHERE h.reservation_id = t.reservation_id AND h.checked_in_at < te.te AND h.stage <> 'cancelled')
            OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra, te WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in' AND ra.marked_at < te.te)) AS started
      FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id, te
     WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te.te
     GROUP BY r.customer_party_id, t.reservation_id, t.currency),
  bk AS (
    SELECT pid,
           sum(CASE WHEN all_canc OR started THEN greatest(due - paid - planned, 0) ELSE 0 END) AS bk,
           sum(CASE WHEN all_canc THEN greatest(paid - due, 0) WHEN started THEN 0 ELSE paid END) AS prepaid
      FROM z GROUP BY pid),
  op AS (
    SELECT a.party_id AS pid, sum(a.amount) AS v FROM public.party_adjustments a, te
     WHERE a.side = 'customer' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te.te)
     GROUP BY a.party_id),
  cr AS (
    SELECT d.party_id AS pid, greatest(sum(CASE d.kind WHEN 'receipt' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END), 0) AS v
      FROM public.fin_documents d CROSS JOIN te
      LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                          WHERE a.document_id = d.id AND a.created_at < te.te AND (a.released_at IS NULL OR a.released_at >= te.te)) al ON true
     WHERE d.currency = 'EGP' AND d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te.te
       AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te.te)
       AND coalesce(fin_private.transfer_state(d.id), '') NOT IN ('pending', 'rejected')
     GROUP BY d.party_id),
  p AS (
    SELECT coalesce(bk.bk, 0) + greatest(coalesce(op.v, 0), 0) AS debt, coalesce(cr.v, 0) + coalesce(bk.prepaid, 0) AS credit
      FROM bk FULL JOIN op ON op.pid = bk.pid FULL JOIN cr ON cr.pid = coalesce(bk.pid, op.pid))
  SELECT round(coalesce(sum(greatest(least(debt, credit), 0)), 0), 2) FROM p
$f$;
REVOKE ALL ON FUNCTION ops_private.cp_cust_offset_at(date) FROM PUBLIC, anon, authenticated;

-- Suppliers the same way: per supplier on that day, what we owe him (`cp_sup_at`'s rule: started bookings − paid −
-- planned at supplier + opening) against our money with him that is NOT insurance (unallocated payments − the
-- insurance as of that day, `sup_pools_raw`'s rule with dates). Insurance is never netted (as on the overview today).
CREATE OR REPLACE FUNCTION ops_private.cp_sup_offset_at(_d date) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  WITH te AS (SELECT ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo') AS te),
  ln AS (
    SELECT t.reservation_id, t.supplier_party_id AS sp, sum(t.cost_total) AS cost, bool_or(t.cost_total IS NULL) AS nocost,
           (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a, te
             WHERE a.reservation_id = t.reservation_id AND a.supplier_party_id = t.supplier_party_id AND a.currency = t.currency
               AND a.side IN ('supplier', 'direct') AND a.created_at < te.te AND (a.released_at IS NULL OR a.released_at >= te.te)) AS paid,
           CASE WHEN ops_private.pay_supplier(t.reservation_id) = t.supplier_party_id
                THEN coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) ELSE 0 END AS planned,
           (EXISTS (SELECT 1 FROM public.hotel_bookings h, te WHERE h.reservation_id = t.reservation_id AND h.checked_in_at < te.te AND h.stage <> 'cancelled')
            OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra, te WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in' AND ra.marked_at < te.te)) AS started
      FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id, te
     WHERE t.currency = 'EGP' AND t.supplier_party_id IS NOT NULL AND r.status <> 'draft' AND r.created_at < te.te
     GROUP BY t.reservation_id, t.supplier_party_id, t.currency),
  per AS (SELECT sp, coalesce(sum(CASE WHEN started THEN cost - paid - planned ELSE -paid END) FILTER (WHERE NOT nocost), 0) AS v FROM ln GROUP BY sp),
  op AS (SELECT a.party_id, sum(a.amount) AS v FROM public.party_adjustments a, te
          WHERE a.side = 'supplier' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te.te)
          GROUP BY a.party_id),
  live AS (SELECT d.* FROM public.fin_documents d, te
            WHERE d.currency = 'EGP' AND d.status IN ('posted', 'reversed') AND d.posted_at < te.te
              AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te.te)),
  pool AS (SELECT d.party_id, sum(CASE d.kind WHEN 'supplier_payment' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
             FROM live d CROSS JOIN te
             LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                                 WHERE a.document_id = d.id AND a.created_at < te.te AND (a.released_at IS NULL OR a.released_at >= te.te)) al ON true
            WHERE d.kind IN ('supplier_payment', 'supplier_refund') GROUP BY d.party_id),
  ins AS (SELECT x.party_id, sum(x.v) AS v FROM (
            SELECT d.party_id, d.amount AS v FROM live d
             WHERE d.kind = 'supplier_payment'
               AND (EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = d.id AND q.purpose = 'supplier_insurance')
                    OR EXISTS (SELECT 1 FROM public.party_openings o WHERE o.document_id = d.id AND o.kind = 'insurance'))
            UNION ALL
            SELECT u.party_id, -u.amount FROM public.supplier_insurance_uses u, te
             WHERE u.currency = 'EGP' AND u.pool = 'insurance' AND u.created_at < te.te
            UNION ALL
            SELECT b.party_id, -b.amount FROM public.supplier_pool_backs b JOIN live d ON d.id = b.document_id
             WHERE b.currency = 'EGP' AND b.pool = 'insurance') x GROUP BY x.party_id),
  s AS (SELECT coalesce(per.v, 0) + coalesce(op.v, 0) AS v, greatest(coalesce(pool.c, 0), 0) AS pool, greatest(coalesce(ins.v, 0), 0) AS ins
          FROM per FULL JOIN op ON op.party_id = per.sp FULL JOIN pool ON pool.party_id = coalesce(per.sp, op.party_id)
          LEFT JOIN ins ON ins.party_id = coalesce(per.sp, op.party_id, pool.party_id))
  SELECT round(coalesce(sum(greatest(least(pool - least(ins, pool), v), 0)), 0), 2) FROM s
$f$;
REVOKE ALL ON FUNCTION ops_private.cp_sup_offset_at(date) FROM PUBLIC, anon, authenticated;

-- The history (series) of «المركز المالي» after netting too, so the chart and the cards' «% عن آخر الشهر» compare
-- netted figures with netted figures (owner 2026-12-15: «نعملها هي كمان بعد المقاصة عشان ما نتلغبطش»). Each past
-- day's point = `cp_at` (unchanged) minus that day's offset (customers + suppliers above) on BOTH sides, so `net` is
-- the same as before; the point also carries `offset`, `gross_assets`, `gross_liabilities`. Today's point stays gross
-- with `offset` null — the page nets it from `company_position_parties` (the same rows as its drawers). Only this
-- function's series changes: `now`, profit and everything else are as before. ≈ +0.4 s per read (15 days on
-- 2026-12-15); the public wrapper's 60-second cache is untouched.
CREATE OR REPLACE FUNCTION ops_private.company_position(_days integer)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; d0 date; floor_d date; cur jsonb; ser jsonb; prof jsonb;
  ins numeric; sup jsonb; cust jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager')
     OR NOT public.access_can('company_position.view') THEN
    RAISE EXCEPTION 'المركز المالي للمدير العام فقط' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(min(entry_date), today) INTO floor_d FROM public.ledger_entries;
  d0 := greatest(today - (least(greatest(coalesce(_days, 90), 7), 366) - 1), floor_d);
  cur := ops_private.cp_at(today);

  sup := ops_private.cp_sup_live();
  cust := ops_private.cp_cust_live();
  cur := jsonb_set(cur, '{assets,suppliers_held}', to_jsonb(round((SELECT coalesce(sum((x->>'free')::numeric + (x->>'insurance')::numeric + (x->>'advance')::numeric), 0) FROM jsonb_array_elements(sup) x), 2)));
  cur := jsonb_set(cur, '{liabilities,suppliers_owed}', to_jsonb(round((SELECT coalesce(sum((x->>'owed')::numeric), 0) FROM jsonb_array_elements(sup) x), 2)));
  cur := jsonb_set(cur, '{liabilities,suppliers_opening}', to_jsonb(0::numeric));
  cur := jsonb_set(cur, '{assets,customers}', to_jsonb(round((SELECT coalesce(sum((x->>'bk')::numeric), 0) FROM jsonb_array_elements(cust) x), 2)));
  cur := jsonb_set(cur, '{liabilities,customers_prepaid}', to_jsonb(round((SELECT coalesce(sum((x->>'prepaid')::numeric), 0) FROM jsonb_array_elements(cust) x), 2)), true);
  cur := jsonb_set(cur, '{suppliers_split}', jsonb_build_object(
           'insurance', round((SELECT coalesce(sum((x->>'insurance')::numeric), 0) FROM jsonb_array_elements(sup) x), 2),
           'free', round((SELECT coalesce(sum((x->>'free')::numeric), 0) FROM jsonb_array_elements(sup) x), 2),
           'advance', round((SELECT coalesce(sum((x->>'advance')::numeric), 0) FROM jsonb_array_elements(sup) x), 2)), true);
  SELECT coalesce(sum(r.insurance), 0) INTO ins FROM (
    SELECT sp.insurance FROM public.parties p CROSS JOIN LATERAL ops_private.sup_pools_raw(p.id, 'EGP') sp
     WHERE EXISTS (SELECT 1 FROM public.fin_documents d WHERE d.party_id = p.id AND d.kind = 'supplier_payment')) r;
  ser := coalesce((SELECT jsonb_agg(jsonb_build_object('day', g.d::date,
            'gross_assets', q.a, 'gross_liabilities', q.l, 'offset', q.o,
            'assets', round(q.a - q.o, 2), 'liabilities', round(q.l - q.o, 2),
            'cash', (q.c->'assets'->>'cash')::numeric) ORDER BY g.d)
          FROM generate_series(d0::timestamp, (today - 1)::timestamp, interval '1 day') g(d)
          CROSS JOIN LATERAL (SELECT c, (SELECT sum(v::numeric) FROM jsonb_each_text(c->'assets') e(k, v)) AS a,
                                     (SELECT sum(v::numeric) FROM jsonb_each_text(c->'liabilities') e(k, v)) AS l,
                                     ops_private.cp_cust_offset_at(g.d::date) + ops_private.cp_sup_offset_at(g.d::date) AS o
                                FROM (SELECT ops_private.cp_at(g.d::date) AS c) x) q), '[]'::jsonb);
  ser := ser || jsonb_build_array(jsonb_build_object('day', today,
            'assets', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'assets') e(k, v)),
            'liabilities', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'liabilities') e(k, v)),
            'offset', NULL,
            'cash', (cur->'assets'->>'cash')::numeric));
  ser := coalesce((SELECT jsonb_agg(x || jsonb_build_object('net', round((x->>'assets')::numeric - (x->>'liabilities')::numeric, 2))
                    ORDER BY x->>'day') FROM jsonb_array_elements(ser) x), '[]'::jsonb);
  prof := ops_private.cp_profit(floor_d, today);
  RETURN jsonb_build_object('today', today, 'now', cur, 'insurance', round(ins, 2), 'series', ser, 'profit', prof,
    'other_currencies', coalesce((SELECT jsonb_agg(DISTINCT currency) FROM public.reservation_line_totals WHERE currency <> 'EGP'), '[]'::jsonb),
    'generated_at', now());
END $function$;
