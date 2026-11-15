-- «Preview before issuing»: what voucher_issue would make, without saving anything
CREATE OR REPLACE FUNCTION ops_private.voucher_preview(_reservation uuid, _whole_trip boolean, _kind text, _lang text, _terms jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid; cur public.vouchers; d jsonb; conf boolean; st text;
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_whole_trip, false) THEN
    SELECT group_id INTO g FROM public.reservations WHERE id = _reservation;
    IF g IS NULL THEN RAISE EXCEPTION 'الحجز ده خدمة واحدة' USING ERRCODE = '22023'; END IF;
    SELECT * INTO cur FROM public.vouchers WHERE group_id = g AND is_current;
    d := ops_private.voucher_group_data(g); _kind := 'package';
  ELSE
    SELECT * INTO cur FROM public.vouchers WHERE reservation_id = _reservation AND is_current;
    d := ops_private.voucher_data(_reservation);
    _kind := coalesce(nullif(_kind, ''), cur.kind, ops_private.voucher_kind_for(_reservation));
  END IF;
  _lang := coalesce(nullif(_lang, ''), cur.lang, (SELECT default_lang FROM public.voucher_settings), 'ar');
  conf := ops_private.voucher_confirmed(CASE WHEN g IS NULL THEN _reservation END, g);
  st := CASE WHEN NOT conf THEN 'pending' WHEN cur.status IN ('confirmed','amended') THEN 'amended' ELSE 'confirmed' END;
  RETURN jsonb_build_object('id', NULL, 'number', coalesce(cur.number, ''), 'version', coalesce(cur.version + 1, 1),
    'kind', _kind, 'status', st, 'lang', _lang, 'token', '', 'is_current', true, 'issued_at', now(),
    'extras', coalesce(cur.extras, '{}'::jsonb),
    'terms', ops_private.voucher_terms_for(_kind, _lang) || jsonb_strip_nulls(coalesce(_terms, cur.extras->'terms_override', '{}'::jsonb)),
    'data', d, 'events', '[]'::jsonb);
END $$;
CREATE OR REPLACE FUNCTION public.voucher_preview(_reservation uuid, _whole_trip boolean DEFAULT false, _kind text DEFAULT NULL,
  _lang text DEFAULT NULL, _terms jsonb DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.voucher_preview(_reservation, _whole_trip, _kind, _lang, _terms) $$;
REVOKE ALL ON FUNCTION ops_private.voucher_preview(uuid, boolean, text, text, jsonb), public.voucher_preview(uuid, boolean, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.voucher_preview(uuid, boolean, text, text, jsonb), public.voucher_preview(uuid, boolean, text, text, jsonb) TO authenticated;
