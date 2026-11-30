-- Supplier-deposit transfer requests count our supplier cheques not cleared yet (owner 2026-11-30: «أعدّلها بحيث تحسبها
-- … 27sbhaa»), so the same supplier money is never asked twice — once by cheque, once by transfer. Same function as
-- before (20261124090000) with two more deductions:
--  • live cheques (pending / issued) on the booking group's reservations;
--  • when cheques were written on the supplier's whole account (no booking), the request also stays within what is
--    left of everything we owe him once those cheques and his other open requests are taken off.
CREATE OR REPLACE FUNCTION ops_private.tr_deposit_room(_reservation uuid, _except uuid)
RETURNS numeric LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE l record; root uuid; s jsonb; mine numeric; room numeric; cheques numeric; whole_cheques numeric; all_room numeric;
BEGIN
  SELECT * INTO l FROM ops_private.tr_booking_line(_reservation);
  IF l.supplier IS NULL THEN RETURN NULL; END IF;
  SELECT coalesce(group_id, id) INTO root FROM public.reservations WHERE id = _reservation;
  s := ops_private.group_settle_core(root, l.supplier, l.currency);
  IF s->>'status' = 'mixed_customers' THEN
    RAISE EXCEPTION 'الحجز % جوه حجز مجمّع فيه أكتر من عميل؛ راجع الحسابات قبل طلب تحويل للمورد', l.ref
      USING ERRCODE = '23514';
  END IF;
  IF s->>'status' = 'incomplete_cost' THEN RETURN NULL; END IF;
  IF s->>'status' <> 'ok' THEN RETURN 0; END IF;
  SELECT coalesce(sum(q.amount), 0) INTO mine FROM public.transfer_requests q
   WHERE q.id = _except AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')
     AND q.reservation_id IN (SELECT jsonb_array_elements_text(s->'reservation_ids')::uuid);
  room := (s->>'supplier_remaining_expected')::numeric - (s->>'requests_open')::numeric + mine;
  -- our cheques to him on these bookings, not cleared yet
  SELECT coalesce(sum(c.amount), 0) INTO cheques FROM public.supplier_cheques c
   WHERE c.party_id = l.supplier AND c.currency = l.currency AND c.status IN ('pending', 'issued')
     AND c.reservation_id IN (SELECT jsonb_array_elements_text(s->'reservation_ids')::uuid);
  room := room - cheques;
  -- cheques on his whole account: they will pay his bookings oldest first, so keep within what is left overall
  SELECT coalesce(sum(c.amount), 0) INTO whole_cheques FROM public.supplier_cheques c
   WHERE c.party_id = l.supplier AND c.currency = l.currency AND c.status IN ('pending', 'issued') AND c.reservation_id IS NULL;
  IF whole_cheques > 0 THEN
    SELECT coalesce(sum(o.owed), 0) INTO all_room FROM ops_private.supplier_open_dues(l.supplier, l.currency) o;
    all_room := all_room
      - (SELECT coalesce(sum(c.amount), 0) FROM public.supplier_cheques c
          WHERE c.party_id = l.supplier AND c.currency = l.currency AND c.status IN ('pending', 'issued'))
      - (SELECT coalesce(sum(q.amount), 0) FROM public.transfer_requests q
          WHERE q.purpose = 'supplier_deposit' AND q.party_id = l.supplier AND q.currency = l.currency
            AND q.status IN ('pending', 'approved') AND q.id IS DISTINCT FROM _except);
    room := least(room, all_room);
  END IF;
  RETURN greatest(room, 0);
END $function$;
