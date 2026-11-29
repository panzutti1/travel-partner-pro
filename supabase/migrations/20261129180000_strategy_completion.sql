-- «اكتمال الحجوزات» (owner 2026-11-29, on screen): every live booking with its three completion states (H1 / K5:
-- «مكتمل تشغيلياً» / «مكتمل مالياً» / «مكتمل ومسوّى», strat_private.booking_completion — unchanged), why it is not
-- closed and the money behind each reason; the page opens on the bookings whose service is done but whose money is not
-- closed, and groups them by reason, employee, customer / supplier or age. GM only (new permission
-- `strategy.completion`). Read only — nothing is assigned, approved or closed here.
--   customer_owed  = per booking and currency: customer due − confirmed paid (J1) − planned at the supplier, floored at 0
--                    per currency (KPI-14 rule), in EGP at today's automatic rate; a currency where he paid more shows apart
--                    as `customer_credit` (never netted against another currency)
--   pending        = customer money waiting for a transfer / cashbox check (each posted document once)
--   suppliers      = ops_private.group_settle_core per supplier and currency that has a live line (payable, our credit,
--                    planned direct, cost, paid); reasons are distinct (booking_completion repeats one per supplier)
--   all live bookings since the first one (not a period): the counts equal measure().completion over the whole history
--   owner          = the seller of the booking's first live line (as «أداء الموظفين»)
--   last_day       = the latest service end of the booking (group_settle_core.end, else the line's start)

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'strategy.completion'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION strat_private.completion_board() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  rows jsonb;
BEGIN
  IF NOT public.access_can('strategy.completion') THEN
    RAISE EXCEPTION 'اكتمال الحجوزات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  PERFORM strat_private.plan_load();

  WITH own AS (SELECT DISTINCT ON (bk) bk, seller, customer, segment, created_day FROM _pl_lines
                WHERE NOT cancelled ORDER BY bk, created_day, rid),
       st AS MATERIALIZED (
              SELECT o.*, c.ops_done, c.fin_settled,
                     ARRAY(SELECT DISTINCT x FROM unnest(c.open_reasons) x ORDER BY x) AS open_reasons
                FROM own o CROSS JOIN LATERAL strat_private.booking_completion(o.bk) c WHERE c.live),
       pl AS (SELECT l.* FROM _pl_lines l WHERE l.bk IN (SELECT bk FROM st)),
       ln AS (SELECT bk, sum(sell * rate_c) FILTER (WHERE NOT cancelled) AS sales,
                     min(sdate) FILTER (WHERE NOT cancelled) AS first_day, max(sdate) FILTER (WHERE NOT cancelled) AS last_start,
                     count(*) FILTER (WHERE NOT cancelled AND cost IS NULL AND sell <> 0) AS missing_cost,
                     jsonb_agg(DISTINCT service) FILTER (WHERE NOT cancelled) AS services
                FROM pl GROUP BY bk),
       cz AS (SELECT l.bk, l.currency,
                     sum(fin_private.cust_due(l.rid, l.currency)) - sum(strat_private.confirmed_paid(l.rid, l.currency))
                       - sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS owed,
                     min(r.customer_due_date) AS due
                FROM (SELECT DISTINCT rid, bk, currency FROM pl) l JOIN public.reservations r ON r.id = l.rid
               WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
               GROUP BY 1, 2),
       cu AS (SELECT bk, jsonb_agg(jsonb_build_object('currency', currency, 'owed', round(owed, 2))) AS by_cur,
                     sum(greatest(owed, 0) * strat_private.fx_on(currency, today)) AS owed,
                     sum(least(owed, 0) * strat_private.fx_on(currency, today)) AS credit,
                     min(due) FILTER (WHERE owed > 0.005) AS due_date
                FROM cz WHERE abs(owed) > 0.005 GROUP BY bk),
       pe AS (SELECT r.bk, sum(al.amount * strat_private.fx_on(al.currency::text, today)) AS pending
                FROM (SELECT DISTINCT rid, bk FROM pl) r
                JOIN public.fin_allocations al ON al.reservation_id = r.rid AND al.status = 'active' AND al.side IN ('customer', 'direct')
                JOIN public.fin_documents d ON d.id = al.document_id AND d.status = 'posted'
               WHERE EXISTS (SELECT 1 FROM public.fin_transfer_checks k WHERE k.document_id = d.id AND k.status = 'pending')
               GROUP BY 1),
       su AS (SELECT q.bk,
                     jsonb_agg(jsonb_build_object('supplier_id', q.sup, 'supplier', p.name, 'currency', q.cur,
                                 'status', CASE WHEN q.s->>'status' = 'no_supplier_services' THEN 'supplier_not_sent' ELSE q.s->>'status' END,
                                 'payable', round(coalesce((q.s->>'supplier_payable')::numeric, 0), 2),
                                 'our_credit', round(coalesce((q.s->>'our_credit')::numeric, 0), 2),
                                 'planned', round(coalesce((q.s->>'direct_collection_planned')::numeric, 0), 2),
                                 'cost', round(coalesce((q.s->>'supplier_cost')::numeric, 0), 2),
                                 'paid', round(coalesce((q.s->>'supplier_paid_confirmed')::numeric, 0), 2))
                               ORDER BY p.name, q.cur) AS list,
                     sum(coalesce((q.s->>'supplier_payable')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS payable,
                     sum(coalesce((q.s->>'our_credit')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS our_credit,
                     sum(coalesce((q.s->>'direct_collection_planned')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS planned,
                     max(nullif(q.s->>'end', '')::date) AS last_end
                FROM (SELECT x.bk, x.sup, x.cur, ops_private.group_settle_core(x.bk, x.sup, x.cur) AS s
                        FROM (SELECT DISTINCT bk, supplier AS sup, currency AS cur FROM pl
                               WHERE supplier IS NOT NULL AND NOT cancelled) x) q
                JOIN public.parties p ON p.id = q.sup
               GROUP BY q.bk),
       -- the booking's first live reservation (the link), and every ref
       rf AS (SELECT coalesce(r.group_id, r.id) AS bk,
                     (array_agg(r.id ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS rid,
                     (array_agg(r.ref ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS ref,
                     jsonb_agg(r.ref ORDER BY r.created_at, r.ref) AS refs
                FROM public.reservations r
               WHERE r.status <> 'draft' AND coalesce(r.group_id, r.id) IN (SELECT bk FROM st)
               GROUP BY 1)
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'last_day' NULLS LAST), '[]'::jsonb) INTO rows FROM (
    SELECT jsonb_build_object(
             'bk', st.bk, 'rid', rf.rid, 'ref', rf.ref, 'refs', coalesce(rf.refs, '[]'::jsonb),
             'customer_id', st.customer, 'customer', c.name, 'segment', st.segment,
             'seller_id', st.seller, 'seller', pr.full_name,
             'services', coalesce(ln.services, '[]'::jsonb),
             'created', st.created_day, 'first_day', ln.first_day,
             'last_day', greatest(ln.last_start, su.last_end),
             'ops_done', st.ops_done, 'fin_settled', st.fin_settled,
             'reasons', to_jsonb(st.open_reasons),
             'sales', round(coalesce(ln.sales, 0), 2),
             'customer_owed', round(coalesce(cu.owed, 0), 2), 'customer_credit', round(-coalesce(cu.credit, 0), 2),
             'customer_by_currency', coalesce(cu.by_cur, '[]'::jsonb),
             'customer_due_date', cu.due_date,
             'pending', round(coalesce(pe.pending, 0), 2),
             'supplier_payable', round(coalesce(su.payable, 0), 2),
             'our_credit', round(coalesce(su.our_credit, 0), 2),
             'planned_at_supplier', round(coalesce(su.planned, 0), 2),
             'suppliers', coalesce(su.list, '[]'::jsonb),
             'missing_cost', coalesce(ln.missing_cost, 0)) AS x
      FROM st
      LEFT JOIN ln ON ln.bk = st.bk LEFT JOIN cu ON cu.bk = st.bk LEFT JOIN pe ON pe.bk = st.bk LEFT JOIN su ON su.bk = st.bk
      LEFT JOIN rf ON rf.bk = st.bk
      LEFT JOIN public.parties c ON c.id = st.customer
      LEFT JOIN public.profiles pr ON pr.id = st.seller) z;

  RETURN jsonb_build_object('as_of', today, 'computed_at', now(),
           'data_since', (SELECT min(created_day) FROM _pl_lines), 'bookings', rows);
END $$;

CREATE OR REPLACE FUNCTION public.strategy_completion() RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.completion_board() $$;

REVOKE ALL ON FUNCTION strat_private.completion_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.completion_board() TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_completion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_completion() TO authenticated;
