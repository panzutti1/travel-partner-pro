-- core issue: new voucher or a new version of the current one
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
  was_conf := cur.id IS NOT NULL AND cur.status IN ('confirmed','amended');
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

CREATE OR REPLACE FUNCTION ops_private.voucher_can_issue(_reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT public.access_can('hotel_bookings.manage') AND ops_private.res_visible(_reservation)
$$;

CREATE OR REPLACE FUNCTION ops_private.voucher_issue(_reservation uuid, _whole_trip boolean, _kind text, _lang text,
  _extras jsonb, _terms jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid; v public.vouchers; ex jsonb;
BEGIN
  IF NOT ops_private.voucher_can_issue(_reservation) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية إصدار فاوتشر لهذا الحجز' USING ERRCODE = '42501';
  END IF;
  IF _kind IS NOT NULL AND _kind NOT IN ('hotel','transport','transfer','tour','activity','service','package') THEN
    RAISE EXCEPTION 'نوع فاوتشر غير معروف' USING ERRCODE = '22023';
  END IF;
  ex := jsonb_strip_nulls(jsonb_build_object(
          'nationality', left(btrim(coalesce(_extras->>'nationality', '')), 60),
          'special_requests', left(btrim(coalesce(_extras->>'special_requests', '')), 1000),
          'instructions', left(btrim(coalesce(_extras->>'instructions', '')), 1500),
          'meeting_point', left(btrim(coalesce(_extras->>'meeting_point', '')), 300),
          'vehicle', left(btrim(coalesce(_extras->>'vehicle', '')), 120),
          'luggage', left(btrim(coalesce(_extras->>'luggage', '')), 120),
          'duration', left(btrim(coalesce(_extras->>'duration', '')), 60),
          'start_time', left(btrim(coalesce(_extras->>'start_time', '')), 20),
          'excluded', left(btrim(coalesce(_extras->>'excluded', '')), 1000),
          'included', left(btrim(coalesce(_extras->>'included', '')), 1000),
          'guide', left(btrim(coalesce(_extras->>'guide', '')), 200),
          'show_phone', coalesce((_extras->>'show_phone')::boolean, false),
          'terms_override', CASE WHEN _terms IS NOT NULL AND _terms <> '{}'::jsonb THEN jsonb_strip_nulls(_terms) END));
  IF coalesce(_whole_trip, false) THEN
    SELECT group_id INTO g FROM public.reservations WHERE id = _reservation;
    IF g IS NULL THEN RAISE EXCEPTION 'الحجز ده خدمة واحدة — اطلع فاوتشر الخدمة' USING ERRCODE = '22023'; END IF;
    v := ops_private.voucher_make(NULL, g, 'package', _lang, ex, _terms, false);
  ELSE
    v := ops_private.voucher_make(_reservation, NULL, _kind, _lang, ex, _terms, false);
  END IF;
  RETURN ops_private.voucher_json(v, true);
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_cancel(_voucher uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.vouchers; anchor uuid;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE id = _voucher FOR UPDATE;
  IF v.id IS NULL THEN RAISE EXCEPTION 'الفاوتشر غير موجود' USING ERRCODE = '23503'; END IF;
  anchor := coalesce(v.reservation_id, (SELECT id FROM public.reservations WHERE group_id = v.group_id ORDER BY created_at LIMIT 1));
  IF NOT ops_private.voucher_can_issue(anchor) THEN RAISE EXCEPTION 'ليس لديك صلاحية على هذا الفاوتشر' USING ERRCODE = '42501'; END IF;
  IF NOT v.is_current THEN RAISE EXCEPTION 'دي نسخة قديمة — اتلغت لما طلعت نسخة أحدث' USING ERRCODE = '22023'; END IF;
  IF v.status = 'cancelled' THEN RAISE EXCEPTION 'الفاوتشر ملغي بالفعل' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(_reason, ''))) < 3 THEN RAISE EXCEPTION 'اكتب سبب الإلغاء' USING ERRCODE = '22023'; END IF;
  UPDATE public.vouchers SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(_reason)
   WHERE id = v.id RETURNING * INTO v;
  INSERT INTO public.voucher_events (voucher_id, event, note) VALUES (v.id, 'cancelled', btrim(_reason));
  RETURN ops_private.voucher_json(v);
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_log(_voucher uuid, _event text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.vouchers; anchor uuid;
BEGIN
  IF _event NOT IN ('pdf','print','whatsapp','copy_link') THEN RAISE EXCEPTION 'حدث غير معروف' USING ERRCODE = '22023'; END IF;
  SELECT * INTO v FROM public.vouchers WHERE id = _voucher;
  IF v.id IS NULL THEN RAISE EXCEPTION 'الفاوتشر غير موجود' USING ERRCODE = '23503'; END IF;
  anchor := coalesce(v.reservation_id, (SELECT id FROM public.reservations WHERE group_id = v.group_id ORDER BY created_at LIMIT 1));
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(anchor)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على هذا الفاوتشر' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.voucher_events (voucher_id, event) VALUES (v.id, _event);
END $$;

-- every voucher of a booking line and of its trip (current + history), with «needs reissue»
CREATE OR REPLACE FUNCTION ops_private.voucher_list(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE g uuid; cur_hash text; grp_hash text; out jsonb;
BEGIN
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT group_id INTO g FROM public.reservations WHERE id = _reservation;
  cur_hash := md5(ops_private.voucher_data(_reservation)::text);
  IF g IS NOT NULL THEN grp_hash := md5(ops_private.voucher_group_data(g)::text); END IF;
  SELECT jsonb_build_object(
    'can_issue', ops_private.voucher_can_issue(_reservation),
    'default_kind', ops_private.voucher_kind_for(_reservation),
    'default_lang', (SELECT default_lang FROM public.voucher_settings),
    'has_trip', g IS NOT NULL AND (SELECT count(*) FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
                                    WHERE x.group_id = g AND b.stage <> 'cancelled') > 1,
    'service', (SELECT coalesce(jsonb_agg(ops_private.voucher_json(v) || jsonb_build_object('outdated',
                   v.is_current AND v.status <> 'cancelled' AND v.data_hash <> cur_hash) ORDER BY v.version DESC), '[]')
                FROM public.vouchers v WHERE v.reservation_id = _reservation),
    'trip', (SELECT coalesce(jsonb_agg(ops_private.voucher_json(v) || jsonb_build_object('outdated',
                   v.is_current AND v.status <> 'cancelled' AND v.data_hash <> grp_hash) ORDER BY v.version DESC), '[]')
             FROM public.vouchers v WHERE g IS NOT NULL AND v.group_id = g)
  ) INTO out;
  RETURN out;
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_get(_voucher uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.vouchers; anchor uuid;
BEGIN
  SELECT * INTO v FROM public.vouchers WHERE id = _voucher;
  IF v.id IS NULL THEN RAISE EXCEPTION 'الفاوتشر غير موجود' USING ERRCODE = '23503'; END IF;
  anchor := coalesce(v.reservation_id, (SELECT id FROM public.reservations WHERE group_id = v.group_id ORDER BY created_at LIMIT 1));
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(anchor)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على هذا الفاوتشر' USING ERRCODE = '42501';
  END IF;
  RETURN ops_private.voucher_json(v, true);
END $$;

-- the vouchers list page: current versions, newest first
CREATE OR REPLACE FUNCTION ops_private.voucher_search(_q text, _status text, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE q text := lower(btrim(coalesce(_q, ''))); out jsonb;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  SELECT coalesce(jsonb_agg(j ORDER BY (j->>'issued_at') DESC), '[]') INTO out FROM (
    SELECT ops_private.voucher_json(v) AS j FROM public.vouchers v
     WHERE v.is_current
       AND ops_private.res_visible(coalesce(v.reservation_id,
             (SELECT id FROM public.reservations WHERE group_id = v.group_id ORDER BY created_at LIMIT 1)))
       AND (coalesce(_status, '') = '' OR v.status = _status)
       AND (_from IS NULL OR v.issued_at >= _from::timestamp AT TIME ZONE 'Africa/Cairo')
       AND (_to IS NULL OR v.issued_at < (_to + 1)::timestamp AT TIME ZONE 'Africa/Cairo')
       AND (q = '' OR lower(v.number) LIKE '%' || q || '%' OR lower(v.data::text) LIKE '%' || q || '%')
     ORDER BY v.issued_at DESC LIMIT 300) t;
  RETURN out;
END $$;

-- public check behind the QR: only what proves the voucher, never the full content
CREATE OR REPLACE FUNCTION ops_private.voucher_verify(_token text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE v public.vouchers; nw public.vouchers; lead text; masked text;
BEGIN
  IF _token IS NULL OR _token !~ '^[0-9a-f]{64}$' THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT * INTO v FROM public.vouchers WHERE token = _token;
  IF v.id IS NULL THEN RETURN jsonb_build_object('found', false); END IF;
  SELECT * INTO nw FROM public.vouchers WHERE number = v.number AND is_current;
  lead := coalesce(v.data->>'lead_guest', v.data->'services'->0->>'lead_guest', '');
  masked := (SELECT string_agg(CASE WHEN i = 1 THEN w ELSE left(w, 1) || '.' END, ' ' ORDER BY i)
               FROM unnest(string_to_array(btrim(lead), ' ')) WITH ORDINALITY AS t(w, i) WHERE w <> '');
  RETURN jsonb_build_object('found', true, 'number', v.number, 'version', v.version, 'kind', v.kind,
    'status', v.status, 'is_current', v.is_current, 'current_version', nw.version, 'current_status', nw.status,
    'issued_at', v.issued_at, 'lead_guest', coalesce(masked, ''),
    'title', coalesce(v.data->'hotel'->>'name', v.data->'service'->>'title',
                      (SELECT string_agg(coalesce(x->'hotel'->>'name', x->'service'->>'title'), ' · ') FROM jsonb_array_elements(v.data->'services') x)),
    'start', coalesce(v.data->>'start', (SELECT min(x->>'start') FROM jsonb_array_elements(v.data->'services') x)),
    'end', coalesce(v.data->>'end', (SELECT max(x->>'end') FROM jsonb_array_elements(v.data->'services') x)),
    'company', (SELECT jsonb_build_object('name', name, 'name_en', name_en, 'phone', phone, 'logo_path', logo_path) FROM public.company_profile LIMIT 1));
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_terms_save(_kind text, _lang text, _terms jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE clean jsonb;
BEGIN
  IF NOT public.access_can('settings.edit') THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الإعدادات' USING ERRCODE = '42501'; END IF;
  IF _kind NOT IN ('all','hotel','transport','transfer','tour','activity','package','service') OR _lang NOT IN ('ar','en') THEN
    RAISE EXCEPTION 'نوع أو لغة غير معروفة' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_object_agg(k, left(btrim(v #>> '{}'), 2000)), '{}'::jsonb) INTO clean
    FROM jsonb_each(coalesce(_terms, '{}'::jsonb)) t(k, v)
   WHERE k IN ('cancellation','amendment','no_show','refund','checkin','identification','provider','emergency','general')
     AND jsonb_typeof(v) = 'string' AND btrim(v #>> '{}') <> '';
  INSERT INTO public.voucher_terms (kind, lang, terms) VALUES (_kind, _lang, clean)
  ON CONFLICT (kind, lang) DO UPDATE SET terms = EXCLUDED.terms, updated_at = now(), updated_by = auth.uid();
  RETURN clean;
END $$;

CREATE OR REPLACE FUNCTION ops_private.voucher_settings_save(_default_lang text, _emergency_phone text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('settings.edit') THEN RAISE EXCEPTION 'ليس لديك صلاحية تعديل الإعدادات' USING ERRCODE = '42501'; END IF;
  IF _default_lang NOT IN ('ar','en') THEN RAISE EXCEPTION 'لغة غير معروفة' USING ERRCODE = '22023'; END IF;
  UPDATE public.voucher_settings SET default_lang = _default_lang, emergency_phone = left(btrim(coalesce(_emergency_phone, '')), 40),
         updated_at = now(), updated_by = auth.uid();
END $$;

-- automatic: a voucher when the supplier confirms; a pending one becomes confirmed; cancelling the
-- booking cancels its voucher. Never blocks the booking itself.
CREATE OR REPLACE FUNCTION ops_private.voucher_on_stage() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cur public.vouchers;
BEGIN
  IF NEW.stage = OLD.stage THEN RETURN NEW; END IF;
  BEGIN
    IF NEW.stage = 'confirmed' AND OLD.stage NOT IN ('confirmed','checked_in') THEN
      SELECT * INTO cur FROM public.vouchers WHERE reservation_id = NEW.reservation_id AND is_current;
      IF cur.id IS NULL OR cur.status = 'pending' THEN
        PERFORM ops_private.voucher_make(NEW.reservation_id, NULL, cur.kind, cur.lang, cur.extras, NULL, true);
      END IF;
    ELSIF NEW.stage = 'cancelled' THEN
      FOR cur IN SELECT * FROM public.vouchers WHERE reservation_id = NEW.reservation_id AND is_current AND status <> 'cancelled' LOOP
        UPDATE public.vouchers SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = 'الحجز اتلغى'
         WHERE id = cur.id;
        INSERT INTO public.voucher_events (voucher_id, event, note) VALUES (cur.id, 'cancelled', 'الحجز اتلغى');
      END LOOP;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'voucher_on_stage: %', SQLERRM;
  END;
  RETURN NEW;
END $$;
CREATE TRIGGER voucher_on_stage AFTER UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW EXECUTE FUNCTION ops_private.voucher_on_stage();

-- vouchers never get deleted
CREATE OR REPLACE FUNCTION ops_private.voucher_no_delete() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'الفاوتشرات مابتتمسحش — الغيها' USING ERRCODE = '42501'; END $$;
CREATE TRIGGER vouchers_no_delete BEFORE DELETE ON public.vouchers FOR EACH ROW EXECUTE FUNCTION ops_private.voucher_no_delete();
CREATE TRIGGER voucher_events_no_delete BEFORE DELETE ON public.voucher_events FOR EACH ROW EXECUTE FUNCTION ops_private.voucher_no_delete();

-- ---------------------------------------------------------------------------------------------
