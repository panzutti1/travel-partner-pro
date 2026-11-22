-- منع التسكين لو العميل عليه فلوس (owner 2026-11-22): لازم يسدد الأول، إلا اللي متفق إنه يتحصل عند الفندق/المورد
-- أو في الخزنة يوم الوصول (بيتسجل بزرار «الفندق استلم» / «اتحصل في الخزنة»). عميل الكريديت يعدّي لو الحد الائتماني يسمح.
CREATE OR REPLACE FUNCTION ops_private.hb_checkin_money_block(_reservation uuid) RETURNS text
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE m record; pl public.reservation_payment_plans; r public.reservations; planned numeric := 0; owed numeric; cs jsonb; coll numeric := 0;
BEGIN
  SELECT * INTO m FROM ops_private.hb_money(_reservation);
  owed := coalesce(m.due, 0) - coalesce(m.paid, 0);
  IF owed <= 0.005 THEN RETURN NULL; END IF;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  IF pl.reservation_id IS NOT NULL THEN
    IF pl.hotel_amount > 0 AND pl.hotel_document_id IS NULL THEN planned := planned + pl.hotel_amount; END IF;
    IF pl.arrival_amount > 0 THEN
      SELECT coalesce(sum(al.amount), 0) INTO coll FROM public.fin_allocations al JOIN public.fin_documents d ON d.id = al.document_id
        JOIN public.fin_transfer_checks t ON t.document_id = d.id AND t.kind = 'cashbox'
       WHERE al.reservation_id = _reservation AND al.status = 'active' AND d.status = 'posted';
      planned := planned + greatest(pl.arrival_amount - coll, 0);
    END IF;
  END IF;
  -- المتفق إنه يتحصل يوم الوصول لسه ما اتسجلش: بيتسجل وقت التسكين، فمش بيمنع
  owed := owed - planned;
  IF owed <= 0.005 THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  cs := ops_private.credit_status(r.customer_party_id);
  IF cs->>'mode' = 'credit' AND coalesce((cs->>'headroom')::numeric, 0) >= 0 THEN RETURN NULL; END IF;
  RETURN format('العميل عليه %s — خلّص مدفوعات العميل الأول وبعد كده اعمل التسكين', to_char(owed, 'FM999G999G990D00'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_mark(_reservation uuid, _marks jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; m jsonb; qty int; s text; to_d date; blk text;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL OR b.stay_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  IF b.stage NOT IN ('hotel_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'تسكين الغرف لحجز اتبعت للفندق ولسه ما اتسكنش' USING ERRCODE = '23514';
  END IF;
  IF ops_private.hb_start(_reservation) > ops_private.hb_today() THEN
    RAISE EXCEPTION 'يوم الوصول لسه ما جاش (%)', ops_private.hb_start(_reservation) USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.room_noshow_requests WHERE reservation_id = _reservation AND status = 'pending') THEN
    RAISE EXCEPTION 'فيه طلب تسوية مفتوح عند المدير العام للحجز ده' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM jsonb_array_elements(_marks) x WHERE x->>'status' = 'in') THEN
    blk := ops_private.hb_checkin_money_block(_reservation);
    IF blk IS NOT NULL THEN RAISE EXCEPTION '%', blk USING ERRCODE = '23514'; END IF;
  END IF;
  FOR m IN SELECT value FROM jsonb_array_elements(_marks) LOOP
    s := m->>'status';
    SELECT x.qty INTO qty FROM public.reservation_stay_rooms x WHERE x.stay_id = b.stay_id AND x.room_type_id = (m->>'room_type_id')::uuid;
    IF qty IS NULL OR (m->>'unit_idx')::int >= qty THEN RAISE EXCEPTION 'غرفة غير موجودة في الحجز' USING ERRCODE = '22023'; END IF;
    IF s = 'clear' THEN
      DELETE FROM public.hotel_room_arrivals WHERE reservation_id = _reservation AND room_type_id = (m->>'room_type_id')::uuid AND unit_idx = (m->>'unit_idx')::int;
      CONTINUE;
    END IF;
    IF s NOT IN ('in', 'no_show', 'postponed') THEN RAISE EXCEPTION 'حالة غير صالحة' USING ERRCODE = '22023'; END IF;
    IF s = 'no_show' AND btrim(coalesce(m->>'note', '')) = '' THEN RAISE EXCEPTION 'اكتب سبب «لم يسكن»' USING ERRCODE = '23514'; END IF;
    to_d := NULL;
    IF s = 'postponed' THEN
      to_d := nullif(m->>'to', '')::date;
      IF to_d IS NULL THEN RAISE EXCEPTION 'اختار تاريخ التأجيل' USING ERRCODE = '23514'; END IF;
      IF to_d <= ops_private.hb_today() THEN RAISE EXCEPTION 'تاريخ التأجيل لازم يكون بعد النهارده' USING ERRCODE = '23514'; END IF;
    END IF;
    INSERT INTO public.hotel_room_arrivals(reservation_id, room_type_id, unit_idx, status, note, postpone_to)
    VALUES (_reservation, (m->>'room_type_id')::uuid, (m->>'unit_idx')::int, s, btrim(coalesce(m->>'note', '')), to_d)
    ON CONFLICT (reservation_id, room_type_id, unit_idx)
    DO UPDATE SET status = excluded.status, note = excluded.note, postpone_to = excluded.postpone_to, marked_at = now(), marked_by = auth.uid();
  END LOOP;
  PERFORM ops_private.res_event(_reservation, 'rooms_marked', NULL, NULL, '', jsonb_build_object('marks', _marks));
  RETURN ops_private.hb_room_arrivals(_reservation);
END $function$;
