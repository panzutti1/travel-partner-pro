-- «إزاي اتحسب؟» for the Executive Leadership page (P8 step 4, owner 2026-11-28): the real records behind each figure
-- of `strategy_overview`, read from the same facts (strat_private.line_facts / collection_facts / booking_completion,
-- ops_private.group_settle_core). Read-only. Same gates as the overview: `strategy.view`; profit figures need
-- `supplier_costs.view`; financial ones `finance.view` or the GM role — otherwise 42501, nothing computed.
-- Filters (all optional): segment, service, customer (uuid), seller (uuid). At most 500 rows; `total_rows` says how many.

CREATE OR REPLACE FUNCTION strat_private.explain(_metric text, _from date, _to date, _filter jsonb DEFAULT '{}')
RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  gm boolean := EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager');
  see_profit boolean := public.access_can('supplier_costs.view');
  see_fin boolean := public.access_can('finance.view') OR gm;
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  d0 date := coalesce(_from, date_trunc('month', today)::date); d1 date := coalesce(_to, today);
  asof date := least(coalesce(_to, today), today);
  f_seg text := nullif(_filter->>'segment', ''); f_svc text := nullif(_filter->>'service', '');
  f_cus uuid := nullif(_filter->>'customer', '')::uuid; f_sel uuid := nullif(_filter->>'seller', '')::uuid;
  rows jsonb; n int;
  profit_metrics text[] := ARRAY['profit_realized', 'profit_expected', 'payables'];
  fin_metrics text[] := ARRAY['revenue', 'collections', 'pending_transfer', 'pending_cashbox', 'receivables',
                              'fees_not_approved', 'cash', 'completion'];
