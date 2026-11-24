-- ARRIVAL MANIFEST & FINANCIAL CHECK-IN — batch 2 (owner's decisions 2026-11-24).
-- Depends on 20261124120000_arrival_checkin_financial.
--
-- 1. Credit is re-checked AT check-in, in the same transaction: a credit customer's limit minus what his
--    other bookings still owe (our share; the part paid at the hotel is not our exposure) is a pool that
--    covers this booking's rooms after confirmed money, waiting transfers and the arrival collection.
--    An approval given when the booking was sent (credit_approved_at) no longer lets a room in by itself;
--    over the limit = blocked unless the general manager allows it (checkin_exceptions).
--    Cash and credit coverage are returned apart (covered_credit).
--    hb_check_in now checks credit customers too (it used to skip them).
-- 2. Which rule let each room in is recorded on the booking (event checkin_eligibility), for the whole
--    check-in and for room-by-room marks.
-- 3. Our free credit with a supplier is also offset as soon as a new liability appears: a booking sent to
--    or confirmed by the supplier (never blocks the booking).
-- Nothing posted is changed by this migration.

-- ------------------------------------------------------------------ 1. coverage with credit as a pool
CREATE OR REPLACE FUNCTION ops_private.checkin_coverage(_res uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  r0 public.reservations; cust public.parties; cur text; credit_mode boolean := false;
  p record; u jsonb; units jsonb; n int; k int; sum_sell numeric; ours numeric; hotel numeric; given numeric; given_h numeric;
  req numeric; hshare numeric; tc numeric; tp numeric; ta numeric; tcr numeric; rest numeric; cov text; exc uuid;
  pool_c numeric := 0; pool_p numeric := 0; pool_a numeric := 0; pool_cr numeric := 0; coll numeric;
  exposure numeric := 0; credit_start numeric := 0;
  periods jsonb := '[]'; ulist jsonb; short_total numeric := 0; root uuid;
BEGIN
  SELECT * INTO r0 FROM public.reservations WHERE id = _res;
  IF r0.id IS NULL THEN RETURN NULL; END IF;
  root := coalesce(r0.group_id, r0.id);
  SELECT m.currency INTO cur FROM ops_private.hb_money(_res) m;
  SELECT * INTO cust FROM public.parties WHERE id = r0.customer_party_id;

  -- credit, re-checked now: his limit (in its currency) minus what his OTHER bookings still owe us
  IF cust.payment_mode = 'credit' AND cust.default_currency::text = cur THEN
    credit_mode := true;
    SELECT coalesce(sum(greatest(m.due - m.paid - coalesce(ops_private.sup_collect_planned(b.reservation_id), 0), 0)), 0)
      INTO exposure
      FROM public.hotel_bookings b JOIN public.reservations r ON r.id = b.reservation_id
      CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
     WHERE r.customer_party_id = cust.id AND m.currency = cur
       AND b.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')
       AND coalesce(r.group_id, r.id) <> root;
    credit_start := greatest(coalesce(cust.credit_limit, 0) - exposure, 0);
    pool_cr := credit_start;
  END IF;

  -- the money of the whole booking
  FOR p IN
    SELECT r.id rid FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
     WHERE coalesce(r.group_id, r.id) = root AND r.customer_party_id = r0.customer_party_id
       AND r.status <> 'draft' AND hb.stage <> 'cancelled'
       AND (SELECT m.currency FROM ops_private.hb_money(r.id) m) = cur
  LOOP
    pool_c := pool_c + fin_private.cust_paid(p.rid, cur) - fin_private.cust_pending(p.rid, cur);
    pool_p := pool_p + fin_private.cust_pending(p.rid, cur);
    SELECT coalesce(sum(greatest(pl.arrival_amount - coalesce((
             SELECT sum(al.amount) FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
               JOIN public.fin_transfer_checks t ON t.document_id = d.id AND t.kind = 'cashbox'
              WHERE al.reservation_id = p.rid AND al.status = 'active' AND d.status = 'posted'), 0), 0)), 0)
      INTO coll FROM public.reservation_payment_plans pl WHERE pl.reservation_id = p.rid AND pl.arrival_amount > 0;
    pool_a := pool_a + coll;
  END LOOP;

  -- rooms in a fixed order: periods by date then ref, rooms by type then number
  FOR p IN
    SELECT r.id rid, r.ref, hb.stage,
           coalesce(s.check_in, e.service_date) sd, coalesce(s.check_out, e.service_date) ed
      FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
     WHERE coalesce(r.group_id, r.id) = root AND r.customer_party_id = r0.customer_party_id
       AND r.status <> 'draft' AND hb.stage <> 'cancelled'
       AND (SELECT m.currency FROM ops_private.hb_money(r.id) m) = cur
     ORDER BY coalesce(s.check_in, e.service_date) NULLS LAST, r.ref
  LOOP
    hotel := coalesce(ops_private.sup_collect_planned(p.rid), 0);
    ours := greatest(fin_private.cust_due(p.rid, cur) - hotel, 0);
    units := ops_private.checkin_units(p.rid);
    n := jsonb_array_length(units);
    SELECT coalesce(sum((x->>'sell')::numeric), 0) INTO sum_sell FROM jsonb_array_elements(units) x;
    ulist := '[]'; given := 0; given_h := 0; k := 0;
    FOR u IN SELECT value FROM jsonb_array_elements(units) LOOP
      k := k + 1;
      IF k = n THEN
        req := round(ours - given, 2); hshare := round(hotel - given_h, 2);
      ELSIF sum_sell > 0 THEN
        req := round(ours * (u->>'sell')::numeric / sum_sell, 2); hshare := round(hotel * (u->>'sell')::numeric / sum_sell, 2);
      ELSE
        req := round(ours / n, 2); hshare := round(hotel / n, 2);
      END IF;
      given := given + req; given_h := given_h + hshare;
      tc := least(req, greatest(pool_c, 0)); pool_c := pool_c - tc; rest := req - tc;
      tp := least(rest, greatest(pool_p, 0)); pool_p := pool_p - tp; rest := rest - tp;
      ta := least(rest, greatest(pool_a, 0)); pool_a := pool_a - ta; rest := rest - ta;
      tcr := least(rest, greatest(pool_cr, 0)); pool_cr := pool_cr - tcr; rest := round(rest - tcr, 2);
      SELECT x.id INTO exc FROM public.checkin_exceptions x
       WHERE x.reservation_id = p.rid AND x.revoked_at IS NULL
         AND (x.room_type_id IS NULL OR (x.room_type_id = (u->>'room_type_id')::uuid AND x.unit_idx = (u->>'unit_idx')::int))
       ORDER BY x.granted_at DESC LIMIT 1;
      cov := CASE WHEN rest <= 0.005 THEN CASE WHEN tcr > 0.005 THEN 'credit' WHEN ta > 0.005 THEN 'on_arrival'
                                               WHEN tp > 0.005 THEN 'pending_transfer' ELSE 'confirmed' END
                  WHEN exc IS NOT NULL THEN 'gm_exception'
                  ELSE 'uncovered' END;
      IF cov = 'uncovered' AND p.rid = _res THEN short_total := short_total + rest; END IF;
      ulist := ulist || jsonb_build_array(u || jsonb_build_object(
        'required', req, 'at_hotel', hshare, 'covered_confirmed', tc, 'covered_pending', tp, 'covered_arrival', ta,
        'covered_credit', tcr, 'short', greatest(rest, 0), 'coverage', cov, 'eligible', cov <> 'uncovered',
        'exception_id', exc));
      exc := NULL;
    END LOOP;
    periods := periods || jsonb_build_array(jsonb_build_object(
      'reservation_id', p.rid, 'ref', p.ref, 'stage', p.stage, 'start', p.sd, 'end', p.ed,
      'provider', ops_private.checkin_provider_name(p.rid),
      'due', round(fin_private.cust_due(p.rid, cur), 2), 'at_hotel', round(hotel, 2), 'ours', round(ours, 2),
      'units', ulist));
  END LOOP;

  RETURN jsonb_build_object('reservation_id', _res, 'group_id', root, 'currency', cur,
    'customer_id', r0.customer_party_id, 'credit', credit_mode,
    'credit_limit', CASE WHEN credit_mode THEN coalesce(cust.credit_limit, 0) END,
    'credit_other_exposure', CASE WHEN credit_mode THEN round(exposure, 2) END,
    'credit_available', CASE WHEN credit_mode THEN round(credit_start, 2) END,
    'short', round(short_total, 2), 'periods', periods);
END $$;
REVOKE ALL ON FUNCTION ops_private.checkin_coverage(uuid) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 2. the rule that let each room in
-- _marks null = every room of the line (whole check-in); else the rooms marked «سكن».
CREATE OR REPLACE FUNCTION ops_private.checkin_log(_res uuid, _marks jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; units jsonb;
BEGIN
  c := ops_private.checkin_coverage(_res);
  SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', x->'room_type_id', 'unit_idx', x->'unit_idx', 'name', x->'name',
           'rule', x->'coverage', 'required', x->'required', 'confirmed', x->'covered_confirmed',
           'pending', x->'covered_pending', 'arrival', x->'covered_arrival', 'credit', x->'covered_credit',
           'exception_id', x->'exception_id')), '[]')
    INTO units
    FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
   WHERE (per->>'reservation_id')::uuid = _res
     AND (_marks IS NULL OR EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) m
                                     WHERE m->>'status' = 'in' AND m->>'room_type_id' = x->>'room_type_id'
                                       AND (m->>'unit_idx')::int = (x->>'unit_idx')::int));
  IF jsonb_array_length(units) = 0 THEN RETURN; END IF;
  PERFORM ops_private.res_event(_res, 'checkin_eligibility', NULL, NULL, '',
    jsonb_build_object('currency', c->>'currency', 'credit_available', c->'credit_available', 'units', units));
