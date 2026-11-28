-- Strategy measurement layer (migration 20261128170000). Rollback-only: ends with RAISE 'R:…' so nothing stays.
-- Run as one statement after the migration. Reconciles the figures with independent queries on the same tables.
DO $t$
DECLARE
  gm uuid := (SELECT a.user_id FROM public.access_assignments a JOIN public.profiles p ON p.id = a.user_id
               WHERE a.role_code = 'general_manager' AND NOT p.is_demo ORDER BY p.created_at LIMIT 1);
  d0 date := date_trunc('month', now() AT TIME ZONE 'Africa/Cairo')::date;
  d1 date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  o jsonb; x numeric; y numeric; n int; s jsonb; ok text[] := '{}';
BEGIN
  -- 1. nobody without strategy.view
  PERFORM set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  BEGIN PERFORM public.strategy_overview(d0, d1); RAISE EXCEPTION 'T1 expected 42501';
  EXCEPTION WHEN insufficient_privilege THEN ok := ok || 'T1'::text; END;

  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  o := public.strategy_overview(d0, d1);
  IF o->>'source' <> 'live' THEN RAISE EXCEPTION 'T2 source %', o->>'source'; END IF;
  ok := ok || 'T2'::text;

  -- 3. commercial sales = independent sum (creation day, non-cancelled, real customers and sellers, EGP)
  SELECT coalesce(sum(t.sell_total), 0) INTO x
    FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
    JOIN public.parties c ON c.id = r.customer_party_id LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
    LEFT JOIN public.profiles sp ON sp.id = coalesce(r.sold_by, r.created_by)
   WHERE r.status NOT IN ('draft', 'cancelled') AND t.status <> 'cancelled' AND coalesce(b.stage, '') <> 'cancelled'
     AND NOT c.is_demo AND NOT coalesce(sp.is_demo, false) AND t.currency = 'EGP'
     AND (r.created_at AT TIME ZONE 'Africa/Cairo')::date BETWEEN d0 AND d1;
  IF abs((o->>'commercial_sales')::numeric - x) > 0.005 THEN RAISE EXCEPTION 'T3 sales % vs %', o->>'commercial_sales', x; END IF;
  ok := ok || 'T3'::text;

  -- 4. H2 identity: sales = supplier-confirmed + pending supplier
  IF abs((o->>'commercial_sales')::numeric - (o->>'supplier_confirmed_sales')::numeric - (o->>'sales_pending_supplier')::numeric) > 0.005 THEN
    RAISE EXCEPTION 'T4 identity'; END IF;
  ok := ok || 'T4'::text;

  -- 5. completion counts the same bookings as KPI-08, and K2: never summed
  IF (o->'completion'->>'bookings')::int <> (o->>'bookings_count')::int THEN RAISE EXCEPTION 'T5 % vs %', o->'completion', o->>'bookings_count'; END IF;
  IF (o->'completion'->>'completed')::int > least((o->'completion'->>'ops_done')::int, (o->'completion'->>'fin_settled')::int) THEN
    RAISE EXCEPTION 'T5 completed > min'; END IF;
  ok := ok || 'T5'::text;

  -- 6. segments add up to the company figure
  SELECT sum((e->>'sales')::numeric), sum((e->>'bookings')::int) INTO x, n FROM jsonb_array_elements(o->'by_segment') e;
  IF abs(x - (o->>'commercial_sales')::numeric) > 0.005 OR n <> (o->>'bookings_count')::int THEN RAISE EXCEPTION 'T6 segments'; END IF;
  SELECT sum((e->>'sales')::numeric) INTO x FROM jsonb_array_elements(o->'by_seller') e;
  IF abs(x - (o->>'commercial_sales')::numeric) > 0.005 THEN RAISE EXCEPTION 'T6 sellers'; END IF;
  ok := ok || 'T6'::text;

  -- 7. receivables (KPI-14) = Σ per booking max(due − confirmed paid − planned at supplier, 0), independent query
  SELECT coalesce(sum(greatest(q.due - q.paid - q.pl, 0)), 0) INTO x FROM (
    SELECT coalesce(r.group_id, r.id) bk, sum(fin_private.cust_due(r.id, 'EGP')) due,
           sum((SELECT coalesce(sum(al.amount), 0) FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
                 WHERE al.reservation_id = r.id AND al.currency = 'EGP' AND al.status = 'active' AND al.side IN ('customer', 'direct')
                   AND d.status = 'posted' AND NOT EXISTS (SELECT 1 FROM public.fin_transfer_checks k
                                                            WHERE k.document_id = d.id AND k.status IN ('pending', 'rejected')))) paid,
           sum(ops_private.sup_collect_planned(r.id)) pl
      FROM public.reservations r JOIN public.parties c ON c.id = r.customer_party_id
      LEFT JOIN public.profiles sp ON sp.id = coalesce(r.sold_by, r.created_by)
     WHERE r.status <> 'draft' AND NOT c.is_demo AND NOT coalesce(sp.is_demo, false)
       AND EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.reservation_id = r.id AND t.currency = 'EGP')
     GROUP BY 1) q;
  IF abs((o->'receivables'->>'booking_level')::numeric - x) > 0.005 THEN RAISE EXCEPTION 'T7 % vs %', o->'receivables'->>'booking_level', x; END IF;
  IF abs((o->'receivables'->>'whole_account')::numeric - (o->'receivables'->>'booking_level')::numeric
         - (o->'receivables'->>'adjustments_open')::numeric + (o->'receivables'->>'free_credit')::numeric) > 0.005 THEN
    RAISE EXCEPTION 'T7 W = B + N − F'; END IF;
  ok := ok || 'T7'::text;

  -- 8. payables (KPI-15) = Σ supplier_payable of the settlement core over every booking / supplier
  SELECT coalesce(sum((j->>'supplier_payable')::numeric) FILTER (WHERE j->>'status' = 'ok'), 0) INTO y FROM (
    SELECT ops_private.group_settle_core(k.bk, k.sup, 'EGP') j FROM (
      SELECT DISTINCT coalesce(r.group_id, r.id) bk, t.supplier_party_id sup
        FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
        JOIN public.parties c ON c.id = r.customer_party_id JOIN public.parties s2 ON s2.id = t.supplier_party_id
       WHERE r.status <> 'draft' AND NOT c.is_demo AND NOT s2.is_demo AND t.currency = 'EGP') k) z;
  IF abs((o->'payables'->>'booking_level')::numeric - y) > 0.005 THEN RAISE EXCEPTION 'T8 % vs %', o->'payables'->>'booking_level', y; END IF;
  ok := ok || 'T8'::text;

  -- 9. currency: EGP = 1; a day with no rate = NULL (never yesterday's); manual rates ignored (K4)
  IF strat_private.fx_on('EGP', d1) <> 1 OR strat_private.fx_on('USD', date '1990-01-01') IS NOT NULL THEN RAISE EXCEPTION 'T9'; END IF;
  ok := ok || 'T9'::text;

  -- 10. a closed month is read from its snapshot; an open month can't be restated
  INSERT INTO public.strat_snapshots (month, version, data, reason)
  VALUES ((d0 - interval '1 month')::date, 1, '{"commercial_sales": 123, "completion": {}, "by_segment": [], "by_seller": [], "by_service": []}', 'test');
  s := public.strategy_overview((d0 - interval '1 month')::date, (d0 - interval '1 day')::date);
  IF s->>'source' <> 'snapshot' OR (s->>'commercial_sales')::numeric <> 123 THEN RAISE EXCEPTION 'T10 %', s->>'source'; END IF;
  BEGIN PERFORM public.strategy_restate_month(d0, 'سبب للتجربة'); RAISE EXCEPTION 'T10 expected refusal';
  EXCEPTION WHEN invalid_parameter_value THEN NULL; END;
  ok := ok || 'T10'::text;

  -- 11. staff report keeps its keys and gains the two new ones
  s := ops_private.staff_overview(gm, NULL, NULL, false);
  IF NOT (s->'bookings' ? 'done' AND s->'bookings' ? 'ops_done' AND s->'bookings' ? 'fin_settled' AND s->'bookings' ? 'money_done') THEN
    RAISE EXCEPTION 'T11 keys'; END IF;
  ok := ok || 'T11'::text;

  -- 12. nothing financial written by any call above
  IF EXISTS (SELECT 1 FROM public.fin_documents WHERE created_at > now() - interval '1 minute' AND created_at = now()) THEN RAISE EXCEPTION 'T12'; END IF;
  ok := ok || 'T12'::text;

  RAISE EXCEPTION 'R:ok % | sales % bookings % completion % profit % recv % pay % cash %', ok,
    o->>'commercial_sales', o->>'bookings_count', o->'completion', o->'profit'->>'profit_realized',
    o->'receivables'->>'booking_level', o->'payables'->>'booking_level', o->'cash'->>'confirmed';
END $t$;
