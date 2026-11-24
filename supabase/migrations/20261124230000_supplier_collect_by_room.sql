-- What the customer pays at the hotel / supplier, recorded room by room (owner 2026-11-24).
--   * The part agreed to be paid at the supplier is never owed by us to the supplier, from the day of the booking
--     (unchanged: supplier payable = cost − our payments − recorded collections − the agreed part not recorded).
--   * Checking rooms in one by one now asks «العميل دفع عند الفندق / المورد؟» while some of the agreed part is not
--     recorded; every amount is recorded on its own day, the same way as before: up to the supplier's cost it is a
--     direct payment (customer → supplier), above it the money is ours with him (NET receipt + supplier payment,
--     taken off what we owe him on other bookings, the rest «رصيدنا عنده» until a new booking takes it).
--   * Once the agreed part is recorded the question stops; the rooms left are covered by the money paid to us.
--   * The agreed part not recorded yet (`sup_collect_planned`) = agreed − recorded, so statements show every
--     recorded amount as its own line and only the rest as planned.
-- Nothing posted is changed; each amount is a new set of documents, and the log is append-only.

CREATE TABLE IF NOT EXISTS public.supplier_collect_parts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  currency text NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  cost_part numeric(14,2) NOT NULL DEFAULT 0,
  extra numeric(14,2) NOT NULL DEFAULT 0,
  direct_document_id uuid REFERENCES public.fin_documents(id),
  receipt_document_id uuid REFERENCES public.fin_documents(id),
  supplier_document_id uuid REFERENCES public.fin_documents(id),
  units jsonb NOT NULL DEFAULT '[]',
  note text NOT NULL DEFAULT '',
  collected_on date NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid()
);
CREATE INDEX IF NOT EXISTS supplier_collect_parts_res_idx ON public.supplier_collect_parts (reservation_id);
ALTER TABLE public.supplier_collect_parts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_collect_parts FROM anon, authenticated;
COMMENT ON TABLE public.supplier_collect_parts IS 'Every amount the customer paid at the hotel / supplier, as recorded (room by room or at check-in). Append-only.';

CREATE OR REPLACE FUNCTION ops_private.supplier_collect_parts_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'التحصيل عند المورد بيتسجل بس — مابيتعدّلش ولا يتمسح' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER supplier_collect_parts_guard BEFORE UPDATE OR DELETE ON public.supplier_collect_parts
  FOR EACH ROW EXECUTE FUNCTION ops_private.supplier_collect_parts_guard();

-- what was recorded at the supplier on a booking so far
CREATE OR REPLACE FUNCTION ops_private.sup_collect_recorded(_res uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(amount), 0) FROM public.supplier_collect_parts WHERE reservation_id = _res
$$;
REVOKE ALL ON FUNCTION ops_private.sup_collect_recorded(uuid) FROM PUBLIC, anon, authenticated;

-- the agreed part not recorded yet
CREATE OR REPLACE FUNCTION ops_private.sup_collect_planned(_res uuid)
RETURNS numeric LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce((
    SELECT least(greatest(pl.hotel_amount - ops_private.sup_collect_recorded(_res), 0),
                 greatest(fin_private.cust_due(_res, pl.currency) - fin_private.cust_paid(_res, pl.currency), 0))
      FROM public.reservation_payment_plans pl JOIN public.hotel_bookings hb ON hb.reservation_id = pl.reservation_id
     WHERE pl.reservation_id = _res AND pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL AND hb.stage <> 'cancelled'), 0)
$$;

