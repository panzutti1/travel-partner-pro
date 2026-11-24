-- ARRIVAL MANIFEST & FINANCIAL CHECK-IN — batch 1 (owner's decisions 2026-11-24).
-- Depends on 20261124090000_booking_group_supplier_settlement (group_settle_core, pay_hotel_part edit).
--
-- 1. Check-in eligibility per room / unit. What a room needs = its price − its share of the part the
--    customer pays the hotel directly (our share only; the hotel part is shown, never blocks). The
--    customer's money on the whole booking group (confirmed first, then transfers finance hasn't
--    confirmed yet, then the planned arrival collection) covers rooms in a fixed order: periods by date,
--    rooms by type and number. A transfer waiting for finance ALLOWS check-in (supersedes the old block).
--    The general manager may allow a room / booking by exception (reason; never on a booking he made
--    or follows).
-- 2. Recording what the hotel actually collected needs the new permission checkin.supplier_cash_confirm.
--    Less than agreed: the difference stays between the customer and the hotel — a non-cash assignment
--    document «اتفاق: العميل يسدده للفندق مباشرة» (method hotel_assign) lowers both what the customer owes
--    us and what we owe the hotel; nothing is paid in cash, nothing posted is rewritten.
-- 3. Automatic offset: our free credit with a supplier (not his insurance) is set against his open dues,
--    every allocation logged in supplier_offset_log (also what pay_hotel_part already nets).
--
-- Nothing posted is changed by this migration.

-- ------------------------------------------------------------------ 0. data
INSERT INTO public.access_permissions (role_code, permission)
SELECT r, 'checkin.supplier_cash_confirm'
  FROM unnest(ARRAY['general_manager', 'system_administrator', 'finance', 'operations', 'reservations_manager']) r
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

INSERT INTO public.payment_methods (code, name_ar, kind, sort_order)
SELECT 'hotel_assign', 'اتفاق: العميل يسدده للفندق مباشرة', 'other', 92
 WHERE NOT EXISTS (SELECT 1 FROM public.payment_methods WHERE code = 'hotel_assign');

ALTER TABLE public.reservation_payment_plans
  ADD COLUMN IF NOT EXISTS hotel_agreed numeric CHECK (hotel_agreed IS NULL OR hotel_agreed >= 0),
  ADD COLUMN IF NOT EXISTS hotel_assigned numeric NOT NULL DEFAULT 0 CHECK (hotel_assigned >= 0);
COMMENT ON COLUMN public.reservation_payment_plans.hotel_agreed IS
  'What was agreed the customer pays the hotel directly, kept when the collection is recorded at another amount';
COMMENT ON COLUMN public.reservation_payment_plans.hotel_assigned IS
  'Part of the agreement the hotel did not collect, assigned to the customer (non-cash, method hotel_assign)';

CREATE TABLE IF NOT EXISTS public.checkin_exceptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  room_type_id uuid,          -- null = the whole booking (no FK: outside units use synthetic ids)
  unit_idx int,
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 3 AND 1000),
  granted_by uuid NOT NULL,
  granted_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_note text NOT NULL DEFAULT '',
  CHECK ((room_type_id IS NULL) = (unit_idx IS NULL))
);
CREATE INDEX IF NOT EXISTS checkin_exceptions_res ON public.checkin_exceptions (reservation_id) WHERE revoked_at IS NULL;
ALTER TABLE public.checkin_exceptions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checkin_exceptions FROM anon, authenticated;

