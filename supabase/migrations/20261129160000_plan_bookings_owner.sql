-- Plan target «عدد الحجوزات» split on employees (owner 2026-11-29, «صلّحها»): a booking key counted once, for the
-- seller of its first live line — a service a colleague added later no longer counts the booking for him too.
-- Only the bookings branch of strat_private.plan_actual changes; the rest is the function of 20261129110000.
CREATE OR REPLACE FUNCTION strat_private.plan_actual(_metric text, _dim text, _ref text, _from date, _to date, _asof date)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE t date := least(_to, _asof); r numeric; p numeric;
BEGIN
  IF t < _from THEN RETURN 0; END IF;
  IF _metric = 'sales' THEN
    SELECT coalesce(sum(sell * rate_c), 0) INTO r FROM _pl_lines
     WHERE NOT cancelled AND created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
  ELSIF _metric = 'bookings' THEN
    -- a booking key counts once, for the seller of its first live line (as «القيادة التنفيذية» / «أداء الموظفين»),
    -- even when a colleague added a service to it later (owner 2026-11-29)
    SELECT count(*) INTO r FROM (
      SELECT DISTINCT ON (bk) bk, seller, segment, customer, created_day FROM _pl_lines
       WHERE NOT cancelled ORDER BY bk, created_day, rid) o
     WHERE o.created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND o.seller::text = _ref) OR (_dim = 'segment' AND o.segment = _ref)
            OR (_dim = 'customer' AND o.customer::text = _ref)
            OR (_dim = 'service' AND EXISTS (SELECT 1 FROM _pl_lines x WHERE x.bk = o.bk AND NOT x.cancelled AND x.service = _ref)));
  ELSIF _metric IN ('profit', 'margin') THEN
    -- exactly like «القيادة التنفيذية» (owner 2026-11-29): realized profit = booking profit (lines with a cost) + net
    -- manual additions on the accounts (K6, by entry day; customer side +, supplier side −); margin = that ÷ recognized
    -- revenue (every live line started in the window). Additions belong to a party, so they count for the company,
    -- a customer and a customer type — not for an employee or a service.
    SELECT coalesce(sum((sell - cost) * rate_s) FILTER (WHERE cost IS NOT NULL), 0), coalesce(sum(sell * rate_s), 0)
      INTO p, r FROM _pl_lines
     WHERE NOT cancelled AND sdate BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
    IF _dim IS NULL OR _dim IN ('customer', 'segment') THEN
      p := p + coalesce((SELECT sum(CASE WHEN a.side = 'customer' THEN 1 ELSE -1 END * a.amount * strat_private.fx_on(a.currency, a.entry_date))
                           FROM public.party_adjustments a JOIN public.parties pp ON pp.id = a.party_id
                          WHERE a.kind = 'addition' AND a.cancelled_at IS NULL AND NOT pp.is_demo
                            AND a.entry_date BETWEEN _from AND t
                            AND (_dim IS NULL OR (_dim = 'customer' AND a.party_id::text = _ref)
                                 OR (_dim = 'segment' AND ops_private.customer_segment(pp) = _ref))), 0);
    END IF;
    IF _metric = 'profit' THEN RETURN p; END IF;
    RETURN CASE WHEN r > 0 THEN round(100 * p / r, 2) END;
  ELSIF _metric = 'collections' THEN
    SELECT coalesce(sum(amount * strat_private.fx_on(currency, day)), 0) INTO r FROM _pl_money
     WHERE state = 'confirmed' AND day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref));
  ELSIF _metric = 'receivables' THEN
    -- balance now, booking level like measure() (per booking key and currency, then clamped), J1 / K1
    SELECT coalesce(sum(greatest(z.due - z.paid - z.pl, 0) * strat_private.fx_on(z.currency, _asof)), 0) INTO r
      FROM (SELECT l.bk, l.currency, sum(fin_private.cust_due(l.rid, l.currency)) AS due,
                   sum(strat_private.confirmed_paid(l.rid, l.currency)) AS paid,
                   sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS pl
              FROM (SELECT DISTINCT rid, bk, currency, customer, segment FROM _pl_lines) l
             WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
               AND (_dim IS NULL OR (_dim = 'segment' AND l.segment = _ref) OR (_dim = 'customer' AND l.customer::text = _ref))
             GROUP BY 1, 2) z;
  ELSIF _metric = 'new_customers' THEN
    SELECT count(*) INTO r FROM (
      SELECT DISTINCT ON (customer) customer, seller, segment, created_day FROM _pl_lines
       WHERE NOT cancelled ORDER BY customer, created_day, rid) f
     WHERE f.created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND f.seller::text = _ref) OR (_dim = 'segment' AND f.segment = _ref));
  END IF;
  RETURN r;
END $$;