-- Records one amount the customer paid at the supplier (same documents as before, one set per amount).
CREATE OR REPLACE FUNCTION ops_private.pay_hotel_amount(_reservation uuid, _amount numeric, _units jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pl public.reservation_payment_plans; r public.reservations; sup uuid; sdue numeric; amt numeric := round(coalesce(_amount, 0), 2);
        owed numeric; direct numeric := 0; extra numeric := 0; d public.fin_documents; rc public.fin_documents; sp public.fin_documents;
        acc public.cash_accounts; m uuid; o record; left_ numeric; take numeric; used jsonb := '[]'; rec numeric; memo text;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF pl.reservation_id IS NULL OR pl.hotel_amount <= 0 THEN
    RAISE EXCEPTION 'الحجز % مفيهوش جزء متفق يتدفع عند المورد', r.ref USING ERRCODE = '23514';
  END IF;
  IF pl.hotel_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'التحصيل عند المورد في الحجز % اتسجل خلاص', r.ref USING ERRCODE = '23514';
  END IF;
  IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي العميل دفعه عند المورد' USING ERRCODE = '23514'; END IF;
  owed := round(fin_private.cust_due(_reservation, pl.currency) - fin_private.cust_paid(_reservation, pl.currency), 2);
  IF amt > owed + 0.005 THEN
    RAISE EXCEPTION 'المبلغ أكبر من الباقي على العميل في الحجز % (% %)', r.ref, greatest(owed, 0), pl.currency USING ERRCODE = '23514';
  END IF;
  amt := least(amt, owed);
  sup := ops_private.pay_supplier(_reservation);
  IF sup IS NULL THEN RAISE EXCEPTION 'الحجز % مالوش مورد يتسجل عنده التحصيل', r.ref USING ERRCODE = '23514'; END IF;
  sdue := fin_private.sup_due(_reservation, sup, pl.currency);
  IF sdue IS NOT NULL THEN
    direct := greatest(least(amt, sdue - fin_private.sup_paid(_reservation, sup, pl.currency)), 0);
  END IF;
  extra := round(amt - direct, 2);
  memo := 'تحصيل لدى المورد — حجز ' || r.ref || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ' — ' || btrim(_note) ELSE '' END;
  SELECT id INTO m FROM public.payment_methods WHERE code = 'hotel_cash';
  PERFORM set_config('vx.sys_alloc', 'on', true);
  -- up to what we still owe him on this booking: the guest paid the supplier for us
  IF direct > 0 THEN
    d := fin_private.insert_doc(gen_random_uuid(), 'direct_payment', 'posted', r.customer_party_id, sup, NULL, NULL, m, pl.currency, direct,
                                ops_private.hb_today(), '', '', memo, '', '[]', NULL);
    PERFORM fin_private.alloc(d, _reservation, direct, 'تحصيل لدى المورد');
  END IF;
  -- above it: the customer paid us (through the supplier) and the supplier now holds that money for us
  IF extra > 0 THEN
    acc := ops_private.net_account(pl.currency);
    rc := fin_private.insert_doc(gen_random_uuid(), 'receipt', 'posted', r.customer_party_id, NULL, acc.id, NULL, m, pl.currency, extra,
                                 ops_private.hb_today(), '', '', memo, '', '[]', NULL);
    PERFORM fin_private.move(rc.id, acc, 1::smallint, extra, rc.doc_date);
    PERFORM fin_private.alloc(rc, _reservation, extra, 'تحصيل لدى المورد');
    sp := fin_private.insert_doc(gen_random_uuid(), 'supplier_payment', 'posted', sup, NULL, acc.id, NULL, m, pl.currency, extra,
                                 ops_private.hb_today(), '', '',
                                 'حصّل من عميلنا أكتر من تكلفته في حجز ' || r.ref || ' — الفرق لينا عنده', '', '[]', NULL);
    PERFORM fin_private.move(sp.id, acc, (-1)::smallint, extra, sp.doc_date);
    left_ := extra;
    FOR o IN SELECT od.* FROM ops_private.supplier_open_dues(sup, pl.currency) od
               JOIN public.reservations rr ON rr.id = od.reservation_id
              ORDER BY (coalesce(rr.group_id, rr.id) = coalesce(r.group_id, r.id)) DESC, rr.created_at LOOP
      EXIT WHEN left_ <= 0.005;
      take := least(left_, o.owed);
      CONTINUE WHEN take <= 0;
      PERFORM fin_private.alloc(sp, o.reservation_id, take, 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);
      INSERT INTO public.supplier_offset_log(supplier_party_id, currency, document_id, source_reservation_id, target_reservation_id, amount, kind, note)
      VALUES (sup, pl.currency, sp.id, _reservation, o.reservation_id, take, 'hotel_excess', 'خصم من اللي حصّله المورد زيادة في حجز ' || r.ref);
      used := used || jsonb_build_object('ref', o.ref, 'amount', take);
      left_ := left_ - take;
    END LOOP;
  END IF;
  PERFORM set_config('vx.sys_alloc', 'off', true);
  INSERT INTO public.supplier_collect_parts(reservation_id, currency, amount, cost_part, extra, direct_document_id, receipt_document_id,
                                            supplier_document_id, units, note, collected_on)
  VALUES (_reservation, pl.currency, amt, direct, extra, d.id, rc.id, sp.id, coalesce(_units, '[]'), coalesce(_note, ''), ops_private.hb_today());
  rec := ops_private.sup_collect_recorded(_reservation);
  -- paid more at the supplier than agreed: the agreed part grows to what was paid (the first agreement is kept)
  IF rec > pl.hotel_amount THEN
    UPDATE public.reservation_payment_plans SET hotel_agreed = coalesce(hotel_agreed, hotel_amount), hotel_amount = rec
     WHERE reservation_id = _reservation;
  END IF;
  -- all of the agreed part recorded (or nothing left on the customer): closed
  IF rec >= pl.hotel_amount - 0.005 OR owed - amt <= 0.005 THEN
    UPDATE public.reservation_payment_plans SET hotel_document_id = coalesce(d.id, rc.id),
           hotel_agreed = coalesce(hotel_agreed, hotel_amount) WHERE reservation_id = _reservation;
  END IF;
  PERFORM ops_private.supplier_auto_offset(sup, pl.currency, _reservation);
  PERFORM ops_private.res_event(_reservation, 'supplier_collected', NULL, NULL, coalesce(_note, ''),
    jsonb_build_object('amount', amt, 'cost_part', direct, 'extra', extra, 'currency', pl.currency, 'units', coalesce(_units, '[]'),
                       'recorded', rec, 'deducted', used, 'left_with_supplier', greatest(coalesce(left_, 0), 0)));
  RETURN jsonb_build_object('amount', amt, 'cost_part', direct, 'extra', extra, 'recorded', rec,
                            'left', greatest(round(pl.hotel_amount - rec, 2), 0));
END $$;
REVOKE ALL ON FUNCTION ops_private.pay_hotel_amount(uuid, numeric, jsonb, text) FROM PUBLIC, anon, authenticated;

-- At check-in (or «العميل دفع خلاص»): what is left of the agreed part, then the plan is closed.
CREATE OR REPLACE FUNCTION ops_private.pay_hotel_part(_reservation uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pl public.reservation_payment_plans; amt numeric; last_doc uuid;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation FOR UPDATE;
  IF pl.reservation_id IS NULL OR pl.hotel_amount <= 0 OR pl.hotel_document_id IS NOT NULL THEN RETURN; END IF;
  amt := least(greatest(pl.hotel_amount - ops_private.sup_collect_recorded(_reservation), 0),
               fin_private.cust_due(_reservation, pl.currency) - fin_private.cust_paid(_reservation, pl.currency));
  IF amt > 0.005 THEN
    PERFORM ops_private.pay_hotel_amount(_reservation, round(amt, 2), NULL, '');
  END IF;
  -- recorded in parts before: closed by the last one
  SELECT coalesce(p.direct_document_id, p.receipt_document_id) INTO last_doc FROM public.supplier_collect_parts p
   WHERE p.reservation_id = _reservation ORDER BY p.created_at DESC LIMIT 1;
  IF last_doc IS NOT NULL THEN
    UPDATE public.reservation_payment_plans SET hotel_document_id = coalesce(hotel_document_id, last_doc),
           hotel_agreed = coalesce(hotel_agreed, hotel_amount)
     WHERE reservation_id = _reservation AND hotel_document_id IS NULL;
  END IF;
END $$;

DO $mig$
DECLARE def text; old_ text; new_ text; f text;
BEGIN
  -- the actual amount at check-in: compared with what is left of the agreed part
  def := pg_get_functiondef('ops_private.hb_check_in_collect(uuid,text,numeric)'::regprocedure);
  old_ := $o$round(_collected, 2) <> round(coalesce(pl.hotel_amount, 0), 2)$o$;
  new_ := $n$round(_collected, 2) <> round(greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(_reservation), 0), 2)$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'hb_check_in_collect changed'; END IF;
  EXECUTE replace(def, old_, new_);

  -- «اتحصّل فعلًا» after parts: the agreed amount left, the parts kept in the total
  def := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$agreed := least(coalesce(pl.hotel_amount, 0), greatest(cust_left, 0));$o$,
     $n$agreed := least(greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(_res), 0), greatest(cust_left, 0));$n$),
    ($o$SET hotel_agreed = coalesce(hotel_agreed, hotel_amount), hotel_amount = amt,$o$,
     $n$SET hotel_agreed = coalesce(hotel_agreed, hotel_amount), hotel_amount = ops_private.sup_collect_recorded(_res) + amt,$n$),
    ($o$greatest(mon.due - greatest(amt, agreed), 0)$o$,
     $n$greatest(mon.due - ops_private.sup_collect_recorded(_res) - greatest(amt, agreed), 0)$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'supplier_collect_record changed: %', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;

  -- planning the agreed part: never below what was recorded already
  def := pg_get_functiondef('ops_private.supplier_collect_set(uuid,numeric)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$  IF amt > left_ + 0.005 THEN$o$,
     $n$  IF amt < ops_private.sup_collect_recorded(_reservation) - 0.005 THEN
    RAISE EXCEPTION 'اتسجل إن العميل دفع عند المورد % لحد دلوقتي — المبلغ مايقلش عن كده', ops_private.sup_collect_recorded(_reservation) USING ERRCODE = '23514';
  END IF;
  IF amt - ops_private.sup_collect_recorded(_reservation) > left_ + 0.005 THEN$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'supplier_collect_set changed: %', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;

  -- check-in money block, supplier schedule, manifest: the agreed part not recorded yet
  def := pg_get_functiondef('ops_private.hb_checkin_money_block(uuid)'::regprocedure);
  old_ := $o$IF pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL THEN planned := planned + pl.hotel_amount; END IF;$o$;
  new_ := $n$IF pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL THEN planned := planned + greatest(pl.hotel_amount - ops_private.sup_collect_recorded(_reservation), 0); END IF;$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'hb_checkin_money_block changed'; END IF;
  EXECUTE replace(def, old_, new_);

  def := pg_get_functiondef('ops_private.sup_schedule(uuid)'::regprocedure);
  old_ := $o$at_hotel := CASE WHEN pl.reservation_id IS NOT NULL AND pl.hotel_document_id IS NULL THEN coalesce(pl.hotel_amount, 0) ELSE 0 END;$o$;
  new_ := $n$at_hotel := CASE WHEN pl.reservation_id IS NOT NULL AND pl.hotel_document_id IS NULL THEN greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(pl.reservation_id), 0) ELSE 0 END;$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'sup_schedule changed'; END IF;
  EXECUTE replace(def, old_, new_);

  def := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  old_ := $o$'at_hotel', coalesce(pl.hotel_amount, 0),$o$;
  new_ := $n$'at_hotel', CASE WHEN pl.hotel_document_id IS NULL THEN greatest(coalesce(pl.hotel_amount, 0) - ops_private.sup_collect_recorded(pl.reservation_id), 0) ELSE coalesce(pl.hotel_amount, 0) END,$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'booking_manifest changed'; END IF;
  EXECUTE replace(def, old_, new_);

  -- the plan can't be re-planned once something was recorded at the supplier
  def := pg_get_functiondef('ops_private.pay_plan_editable(uuid)'::regprocedure);
  old_ := $o$AND p.hotel_document_id IS NOT NULL)$o$;
  new_ := $n$AND p.hotel_document_id IS NOT NULL)
     AND NOT EXISTS (SELECT 1 FROM public.supplier_collect_parts sp WHERE sp.reservation_id = _reservation)$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'pay_plan_editable changed'; END IF;
  EXECUTE replace(def, old_, new_);

  -- the booking's plan shows what is left at the supplier and every amount recorded
  def := pg_get_functiondef('ops_private.pay_plan_json(uuid)'::regprocedure);
  old_ := $o$'hotel_amount', pl.hotel_amount,$o$;
  new_ := $n$'hotel_amount', pl.hotel_amount,
    'hotel_left', CASE WHEN pl.hotel_document_id IS NULL THEN greatest(pl.hotel_amount - ops_private.sup_collect_recorded(_reservation), 0) ELSE 0 END,
    'hotel_parts', (SELECT coalesce(jsonb_agg(jsonb_build_object('amount', sp.amount, 'date', sp.collected_on, 'units', sp.units, 'note', sp.note)
                                    ORDER BY sp.created_at), '[]') FROM public.supplier_collect_parts sp WHERE sp.reservation_id = _reservation),$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'pay_plan_json changed'; END IF;
  EXECUTE replace(def, old_, new_);

  -- the supplier profile adds up every amount above his cost, not only the last one
  def := pg_get_functiondef('ops_private.supplier_profile_p2(uuid)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$SELECT coalesce((e.details->>'extra')::numeric, 0) INTO rec FROM public.reservation_events e$o$,
     $n$SELECT coalesce(sum((e.details->>'extra')::numeric), 0) INTO rec FROM public.reservation_events e$n$),
    ($o$AND e.event = 'supplier_collected' ORDER BY e.created_at DESC LIMIT 1;$o$, $n$AND e.event = 'supplier_collected';$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'supplier_profile_p2 changed: %', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;
END $mig$;

-- Room by room: the amount paid at the supplier (if any) is recorded, then the rooms are marked — together.
CREATE OR REPLACE FUNCTION public.hotel_room_mark_collect(_reservation uuid, _marks jsonb, _collected numeric, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE st text; units jsonb;
BEGIN
  IF coalesce(_collected, 0) > 0 THEN
    IF NOT public.access_can('checkin.supplier_cash_confirm') THEN
      RAISE EXCEPTION 'تسجيل اللي اتدفع عند الفندق / المورد محتاج صلاحية «تأكيد تحصيل الكاش عند المورد»' USING ERRCODE = '42501';
    END IF;
    SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
    IF st IS NULL OR st NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN
      RAISE EXCEPTION 'سجّل اللي اتدفع عند المورد بعد ما الحجز يتبعت للمورد' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', m->>'room_type_id', 'unit_idx', (m->>'unit_idx')::int)), '[]')
      INTO units FROM jsonb_array_elements(coalesce(_marks, '[]')) m WHERE m->>'status' = 'in';
    PERFORM ops_private.pay_hotel_amount(_reservation, _collected, units, coalesce(_note, ''));
  END IF;
  RETURN ops_private.hb_room_mark(_reservation, _marks);
END $$;
REVOKE ALL ON FUNCTION public.hotel_room_mark_collect(uuid, jsonb, numeric, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_room_mark_collect(uuid, jsonb, numeric, text) TO authenticated;

-- The screen's question before saving: also what is left of the part agreed at the supplier, and these rooms' share.
CREATE OR REPLACE FUNCTION public.checkin_marks_preview(_reservation uuid, _marks jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c jsonb; rooms jsonb; paid numeric; used numeric; cur text; hleft numeric; sell_marked numeric := 0; sell_open numeric := 0;
        share numeric := 0; units jsonb; is_last boolean;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على التسكين' USING ERRCODE = '42501';
  END IF;
  c := ops_private.checkin_coverage(_reservation, _marks);
  cur := c->>'currency';
  SELECT coalesce(jsonb_agg(z.x || jsonb_build_object('taken', (z.x->>'covered_confirmed')::numeric + (z.x->>'covered_pending')::numeric)
                            ORDER BY o.ord), '[]')
    INTO rooms
    FROM jsonb_array_elements(_marks) WITH ORDINALITY o(m, ord)
    JOIN LATERAL (SELECT x FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
                   WHERE (per->>'reservation_id')::uuid = _reservation AND x->>'room_type_id' = o.m->>'room_type_id'
                     AND (x->>'unit_idx')::int = (o.m->>'unit_idx')::int) z ON true
   WHERE o.m->>'status' = 'in';
  SELECT coalesce(sum(fin_private.cust_paid(r.id, cur)), 0) INTO paid
    FROM public.reservations r JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
   WHERE coalesce(r.group_id, r.id) = (c->>'group_id')::uuid AND r.status <> 'draft' AND hb.stage <> 'cancelled';
  SELECT coalesce(sum((x->>'covered_confirmed')::numeric + (x->>'covered_pending')::numeric), 0) INTO used
    FROM jsonb_array_elements(c->'periods') per, jsonb_array_elements(per->'units') x
   WHERE (x->>'checked_in')::boolean
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) m
                  WHERE m->>'status' = 'in' AND (per->>'reservation_id')::uuid = _reservation
                    AND m->>'room_type_id' = x->>'room_type_id' AND (m->>'unit_idx')::int = (x->>'unit_idx')::int);
  -- the part agreed at the supplier not recorded yet, and the share of the rooms marked now (by price, over the
  -- rooms not in yet; the last rooms take all of it)
  hleft := ops_private.sup_collect_planned(_reservation);
  SELECT per->'units' INTO units FROM jsonb_array_elements(c->'periods') per
   WHERE (per->>'reservation_id')::uuid = _reservation;
  SELECT coalesce(sum((u->>'sell')::numeric) FILTER (WHERE mk), 0), coalesce(sum((u->>'sell')::numeric), 0),
         bool_and(mk)
    INTO sell_marked, sell_open, is_last
    FROM (SELECT u, EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) m WHERE m->>'status' = 'in'
                              AND m->>'room_type_id' = u->>'room_type_id' AND (m->>'unit_idx')::int = (u->>'unit_idx')::int) mk
            FROM jsonb_array_elements(coalesce(units, '[]')) u
           WHERE NOT coalesce((u->>'checked_in')::boolean, false)) q;
  IF hleft > 0.005 AND sell_marked > 0 THEN
    share := CASE WHEN coalesce(is_last, false) OR sell_open <= 0 THEN hleft ELSE round(hleft * sell_marked / sell_open, 2) END;
  END IF;
  RETURN jsonb_build_object('currency', cur, 'paid', round(paid, 2), 'used', round(used, 2),
    'left', round(greatest(paid - used, 0), 2), 'rooms', rooms,
    'blocked', (SELECT count(*) FROM jsonb_array_elements(rooms) x WHERE NOT (x->>'eligible')::boolean),
    'hotel_left', round(hleft, 2), 'hotel_share', round(share, 2), 'last', coalesce(is_last, false) AND sell_marked > 0,
    'can_record', public.access_can('checkin.supplier_cash_confirm'));
END $$;
