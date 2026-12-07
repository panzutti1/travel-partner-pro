-- «مستحق علينا» for a supplier counts a booking only after check-in (owner 2026-12-07: «حجوزات مستقبلية اللي لسه العميل
-- ماعملش check in … مايتحسبش من مستحق علينا إلا بعد الـ check in، وكل دفع للمورد يتخصم من المستحق علينا»). The supplier
-- page needs to know which of his bookings went in: `supplier_profile_p2` adds `checked_in` to each booking (the booking
-- checked in / done, or any of its rooms marked «سكن»). Read-only. Guarded text replace. Owner's authorization («tab2»).
DO $patch$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_profile_p2(uuid)'::regprocedure);
  out := replace(src, $a$    b := b || jsonb_build_object('at_supplier', plan, 'at_supplier_extra', greatest(plan - owed, 0), 'collected_extra', rec);$a$,
    $b$    b := b || jsonb_build_object('at_supplier', plan, 'at_supplier_extra', greatest(plan - owed, 0), 'collected_extra', rec,
      'checked_in', coalesce(b->>'stage', '') = 'checked_in'
                    OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = rid AND ra.status = 'in'));$b$);
  IF out = src THEN RAISE EXCEPTION 'supplier_profile_p2 changed (checked_in)'; END IF;
  EXECUTE out;
END $patch$;
