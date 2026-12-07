-- What the customer paid the supplier ABOVE what was left (owner 2026-12-07 on «روايه ان الغردقه», R26-00029: «فرق التحصيل
-- لسه زي ما هو وكمان المفروض ينقص من علينا له زي ما هيا … أنا بكلم عن المورد بس، العميل صح»): on the supplier's side it
-- is handled like the supplier's own excess (the 600 above his cost):
--   * `ops_private.overpay_at_supplier`: the supplier payment that records it is deducted at once from what we owe him on
--     his other open bookings (same group first, then oldest — never the booking itself), logged in `supplier_offset_log`
--     ('hotel_excess'); what no booking takes stays our balance with him.
--   * `ops_private.supplier_profile_p2`: «فرق التحصيل المباشر — لينا عنده» counts it too (events `overpaid_to_balance`
--     where = 'supplier').
--   * data: PY26-00025 (2,400, R26-00029) is deducted the same way now (R26-00017 750, R26-00027 1,650).
-- The customer's side (his balance) is unchanged. Guarded text replaces. Owner's authorization required («tab2»).
CREATE OR REPLACE FUNCTION ops_private.overpay_deduct(_sp public.fin_documents, _reservation uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; o record; left_ numeric; take numeric; used jsonb := '[]';
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  left_ := round(_sp.amount - coalesce((SELECT sum(a.amount) FROM public.fin_allocations a
                                         WHERE a.document_id = _sp.id AND a.status = 'active'), 0), 2);
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR o IN SELECT od.* FROM ops_private.supplier_open_dues(_sp.party_id, _sp.currency) od
             JOIN public.reservations rr ON rr.id = od.reservation_id
            WHERE od.reservation_id <> _reservation
            ORDER BY (coalesce(rr.group_id, rr.id) = coalesce(r.group_id, r.id)) DESC, rr.created_at LOOP
    EXIT WHEN left_ <= 0.005;
    take := least(left_, o.owed);
    CONTINUE WHEN take <= 0;
    PERFORM fin_private.alloc(_sp, o.reservation_id, take, 'خصم من اللي العميل دفعه زيادة عند المورد في حجز ' || r.ref);
    INSERT INTO public.supplier_offset_log(supplier_party_id, currency, document_id, source_reservation_id, target_reservation_id, amount, kind, note)
    VALUES (_sp.party_id, _sp.currency, _sp.id, _reservation, o.reservation_id, take, 'hotel_excess',
            'خصم من اللي العميل دفعه زيادة عند المورد في حجز ' || r.ref);
    used := used || jsonb_build_object('ref', o.ref, 'amount', take);
    left_ := left_ - take;
  END LOOP;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  RETURN used;
END $$;
REVOKE ALL ON FUNCTION ops_private.overpay_deduct(public.fin_documents, uuid) FROM PUBLIC, anon, authenticated;

DO $patch$
DECLARE src text; out text; sp public.fin_documents;
BEGIN
  src := pg_get_functiondef('ops_private.overpay_at_supplier(uuid,numeric,text)'::regprocedure);
  out := replace(src, $a$  PERFORM fin_private.move(sp.id, acc, (-1)::smallint, amt, sp.doc_date);$a$,
                      $b$  PERFORM fin_private.move(sp.id, acc, (-1)::smallint, amt, sp.doc_date);
  -- like the supplier's own excess: deducted at once from what we owe him on his other bookings (owner 2026-12-07)
  PERFORM ops_private.overpay_deduct(sp, _reservation);$b$);
  IF out = src THEN RAISE EXCEPTION 'overpay_at_supplier changed'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('ops_private.supplier_profile_p2(uuid)'::regprocedure);
  out := replace(src, $a$    SELECT coalesce(sum((e.details->>'extra')::numeric), 0) INTO rec FROM public.reservation_events e
     WHERE e.reservation_id = rid AND e.event = 'supplier_collected';$a$,
  $b$    SELECT coalesce(sum(CASE WHEN e.event = 'supplier_collected' THEN (e.details->>'extra')::numeric
                             ELSE (e.details->>'amount')::numeric END), 0) INTO rec FROM public.reservation_events e
     WHERE e.reservation_id = rid
       AND (e.event = 'supplier_collected' OR (e.event = 'overpaid_to_balance' AND e.details->>'where' = 'supplier'));$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile_p2 changed'; END IF;
  EXECUTE out;

  -- the one already recorded: PY26-00025 (R26-00029), still unallocated
  SELECT * INTO sp FROM public.fin_documents WHERE ref = 'PY26-00025' AND kind = 'supplier_payment' AND status = 'posted';
  IF sp.id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.fin_allocations a WHERE a.document_id = sp.id AND a.status = 'active') THEN
    PERFORM ops_private.overpay_deduct(sp, (SELECT id FROM public.reservations WHERE ref = 'R26-00029'));
  END IF;
END $patch$;