END $$;
REVOKE ALL ON FUNCTION ops_private.checkin_log(uuid, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE b public.hotel_bookings; c jsonb;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  -- every customer, credit included (owner 2026-11-24): our share only; waiting transfers count; credit
  -- re-checked now; a GM exception lets a room in
  c := ops_private.checkin_coverage(_reservation);
  IF coalesce((c->>'short')::numeric, 0) > 0.005 THEN
    RAISE EXCEPTION '%', format('%s %s %s — سجّل الدفع قبل %s (أو اطلب استثناء من المدير العام)',
      CASE WHEN (c->>'credit')::boolean THEN 'حد الكريديت المتاح للعميل مش مكفّي: ناقص' ELSE 'العميل لسه عليه من نصيبنا' END,
      c->>'short', c->>'currency', CASE WHEN b.kind = 'service' THEN 'التنفيذ' ELSE 'التسكين' END)
      USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.checkin_log(_reservation, NULL);
  PERFORM ops_private.hb_check_in_base(_reservation, _note);
END $function$;

DO $mig$
DECLARE def text; old_ text; new_ text; f text;
BEGIN
  old_ := $o$  FOR blk IN SELECT ops_private.hb_checkin_unit_block(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int)
                FROM jsonb_array_elements(_marks) x WHERE x->>'status' = 'in' LOOP
    IF blk IS NOT NULL THEN RAISE EXCEPTION '%', blk USING ERRCODE = '23514'; END IF;
  END LOOP;$o$;
  new_ := old_ || $n$
  PERFORM ops_private.checkin_log(_reservation, _marks);$n$;
  FOREACH f IN ARRAY ARRAY['ops_private.hb_room_mark(uuid,jsonb)', 'ops_private.hb_room_mark_stay(uuid,jsonb)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION '% changed: room money check not found', f; END IF;
    EXECUTE replace(def, old_, new_);
  END LOOP;
END $mig$;

-- ------------------------------------------------------------------ 3. offset as soon as a new liability appears
CREATE OR REPLACE FUNCTION ops_private.offset_on_new_liability()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE sup uuid; cur text;
BEGIN
  IF NEW.stage IN ('hotel_confirmation', 'confirmed') AND OLD.stage IS DISTINCT FROM NEW.stage THEN
    BEGIN
      sup := ops_private.pay_supplier(NEW.reservation_id);
      SELECT m.currency INTO cur FROM ops_private.hb_money(NEW.reservation_id) m;
      PERFORM ops_private.supplier_auto_offset(sup, cur, NEW.reservation_id);
    EXCEPTION WHEN OTHERS THEN
      -- never block a booking for this; finance can run the offset by hand
      RAISE WARNING 'supplier offset skipped for %: %', NEW.reservation_id, SQLERRM;
    END;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER hotel_bookings_offset_on_new_liability AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW EXECUTE FUNCTION ops_private.offset_on_new_liability();
