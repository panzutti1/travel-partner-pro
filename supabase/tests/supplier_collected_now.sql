-- «العميل دفع عند المورد» on every kind of service, recorded at once (booking_supplier_collected). Rollback-only:
-- picks the latest owing booking of each kind (sent to the supplier), records the whole remainder as paid at the
-- supplier, then checks: the customer owes nothing, the supplier is paid up to his cost, the extra above the cost
-- is ours with him (off his other open dues, else «رصيدنا عنده»), the profit is unchanged, a second record and a
-- later check-in with an amount are safe, and the books stay balanced. Ends with 'R:' + the report.
DO $$
DECLARE rid uuid; m record; m2 record; sup uuid; cur text; owe numeric; sp0 numeric; sp1 numeric; od0 numeric; od1 numeric;
  nb0 numeric; nb1 numeric; prof0 numeric; prof1 numeric; out text := ''; k text; rf text; e text; bad int := 0; st text;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  FOR rid, k, rf, st IN
    SELECT DISTINCT ON (kk) z.id, kk, z.ref, z.stage FROM (
      SELECT hb.reservation_id id, r.ref, hb.stage,
             CASE WHEN hb.kind = 'hotel' THEN 'contracted' ELSE (SELECT x.service_kind FROM public.reservation_extras x WHERE x.reservation_id = hb.reservation_id LIMIT 1) END kk
        FROM public.hotel_bookings hb JOIN public.reservations r ON r.id = hb.reservation_id
       WHERE hb.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')
         AND NOT EXISTS (SELECT 1 FROM public.reservation_payment_plans p WHERE p.reservation_id = hb.reservation_id AND p.hotel_document_id IS NOT NULL)
         AND (SELECT mm.due - mm.paid FROM ops_private.hb_money(hb.reservation_id) mm) > 0) z
    ORDER BY kk, z.ref DESC
  LOOP
    SELECT * INTO m FROM ops_private.hb_money(rid); cur := m.currency; owe := m.due - m.paid;
    sup := ops_private.pay_supplier(rid); sp0 := fin_private.sup_paid(rid, sup, cur);
    SELECT coalesce(sum(o.owed), 0) INTO od0 FROM ops_private.supplier_open_dues(sup, cur) o WHERE o.reservation_id <> rid;
    SELECT coalesce((x->>'our_balance')::numeric, 0) INTO nb0 FROM jsonb_array_elements(public.party_net(sup)->'currencies') x WHERE x->>'currency' = cur;
    SELECT sum(t.sell_total - t.cost_total) INTO prof0 FROM public.reservation_line_totals t WHERE t.reservation_id = rid;
    BEGIN PERFORM public.booking_supplier_collected(rid, owe + 1); e := 'no error'; EXCEPTION WHEN OTHERS THEN e := 'refused'; END;
    IF e <> 'refused' THEN bad := bad + 1; out := out || E'\nFAIL more than owed was accepted ' || rf; END IF;
    PERFORM public.booking_supplier_collected(rid, owe);
    SELECT * INTO m2 FROM ops_private.hb_money(rid);
    sp1 := fin_private.sup_paid(rid, sup, cur);
    SELECT coalesce(sum(o.owed), 0) INTO od1 FROM ops_private.supplier_open_dues(sup, cur) o WHERE o.reservation_id <> rid;
    SELECT coalesce((x->>'our_balance')::numeric, 0) INTO nb1 FROM jsonb_array_elements(public.party_net(sup)->'currencies') x WHERE x->>'currency' = cur;
    SELECT sum(t.sell_total - t.cost_total) INTO prof1 FROM public.reservation_line_totals t WHERE t.reservation_id = rid;
    IF NOT (m2.due - m2.paid = 0 AND prof0 = prof1 AND round((owe - (sp1 - sp0)) - ((od0 - od1) + (nb1 - nb0)), 2) = 0) THEN bad := bad + 1; END IF;
    BEGIN PERFORM public.booking_supplier_collected(rid, 1); e := 'no error'; EXCEPTION WHEN OTHERS THEN e := 'refused'; END;
    IF e <> 'refused' THEN bad := bad + 1; out := out || E'\nFAIL second record accepted ' || rf; END IF;
    IF st = 'confirmed' THEN
      BEGIN PERFORM public.hotel_booking_check_in_collect(rid, 'اختبار', owe); e := 'ok'; EXCEPTION WHEN OTHERS THEN e := SQLERRM; END;
      IF e <> 'ok' AND e NOT LIKE '%تسكين%' AND e NOT LIKE '%وصول%' THEN out := out || E'\nnote: check-in after the record: ' || e; END IF;
    END IF;
    out := out || E'\n' || format('%s %s (%s): paid at supplier %s | supplier paid on it +%s | extra %s → his other dues −%s, our balance with him +%s | customer left %s | profit %s→%s',
      k, rf, st, owe, sp1 - sp0, owe - (sp1 - sp0), od0 - od1, nb1 - nb0, m2.due - m2.paid, prof0, prof1);
  END LOOP;
  PERFORM ops_private.ledger_sync();
  IF EXISTS (SELECT 1 FROM public.ledger_lines GROUP BY entry_id, currency HAVING sum(debit - credit) <> 0) THEN
    bad := bad + 1; out := out || E'\nFAIL unbalanced ledger entry';
  END IF;
  RAISE EXCEPTION 'R:% failures%', bad, out;
END $$;
