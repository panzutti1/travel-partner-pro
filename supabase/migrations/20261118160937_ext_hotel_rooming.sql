-- Rooming sheet for outside hotels too (owner 2026-11-18: «حتى لو اتعمل حجز خارجي لازم يظهر معايا في كشف الوصول»,
-- and the same hotel may be booked contracted or outside). An outside hotel keeps its rooms in
-- reservation_extras.details.room_lines; the receivers go to details.rooming = {"<line index>:<room>":
-- {names[], phones[], notes[]}} (kept by hb_amend_external, which only replaces its own keys). Each room line gets a
-- stable id (md5 of the line + index) so the customer's sheet finds its rows like a contracted room type.
-- Additions only: ext_rooms, ext_rooming_import; hb_rooming_import routes outside hotels; hb_detail returns
-- ext_rooms; booking_manifest and voucher_data list the rooms with their receivers.

CREATE OR REPLACE FUNCTION ops_private.ext_room_id(_extra uuid, _i int) RETURNS uuid
LANGUAGE sql IMMUTABLE AS $$ SELECT md5(_extra::text || ':room:' || _i)::uuid $$;

-- the rooms of an outside hotel in the shape of a contracted booking's rooms (no prices)
CREATE OR REPLACE FUNCTION ops_private.ext_rooms(e public.reservation_extras) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT CASE WHEN e.id IS NULL OR e.service_kind <> 'hotel' OR jsonb_typeof(e.details->'room_lines') <> 'array' THEN NULL ELSE
    coalesce((SELECT jsonb_agg(x.room ORDER BY x.i) FROM (
      SELECT i, jsonb_build_object(
        'room_type_id', ops_private.ext_room_id(e.id, i::int), 'code', '', 'name', coalesce(nullif(btrim(l->>'room'), ''), 'غرفة'),
        'qty', greatest(coalesce((l->>'qty')::int, 1), 1), 'unit_total', 0, 'per_night', 0, 'total', 0, 'external', true,
        'guest_names', coalesce(k->'names', '[]'), 'guest_phones', coalesce(k->'phones', '[]'), 'guest_notes', coalesce(k->'notes', '[]'),
        'child_ages', CASE WHEN jsonb_typeof(l->'children') = 'array' THEN l->'children' ELSE '[]'::jsonb END) AS room
        FROM jsonb_array_elements(e.details->'room_lines') WITH ORDINALITY AS t(l, i)
        CROSS JOIN LATERAL (SELECT coalesce(
            e.details->'rooming'->((i - 1)::text || ':' || coalesce(l->>'room', '')),
            (SELECT v FROM jsonb_each(coalesce(e.details->'rooming', '{}')) AS w(k2, v)
              WHERE split_part(k2, ':', 2) = coalesce(l->>'room', '') ORDER BY k2 LIMIT 1)) AS k) kk
    ) x), '[]') END
$$;

