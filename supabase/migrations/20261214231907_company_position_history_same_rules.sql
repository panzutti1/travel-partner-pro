-- «المركز المالي»: the past days of the chart follow the SAME rules as today's cards (owner 2026-12-15: «كله يتحسب بنفس
-- الطريقة اللي حسبنا بيها التلات كروت»). Before, `cp_at` (one day of the chart) still used the first rules of 2026-12-11:
-- every customer booking counted as a debt even before it started, and suppliers were «started cost − paid» + their
-- opening apart. Today's point was already rebuilt from the cards, so the chart jumped on its last point.
--
-- Now, for any day D (rebuilt from stored dates, prices as they are now — the owner's «بأثر رجعي» choice of 2026-12-11):
--  * customers (`ops_private.cp_cust_at`): the `cp_cust_live` rule as of D — a booking STARTED by D (earliest live service
--    date ≤ D, or checked in / a room marked «in» before the end of D) is a debt of max(price − paid − planned at the
--    supplier, 0); money paid on a booking not started by D is «مقدم العملاء» (a liability); a cancelled booking keeps
--    its fee as a debt and paid − fee as prepaid.
--  * suppliers (`ops_private.cp_sup_at`): the supplier page's rule as of D — per supplier v = Σ started bookings
--    (cost − paid − planned at the supplier) − Σ paid on bookings not started yet + his opening / additions;
--    owed = max(v, 0) (liability), advance = max(−v, 0) (asset), plus his unallocated payments (insurance + balance).
--    Checked against `cp_sup_live` on 2026-12-15: equal for every supplier but two, where the page nets 7,200 / 7,332 of
--    unallocated money against what we owe — same net, both sides 14,532 higher on past days only.
-- `company_position` also returns `suppliers_split` (insurance / free balance / advance, from `cp_sup_live`) for the
-- breakdown charts. READ-ONLY: nothing else calls these functions (checked: only `company_position`); customer,
-- supplier, booking and money pages are untouched.

CREATE OR REPLACE FUNCTION ops_private.cp_cust_at(_d date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE te timestamptz := ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
BEGIN
  RETURN (
    SELECT jsonb_build_object('bk', round(coalesce(sum(CASE WHEN z.all_canc OR z.started THEN greatest(z.due - z.paid - z.planned, 0) ELSE 0 END), 0), 2),
                              'prepaid', round(coalesce(sum(CASE WHEN z.all_canc THEN greatest(z.paid - z.due, 0) WHEN z.started THEN 0 ELSE z.paid END), 0), 2))
      FROM (
        SELECT t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
               (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
                 WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
                   AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
               coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned,
               bool_and(t.status = 'cancelled') AS all_canc,
               (coalesce(min(ops_private.line_start(t.line_kind, t.line_id)) FILTER (WHERE t.status <> 'cancelled'), _d) <= _d
                OR EXISTS (SELECT 1 FROM public.hotel_bookings h WHERE h.reservation_id = t.reservation_id AND h.checked_in_at < te AND h.stage <> 'cancelled')
                OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in' AND ra.marked_at < te)) AS started
          FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
         WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te
         GROUP BY t.reservation_id, t.currency) z);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.cp_sup_at(_d date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE te timestamptz := ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
BEGIN
  RETURN (
    WITH ln AS (
      SELECT t.reservation_id, t.supplier_party_id AS sp, sum(t.cost_total) AS cost, bool_or(t.cost_total IS NULL) AS nocost,
             (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
               WHERE a.reservation_id = t.reservation_id AND a.supplier_party_id = t.supplier_party_id AND a.currency = t.currency
                 AND a.side IN ('supplier', 'direct') AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
             CASE WHEN ops_private.pay_supplier(t.reservation_id) = t.supplier_party_id
                  THEN coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) ELSE 0 END AS planned,
             (EXISTS (SELECT 1 FROM public.hotel_bookings h WHERE h.reservation_id = t.reservation_id AND h.checked_in_at < te AND h.stage <> 'cancelled')
              OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in' AND ra.marked_at < te)) AS started
        FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE t.currency = 'EGP' AND t.supplier_party_id IS NOT NULL AND r.status <> 'draft' AND r.created_at < te
       GROUP BY t.reservation_id, t.supplier_party_id, t.currency),
    per AS (
      SELECT sp, coalesce(sum(CASE WHEN started THEN cost - paid - planned ELSE -paid END) FILTER (WHERE NOT nocost), 0) AS v FROM ln GROUP BY sp),
    op AS (
      SELECT a.party_id, sum(a.amount) AS v FROM public.party_adjustments a
       WHERE a.side = 'supplier' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te)
       GROUP BY a.party_id),
    pool AS (
      SELECT d.party_id, sum(CASE d.kind WHEN 'supplier_payment' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
        FROM public.fin_documents d
        LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                            WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
       WHERE d.currency = 'EGP' AND d.kind IN ('supplier_payment', 'supplier_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
         AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
       GROUP BY d.party_id),
    s AS (
      SELECT coalesce(per.v, 0) + coalesce(op.v, 0) AS v, greatest(coalesce(pool.c, 0), 0) AS pool
        FROM per FULL JOIN op ON op.party_id = per.sp FULL JOIN pool ON pool.party_id = coalesce(per.sp, op.party_id))
    SELECT jsonb_build_object('owed', round(coalesce(sum(greatest(v, 0)), 0), 2),
                              'held', round(coalesce(sum(pool + greatest(-v, 0)), 0), 2)) FROM s);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.cp_at(_d date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE te timestamptz := ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
  v_cash numeric; v_cust_open numeric; v_cust_credit numeric; v_sup_future numeric; v_pay numeric; v_tax numeric; b1250 numeric;
  v_missing int; cu jsonb; su jsonb;
BEGIN
  SELECT coalesce(sum(l.debit - l.credit), 0) INTO v_cash
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
   WHERE l.currency = 'EGP' AND e.entry_date <= _d AND (a.code LIKE '111%' OR a.code LIKE '112%' OR a.code LIKE '113%');

  cu := ops_private.cp_cust_at(_d);
  su := ops_private.cp_sup_at(_d);

  SELECT greatest(coalesce(sum(a.amount), 0), 0) INTO v_cust_open FROM public.party_adjustments a
   WHERE a.side = 'customer' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te);

  SELECT coalesce(sum(greatest(x.c, 0)), 0) INTO v_cust_credit FROM (
    SELECT d.party_id, sum(CASE d.kind WHEN 'receipt' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
      FROM public.fin_documents d
      LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                          WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
     WHERE d.currency = 'EGP' AND d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
       AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
       AND coalesce(fin_private.transfer_state(d.id), '') NOT IN ('pending', 'rejected')
     GROUP BY d.party_id) x;

  -- the note under «الخصوم»: supplier cost of bookings not started yet (unchanged)
  SELECT coalesce(sum(greatest(z.cost - z.paid - z.planned, 0)) FILTER (WHERE NOT z.started), 0) INTO v_sup_future FROM (
    SELECT t.reservation_id, t.supplier_party_id, sum(t.cost_total) AS cost,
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
    HAVING NOT bool_or(t.cost_total IS NULL)) z;
  SELECT count(*) INTO v_missing FROM (
    SELECT t.reservation_id FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
     WHERE t.currency = 'EGP' AND t.supplier_party_id IS NOT NULL AND r.status <> 'draft' AND r.created_at < te
     GROUP BY t.reservation_id, t.supplier_party_id HAVING bool_or(t.cost_total IS NULL)) m;

  SELECT greatest(coalesce(sum(l.credit - l.debit) FILTER (WHERE a.code = '2300'), 0), 0),
         greatest(coalesce(sum(l.credit - l.debit) FILTER (WHERE a.code IN ('2200', '2210')), 0), 0),
         coalesce(sum(l.debit - l.credit) FILTER (WHERE a.code = '1250'), 0)
    INTO v_pay, v_tax, b1250
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
   WHERE l.currency = 'EGP' AND e.entry_date <= _d AND a.code IN ('2300', '2200', '2210', '1250');

  RETURN jsonb_build_object('day', _d,
    'assets', jsonb_build_object('cash', round(v_cash, 2), 'customers', (cu->>'bk')::numeric, 'customers_opening', round(v_cust_open, 2),
                                  'suppliers_held', (su->>'held')::numeric, 'custody', round(greatest(b1250, 0), 2)),
    'liabilities', jsonb_build_object('customers_credit', round(v_cust_credit, 2), 'customers_prepaid', (cu->>'prepaid')::numeric,
                                       'suppliers_owed', (su->>'owed')::numeric, 'suppliers_opening', 0, 'salaries', round(v_pay, 2),
                                       'taxes', round(v_tax, 2), 'custody', round(greatest(-b1250, 0), 2)),
    'future_supplier_cost', round(v_sup_future, 2), 'missing_cost_bookings', v_missing);
END $f$;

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

  -- today's cards: the live rules (supplier page per supplier, customers' started / prepaid)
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
            'assets', (SELECT sum(v::numeric) FROM jsonb_each_text(c->'assets') e(k, v)),
            'liabilities', (SELECT sum(v::numeric) FROM jsonb_each_text(c->'liabilities') e(k, v)),
            'cash', (c->'assets'->>'cash')::numeric) ORDER BY g.d)
          FROM generate_series(d0::timestamp, (today - 1)::timestamp, interval '1 day') g(d)
          CROSS JOIN LATERAL (SELECT ops_private.cp_at(g.d::date) AS c) q), '[]'::jsonb);
  -- today's point = the cards
  ser := ser || jsonb_build_array(jsonb_build_object('day', today,
            'assets', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'assets') e(k, v)),
            'liabilities', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'liabilities') e(k, v)),
            'cash', (cur->'assets'->>'cash')::numeric));
  ser := coalesce((SELECT jsonb_agg(x || jsonb_build_object('net', round((x->>'assets')::numeric - (x->>'liabilities')::numeric, 2))
                    ORDER BY x->>'day') FROM jsonb_array_elements(ser) x), '[]'::jsonb);
  prof := ops_private.cp_profit(floor_d, today);
  RETURN jsonb_build_object('today', today, 'now', cur, 'insurance', round(ins, 2), 'series', ser, 'profit', prof,
    'other_currencies', coalesce((SELECT jsonb_agg(DISTINCT currency) FROM public.reservation_line_totals WHERE currency <> 'EGP'), '[]'::jsonb),
    'generated_at', now());
END $function$;

REVOKE ALL ON FUNCTION ops_private.cp_cust_at(date) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.cp_sup_at(date) FROM PUBLIC, anon, authenticated;
