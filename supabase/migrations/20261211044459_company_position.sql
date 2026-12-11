-- «المركز المالي» (owner 2026-12-11): the general manager's page of what the company owns, what it owes and the
-- difference, with its history. READ-ONLY: no existing table, balance, document, ledger row or function changes.
--   assets      = cash and banks (ledger 111/112/113, never «تحويلات تحت تأكيد الحسابات») + what customers owe on bookings
--                 + their opening / additions + what we hold at suppliers (insurance + balance = unallocated advance)
--                 + staff custody / advances owed to us
--   liabilities = customers' unallocated credit + what we owe suppliers on bookings that STARTED (hotel check-in /
--                 «بدأ التنفيذ»; owner 2026-12-07) + suppliers' opening / additions + salaries due + taxes due
--                 (2200 / 2210) + custody owed to employees
--   net         = assets − liabilities
-- Future (not started) supplier cost is returned apart and never added. History is rebuilt for any day from dates
-- already stored (documents, allocations with release time, adjustments, check-in time, ledger entry date), with the
-- CURRENT prices and the CURRENT transfer confirmation state, so an old price edit does not show in the past.
-- EGP only (every account and booking is EGP today; other currencies are listed in `other_currencies`).
-- Permission: general_manager role only (`company_position.view`).
INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'company_position.view'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.cp_at(_d date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE te timestamptz := ((_d + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
  v_cash numeric; v_cust numeric; v_cust_open numeric; v_adv numeric; v_cust_credit numeric;
  v_sup numeric; v_sup_future numeric; v_sup_open numeric; v_pay numeric; v_tax numeric; b1250 numeric;
  v_missing int;
BEGIN
  SELECT coalesce(sum(l.debit - l.credit), 0) INTO v_cash
    FROM public.ledger_lines l JOIN public.ledger_entries e ON e.id = l.entry_id JOIN public.ledger_accounts a ON a.id = l.account_id
   WHERE l.currency = 'EGP' AND e.entry_date <= _d AND (a.code LIKE '111%' OR a.code LIKE '112%' OR a.code LIKE '113%');

  SELECT coalesce(sum(greatest(z.due - z.paid - z.planned, 0)), 0) INTO v_cust FROM (
    SELECT t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
           (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
             WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
               AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
           coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned
      FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
     WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te
     GROUP BY t.reservation_id, t.currency) z;

  SELECT greatest(coalesce(sum(a.amount), 0), 0) INTO v_cust_open FROM public.party_adjustments a
   WHERE a.side = 'customer' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te);
  SELECT greatest(coalesce(sum(a.amount), 0), 0) INTO v_sup_open FROM public.party_adjustments a
   WHERE a.side = 'supplier' AND a.currency = 'EGP' AND a.entry_date <= _d AND (a.cancelled_at IS NULL OR a.cancelled_at >= te);

  -- customers' money with us not on a booking: receipts − what they were allocated − refunds
  SELECT coalesce(sum(greatest(x.c, 0)), 0) INTO v_cust_credit FROM (
    SELECT d.party_id, sum(CASE d.kind WHEN 'receipt' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
      FROM public.fin_documents d
      LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                          WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
     WHERE d.currency = 'EGP' AND d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
       AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
       AND coalesce(fin_private.transfer_state(d.id), '') NOT IN ('pending', 'rejected')
     GROUP BY d.party_id) x;

  -- our money at suppliers (insurance + balance): payments − what was allocated to bookings − refunds
  SELECT coalesce(sum(greatest(x.c, 0)), 0) INTO v_adv FROM (
    SELECT d.party_id, sum(CASE d.kind WHEN 'supplier_payment' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
      FROM public.fin_documents d
      LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                          WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
     WHERE d.currency = 'EGP' AND d.kind IN ('supplier_payment', 'supplier_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
       AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
     GROUP BY d.party_id) x;

  -- what we owe suppliers on bookings: started ones count, future ones are returned apart
  SELECT coalesce(sum(greatest(z.cost - z.paid - z.planned, 0)) FILTER (WHERE z.started), 0),
         coalesce(sum(greatest(z.cost - z.paid - z.planned, 0)) FILTER (WHERE NOT z.started), 0)
    INTO v_sup, v_sup_future FROM (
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
    'assets', jsonb_build_object('cash', round(v_cash, 2), 'customers', round(v_cust, 2), 'customers_opening', round(v_cust_open, 2),
                                  'suppliers_held', round(v_adv, 2), 'custody', round(greatest(b1250, 0), 2)),
    'liabilities', jsonb_build_object('customers_credit', round(v_cust_credit, 2), 'suppliers_owed', round(v_sup, 2),
                                       'suppliers_opening', round(v_sup_open, 2), 'salaries', round(v_pay, 2), 'taxes', round(v_tax, 2),
                                       'custody', round(greatest(-b1250, 0), 2)),
    'future_supplier_cost', round(v_sup_future, 2), 'missing_cost_bookings', v_missing);
END $f$;
REVOKE ALL ON FUNCTION ops_private.cp_at(date) FROM PUBLIC, anon, authenticated;

-- one answer: today's breakdown, the last `_days` days of assets / liabilities / net, and the profit by day
CREATE OR REPLACE FUNCTION ops_private.company_position(_days integer) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; d0 date; floor_d date; cur jsonb; ser jsonb; prof jsonb;
  ins numeric;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager')
     OR NOT public.access_can('company_position.view') THEN
    RAISE EXCEPTION 'المركز المالي للمدير العام فقط' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(min(entry_date), today) INTO floor_d FROM public.ledger_entries;
  d0 := greatest(today - (least(greatest(coalesce(_days, 90), 7), 366) - 1), floor_d);
  cur := ops_private.cp_at(today);
  SELECT coalesce(sum(r.insurance), 0) INTO ins FROM (
    SELECT sp.insurance FROM public.parties p CROSS JOIN LATERAL ops_private.sup_pools_raw(p.id, 'EGP') sp
     WHERE EXISTS (SELECT 1 FROM public.fin_documents d WHERE d.party_id = p.id AND d.kind = 'supplier_payment')) r;
  ser := coalesce((SELECT jsonb_agg(jsonb_build_object('day', g.d::date,
            'assets', (SELECT sum(v::numeric) FROM jsonb_each_text(c->'assets') e(k, v)),
            'liabilities', (SELECT sum(v::numeric) FROM jsonb_each_text(c->'liabilities') e(k, v)),
            'cash', (c->'assets'->>'cash')::numeric) ORDER BY g.d)
          FROM generate_series(d0::timestamp, today::timestamp, interval '1 day') g(d)
          CROSS JOIN LATERAL (SELECT ops_private.cp_at(g.d::date) AS c) q), '[]'::jsonb);
  ser := coalesce((SELECT jsonb_agg(x || jsonb_build_object('net', round((x->>'assets')::numeric - (x->>'liabilities')::numeric, 2))
                    ORDER BY x->>'day') FROM jsonb_array_elements(ser) x), '[]'::jsonb);
  prof := ops_private.cp_profit(floor_d, today);
  RETURN jsonb_build_object('today', today, 'now', cur, 'insurance', round(ins, 2), 'series', ser, 'profit', prof,
    'other_currencies', coalesce((SELECT jsonb_agg(DISTINCT currency) FROM public.reservation_line_totals WHERE currency <> 'EGP'), '[]'::jsonb),
    'generated_at', now());
END $f$;
REVOKE ALL ON FUNCTION ops_private.company_position(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.company_position(integer) TO authenticated;

-- profit by the day the service started (the same basis as «الربح المحقق» on the executive page): lines not
-- cancelled, non-demo customers, cost known, plus the customers' / suppliers' additions by their date
CREATE OR REPLACE FUNCTION ops_private.cp_profit(_from date, _to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
  WITH ln AS (
    SELECT f.bk, f.sdate, (f.sell - f.cost) * f.rate_s AS p
      FROM strat_private.line_facts() f JOIN public.parties c ON c.id = f.customer
     WHERE NOT f.cancelled AND NOT c.is_demo AND f.cost IS NOT NULL AND f.rate_s IS NOT NULL AND f.sdate IS NOT NULL
       AND f.sdate <= _to),
  bk AS (SELECT bk, min(sdate) AS sd FROM ln GROUP BY bk),
  ad AS (SELECT a.entry_date AS d, sum(CASE WHEN a.side = 'customer' THEN a.amount ELSE -a.amount END) AS p
           FROM public.party_adjustments a JOIN public.parties p ON p.id = a.party_id
          WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT p.is_demo AND a.currency = 'EGP' AND a.entry_date <= _to GROUP BY 1)
  SELECT coalesce(jsonb_agg(jsonb_build_object('day', g.d::date,
           'profit', round(coalesce((SELECT sum(p) FROM ln WHERE sdate = g.d::date), 0) + coalesce((SELECT p FROM ad WHERE ad.d = g.d::date), 0), 2),
           'bookings', (SELECT count(*) FROM bk WHERE sd = g.d::date)) ORDER BY g.d), '[]'::jsonb)
    FROM generate_series(_from::timestamp, _to::timestamp, interval '1 day') g(d)
$f$;
REVOKE ALL ON FUNCTION ops_private.cp_profit(date, date) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.company_position(_days integer DEFAULT 90) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $f$ SELECT ops_private.company_position(_days) $f$;
REVOKE ALL ON FUNCTION public.company_position(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.company_position(integer) TO authenticated;
