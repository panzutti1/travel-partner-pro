-- What the customer pays the hotel / supplier directly ABOVE his cost is ours with him, and it must show (owner
-- 2026-11-22: «العميل يدفع 24,600 والفندق مكلفنا 24,000 … فين مكسبي 600 … تتحول رصيد لينا عنده أو تحصل مقاصة …
-- وتظهر بوضوح في كشف الحساب والفرق يظهر في بروفيل المورد»).
--   * the supplier's statement (detail + running ledger) now shows the WHOLE planned amount as collected by him
--     (24,600 against a cost of 24,000 → the booking reads −600 = ours with him), not only up to his cost;
--   * supplier_profile adds per booking `at_supplier` (planned, not recorded yet), `at_supplier_extra` (above what we
--     still owe him on it) and `collected_extra` (recorded at check-in: what went off his other bookings / stayed as our
--     balance), and a summary `collect_direct` per currency.
-- Recording is unchanged (pay_hotel_part at «تم التسكين / التنفيذ»): the cost part pays the booking, the extra is
-- taken off what we owe him on his other bookings oldest first (netting), the rest stays «رصيدنا عنده».

CREATE OR REPLACE FUNCTION ops_private.party_statement_detail(_party uuid, _side text, _currency text, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d jsonb := ops_private.party_statement_detail_base(_party, _side, _currency, _from, _to);
        b jsonb; out_b jsonb := '[]'; extra jsonb := '[]'; plan numeric; full_ numeric := 0; amt numeric; paid numeric;
        rid uuid; over numeric;
BEGIN
  FOR b IN SELECT value FROM jsonb_array_elements(d->'bookings') LOOP
    rid := (b->>'id')::uuid; plan := 0; full_ := 0;
    amt := coalesce((b->>'amount')::numeric, 0); paid := coalesce((b->>'paid')::numeric, 0);
    IF (SELECT pl.currency FROM public.reservation_payment_plans pl WHERE pl.reservation_id = rid) = d->>'currency'
       AND (_side = 'customer' OR ops_private.pay_supplier(rid) = _party) THEN
      full_ := ops_private.sup_collect_planned(rid);
      -- the customer never pays more than he owes; the supplier holds all of what he collects
      plan := CASE WHEN _side = 'customer' THEN least(full_, greatest(amt - paid, 0)) ELSE full_ END;
    END IF;
    IF plan > 0.005 THEN
      over := greatest(plan - greatest(amt - paid, 0), 0);
      b := b || jsonb_build_object('paid', paid + plan, 'at_supplier', plan, 'at_supplier_total', full_,
                                   'at_supplier_extra', CASE WHEN _side = 'supplier' THEN over ELSE 0 END);
      extra := extra || jsonb_build_array(jsonb_build_object(
        'id', 'plan-' || rid, 'ref', b->>'ref', 'kind', 'direct_payment', 'date', b->>'date', 'created_at', now(),
        'status', 'planned', 'reversal_of', NULL, 'direction', CASE WHEN _side = 'customer' THEN 'in' ELSE 'out' END,
        'amount', plan, 'method', 'سداد مباشر لدى مقدم الخدمة', 'method_kind', 'hotel_direct', 'account', NULL,
        'account_kind', NULL, 'transfer_ref', '', 'counterparty', '',
        'notes', CASE WHEN _side = 'customer' THEN 'يُسدَّد لدى مقدم الخدمة عند تنفيذ الخدمة'
                      WHEN over > 0.005 THEN format('يحصّل من العميل مباشرة %s عند تنفيذ الخدمة — تكلفته %s — الفرق %s لينا عنده (بيتخصم من اللي علينا له)',
                                                    plan, amt, over)
                      ELSE 'يحصّله المورد من العميل مباشرة عند تنفيذ الخدمة' END,
        'check', NULL, 'bookings', jsonb_build_array(jsonb_build_object('ref', b->>'ref', 'amount', plan)),
        'by', NULL, 'planned', true));
    ELSE
      b := b || jsonb_build_object('at_supplier', 0);
    END IF;
    out_b := out_b || jsonb_build_array(b);
  END LOOP;
  RETURN d || jsonb_build_object('bookings', out_b,
    'moves', (SELECT coalesce(jsonb_agg(m ORDER BY m->>'date', m->>'created_at'), '[]')
                FROM jsonb_array_elements(coalesce(d->'moves', '[]') || extra) m));
END $$;

CREATE OR REPLACE FUNCTION fin_private.statement_entries(_party uuid, _side text, _currency text)
RETURNS TABLE(d date, ord integer, ts timestamp with time zone, typ text, ref text, descr text, charge numeric, payment numeric, rid uuid, did uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT * FROM fin_private.statement_entries_base(_party, _side, _currency)
  UNION ALL
  SELECT coalesce(ops_private.hb_start(r.id), r.created_at::date), 3, r.created_at, 'direct_payment', r.ref,
         CASE WHEN _side = 'customer' THEN 'سداد مباشر لدى مقدم الخدمة — يُسجَّل عند تنفيذ الخدمة'
              ELSE 'حصّله المورد من العميل مباشرة — الزيادة عن تكلفته لينا عنده — يُسجَّل عند تنفيذ الخدمة' END,
         0::numeric, x.v, r.id, NULL::uuid
    FROM public.reservations r
    JOIN public.reservation_payment_plans pl ON pl.reservation_id = r.id AND pl.currency = _currency
    CROSS JOIN LATERAL (SELECT ops_private.sup_collect_planned(r.id) AS v) x
   WHERE r.status <> 'draft' AND x.v > 0.005
     AND ((_side = 'customer' AND r.customer_party_id = _party)
          OR (_side = 'supplier' AND ops_private.pay_supplier(r.id) = _party))
$$;

ALTER FUNCTION ops_private.supplier_profile(uuid) RENAME TO supplier_profile_p1;
REVOKE ALL ON FUNCTION ops_private.supplier_profile_p1(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.supplier_profile(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x jsonb := ops_private.supplier_profile_p1(_party); b jsonb; out_b jsonb := '[]'; rid uuid; cur text;
        plan numeric; owed numeric; rec numeric; sums jsonb := '{}'; s jsonb;
BEGIN
  IF x->'bookings' IS NULL OR jsonb_typeof(x->'bookings') <> 'array' THEN RETURN x; END IF;
  FOR b IN SELECT value FROM jsonb_array_elements(x->'bookings') LOOP
    rid := (b->>'reservation_id')::uuid; cur := b->>'currency';
    plan := CASE WHEN ops_private.pay_supplier(rid) = _party THEN ops_private.sup_collect_planned(rid) ELSE 0 END;
    owed := greatest(coalesce((b->>'cost')::numeric, 0) - coalesce((b->>'paid')::numeric, 0), 0);
    SELECT coalesce((e.details->>'extra')::numeric, 0) INTO rec FROM public.reservation_events e
     WHERE e.reservation_id = rid AND e.event = 'supplier_collected' ORDER BY e.created_at DESC LIMIT 1;
    rec := coalesce(rec, 0);
    b := b || jsonb_build_object('at_supplier', plan, 'at_supplier_extra', greatest(plan - owed, 0), 'collected_extra', rec);
    IF plan > 0.005 OR rec > 0.005 THEN
      s := coalesce(sums->cur, jsonb_build_object('currency', cur, 'planned', 0, 'planned_extra', 0, 'recorded_extra', 0, 'bookings', 0));
      sums := sums || jsonb_build_object(cur, s || jsonb_build_object(
        'planned', (s->>'planned')::numeric + plan,
        'planned_extra', (s->>'planned_extra')::numeric + greatest(plan - owed, 0),
        'recorded_extra', (s->>'recorded_extra')::numeric + rec,
        'bookings', (s->>'bookings')::int + 1));
    END IF;
    out_b := out_b || jsonb_build_array(b);
  END LOOP;
  RETURN x || jsonb_build_object('bookings', out_b,
    'collect_direct', (SELECT coalesce(jsonb_agg(v ORDER BY v->>'currency'), '[]') FROM jsonb_each(sums) e(k, v)));
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_profile(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_profile(uuid) TO authenticated;