CREATE OR REPLACE FUNCTION ops_private.ext_rooming_import(_reservation uuid, _rooms jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; l jsonb; i int; item jsonb; tid uuid; q int;
        rooming jsonb := '{}'; seen uuid[] := '{}'; filled int := 0; total int := 0; first_name text;
        clean jsonb;
BEGIN
  PERFORM ops_private.hb_require();
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' OR jsonb_array_length(_rooms) = 0 THEN
    RAISE EXCEPTION 'الشيت لا يحتوي غرفًا' USING ERRCODE = '22023';
  END IF;
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  IF e.id IS NULL OR e.service_kind <> 'hotel' OR jsonb_typeof(e.details->'room_lines') <> 'array' THEN
    RAISE EXCEPTION 'الحجز ده مش فندق خارجي بغرف' USING ERRCODE = '22023';
  END IF;
  rooming := coalesce(e.details->'rooming', '{}');
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    tid := (item->>'room_type_id')::uuid;
    IF tid = ANY (seen) THEN RAISE EXCEPTION 'نوع غرفة مكرر في الشيت' USING ERRCODE = '23505'; END IF;
    seen := seen || tid;
    l := NULL; i := NULL;
    SELECT t.l, t.i INTO l, i FROM jsonb_array_elements(e.details->'room_lines') WITH ORDINALITY AS t(l, i)
     WHERE ops_private.ext_room_id(e.id, t.i::int) = tid;
    IF l IS NULL THEN
      RAISE EXCEPTION 'نوع غرفة في الشيت غير موجود في الحجز؛ نزّل الشيت من جديد' USING ERRCODE = '23514';
    END IF;
    IF jsonb_typeof(item->'children') = 'array' THEN
      RAISE EXCEPTION 'أطفال الفندق الخارجي بيتغيروا من «عدّل الفندق» (عشان السعر)؛ سيب خانات الأطفال زي ما هي' USING ERRCODE = '23514';
    END IF;
    q := greatest(coalesce((l->>'qty')::int, 1), 1);
    IF jsonb_array_length(CASE WHEN jsonb_typeof(item->'names') = 'array' THEN item->'names' ELSE '[]' END) > q AND
       (SELECT count(*) FROM jsonb_array_elements_text(item->'names') WITH ORDINALITY AS z(x, k) WHERE k > q AND btrim(x) <> '') > 0 THEN
      RAISE EXCEPTION 'في الشيت غرف % أكتر من المحجوز (%)؛ زوّد الغرف من «عدّل الفندق» الأول', coalesce(l->>'room', ''), q USING ERRCODE = '23514';
    END IF;
    clean := jsonb_build_object(
      'names', to_jsonb(ops_private.hb_names(item->'names', q)),
      'phones', (SELECT coalesce(jsonb_agg(left(x, 40)), '[]') FROM unnest(ops_private.hb_names(item->'phones', q)) x),
      'notes', (SELECT coalesce(jsonb_agg(left(x, 200)), '[]') FROM unnest(ops_private.hb_names(item->'notes', q)) x));
    rooming := rooming || jsonb_build_object((i - 1)::text || ':' || coalesce(l->>'room', ''), clean);
  END LOOP;

  UPDATE public.reservation_extras SET details = details || jsonb_build_object('rooming', rooming) WHERE id = e.id
  RETURNING * INTO e;
  -- the booking's names follow the rooms (manifest search, voucher «مستلم الخدمة» fallback)
  SELECT coalesce(sum((x->>'qty')::int), 0),
         coalesce(sum((SELECT count(*) FROM jsonb_array_elements_text(x->'guest_names') g WHERE btrim(g) <> '')), 0)
    INTO total, filled FROM jsonb_array_elements(ops_private.ext_rooms(e)) x;
  SELECT btrim(g) INTO first_name FROM jsonb_array_elements(ops_private.ext_rooms(e)) x, jsonb_array_elements_text(x->'guest_names') g
   WHERE btrim(g) <> '' LIMIT 1;
  PERFORM ops_private.res_event(_reservation, 'rooming_list_imported', 'extra', e.id, '',
    jsonb_build_object('filled', filled, 'rooms', total, 'added', '{}'::jsonb));
  RETURN jsonb_build_object('filled', filled, 'rooms', total, 'added', '{}'::jsonb,
                            'names_complete', filled >= total, 'due', (ops_private.hb_money(_reservation)).due);
END $$;
REVOKE ALL ON FUNCTION ops_private.ext_rooming_import(uuid, jsonb), ops_private.ext_rooms(public.reservation_extras) FROM PUBLIC, anon;

DO $do$
DECLARE s text; n text;
BEGIN
  -- the one import entry point routes outside hotels
  s := pg_get_functiondef('ops_private.hb_rooming_import'::regproc);
  n := replace(s, $x$  IF b.kind <> 'hotel' THEN RAISE EXCEPTION 'شيت المستلمين لحجوزات الفنادق فقط' USING ERRCODE = '22023'; END IF;$x$,
                  $x$  IF b.kind <> 'hotel' THEN RETURN ops_private.ext_rooming_import(_reservation, _rooms); END IF;$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_rooming_import not patched'; END IF;
  EXECUTE n;

  -- the booking file: rooms of an outside hotel
  s := pg_get_functiondef('ops_private.hb_detail'::regproc);
  n := replace(s, $x$  ) INTO out;
  RETURN out;$x$, $x$  ) || jsonb_build_object('ext_rooms', ops_private.ext_rooms(e)) INTO out;
  RETURN out;$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_detail not patched'; END IF;
  EXECUTE n;

  -- the manifest: an outside hotel's rooms with their receivers (falls back to the typed text)
  s := pg_get_functiondef('ops_private.booking_manifest'::regproc);
  n := replace(s, $x$               ELSE coalesce(e.details->'rooms', '[]'::jsonb) END,$x$,
                  $x$               WHEN e.service_kind = 'hotel' AND jsonb_array_length(coalesce(ops_private.ext_rooms(e), '[]')) > 0
                 THEN ops_private.ext_rooms(e)
               ELSE coalesce(e.details->'rooms', '[]'::jsonb) END,$x$);
  n := replace(n, $x$      'details', CASE WHEN b.kind = 'service' THEN e.details ELSE '{}'::jsonb END,$x$,
                  $x$      'details', CASE WHEN b.kind = 'service' THEN e.details - 'rooming' ELSE '{}'::jsonb END,$x$);
  IF n = s OR position('ext_rooms' in n) = 0 THEN RAISE EXCEPTION 'booking_manifest not patched'; END IF;
  EXECUTE n;

  -- the voucher: room-by-room for an outside hotel too
  s := pg_get_functiondef('ops_private.voucher_data'::regproc);
  n := replace(s, $x$  ELSE
    rooms := '[]'; ages :=$x$, $x$  ELSE
    rooms := coalesce((SELECT jsonb_agg(x - 'room_type_id' - 'guest_phones' - 'unit_total' - 'per_night' - 'total' - 'external'
                                         || jsonb_build_object('occupancy', NULL::int))
                         FROM jsonb_array_elements(ops_private.ext_rooms(e)) x), '[]'); ages :=$x$);
  n := replace(n, $x$'details', ops_private.voucher_clean_details(e.details),$x$,
                  $x$'details', ops_private.voucher_clean_details(e.details - 'rooming'),$x$);
  n := replace(n, $x$                   (SELECT n FROM unnest(e.guest_names) n WHERE coalesce(n,'') <> '' LIMIT 1),$x$,
                  $x$                   (SELECT n FROM unnest(e.guest_names) n WHERE coalesce(n,'') <> '' LIMIT 1),
                   (SELECT btrim(split_part(g, '+', 1)) FROM jsonb_array_elements(coalesce(ops_private.ext_rooms(e), '[]')) x,
                           jsonb_array_elements_text(x->'guest_names') g WHERE btrim(g) <> '' LIMIT 1),$x$);
  IF n = s OR position('ext_rooms' in n) = 0 THEN RAISE EXCEPTION 'voucher_data not patched'; END IF;
  EXECUTE n;
END $do$;