CREATE TABLE IF NOT EXISTS public.supplier_offset_log (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  document_id uuid NOT NULL REFERENCES public.fin_documents(id),
  source_reservation_id uuid REFERENCES public.reservations(id),
  target_reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  amount numeric NOT NULL CHECK (amount > 0),
  kind text NOT NULL CHECK (kind IN ('hotel_excess', 'auto_offset')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS supplier_offset_log_sup ON public.supplier_offset_log (supplier_party_id, created_at DESC);
ALTER TABLE public.supplier_offset_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_offset_log FROM anon, authenticated;

-- both are records: no deletes; an exception may only be revoked, a log row never changes
CREATE OR REPLACE FUNCTION ops_private.checkin_records_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'السجل ده مايتمسحش' USING ERRCODE = '42501'; END IF;
  IF TG_TABLE_NAME = 'supplier_offset_log' THEN RAISE EXCEPTION 'سجل المقاصة مايتعدلش' USING ERRCODE = '42501'; END IF;
  IF OLD.revoked_at IS NOT NULL
     OR (to_jsonb(NEW) - 'revoked_at' - 'revoked_by' - 'revoke_note') <> (to_jsonb(OLD) - 'revoked_at' - 'revoked_by' - 'revoke_note') THEN
    RAISE EXCEPTION 'الاستثناء بيتلغي بس' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS checkin_exceptions_guard ON public.checkin_exceptions;
CREATE TRIGGER checkin_exceptions_guard BEFORE UPDATE OR DELETE ON public.checkin_exceptions
  FOR EACH ROW EXECUTE FUNCTION ops_private.checkin_records_guard();
DROP TRIGGER IF EXISTS supplier_offset_log_guard ON public.supplier_offset_log;
CREATE TRIGGER supplier_offset_log_guard BEFORE UPDATE OR DELETE ON public.supplier_offset_log
  FOR EACH ROW EXECUTE FUNCTION ops_private.checkin_records_guard();

-- ------------------------------------------------------------------ 1. units and coverage
-- The rooms / persons of one booking line in the manifest's order, with their booked price.
CREATE OR REPLACE FUNCTION ops_private.checkin_units(_res uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; out jsonb := '[]'; rm record; i int; x jsonb;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _res;
  IF b.reservation_id IS NULL THEN RETURN '[]'; END IF;
  IF b.stay_id IS NOT NULL THEN
    FOR rm IN SELECT x2.room_type_id, x2.qty, x2.sell_total, x2.guest_names, t.name_ar
                FROM public.reservation_stay_rooms x2 JOIN public.room_types t ON t.id = x2.room_type_id
               WHERE x2.stay_id = b.stay_id ORDER BY t.name_ar, x2.room_type_id LOOP
      FOR i IN 0 .. coalesce(rm.qty, 0) - 1 LOOP
        out := out || jsonb_build_array(jsonb_build_object('room_type_id', rm.room_type_id, 'unit_idx', i, 'name', rm.name_ar,
                 'guest', coalesce(rm.guest_names[i + 1], ''), 'sell', round(coalesce(rm.sell_total, 0) / greatest(rm.qty, 1), 2)));
      END LOOP;
    END LOOP;
  ELSIF b.extra_id IS NOT NULL THEN
    SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
    FOR x IN SELECT value FROM jsonb_array_elements(ops_private.ext_units(e)) LOOP
      out := out || jsonb_build_array(jsonb_build_object('room_type_id', x->'room_type_id', 'unit_idx', x->'unit_idx',
               'name', x->'name', 'guest', x->'guest', 'sell', coalesce((x->>'sell')::numeric, 0)));
    END LOOP;
  END IF;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION ops_private.checkin_units(uuid) FROM PUBLIC, anon, authenticated;

-- The provider's name as the customer should read it: the hotel (never the intermediary).
CREATE OR REPLACE FUNCTION ops_private.checkin_provider_name(_res uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(a.name, nullif(e.details->>'hotel_name', ''),
                  CASE WHEN e.service_kind = 'hotel' THEN e.description END,
                  (SELECT p.name FROM public.parties p WHERE p.id = ops_private.pay_supplier(_res)), e.description, '')
    FROM public.hotel_bookings hb
    LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
    LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
    LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
   WHERE hb.reservation_id = _res
$$;
REVOKE ALL ON FUNCTION ops_private.checkin_provider_name(uuid) FROM PUBLIC, anon, authenticated;

-- Coverage of every room of the booking group (same customer, same currency as _res). Internal.
CREATE OR REPLACE FUNCTION ops_private.checkin_coverage(_res uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  r0 public.reservations; cur text; cs jsonb; credit_mode boolean; head numeric;
  p record; u jsonb; units jsonb; n int; k int; sum_sell numeric; ours numeric; hotel numeric; given numeric; given_h numeric;
  req numeric; hshare numeric; tc numeric; tp numeric; ta numeric; rest numeric; cov text; exc uuid;
  pool_c numeric := 0; pool_p numeric := 0; pool_a numeric := 0; coll numeric;
  periods jsonb := '[]'; ulist jsonb; short_total numeric := 0; credit_ok boolean;
BEGIN
  SELECT * INTO r0 FROM public.reservations WHERE id = _res;
  IF r0.id IS NULL THEN RETURN NULL; END IF;
  SELECT m.currency INTO cur FROM ops_private.hb_money(_res) m;
  cs := ops_private.credit_status(r0.customer_party_id);
  credit_mode := cs->>'mode' = 'credit';
  head := coalesce((cs->>'headroom')::numeric, 0);

  -- the money of the whole booking
  FOR p IN
    SELECT r.id rid FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
     WHERE coalesce(r.group_id, r.id) = coalesce(r0.group_id, r0.id) AND r.customer_party_id = r0.customer_party_id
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
    SELECT r.id rid, r.ref, hb.stage, hb.credit_approved_at,
           coalesce(s.check_in, e.service_date) sd, coalesce(s.check_out, e.service_date) ed
      FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
      LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
      LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
     WHERE coalesce(r.group_id, r.id) = coalesce(r0.group_id, r0.id) AND r.customer_party_id = r0.customer_party_id
       AND r.status <> 'draft' AND hb.stage <> 'cancelled'
       AND (SELECT m.currency FROM ops_private.hb_money(r.id) m) = cur
     ORDER BY coalesce(s.check_in, e.service_date) NULLS LAST, r.ref
  LOOP
    hotel := coalesce(ops_private.sup_collect_planned(p.rid), 0);
    ours := greatest(fin_private.cust_due(p.rid, cur) - hotel, 0);
    units := ops_private.checkin_units(p.rid);
    n := jsonb_array_length(units);
    SELECT coalesce(sum((x->>'sell')::numeric), 0) INTO sum_sell FROM jsonb_array_elements(units) x;
    credit_ok := credit_mode AND (head >= 0 OR p.credit_approved_at IS NOT NULL);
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
      ta := least(rest, greatest(pool_a, 0)); pool_a := pool_a - ta; rest := round(rest - ta, 2);
      SELECT x.id INTO exc FROM public.checkin_exceptions x
       WHERE x.reservation_id = p.rid AND x.revoked_at IS NULL
         AND (x.room_type_id IS NULL OR (x.room_type_id = (u->>'room_type_id')::uuid AND x.unit_idx = (u->>'unit_idx')::int))
       ORDER BY x.granted_at DESC LIMIT 1;
      cov := CASE WHEN rest <= 0.005 THEN CASE WHEN ta > 0.005 THEN 'on_arrival' WHEN tp > 0.005 THEN 'pending_transfer' ELSE 'confirmed' END
                  WHEN exc IS NOT NULL THEN 'gm_exception'
                  WHEN credit_ok THEN 'credit'
                  ELSE 'uncovered' END;
      IF cov = 'uncovered' AND p.rid = _res THEN short_total := short_total + rest; END IF;
      ulist := ulist || jsonb_build_array(u || jsonb_build_object(
        'required', req, 'at_hotel', hshare, 'covered_confirmed', tc, 'covered_pending', tp, 'covered_arrival', ta,
        'short', greatest(rest, 0), 'coverage', cov, 'eligible', cov <> 'uncovered', 'exception_id', exc));
      exc := NULL;
    END LOOP;
    periods := periods || jsonb_build_array(jsonb_build_object(
      'reservation_id', p.rid, 'ref', p.ref, 'stage', p.stage, 'start', p.sd, 'end', p.ed,
      'provider', ops_private.checkin_provider_name(p.rid),
      'due', round(fin_private.cust_due(p.rid, cur), 2), 'at_hotel', round(hotel, 2), 'ours', round(ours, 2),
      'units', ulist));
  END LOOP;

  RETURN jsonb_build_object('reservation_id', _res, 'group_id', coalesce(r0.group_id, r0.id), 'currency', cur,
    'customer_id', r0.customer_party_id, 'credit', credit_mode,
    'short', round(short_total, 2), 'periods', periods);
END $$;
REVOKE ALL ON FUNCTION ops_private.checkin_coverage(uuid) FROM PUBLIC, anon, authenticated;

-- Why one room can't be marked «سكن» (null = it can).
CREATE OR REPLACE FUNCTION ops_private.hb_checkin_unit_block(_res uuid, _type uuid, _idx int)
RETURNS text LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; u jsonb;
BEGIN
  c := ops_private.checkin_coverage(_res);
  SELECT x INTO u FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
   WHERE (per->>'reservation_id')::uuid = _res AND (x->>'room_type_id')::uuid = _type AND (x->>'unit_idx')::int = _idx;
  IF u IS NULL OR (u->>'eligible')::boolean THEN RETURN NULL; END IF;
  RETURN format('%s%s محتاجة %s %s من نصيبنا ولسه مش متغطية — حصّل الأول أو اطلب استثناء من المدير العام',
    u->>'name', CASE WHEN coalesce(u->>'guest', '') <> '' THEN ' (' || (u->>'guest') || ')' ELSE '' END,
    to_char((u->>'short')::numeric, 'FM999G999G990D00'), c->>'currency');
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_checkin_unit_block(uuid, uuid, int) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 2. supplier cash, shortfall, offsets
-- Our free credit with a supplier (his insurance excluded) against his open dues, oldest first (the
-- given booking group first). Every allocation logged. Returns what was offset.
CREATE OR REPLACE FUNCTION ops_private.supplier_auto_offset(_sup uuid, _cur text, _source uuid)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE bal numeric; d record; o record; take numeric; avail numeric; total numeric := 0; doc public.fin_documents; root uuid;
BEGIN
  IF _sup IS NULL OR _cur IS NULL THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vx-sup-offset:' || _sup::text || ':' || _cur));
  SELECT balance INTO bal FROM ops_private.sup_pools(_sup, _cur);
  IF coalesce(bal, 0) <= 0.005 THEN RETURN 0; END IF;
  SELECT coalesce(group_id, id) INTO root FROM public.reservations WHERE id = _source;
  PERFORM set_config('vx.sys_alloc', 'on', true);
  FOR d IN
    SELECT fd.id, fd.amount - fin_private.doc_allocated(fd.id) free_amt
      FROM public.fin_documents fd
     WHERE fd.party_id = _sup AND fd.currency = _cur AND fd.kind = 'supplier_payment' AND fd.status = 'posted'
       AND coalesce(fin_private.transfer_state(fd.id), 'confirmed') NOT IN ('pending', 'rejected')
       AND NOT EXISTS (SELECT 1 FROM public.transfer_requests q WHERE q.document_id = fd.id AND q.purpose = 'supplier_insurance')
       AND fd.amount - fin_private.doc_allocated(fd.id) > 0.005
     ORDER BY fd.doc_date, fd.created_at
  LOOP
    EXIT WHEN bal <= 0.005;
    avail := least(d.free_amt, bal);
    FOR o IN
      SELECT od.reservation_id, od.ref,
             od.owed - CASE WHEN ops_private.pay_supplier(od.reservation_id) = _sup
                            THEN coalesce(ops_private.sup_collect_planned(od.reservation_id), 0) ELSE 0 END room
        FROM ops_private.supplier_open_dues(_sup, _cur) od
        JOIN public.reservations rr ON rr.id = od.reservation_id
        JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
       WHERE hb.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')
          OR (hb.stage = 'cancelled' AND ops_private.cancel_state(rr.id) = 'approved')
       ORDER BY (coalesce(rr.group_id, rr.id) = root) DESC, rr.created_at
    LOOP
      EXIT WHEN avail <= 0.005;
      take := round(least(avail, o.room), 2);
      CONTINUE WHEN take <= 0.005;
      CONTINUE WHEN EXISTS (SELECT 1 FROM public.fin_allocations a WHERE a.document_id = d.id AND a.reservation_id = o.reservation_id AND a.status = 'active');
      SELECT * INTO doc FROM public.fin_documents WHERE id = d.id;
      PERFORM fin_private.alloc(doc, o.reservation_id, take, 'مقاصة تلقائية من رصيدنا عند المورد');
      INSERT INTO public.supplier_offset_log(supplier_party_id, currency, document_id, source_reservation_id, target_reservation_id, amount, kind, note)
      VALUES (_sup, _cur, d.id, _source, o.reservation_id, take, 'auto_offset', 'مقاصة تلقائية من رصيدنا عند المورد على حجز ' || o.ref);
      avail := avail - take; bal := bal - take; total := total + take;
    END LOOP;
  END LOOP;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  RETURN round(total, 2);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_auto_offset(uuid, text, uuid) FROM PUBLIC, anon, authenticated;

-- What the hotel / supplier ACTUALLY collected from the customer, recorded once per booking line.
-- Less than agreed: the rest is assigned to the customer (he pays the hotel directly as agreed).
CREATE OR REPLACE FUNCTION ops_private.supplier_collect_record(_res uuid, _collected numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  pl public.reservation_payment_plans; r public.reservations; st text; mon record; sup uuid; m uuid;
  amt numeric := round(coalesce(_collected, 0), 2); agreed numeric := 0; short numeric; assigned numeric := 0;
  cust_left numeric; o record; take numeric; rooms jsonb := '[]'; x jsonb; d public.fin_documents; offset_ numeric;
BEGIN
  IF NOT public.access_can('checkin.supplier_cash_confirm') THEN
    RAISE EXCEPTION 'تسجيل اللي اتحصّل فعلًا عند الفندق / المورد محتاج صلاحية «تأكيد تحصيل الكاش عند المورد»' USING ERRCODE = '42501';
  END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _res;
  IF st IS NULL THEN RAISE EXCEPTION 'الحجز مش موجود' USING ERRCODE = '23503'; END IF;
  IF st NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN
    RAISE EXCEPTION 'سجّل اللي اتدفع عند المورد بعد ما الحجز يتبعت للمورد' USING ERRCODE = '23514';
  END IF;
  IF amt < 0 THEN RAISE EXCEPTION 'المبلغ لازم يكون موجب' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _res;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  IF pl.hotel_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'التحصيل عند المورد في الحجز % اتسجل خلاص', r.ref USING ERRCODE = '23514';
  END IF;
  SELECT * INTO mon FROM ops_private.hb_money(_res);
  cust_left := fin_private.cust_due(_res, mon.currency) - fin_private.cust_paid(_res, mon.currency);
  IF amt > cust_left + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', r.ref, greatest(cust_left, 0), mon.currency USING ERRCODE = '23514';
  END IF;
  agreed := least(coalesce(pl.hotel_amount, 0), greatest(cust_left, 0));
  sup := ops_private.pay_supplier(_res);
  IF sup IS NULL THEN RAISE EXCEPTION 'الحجز % مالوش مورد يتسجل عنده التحصيل', r.ref USING ERRCODE = '23514'; END IF;

  IF pl.reservation_id IS NULL THEN
    IF amt = 0 THEN RETURN jsonb_build_object('recorded', false, 'amount', 0); END IF;
    INSERT INTO public.reservation_payment_plans(reservation_id, currency, total, prepay_pct, prepay_min, arrival_amount, hotel_amount, hotel_agreed)
    VALUES (_res, mon.currency, mon.due, 0, 0, 0, amt, amt);
  ELSE
    UPDATE public.reservation_payment_plans
       SET hotel_agreed = coalesce(hotel_agreed, hotel_amount), hotel_amount = amt,
           arrival_amount = least(arrival_amount, greatest(mon.due - greatest(amt, agreed), 0))
     WHERE reservation_id = _res;
  END IF;
  IF amt > 0 THEN PERFORM ops_private.pay_hotel_part(_res); END IF;

  short := round(agreed - amt, 2);
  IF short > 0.005 THEN
    -- room on this period first, then the same booking's other periods (same customer, supplier, currency)
    FOR o IN
      -- never into what another period's own hotel collection is planned to cover
      SELECT rr.id rid,
             least(greatest(fin_private.sup_due(rr.id, sup, mon.currency) - fin_private.sup_paid(rr.id, sup, mon.currency)
                            - CASE WHEN rr.id <> _res AND ops_private.pay_supplier(rr.id) = sup
                                   THEN coalesce(ops_private.sup_collect_planned(rr.id), 0) ELSE 0 END, 0),
                   greatest(fin_private.cust_due(rr.id, mon.currency) - fin_private.cust_paid(rr.id, mon.currency)
                            - CASE WHEN rr.id <> _res THEN coalesce(ops_private.sup_collect_planned(rr.id), 0) ELSE 0 END, 0)) room
        FROM public.reservations rr JOIN public.hotel_bookings hb ON hb.reservation_id = rr.id
        LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
        LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
       WHERE coalesce(rr.group_id, rr.id) = coalesce(r.group_id, r.id) AND rr.customer_party_id = r.customer_party_id
         AND rr.status <> 'draft' AND hb.stage <> 'cancelled' AND hb.stage <> 'awaiting'
         AND fin_private.sup_due(rr.id, sup, mon.currency) IS NOT NULL
       ORDER BY (rr.id = _res) DESC, coalesce(s.check_in, e.service_date) NULLS LAST, rr.ref
    LOOP
      take := round(least(short - assigned, o.room), 2);
      CONTINUE WHEN take <= 0.005;
      rooms := rooms || jsonb_build_object('rid', o.rid, 'amount', take);
      assigned := assigned + take;
      EXIT WHEN short - assigned <= 0.005;
    END LOOP;
    IF assigned > 0.005 THEN
      SELECT id INTO m FROM public.payment_methods WHERE code = 'hotel_assign';
      d := fin_private.insert_doc(gen_random_uuid(), 'direct_payment', 'posted', r.customer_party_id, sup, NULL, NULL, m, mon.currency, assigned,
                                  ops_private.hb_today(), '', '',
                                  'اتفاق: العميل يسدده للفندق مباشرة — حجز ' || r.ref || ' (المتفق ' || agreed || '، اتحصّل ' || amt || ')'
                                    || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END,
                                  '', '[]', NULL);
      PERFORM set_config('vx.sys_alloc', 'on', true);
      FOR x IN SELECT value FROM jsonb_array_elements(rooms) LOOP
        PERFORM fin_private.alloc(d, (x->>'rid')::uuid, (x->>'amount')::numeric, 'اتفاق: العميل يسدده للفندق مباشرة');
      END LOOP;
      PERFORM set_config('vx.sys_alloc', 'off', true);
    END IF;
  END IF;
  UPDATE public.reservation_payment_plans
     SET hotel_assigned = round(assigned, 2), hotel_document_id = coalesce(hotel_document_id, d.id)
   WHERE reservation_id = _res;
  PERFORM ops_private.res_event(_res, 'supplier_collect_recorded', NULL, NULL, coalesce(_note, ''),
    jsonb_build_object('agreed', agreed, 'collected', amt, 'assigned', round(assigned, 2),
                       'not_assigned', greatest(round(short - assigned, 2), 0), 'currency', mon.currency));
  offset_ := ops_private.supplier_auto_offset(sup, mon.currency, _res);
  RETURN jsonb_build_object('recorded', true, 'amount', amt, 'agreed', agreed, 'assigned', round(assigned, 2),
                            'not_assigned', greatest(round(coalesce(short, 0) - assigned, 2), 0), 'offset', offset_);
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_collect_record(uuid, numeric, text) FROM PUBLIC, anon, authenticated;

-- ------------------------------------------------------------------ 3. check-in rules (edits of live definitions)
CREATE OR REPLACE FUNCTION ops_private.hb_check_in(_reservation uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE r public.reservations; p public.parties; b public.hotel_bookings; c jsonb;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  SELECT * INTO p FROM public.parties WHERE id = r.customer_party_id;
  IF coalesce(p.payment_mode, '') <> 'credit' THEN
    -- our share only (the part paid at the hotel never blocks); a transfer finance hasn't confirmed
    -- yet counts; a GM exception lets a room in
    c := ops_private.checkin_coverage(_reservation);
    IF coalesce((c->>'short')::numeric, 0) > 0.005 THEN
      RAISE EXCEPTION '%', format('العميل لسه عليه %s %s من نصيبنا — سجّل الدفع قبل %s (أو اطلب استثناء من المدير العام)',
        c->>'short', c->>'currency', CASE WHEN b.kind = 'service' THEN 'التنفيذ' ELSE 'التسكين' END)
        USING ERRCODE = '23514';
    END IF;
  END IF;
  PERFORM ops_private.hb_check_in_base(_reservation, _note);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hb_check_in_collect(_reservation uuid, _note text, _collected numeric)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE pl public.reservation_payment_plans;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  -- the agreed amount is recorded by the check-in itself; another amount = actual collection (permission)
  IF _collected IS NOT NULL AND pl.hotel_document_id IS NULL
     AND round(_collected, 2) <> round(coalesce(pl.hotel_amount, 0), 2) THEN
    PERFORM ops_private.supplier_collect_record(_reservation, _collected, _note);
  END IF;
  PERFORM ops_private.hb_check_in(_reservation, _note);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.supplier_collect_now(_reservation uuid, _amount numeric)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE amt numeric := round(coalesce(_amount, 0), 2);
BEGIN
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي العميل دفعه عند المورد' USING ERRCODE = '23514'; END IF;
  RETURN ops_private.supplier_collect_record(_reservation, amt, '');
END $function$;

DO $mig$
DECLARE def text; old_ text; new_ text; f text;
BEGIN
  -- a transfer finance hasn't confirmed no longer stops check-in (owner 2026-11-24)
  def := pg_get_functiondef('ops_private.hb_check_in_base(uuid,text)'::regprocedure);
  old_ := $o$  IF ops_private.hb_pending_transfers(_reservation) > 0 THEN
    RAISE EXCEPTION '%', CASE WHEN b.kind = 'service' THEN 'يوجد تحويل لم تؤكده الحسابات بعد؛ التنفيذ بعد تأكيد التحويلات'
                              ELSE 'يوجد تحويل لم تؤكده الحسابات بعد؛ التسكين بعد تأكيد التحويلات' END USING ERRCODE = '23514';
  END IF;
$o$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'hb_check_in_base changed: pending-transfer block not found'; END IF;
  EXECUTE replace(def, old_, '');

  -- room by room: each room marked «سكن» must be covered (or allowed by the GM)
  old_ := $o$  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) x WHERE x->>'status' = 'in') THEN
    blk := ops_private.hb_checkin_money_block(_reservation);
    IF blk IS NOT NULL THEN RAISE EXCEPTION '%', blk USING ERRCODE = '23514'; END IF;
  END IF;$o$;
  new_ := $n$  FOR blk IN SELECT ops_private.hb_checkin_unit_block(_reservation, (x->>'room_type_id')::uuid, (x->>'unit_idx')::int)
                FROM jsonb_array_elements(_marks) x WHERE x->>'status' = 'in' LOOP
    IF blk IS NOT NULL THEN RAISE EXCEPTION '%', blk USING ERRCODE = '23514'; END IF;
  END LOOP;$n$;
  FOREACH f IN ARRAY ARRAY['ops_private.hb_room_mark(uuid,jsonb)', 'ops_private.hb_room_mark_stay(uuid,jsonb)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION '% changed: money block not found', f; END IF;
    EXECUTE replace(def, old_, new_);
  END LOOP;

  -- pay_hotel_part: log every offset of what the hotel collected above a period's cost, then offset
  -- any other free credit we have with him
  def := pg_get_functiondef('ops_private.pay_hotel_part(uuid)'::regprocedure);
  old_ := $o$      PERFORM fin_private.alloc(sp, o.reservation_id, take, 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);$o$;
  new_ := $n$      PERFORM fin_private.alloc(sp, o.reservation_id, take, 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);
      INSERT INTO public.supplier_offset_log(supplier_party_id, currency, document_id, source_reservation_id, target_reservation_id, amount, kind, note)
      VALUES (sup, pl.currency, sp.id, _reservation, o.reservation_id, take, 'hotel_excess', 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'pay_hotel_part changed: offset allocation not found'; END IF;
  def := replace(def, old_, new_);
  old_ := $o$  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.reservation_payment_plans SET hotel_document_id = coalesce(d.id, rc.id) WHERE reservation_id = _reservation;$o$;
  new_ := $n$  PERFORM set_config('vx.sys_alloc', 'off', true);
  UPDATE public.reservation_payment_plans SET hotel_document_id = coalesce(d.id, rc.id),
         hotel_agreed = coalesce(hotel_agreed, hotel_amount) WHERE reservation_id = _reservation;
  PERFORM ops_private.supplier_auto_offset(sup, pl.currency, _reservation);$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'pay_hotel_part changed: plan update not found'; END IF;
  EXECUTE replace(def, old_, new_);

  -- statements: the customer reads the hotel's name; the supplier's «لينا عنده» only once recorded
  def := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
  old_ := $o$'notes', CASE WHEN _side = 'customer' THEN 'يُسدَّد لدى مقدم الخدمة عند تنفيذ الخدمة'$o$;
  new_ := $n$'notes', CASE WHEN _side = 'customer'
                      THEN 'يُسدَّد لـ ' || coalesce(nullif(ops_private.checkin_provider_name(rid), ''), 'مقدم الخدمة') || ' مباشرة عند تنفيذ الخدمة'$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'party_statement_detail changed: customer note not found'; END IF;
  def := replace(def, old_, new_);
  old_ := $o$الفرق %s لينا عنده (بيتخصم من اللي علينا له)$o$;
  new_ := $n$الفرق %s هيبقى لينا عنده بعد ما التحصيل يتسجل$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'party_statement_detail changed: supplier note not found'; END IF;
  EXECUTE replace(def, old_, new_);
END $mig$;

-- ------------------------------------------------------------------ 4. public entry points
CREATE OR REPLACE FUNCTION public.checkin_coverage(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; r public.reservations;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على التسكين' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  c := ops_private.checkin_coverage(_reservation);
  RETURN c || jsonb_build_object(
    'can_grant', public.access_can('transfer_requests.approve')
                 AND auth.uid() IS DISTINCT FROM r.created_by AND auth.uid() IS DISTINCT FROM r.owner_id,
    'can_record_cash', public.access_can('checkin.supplier_cash_confirm'),
    'exceptions', coalesce((SELECT jsonb_agg(jsonb_build_object('id', x.id, 'reservation_id', x.reservation_id,
                    'room_type_id', x.room_type_id, 'unit_idx', x.unit_idx, 'reason', x.reason, 'granted_at', x.granted_at,
                    'granted_by', (SELECT full_name FROM public.profiles WHERE id = x.granted_by)) ORDER BY x.granted_at)
                    FROM public.checkin_exceptions x JOIN public.reservations rr ON rr.id = x.reservation_id
                   WHERE coalesce(rr.group_id, rr.id) = (c->>'group_id')::uuid AND x.revoked_at IS NULL), '[]'));
END $$;
REVOKE ALL ON FUNCTION public.checkin_coverage(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_coverage(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.checkin_exception_grant(_reservation uuid, _room_type uuid, _unit int, _reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.reservations; st text; id_ uuid;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'استثناء التسكين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF auth.uid() = r.created_by OR auth.uid() = r.owner_id
     OR EXISTS (SELECT 1 FROM public.reservation_helpers h WHERE h.reservation_id = r.id AND h.user_id = auth.uid() AND h.removed_at IS NULL) THEN
    RAISE EXCEPTION 'الحجز ده إنت عامله أو ماسكه — استثناء التسكين لازم يوافق عليه مدير عام تاني' USING ERRCODE = '42501';
  END IF;
  SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF st IS NULL OR st NOT IN ('hotel_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'الاستثناء لحجز مستني التسكين' USING ERRCODE = '23514';
  END IF;
  IF length(btrim(coalesce(_reason, ''))) < 3 THEN RAISE EXCEPTION 'اكتب سبب الاستثناء' USING ERRCODE = '23514'; END IF;
  IF (_room_type IS NULL) <> (_unit IS NULL) THEN RAISE EXCEPTION 'اختار الغرفة أو الحجز كله' USING ERRCODE = '22023'; END IF;
  IF _room_type IS NOT NULL AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ops_private.checkin_units(_reservation)) x
                                              WHERE (x->>'room_type_id')::uuid = _room_type AND (x->>'unit_idx')::int = _unit) THEN
    RAISE EXCEPTION 'غرفة / فرد غير موجود في الحجز' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.checkin_exceptions(reservation_id, room_type_id, unit_idx, reason, granted_by)
  VALUES (_reservation, _room_type, _unit, btrim(_reason), auth.uid()) RETURNING id INTO id_;
  PERFORM ops_private.res_event(_reservation, 'checkin_exception', NULL, NULL, btrim(_reason),
    jsonb_build_object('id', id_, 'room_type_id', _room_type, 'unit_idx', _unit));
  RETURN id_;
END $$;
REVOKE ALL ON FUNCTION public.checkin_exception_grant(uuid, uuid, int, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_exception_grant(uuid, uuid, int, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.checkin_exception_revoke(_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x public.checkin_exceptions;
BEGIN
  IF NOT public.access_can('transfer_requests.approve') THEN
    RAISE EXCEPTION 'استثناء التسكين للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO x FROM public.checkin_exceptions WHERE id = _id FOR UPDATE;
  IF x.id IS NULL OR x.revoked_at IS NOT NULL THEN RAISE EXCEPTION 'الاستثناء مش موجود أو اتلغى' USING ERRCODE = 'P0002'; END IF;
  UPDATE public.checkin_exceptions SET revoked_at = now(), revoked_by = auth.uid(), revoke_note = btrim(coalesce(_note, ''))
   WHERE id = _id;
  PERFORM ops_private.res_event(x.reservation_id, 'checkin_exception_revoked', NULL, NULL, btrim(coalesce(_note, '')),
    jsonb_build_object('id', _id));
END $$;
REVOKE ALL ON FUNCTION public.checkin_exception_revoke(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.checkin_exception_revoke(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.booking_supplier_collect_record(_reservation uuid, _amount numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  RETURN ops_private.supplier_collect_record(_reservation, _amount, _note);
END $$;
REVOKE ALL ON FUNCTION public.booking_supplier_collect_record(uuid, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_supplier_collect_record(uuid, numeric, text) TO authenticated;

-- finance: run the offset for a supplier now, and read what was offset
CREATE OR REPLACE FUNCTION public.supplier_offset_run(_supplier uuid, _currency text)
RETURNS numeric LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('supplier_payments.create') AND public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'المقاصة مع المورد للحسابات' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.supplier_auto_offset(_supplier, _currency, NULL);
END $$;
REVOKE ALL ON FUNCTION public.supplier_offset_run(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_offset_run(uuid, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.supplier_offset_history(_supplier uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('supplier_costs.view') AND (public.access_can('suppliers.view') OR public.access_can('finance.view'))) THEN
    RAISE EXCEPTION 'لا توجد صلاحية لعرض المقاصة مع المورد' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', l.id, 'at', l.created_at, 'kind', l.kind, 'amount', l.amount,
            'currency', l.currency, 'document', d.ref, 'from_ref', s.ref, 'to_ref', t.ref, 'note', l.note,
            'by', (SELECT full_name FROM public.profiles WHERE id = l.created_by)) ORDER BY l.created_at DESC)
    FROM public.supplier_offset_log l JOIN public.fin_documents d ON d.id = l.document_id
    JOIN public.reservations t ON t.id = l.target_reservation_id
    LEFT JOIN public.reservations s ON s.id = l.source_reservation_id
   WHERE l.supplier_party_id = _supplier), '[]');
END $$;
REVOKE ALL ON FUNCTION public.supplier_offset_history(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_offset_history(uuid) TO authenticated;
