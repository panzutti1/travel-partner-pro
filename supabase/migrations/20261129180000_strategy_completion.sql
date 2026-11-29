-- «اكتمال الحجوزات» (owner 2026-11-29, on screen): every live booking with its three completion states (H1 / K5:
-- «مكتمل تشغيلياً» / «مكتمل مالياً» / «مكتمل ومسوّى», strat_private.booking_completion — unchanged), why it is not
-- closed and the money behind each reason; the page opens on the bookings whose service is done but whose money is not
-- closed, and groups them by reason, employee, customer / supplier or age. GM only (new permission
-- `strategy.completion`). Read only — nothing is assigned, approved or closed here.
--   customer_owed  = per booking and currency: customer due − confirmed paid (J1) − planned at the supplier, in EGP at
--                    today's automatic rate (the same rule as KPI-14, not clamped per booking: a credit shows negative)
--   pending        = customer money waiting for a transfer / cashbox check
--   suppliers      = ops_private.group_settle_core per supplier and currency (payable, our credit, planned direct)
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
       st AS (SELECT o.*, c.ops_done, c.fin_settled, c.open_reasons FROM own o
                CROSS JOIN LATERAL strat_private.booking_completion(o.bk) c WHERE c.live),
       ln AS (SELECT bk, sum(sell * rate_c) FILTER (WHERE NOT cancelled) AS sales,
                     min(sdate) FILTER (WHERE NOT cancelled) AS first_day, max(sdate) FILTER (WHERE NOT cancelled) AS last_start,
                     count(*) FILTER (WHERE NOT cancelled AND cost IS NULL AND sell <> 0) AS missing_cost,
                     jsonb_agg(DISTINCT service) FILTER (WHERE NOT cancelled) AS services
                FROM _pl_lines GROUP BY bk),
       cu AS (SELECT z.bk, jsonb_agg(jsonb_build_object('currency', z.currency, 'owed', round(z.owed, 2))) AS by_cur,
                     sum(z.owed * strat_private.fx_on(z.currency, today)) AS owed,
                     min(z.due) FILTER (WHERE z.owed > 0.005) AS due_date
                FROM (SELECT l.bk, l.currency,
                             sum(fin_private.cust_due(l.rid, l.currency)) - sum(strat_private.confirmed_paid(l.rid, l.currency))
                               - sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS owed,
                             min(r.customer_due_date) AS due
                        FROM (SELECT DISTINCT rid, bk, currency FROM _pl_lines) l JOIN public.reservations r ON r.id = l.rid
                       WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
                       GROUP BY 1, 2) z
               WHERE abs(z.owed) > 0.005 GROUP BY z.bk),
       pe AS (SELECT r.bk, sum(al.amount * strat_private.fx_on(al.currency::text, today)) AS pending
                FROM (SELECT DISTINCT rid, bk FROM _pl_lines) r
                JOIN public.fin_allocations al ON al.reservation_id = r.rid AND al.status = 'active' AND al.side IN ('customer', 'direct')
                JOIN public.fin_transfer_checks k ON k.document_id = al.document_id AND k.status = 'pending'
               GROUP BY 1),
       su AS (SELECT q.bk,
                     jsonb_agg(jsonb_build_object('supplier_id', q.sup, 'supplier', p.name, 'currency', q.cur, 'status', q.s->>'status',
                                 'payable', round(coalesce((q.s->>'supplier_payable')::numeric, 0), 2),
                                 'our_credit', round(coalesce((q.s->>'our_credit')::numeric, 0), 2),
                                 'planned', round(coalesce((q.s->>'direct_collection_planned')::numeric, 0), 2),
                                 'cost', round(coalesce((q.s->>'supplier_cost')::numeric, 0), 2),
                                 'paid', round(coalesce((q.s->>'supplier_paid_confirmed')::numeric, 0), 2))
                               ORDER BY p.name) AS list,
                     sum(coalesce((q.s->>'supplier_payable')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS payable,
                     sum(coalesce((q.s->>'our_credit')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS our_credit,
                     sum(coalesce((q.s->>'direct_collection_planned')::numeric, 0) * strat_private.fx_on(q.cur, today)) AS planned,
                     max(nullif(q.s->>'end', '')::date) AS last_end
                FROM (SELECT x.bk, x.sup, x.cur, ops_private.group_settle_core(x.bk, x.sup, x.cur) AS s
                        FROM (SELECT DISTINCT l.bk, l.supplier AS sup, l.currency AS cur FROM _pl_lines l
                               JOIN st ON st.bk = l.bk WHERE l.supplier IS NOT NULL) x) q
                JOIN public.parties p ON p.id = q.sup
               GROUP BY q.bk)
  SELECT coalesce(jsonb_agg(x ORDER BY x->>'last_day' NULLS LAST), '[]'::jsonb) INTO rows FROM (
    SELECT jsonb_build_object(
             'bk', st.bk,
             'rid', f.rid, 'ref', f.ref, 'refs', f.refs,
             'customer_id', st.customer, 'customer', c.name, 'segment', st.segment,
             'seller_id', st.seller, 'seller', pr.full_name,
             'services', coalesce(ln.services, '[]'::jsonb),
             'created', st.created_day, 'first_day', ln.first_day,
             'last_day', greatest(ln.last_start, su.last_end),
             'ops_done', st.ops_done, 'fin_settled', st.fin_settled,
             'reasons', to_jsonb(st.open_reasons),
             'sales', round(coalesce(ln.sales, 0), 2),
             'customer_owed', round(coalesce(cu.owed, 0), 2), 'customer_by_currency', coalesce(cu.by_cur, '[]'::jsonb),
             'customer_due_date', cu.due_date,
             'pending', round(coalesce(pe.pending, 0), 2),
             'supplier_payable', round(coalesce(su.payable, 0), 2),
             'our_credit', round(coalesce(su.our_credit, 0), 2),
             'planned_at_supplier', round(coalesce(su.planned, 0), 2),
             'suppliers', coalesce(su.list, '[]'::jsonb),
             'missing_cost', coalesce(ln.missing_cost, 0)) AS x
      FROM st
      LEFT JOIN ln ON ln.bk = st.bk LEFT JOIN cu ON cu.bk = st.bk LEFT JOIN pe ON pe.bk = st.bk LEFT JOIN su ON su.bk = st.bk
      LEFT JOIN public.parties c ON c.id = st.customer
      LEFT JOIN public.profiles pr ON pr.id = st.seller
      CROSS JOIN LATERAL (SELECT (array_agg(r2.id ORDER BY r2.created_at, r2.ref))[1] AS rid,
                                 (array_agg(r2.ref ORDER BY r2.created_at, r2.ref))[1] AS ref,
                                 jsonb_agg(r2.ref ORDER BY r2.created_at, r2.ref) AS refs
                            FROM public.reservations r2
                           WHERE coalesce(r2.group_id, r2.id) = st.bk AND r2.status <> 'draft') f) z;

  RETURN jsonb_build_object('as_of', today, 'computed_at', now(), 'bookings', rows);
END $$;

CREATE OR REPLACE FUNCTION public.strategy_completion() RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.completion_board() $$;

REVOKE ALL ON FUNCTION strat_private.completion_board() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.completion_board() TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_completion() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_completion() TO authenticated;
