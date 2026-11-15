-- a voucher re-confirmed after the booking changed reads «معدّل»
CREATE OR REPLACE FUNCTION ops_private.voucher_make(_reservation uuid, _group uuid, _kind text, _lang text,
  _extras jsonb, _terms jsonb, _auto boolean) RETURNS public.vouchers
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur public.vouchers; v public.vouchers; d jsonb; conf boolean; num text; ver int := 1; st text; was_conf boolean;
BEGIN
  IF _group IS NOT NULL THEN
    PERFORM 1 FROM public.booking_groups WHERE id = _group FOR UPDATE;
    SELECT * INTO cur FROM public.vouchers WHERE group_id = _group AND is_current FOR UPDATE;
    d := ops_private.voucher_group_data(_group);
    IF jsonb_array_length(d->'services') = 0 THEN RAISE EXCEPTION 'كل خدمات الحجز ده ملغية' USING ERRCODE = '22023'; END IF;
    _kind := 'package';
  ELSE
    PERFORM 1 FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
    SELECT * INTO cur FROM public.vouchers WHERE reservation_id = _reservation AND is_current FOR UPDATE;
    IF (SELECT stage FROM public.hotel_bookings WHERE reservation_id = _reservation) = 'cancelled' THEN
      RAISE EXCEPTION 'الحجز ده ملغي — مايتطلعلوش فاوتشر' USING ERRCODE = '22023';
    END IF;
    d := ops_private.voucher_data(_reservation);
    IF d IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
    _kind := coalesce(nullif(_kind, ''), cur.kind, ops_private.voucher_kind_for(_reservation));
    IF _kind = 'package' THEN RAISE EXCEPTION 'فاوتشر الرحلة الكاملة بيطلع للحجز كله' USING ERRCODE = '22023'; END IF;
  END IF;
  _lang := coalesce(nullif(_lang, ''), cur.lang, (SELECT default_lang FROM public.voucher_settings), 'ar');
  IF _lang NOT IN ('ar','en') THEN RAISE EXCEPTION 'لغة غير معروفة' USING ERRCODE = '22023'; END IF;
  conf := ops_private.voucher_confirmed(_reservation, _group);
  -- «معدّل» once any version of this number was confirmed (also after a pending in-between version)
  was_conf := cur.id IS NOT NULL AND EXISTS (SELECT 1 FROM public.vouchers x WHERE x.number = cur.number AND x.status IN ('confirmed','amended'));
  st := CASE WHEN NOT conf THEN 'pending' WHEN was_conf THEN 'amended' ELSE 'confirmed' END;
  IF cur.id IS NOT NULL THEN
    num := cur.number; ver := cur.version + 1;
    UPDATE public.vouchers SET is_current = false WHERE id = cur.id;
  ELSE
    num := 'V' || to_char(now() AT TIME ZONE 'Africa/Cairo', 'YY') || '-' || lpad(nextval('public.voucher_no_seq')::text, 5, '0');
  END IF;
  INSERT INTO public.vouchers (number, version, reservation_id, group_id, kind, status, lang, data, data_hash, extras, terms, token, auto)
  VALUES (num, ver, CASE WHEN _group IS NULL THEN _reservation END, _group, _kind, st, _lang, d, md5(d::text),
          coalesce(_extras, cur.extras, '{}'::jsonb),
          ops_private.voucher_terms_for(_kind, _lang) || jsonb_strip_nulls(coalesce(_terms, cur.extras->'terms_override', '{}'::jsonb)),
          replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''), coalesce(_auto, false))
  RETURNING * INTO v;
  IF cur.id IS NOT NULL THEN UPDATE public.vouchers SET replaced_by = v.id WHERE id = cur.id; END IF;
  INSERT INTO public.voucher_events (voucher_id, event, note)
  VALUES (v.id, CASE WHEN ver = 1 THEN 'issued' ELSE 'reissued' END, CASE WHEN _auto THEN 'تلقائي' ELSE '' END);
  RETURN v;
END $$;