BEGIN
  IF NOT public.access_can('strategy.view') THEN
    RAISE EXCEPTION 'مركز القيادة للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF _metric = ANY(profit_metrics) AND NOT see_profit THEN
    RAISE EXCEPTION 'التفاصيل دي محتاجة صلاحية رؤية التكلفة' USING ERRCODE = '42501';
  END IF;
  IF _metric = ANY(fin_metrics) AND NOT see_fin THEN
    RAISE EXCEPTION 'التفاصيل دي للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  IF d1 < d0 THEN RAISE EXCEPTION 'الفترة غلط' USING ERRCODE = '22023'; END IF;

  -- sales and bookings: one row per service (reservation), creation day
  IF _metric IN ('sales', 'sales_confirmed', 'sales_pending', 'sales_cancelled', 'bookings') THEN
    WITH l AS (SELECT * FROM strat_private.line_facts()
                WHERE created_day BETWEEN d0 AND d1
                  AND (f_seg IS NULL OR segment = f_seg) AND (f_svc IS NULL OR service = f_svc)
                  AND (f_cus IS NULL OR customer = f_cus) AND (f_sel IS NULL OR seller = f_sel)),
         r AS (SELECT l.rid, l.bk, min(l.created_day) AS day, l.customer, l.segment, l.seller, l.stage, l.currency,
                      string_agg(DISTINCT l.service, '، ') AS services, bool_and(l.cancelled) AS all_cancelled,
                      sum(l.sell) FILTER (WHERE NOT l.cancelled) AS sell, max(l.rate_c) AS rate
                 FROM l GROUP BY l.rid, l.bk, l.customer, l.segment, l.seller, l.stage, l.currency),
         pick AS (SELECT r.* FROM r WHERE CASE _metric
                    WHEN 'sales_confirmed' THEN NOT all_cancelled AND stage IN ('confirmed', 'checked_in')
                    WHEN 'sales_pending' THEN NOT all_cancelled AND coalesce(stage, '') NOT IN ('confirmed', 'checked_in')
                    WHEN 'sales_cancelled' THEN all_cancelled
                    ELSE NOT all_cancelled END)
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY x->>'day' DESC, x->>'ref') FILTER (WHERE rn <= 500), '[]'::jsonb)
      INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY p.day DESC, rv.ref) rn,
                   jsonb_build_object('id', p.rid, 'ref', rv.ref, 'booking', (SELECT r2.ref FROM public.reservations r2 WHERE coalesce(r2.group_id, r2.id) = p.bk ORDER BY r2.created_at, r2.ref LIMIT 1),
                     'day', p.day, 'customer', pa.name, 'segment', p.segment, 'seller', pr.full_name,
                     'service', p.services, 'stage', p.stage, 'currency', p.currency,
                     'amount', CASE WHEN _metric = 'sales_cancelled'
                                    THEN (SELECT cs.sell FROM public.cancellation_settlements cs WHERE cs.reservation_id = p.rid)
                                    ELSE p.sell END,
                     'egp', CASE WHEN _metric = 'sales_cancelled'
                                 THEN (SELECT cs.sell * strat_private.fx_on(cs.currency, p.day) FROM public.cancellation_settlements cs WHERE cs.reservation_id = p.rid)
                                 ELSE p.sell * p.rate END,
                     'note', CASE WHEN _metric = 'sales_cancelled' AND NOT EXISTS (SELECT 1 FROM public.cancellation_settlements cs WHERE cs.reservation_id = p.rid)
                                  THEN 'اتلغى قبل 2026-11-18 — قيمته الأصلية مش متسجلة' END) AS x
              FROM pick p JOIN public.reservations rv ON rv.id = p.rid
              LEFT JOIN public.parties pa ON pa.id = p.customer LEFT JOIN public.profiles pr ON pr.id = p.seller) z;

  -- profit: one row per service whose service started (realized) or will start in the period (expected)
  ELSIF _metric IN ('profit_realized', 'profit_expected', 'revenue') THEN
    WITH l AS (SELECT * FROM strat_private.line_facts()
                WHERE NOT cancelled
                  AND CASE WHEN _metric = 'profit_expected' THEN sdate > asof AND sdate <= d1 ELSE sdate BETWEEN d0 AND asof END
                  AND (f_seg IS NULL OR segment = f_seg) AND (f_svc IS NULL OR service = f_svc)
                  AND (f_cus IS NULL OR customer = f_cus) AND (f_sel IS NULL OR seller = f_sel)),
         r AS (SELECT rid, min(sdate) AS day, customer, segment, seller, currency, string_agg(DISTINCT service, '، ') AS services,
                      sum(sell) AS sell, sum(cost) AS cost, bool_or(cost IS NULL AND sell <> 0) AS missing, max(rate_s) AS rate
                 FROM l GROUP BY rid, customer, segment, seller, currency)
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY x->>'day' DESC) FILTER (WHERE rn <= 500), '[]'::jsonb) INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY r.day DESC) rn,
                   jsonb_build_object('id', r.rid, 'ref', rv.ref, 'day', r.day, 'customer', pa.name, 'segment', r.segment,
                     'seller', pr.full_name, 'service', r.services, 'currency', r.currency, 'sell', r.sell,
                     'cost', CASE WHEN _metric <> 'revenue' THEN r.cost END,
                     'amount', CASE WHEN _metric = 'revenue' THEN r.sell ELSE r.sell - r.cost END,
                     'egp', CASE WHEN _metric = 'revenue' THEN r.sell * r.rate ELSE (r.sell - r.cost) * r.rate END,
                     'note', CASE WHEN r.missing THEN 'تكلفة ناقصة — مش محسوب في الربح' END) AS x
              FROM r JOIN public.reservations rv ON rv.id = r.rid
              LEFT JOIN public.parties pa ON pa.id = r.customer LEFT JOIN public.profiles pr ON pr.id = r.seller) z;
    -- additions of the period are part of realized profit (K6): listed as their own rows, company figure only
    IF _metric = 'profit_realized' AND f_seg IS NULL AND f_svc IS NULL AND f_cus IS NULL AND f_sel IS NULL THEN
      rows := rows || coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', a.id, 'ref', 'إضافة', 'day', a.entry_date, 'customer', p.name,
                 'service', CASE WHEN a.side = 'customer' THEN 'إضافة على العميل' ELSE 'إضافة للمورد' END,
                 'currency', a.currency, 'amount', CASE WHEN a.side = 'customer' THEN a.amount ELSE -a.amount END,
                 'egp', CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date),
                 'note', a.reason, 'kind', 'addition') ORDER BY a.entry_date DESC)
          FROM public.party_adjustments a JOIN public.parties p ON p.id = a.party_id
         WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT p.is_demo AND a.entry_date BETWEEN d0 AND asof), '[]'::jsonb);
      n := n + (SELECT count(*) FROM public.party_adjustments a JOIN public.parties p ON p.id = a.party_id
                 WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT p.is_demo AND a.entry_date BETWEEN d0 AND asof);
    END IF;

  -- customer money: one row per receipt and booking
  ELSIF _metric IN ('collections', 'pending_transfer', 'pending_cashbox') THEN
    WITH m AS (SELECT * FROM strat_private.collection_facts()
                WHERE CASE _metric WHEN 'collections' THEN state = 'confirmed' AND day BETWEEN d0 AND asof ELSE state = _metric END
                  AND (f_seg IS NULL OR segment = f_seg) AND (f_cus IS NULL OR customer = f_cus) AND (f_sel IS NULL OR seller = f_sel))
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY x->>'day' DESC NULLS LAST) FILTER (WHERE rn <= 500), '[]'::jsonb) INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY m.day DESC NULLS LAST) rn,
                   jsonb_build_object('id', m.rid, 'ref', d.ref, 'booking', rv.ref, 'day', coalesce(m.day, d.doc_date),
                     'customer', pa.name, 'segment', m.segment, 'seller', pr.full_name, 'currency', m.currency,
                     'amount', m.amount, 'egp', m.amount * strat_private.fx_on(m.currency, coalesce(m.day, asof)),
                     'note', CASE m.state WHEN 'pending_transfer' THEN 'تحويل مستني تأكيد الحسابات'
                                          WHEN 'pending_cashbox' THEN 'نقدية مستنية تأكيد أمين الخزنة' END) AS x
              FROM m JOIN public.fin_documents d ON d.id = m.document_id JOIN public.reservations rv ON rv.id = m.rid
              LEFT JOIN public.parties pa ON pa.id = m.customer LEFT JOIN public.profiles pr ON pr.id = m.seller) z;

  -- what customers owe now, per booking (KPI-14), and the cancellation fees not approved yet
  ELSIF _metric IN ('receivables', 'fees_not_approved') THEN
    WITH l AS (SELECT DISTINCT rid, bk, currency, customer, segment, seller FROM strat_private.line_facts()
                WHERE (f_seg IS NULL OR segment = f_seg) AND (f_cus IS NULL OR customer = f_cus) AND (f_sel IS NULL OR seller = f_sel)),
         c AS (SELECT l.*, coalesce(ops_private.cancel_state(l.rid), 'approved') AS cst FROM l),
         b AS (SELECT c.bk, c.currency, min(c.customer::text)::uuid AS customer,
                      sum(fin_private.cust_due(c.rid, c.currency)) AS due, sum(strat_private.confirmed_paid(c.rid, c.currency)) AS paid,
                      sum(strat_private.planned_at_supplier(c.rid, c.currency)) AS planned
                 FROM c WHERE (_metric = 'receivables' AND c.cst = 'approved') OR (_metric = 'fees_not_approved' AND c.cst <> 'approved')
                GROUP BY c.bk, c.currency)
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY (x->>'amount')::numeric DESC) FILTER (WHERE rn <= 500), '[]'::jsonb) INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY greatest(b.due - b.paid - b.planned, 0) DESC) rn,
                   jsonb_build_object('id', rv.id, 'ref', rv.ref, 'customer', pa.name, 'currency', b.currency,
                     'due', b.due, 'paid', b.paid, 'planned', b.planned,
                     'amount', CASE WHEN _metric = 'receivables' THEN greatest(b.due - b.paid - b.planned, 0) ELSE b.due END,
                     'egp', CASE WHEN _metric = 'receivables' THEN greatest(b.due - b.paid - b.planned, 0) ELSE b.due END
                            * strat_private.fx_on(b.currency, asof),
                     'note', CASE WHEN _metric = 'fees_not_approved' THEN 'رسوم إلغاء مستنية قرار «الإلغاء»'
                                  WHEN b.planned > 0 THEN 'منه بيتدفع عند مقدم الخدمة' END) AS x
              FROM b CROSS JOIN LATERAL (SELECT r2.id, r2.ref FROM public.reservations r2 WHERE coalesce(r2.group_id, r2.id) = b.bk ORDER BY r2.created_at, r2.ref LIMIT 1) rv LEFT JOIN public.parties pa ON pa.id = b.customer
             WHERE _metric = 'fees_not_approved' OR greatest(b.due - b.paid - b.planned, 0) > 0.005) z;

  -- what we owe suppliers now, per booking and supplier (KPI-15)
  ELSIF _metric = 'payables' THEN
    WITH k AS (SELECT DISTINCT l.bk, l.supplier, l.currency FROM strat_private.line_facts() l
                JOIN public.parties sp ON sp.id = l.supplier WHERE NOT sp.is_demo),
         s AS (SELECT k.*, ops_private.group_settle_core(k.bk, k.supplier, k.currency) AS j FROM k)
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY (x->>'amount')::numeric DESC NULLS LAST) FILTER (WHERE rn <= 500), '[]'::jsonb) INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY (s.j->>'supplier_payable')::numeric DESC NULLS LAST) rn,
                   jsonb_build_object('id', rv.id, 'ref', rv.ref, 'customer', sp.name, 'currency', s.currency,
                     'amount', (s.j->>'supplier_payable')::numeric,
                     'egp', (s.j->>'supplier_payable')::numeric * strat_private.fx_on(s.currency, asof),
                     'cost', (s.j->>'supplier_cost')::numeric, 'paid', (s.j->>'supplier_paid_confirmed')::numeric,
                     'planned', (s.j->>'direct_collection_planned')::numeric, 'credit', (s.j->>'our_credit')::numeric,
                     'note', CASE s.j->>'status' WHEN 'ok' THEN NULL WHEN 'incomplete_cost' THEN 'تكلفة ناقصة — مش متجمعة'
                                                 WHEN 'mixed_customers' THEN 'أكتر من عميل — مش متجمعة' ELSE s.j->>'status' END) AS x
              FROM s CROSS JOIN LATERAL (SELECT r2.id, r2.ref FROM public.reservations r2 WHERE coalesce(r2.group_id, r2.id) = s.bk ORDER BY r2.created_at, r2.ref LIMIT 1) rv JOIN public.parties sp ON sp.id = s.supplier
             WHERE s.j->>'status' <> 'no_supplier_services'
               AND (s.j->>'status' <> 'ok' OR (s.j->>'supplier_payable')::numeric > 0.005 OR (s.j->>'our_credit')::numeric > 0.005)) z;

  -- confirmed liquidity per account (KPI-23)
  ELSIF _metric = 'cash' THEN
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY x->>'kind', x->>'customer'), '[]'::jsonb) INTO n, rows
      FROM (SELECT jsonb_build_object('id', a.id, 'ref', a.code, 'customer', a.name, 'kind', a.kind, 'currency', a.currency::text,
                     'amount', fin_private.account_balance(a.id) - pb.v,
                     'egp', (fin_private.account_balance(a.id) - pb.v) * strat_private.fx_on(a.currency::text, asof),
                     'pending_cashbox', pb.v, 'pending_transfer', fin_private.account_balance_all(a.id) - fin_private.account_balance(a.id),
                     'note', CASE WHEN pb.v > 0.005 THEN 'فيه نقدية مستنية تأكيد أمين الخزنة' END) AS x
              FROM public.cash_accounts a
              CROSS JOIN LATERAL (SELECT coalesce(sum(m.direction * m.amount), 0) v FROM public.fin_cash_movements m
                                    JOIN public.fin_transfer_checks k ON k.document_id = m.document_id
                                   WHERE m.cash_account_id = a.id AND k.kind = 'cashbox' AND k.status = 'pending') pb
             WHERE a.is_active AND NOT a.is_demo AND a.code NOT LIKE 'NET-%') z;

  -- completion of the bookings created in the period (KPI-09 … KPI-11), with what is still open
  ELSIF _metric = 'completion' THEN
    WITH b AS (SELECT l.bk, min(l.created_day) FILTER (WHERE NOT l.cancelled) AS f, min(l.customer::text)::uuid AS customer,
                      min(l.segment) AS segment
                 FROM strat_private.line_facts() l
                WHERE (f_seg IS NULL OR l.segment = f_seg) AND (f_cus IS NULL OR l.customer = f_cus) AND (f_sel IS NULL OR l.seller = f_sel)
                GROUP BY l.bk HAVING bool_or(NOT l.cancelled))
    SELECT count(*), coalesce(jsonb_agg(x ORDER BY x->>'day' DESC) FILTER (WHERE rn <= 500), '[]'::jsonb) INTO n, rows
      FROM (SELECT row_number() OVER (ORDER BY b.f DESC) rn,
                   jsonb_build_object('id', rv.id, 'ref', rv.ref, 'day', b.f, 'customer', pa.name, 'segment', b.segment,
                     'ops_done', c.ops_done, 'fin_settled', c.fin_settled, 'reasons', to_jsonb(c.open_reasons)) AS x
              FROM b CROSS JOIN LATERAL strat_private.booking_completion(b.bk) c
              CROSS JOIN LATERAL (SELECT r2.id, r2.ref FROM public.reservations r2 WHERE coalesce(r2.group_id, r2.id) = b.bk ORDER BY r2.created_at, r2.ref LIMIT 1) rv LEFT JOIN public.parties pa ON pa.id = b.customer
             WHERE b.f BETWEEN d0 AND d1) z;
  ELSE
    RAISE EXCEPTION 'مؤشر غير معروف: %', _metric USING ERRCODE = '22023';
  END IF;

  RETURN jsonb_build_object('metric', _metric, 'from', d0, 'to', d1, 'as_of', asof, 'filter', coalesce(_filter, '{}'::jsonb),
                            'total_rows', coalesce(n, 0), 'rows', coalesce(rows, '[]'::jsonb), 'computed_at', now());
END $$;

CREATE OR REPLACE FUNCTION public.strategy_explain(_metric text, _from date DEFAULT NULL, _to date DEFAULT NULL,
                                                   _filter jsonb DEFAULT '{}')
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.explain(_metric, _from, _to, _filter) $$;

REVOKE ALL ON FUNCTION strat_private.explain(text, date, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.explain(text, date, date, jsonb) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_explain(text, date, date, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_explain(text, date, date, jsonb) TO authenticated;
