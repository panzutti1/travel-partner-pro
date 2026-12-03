-- R26-00003 (owner 2026-12-03: «مش راضي يسجل دفعة … أكبر من الباقي على الحجز»): the booking was first set to be paid
-- in full at the hotel (plan `hotel_amount` 165,000), then a schedule of 53,400 by transfer + 111,600 at the hotel was
-- saved — but saving a schedule only CHECKS the hotel part against the plan, it never lowers the plan, so the plan
-- kept 165,000 and every payment to us was refused (`booking_group_pay_base`: due − hotel − paid = 0). Changing
-- «الباقي هيتدفع إزاي» resets the plan only when the previous way was «hotel», and the schedule had already set it to
-- «transfer». Owner authorized fixing the system (not the booking by hand).
-- Fix: (1) saving a schedule (`booking_set_customer_installments`, `chq_booking_installments`) brings the planned
-- collection at the supplier down to the schedule's «عند المورد» total (`ops_private.inst_hotel_sync`, latest service
-- first, never below what was already recorded there); (2) setting a single way other than «hotel»
-- (`booking_set_customer_due`) clears a planned collection at the supplier whatever the previous way was;
-- (3) schedules saved before this are synced once (R26-00003 → 111,600 at the hotel, 53,400 left for us).
-- Guarded text replaces; nothing else in those functions changes.

CREATE OR REPLACE FUNCTION ops_private.inst_hotel_sync(_rids uuid[], _target numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE total numeric; excess numeric; r record; cut numeric;
BEGIN
  SELECT coalesce(sum(p.hotel_amount), 0) INTO total FROM public.reservation_payment_plans p
   WHERE p.reservation_id = ANY (_rids) AND p.hotel_document_id IS NULL;
  excess := round(total - greatest(coalesce(_target, 0), 0), 2);
  IF excess <= 0.005 THEN RETURN; END IF;
  FOR r IN
    SELECT p.reservation_id, p.hotel_amount, p.currency
      FROM public.reservation_payment_plans p
      LEFT JOIN public.hotel_bookings h ON h.reservation_id = p.reservation_id
      LEFT JOIN public.reservation_stays s ON s.id = h.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = h.extra_id
     WHERE p.reservation_id = ANY (_rids) AND p.hotel_document_id IS NULL AND p.hotel_amount > 0
     ORDER BY coalesce(s.check_in, e.service_date) DESC NULLS LAST
       FOR UPDATE OF p
  LOOP
    EXIT WHEN excess <= 0.005;
    cut := greatest(least(excess, r.hotel_amount - ops_private.sup_collect_recorded(r.reservation_id)), 0);
    CONTINUE WHEN cut <= 0;
    UPDATE public.reservation_payment_plans SET hotel_amount = round(hotel_amount - cut, 2) WHERE reservation_id = r.reservation_id;
    PERFORM ops_private.res_event(r.reservation_id, 'supplier_collect_set', NULL, NULL, 'اتظبط مع جدول الدفعات',
      jsonb_build_object('amount', round(r.hotel_amount - cut, 2), 'currency', r.currency, 'planned', r.hotel_amount));
    excess := round(excess - cut, 2);
  END LOOP;
END $$;
REVOKE EXECUTE ON FUNCTION ops_private.inst_hotel_sync(uuid[], numeric) FROM PUBLIC, anon, authenticated;

DO $do$
DECLARE f text; def text;
        a text := 'PERFORM ops_private.inst_sync(a);';
        b text := 'PERFORM ops_private.inst_sync(a);' || chr(10) || '    PERFORM ops_private.inst_hotel_sync(rids, (SELECT coalesce(sum((e->>''amount'')::numeric), 0) FROM jsonb_array_elements(items) e WHERE e->>''way'' = ''hotel''));  -- hotel_sync';
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.booking_set_customer_installments(uuid,jsonb,text)', 'ops_private.chq_booking_installments(uuid,jsonb,text)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF (SELECT count(*) FROM regexp_matches(def, 'PERFORM ops_private\.inst_sync\(a\);', 'g')) <> 1 OR position('hotel_sync' IN def) > 0 THEN
      RAISE EXCEPTION '% changed — not patched', f;
    END IF;
    EXECUTE replace(def, a, b);
  END LOOP;

  def := pg_get_functiondef('ops_private.booking_set_customer_due(uuid,date,text)'::regprocedure);
  a := 'ELSIF before_ = ''hotel'' AND coalesce(pl.hotel_amount, 0) > 0 THEN';
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'booking_set_customer_due changed — not patched'; END IF;
  EXECUTE replace(def, a, 'ELSIF coalesce(pl.hotel_amount, 0) > ops_private.sup_collect_recorded(_reservation) + 0.005 THEN  -- any previous way');
END $do$;

-- the same function sets the plan back to what was recorded (never below it)
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.booking_set_customer_due(uuid,date,text)'::regprocedure);
        a text := '-- any previous way' || chr(10) || '    PERFORM ops_private.supplier_collect_set(_reservation, 0);';
BEGIN
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'booking_set_customer_due reset line changed — not patched'; END IF;
  EXECUTE replace(def, a, '-- any previous way' || chr(10) || '    PERFORM ops_private.supplier_collect_set(_reservation, ops_private.sup_collect_recorded(_reservation));');
END $do$;

-- schedules saved before this fix
DO $do$
DECLARE s record;
BEGIN
  FOR s IN
    SELECT i.anchor_id, (SELECT j.reservation_ids FROM public.customer_installments j
                          WHERE j.anchor_id = i.anchor_id AND j.replaced_at IS NULL LIMIT 1) AS rids,
           coalesce(sum(i.amount) FILTER (WHERE i.way = 'hotel'), 0) AS hot
      FROM public.customer_installments i
     WHERE i.replaced_at IS NULL
     GROUP BY i.anchor_id
  LOOP
    PERFORM ops_private.inst_hotel_sync(s.rids, s.hot);
  END LOOP;
END $do$;
