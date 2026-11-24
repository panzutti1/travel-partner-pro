-- Check-in room by room: the money goes to the room being checked in (owner 2026-11-24, R26-00774: paid 19,650
-- on rooms of 24,700 / 17,950 / 14,600 — the fixed order put the money on the 24,700 room, so no room could
-- check in although the 14,600 room was fully covered).
-- The customer's money on the booking now covers, in this order:
--   1. rooms already checked in (their money stays theirs),
--   2. the rooms being marked «سكن» now, in the order they were marked,
--   3. the others (periods by date, rooms by type and number) — as before.
-- A room checked in this way keeps its money: the rest stays the customer's money on the booking, it never
-- covers another room by itself. Nothing is posted: the money was already paid on the booking.
-- public.checkin_marks_preview(reservation, marks) tells the screen before saving what each marked room takes
-- and what is left. Nothing posted is changed by this migration.

CREATE OR REPLACE FUNCTION ops_private.checkin_coverage(_res uuid, _prefer jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  r0 public.reservations; cust public.parties; cur text; credit_mode boolean := false;
  p record; u jsonb; units jsonb; n int; k int; sum_sell numeric; ours numeric; hotel numeric; given numeric; given_h numeric;
  req numeric; hshare numeric; tc numeric; tp numeric; ta numeric; tcr numeric; rest numeric; cov text; exc uuid;
  pool_c numeric := 0; pool_p numeric := 0; pool_a numeric := 0; pool_cr numeric := 0; coll numeric;
  exposure numeric := 0; credit_start numeric := 0; pord int := 0; prio int; pidx int;
  all_units jsonb := '[]'; heads jsonb := '[]'; done jsonb := '{}'; x jsonb; h jsonb; key text;
  periods jsonb := '[]'; ulist jsonb; short_total numeric := 0; root uuid;
BEGIN
  SELECT * INTO r0 FROM public.reservations WHERE id = _res;
  IF r0.id IS NULL THEN RETURN NULL; END IF;
  root := coalesce(r0.group_id, r0.id);
  SELECT m.currency INTO cur FROM ops_private.hb_money(_res) m;
  SELECT * INTO cust FROM public.parties WHERE id = r0.customer_party_id;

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

  -- every room of the booking with what it needs, in display order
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
    pord := pord + 1;
    hotel := coalesce(ops_private.sup_collect_planned(p.rid), 0);
    ours := greatest(fin_private.cust_due(p.rid, cur) - hotel, 0);
    units := ops_private.checkin_units(p.rid);
    n := jsonb_array_length(units);
    SELECT coalesce(sum((x2->>'sell')::numeric), 0) INTO sum_sell FROM jsonb_array_elements(units) x2;
    heads := heads || jsonb_build_array(jsonb_build_object(
      'reservation_id', p.rid, 'ref', p.ref, 'stage', p.stage, 'start', p.sd, 'end', p.ed,
      'provider', ops_private.checkin_provider_name(p.rid),
      'due', round(fin_private.cust_due(p.rid, cur), 2), 'at_hotel', round(hotel, 2), 'ours', round(ours, 2)));
    given := 0; given_h := 0; k := 0;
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
      -- 1 = already checked in, 2 = marked now (in the order given), 3 = the rest
      pidx := NULL;
      IF _prefer IS NOT NULL AND p.rid = _res THEN
        SELECT o.ord INTO pidx FROM jsonb_array_elements(_prefer) WITH ORDINALITY o(m, ord)
         WHERE o.m->>'status' = 'in' AND o.m->>'room_type_id' = u->>'room_type_id'
           AND (o.m->>'unit_idx')::int = (u->>'unit_idx')::int LIMIT 1;
      END IF;
      prio := CASE WHEN EXISTS (SELECT 1 FROM public.hotel_room_arrivals a
                                 WHERE a.reservation_id = p.rid AND a.room_type_id = (u->>'room_type_id')::uuid
                                   AND a.unit_idx = (u->>'unit_idx')::int AND a.status = 'in') THEN 1
                   WHEN pidx IS NOT NULL THEN 2 ELSE 3 END;
      all_units := all_units || jsonb_build_array(u || jsonb_build_object(
        '_rid', p.rid, '_prio', prio, '_pidx', coalesce(pidx, 0), '_pord', pord, '_uord', k,
        'required', req, 'at_hotel', hshare));
    END LOOP;
  END LOOP;

  -- the money goes to the rooms in priority order
  FOR u IN SELECT value FROM jsonb_array_elements(all_units)
            ORDER BY (value->>'_prio')::int, (value->>'_pidx')::int, (value->>'_pord')::int, (value->>'_uord')::int LOOP
    req := (u->>'required')::numeric;
    tc := least(req, greatest(pool_c, 0)); pool_c := pool_c - tc; rest := req - tc;
    tp := least(rest, greatest(pool_p, 0)); pool_p := pool_p - tp; rest := rest - tp;
    ta := least(rest, greatest(pool_a, 0)); pool_a := pool_a - ta; rest := rest - ta;
    tcr := least(rest, greatest(pool_cr, 0)); pool_cr := pool_cr - tcr; rest := round(rest - tcr, 2);
    SELECT ex.id INTO exc FROM public.checkin_exceptions ex
     WHERE ex.reservation_id = (u->>'_rid')::uuid AND ex.revoked_at IS NULL
       AND (ex.room_type_id IS NULL OR (ex.room_type_id = (u->>'room_type_id')::uuid AND ex.unit_idx = (u->>'unit_idx')::int))
     ORDER BY ex.granted_at DESC LIMIT 1;
    cov := CASE WHEN rest <= 0.005 THEN CASE WHEN tcr > 0.005 THEN 'credit' WHEN ta > 0.005 THEN 'on_arrival'
                                             WHEN tp > 0.005 THEN 'pending_transfer' ELSE 'confirmed' END
                WHEN exc IS NOT NULL THEN 'gm_exception'
                ELSE 'uncovered' END;
    IF cov = 'uncovered' AND (u->>'_rid')::uuid = _res THEN short_total := short_total + rest; END IF;
    key := (u->>'_rid') || '|' || (u->>'room_type_id') || '|' || (u->>'unit_idx');
    done := done || jsonb_build_object(key, (u - '_rid' - '_prio' - '_pidx' - '_pord' - '_uord') || jsonb_build_object(
      'covered_confirmed', tc, 'covered_pending', tp, 'covered_arrival', ta, 'covered_credit', tcr,
      'short', greatest(rest, 0), 'coverage', cov, 'eligible', cov <> 'uncovered', 'exception_id', exc,
      'checked_in', (u->>'_prio')::int = 1));
    exc := NULL;
  END LOOP;

  -- back in display order
  FOR h IN SELECT value FROM jsonb_array_elements(heads) LOOP
    SELECT coalesce(jsonb_agg(done->((x2->>'_rid') || '|' || (x2->>'room_type_id') || '|' || (x2->>'unit_idx'))
                              ORDER BY (x2->>'_uord')::int), '[]')
      INTO ulist FROM jsonb_array_elements(all_units) x2 WHERE x2->>'_rid' = h->>'reservation_id';
    periods := periods || jsonb_build_array(h || jsonb_build_object('units', ulist));
  END LOOP;

  RETURN jsonb_build_object('reservation_id', _res, 'group_id', root, 'currency', cur,
    'customer_id', r0.customer_party_id, 'credit', credit_mode,
    'credit_limit', CASE WHEN credit_mode THEN coalesce(cust.credit_limit, 0) END,
    'credit_other_exposure', CASE WHEN credit_mode THEN round(exposure, 2) END,
    'credit_available', CASE WHEN credit_mode THEN round(credit_start, 2) END,
    'short', round(short_total, 2), 'periods', periods);
END $$;
REVOKE ALL ON FUNCTION ops_private.checkin_coverage(uuid, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.checkin_coverage(_res uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.checkin_coverage(_res, NULL::jsonb)
$$;
REVOKE ALL ON FUNCTION ops_private.checkin_coverage(uuid) FROM PUBLIC, anon, authenticated;

-- Why one room can't be marked «سكن», with the rooms marked together taking the money first.
CREATE OR REPLACE FUNCTION ops_private.hb_checkin_unit_block(_res uuid, _type uuid, _idx int, _marks jsonb)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; u jsonb;
BEGIN
  c := ops_private.checkin_coverage(_res, _marks);
  SELECT x INTO u FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
   WHERE (per->>'reservation_id')::uuid = _res AND (x->>'room_type_id')::uuid = _type AND (x->>'unit_idx')::int = _idx;
  IF u IS NULL OR (u->>'eligible')::boolean THEN RETURN NULL; END IF;
  RETURN format('%s%s محتاجة %s %s من نصيبنا ولسه مش متغطية — حصّل الأول أو اطلب استثناء من المدير العام',
    u->>'name', CASE WHEN coalesce(u->>'guest', '') <> '' THEN ' (' || (u->>'guest') || ')' ELSE '' END,
    to_char((u->>'short')::numeric, 'FM999G999G990D00'), c->>'currency');
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_checkin_unit_block(uuid, uuid, int, jsonb) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.hb_checkin_unit_block(_res uuid, _type uuid, _idx int)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.hb_checkin_unit_block(_res, _type, _idx, NULL::jsonb)
$$;

-- the rule recorded for marked rooms uses the same order
CREATE OR REPLACE FUNCTION ops_private.checkin_log(_res uuid, _marks jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; units jsonb;
BEGIN
  c := ops_private.checkin_coverage(_res, _marks);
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

DO $mig$
DECLARE def text; old_ text; new_ text; f text;
BEGIN
  old_ := $o$ops_private.hb_checkin_unit_block(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int)$o$;
  new_ := $n$ops_private.hb_checkin_unit_block(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int, _marks)$n$;
  FOREACH f IN ARRAY ARRAY['ops_private.hb_room_mark(uuid,jsonb)', 'ops_private.hb_room_mark_stay(uuid,jsonb)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION '% changed: room money check not found', f; END IF;
    EXECUTE replace(def, old_, new_);
  END LOOP;
END $mig$;

-- What the screen shows before saving: each room marked «سكن» with what it takes from the money paid, and
-- what is left of it afterwards.
CREATE OR REPLACE FUNCTION public.checkin_marks_preview(_reservation uuid, _marks jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; rooms jsonb; paid numeric; used numeric; cur text;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على التسكين' USING ERRCODE = '42501';
  END IF;
  c := ops_private.checkin_coverage(_reservation, _marks);
  cur := c->>'currency';
  SELECT coalesce(jsonb_agg(x || jsonb_build_object('taken', (x->>'covered_confirmed')::numeric + (x->>'covered_pending')::numeric)
                            ORDER BY o.ord), '[]')
    INTO rooms
    FROM jsonb_array_elements(_marks) WITH ORDINALITY o(m, ord)
    JOIN LATERAL (SELECT x FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
                   WHERE (per->>'reservation_id')::uuid = _reservation AND x->>'room_type_id' = o.m->>'room_type_id'
                     AND (x->>'unit_idx')::int = (o.m->>'unit_idx')::int) z ON true
   WHERE o.m->>'status' = 'in';
  -- the customer's money on the booking (confirmed + waiting transfers) and what the checked-in / marked rooms take
  SELECT coalesce(sum(fin_private.cust_paid(r.id, cur)), 0) INTO paid
    FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
   WHERE coalesce(r.group_id, r.id) = (c->>'group_id')::uuid AND r.status <> 'draft' AND hb.stage <> 'cancelled';
  SELECT coalesce(sum((x->>'covered_confirmed')::numeric + (x->>'covered_pending')::numeric), 0) INTO used
    FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
   WHERE (x->>'checked_in')::boolean
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) m
                  WHERE m->>'status' = 'in' AND (per->>'reservation_id')::uuid = _reservation
                    AND m->>'room_type_id' = x->>'room_type_id' AND (m->>'unit_idx')::int = (x->>'unit_idx')::int);
  RETURN jsonb_build_object('currency', cur, 'paid', round(paid, 2), 'used', round(used, 2),
    'left', round(greatest(paid - used, 0), 2), 'rooms', rooms,
    'blocked', (SELECT count(*) FROM jsonb_array_elements(rooms) x WHERE NOT (x->>'eligible')::boolean));
END $$;
REVOKE ALL ON FUNCTION public.checkin_marks_preview(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_marks_preview(uuid, jsonb) TO authenticated;
