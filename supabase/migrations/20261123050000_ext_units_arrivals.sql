-- «التسكين / التنفيذ الفعلي» للخدمات الخارجية زي الداخلية بالظبط (owner 2026-11-23: «الخدمات الخارجية نفس الخدمات
-- الداخلية بالظبط … في كل حاجة»؛ الفنادق + باقي الخدمات؛ الليالي بسعر الغرفة اللي اتحجزت بيه):
-- كل غرفة في فندق خارجي، وكل فرد / مقعد / تذكرة في خدمة، «وحدة» ليها نفس الأدوات: سكن / لم يسكن / أجّل، رقم الغرفة
-- والتليفون، تسوية اللي ما سكنش عند المدير العام، تغيير تاريخ وحدة، والخروج المبكر (فنادق بس).
-- الوحدة بتتعرف بـ (room_type_id, unit_idx): الفندق الخارجي = ext_room_id(extra, رقم السطر) زي شيت التسكين؛
-- الخدمة = ext_person_key(extra). الدوال القديمة بقت *_stay واللي باسمها بتوزّع: متعاقد → القديمة، خارجي → الجديدة.

-- 1) وحدات الخارجي مش أنواع غرف في الكتالوج
ALTER TABLE public.hotel_room_arrivals DROP CONSTRAINT IF EXISTS hotel_room_arrivals_room_type_id_fkey;
ALTER TABLE public.hotel_room_info DROP CONSTRAINT IF EXISTS hotel_room_info_room_type_id_fkey;
ALTER TABLE public.room_early_exit_requests DROP CONSTRAINT IF EXISTS room_early_exit_requests_room_type_id_fkey;

-- 2) أدوات مشتركة
CREATE OR REPLACE FUNCTION ops_private.ext_person_key(_extra uuid) RETURNS uuid
 LANGUAGE sql IMMUTABLE AS $f$ SELECT md5(_extra::text || ':person')::uuid $f$;

-- الحجز اللي بيتنفذ على سطر خدمة (فندق خارجي أو خدمة) — NULL للفندق المتعاقد
CREATE OR REPLACE FUNCTION ops_private.hb_unit_extra(_reservation uuid) RETURNS public.reservation_extras
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
  SELECT e.* FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.reservation_id = _reservation AND b.stay_id IS NULL
$f$;

-- سعر غرف الفندق الخارجي + أطفالها لتواريخ (بيع / تكلفة)
CREATE OR REPLACE FUNCTION ops_private.ext_lines_price(_lines jsonb, _in date, _out date, _wk int[], _policy jsonb) RETURNS jsonb
 LANGUAGE plpgsql STABLE SET search_path TO 'public'
AS $f$
DECLARE xr jsonb; xc jsonb;
BEGIN
  IF _lines IS NULL OR jsonb_typeof(_lines) <> 'array' OR jsonb_array_length(_lines) = 0 THEN
    RETURN jsonb_build_object('sell', 0, 'cost', 0, 'kids', jsonb_build_object('count', 0, 'cost', 0, 'sell', 0, 'lines', '[]'::jsonb), 'text', '');
  END IF;
  xr := ops_private.ext_hotel_rooms_dates(_lines, _in, _out, _wk);
  xc := ops_private.ext_hotel_children(_lines, _in, _out, _wk, _policy);
  RETURN jsonb_build_object('sell', (xr->>'sell')::numeric + (xc->>'sell')::numeric, 'cost', (xr->>'cost')::numeric + (xc->>'cost')::numeric,
                            'lines', xr->'lines', 'text', xr->>'text', 'kids', xc, 'nights', xr->'nights',
                            'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights');
END $f$;

-- شيل وحدات من سطور الفندق الخارجي: [{line (من 0), unit (من 0)}] → السطور الباقية + مكان كل وحدة فضلت
CREATE OR REPLACE FUNCTION ops_private.ext_lines_drop(_lines jsonb, _drops jsonb) RETURNS jsonb
 LANGUAGE plpgsql IMMUTABLE
AS $f$
DECLARE l jsonb; i int := -1; q int; u int; nl jsonb := '[]'; mp jsonb := '[]'; kids jsonb; nk jsonb; keep int; ni int := -1; k int;
BEGIN
  FOR l IN SELECT value FROM jsonb_array_elements(coalesce(_lines, '[]')) LOOP
    i := i + 1;
    q := greatest(coalesce((l->>'qty')::int, 1), 1);
    kids := CASE WHEN jsonb_typeof(l->'children') = 'array' THEN l->'children' ELSE '[]'::jsonb END;
    SELECT q - count(*) INTO keep FROM jsonb_array_elements(coalesce(_drops, '[]')) d
     WHERE (d->>'line')::int = i AND (d->>'unit')::int BETWEEN 0 AND q - 1;
    CONTINUE WHEN keep <= 0;
    ni := ni + 1; k := -1; nk := '[]';
    FOR u IN 0 .. q - 1 LOOP
      CONTINUE WHEN EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_drops, '[]')) d WHERE (d->>'line')::int = i AND (d->>'unit')::int = u);
      k := k + 1;
      nk := nk || jsonb_build_array(coalesce(kids->u, '[]'::jsonb));
      mp := mp || jsonb_build_object('old_line', i, 'old_unit', u, 'new_line', ni, 'new_unit', k);
    END LOOP;
    l := (l - 'children') || jsonb_build_object('qty', keep);
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(nk) z WHERE jsonb_array_length(z) > 0) THEN
      l := l || jsonb_build_object('children', nk);
    END IF;
    nl := nl || jsonb_build_array(l);
  END LOOP;
  RETURN jsonb_build_object('lines', nl, 'map', mp);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.ext_unit_word(_kind text) RETURNS text
 LANGUAGE sql IMMUTABLE AS $f$
  SELECT CASE _kind WHEN 'transport' THEN 'مقعد' WHEN 'flight' THEN 'تذكرة' WHEN 'visa' THEN 'تأشيرة'
                    WHEN 'umrah' THEN 'معتمر' WHEN 'hajj' THEN 'حاج' ELSE 'فرد' END
$f$;

-- كل وحدات سطر الخدمة بالترتيب، وسعر كل وحدة بالسعر اللي اتحجزت بيه
CREATE OR REPLACE FUNCTION ops_private.ext_units(e public.reservation_extras) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE out jsonb := '[]'; rooms jsonb; x jsonb; i int; u int; q int; ci date; co date; wk int[]; pol jsonb; full_p jsonb; less jsonb;
        lines jsonb; n int; tot_s numeric; tot_c numeric;
BEGIN
  IF e.id IS NULL THEN RETURN '[]'; END IF;
  IF e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array' THEN
    lines := e.details->'room_lines';
    ci := ops_private.as_date(e.details->>'check_in'); co := ops_private.as_date(e.details->>'check_out');
    IF ci IS NULL OR co IS NULL OR co <= ci THEN ci := e.service_date; co := e.service_date + greatest(coalesce((e.details->>'nights')::int, 1), 1); END IF;
    wk := ops_private.ub_ints(e.details->'weekend_days'); pol := e.details->'child_policy';
    n := greatest(co - ci, 1);
    full_p := ops_private.ext_lines_price(lines, ci, co, wk, pol);
    rooms := ops_private.ext_rooms(e);
    i := -1;
    FOR x IN SELECT value FROM jsonb_array_elements(rooms) LOOP
      i := i + 1; q := (x->>'qty')::int;
      FOR u IN 0 .. q - 1 LOOP
        less := ops_private.ext_lines_price((ops_private.ext_lines_drop(lines, jsonb_build_array(jsonb_build_object('line', i, 'unit', u))))->'lines',
                                            ci, co, wk, pol);
        out := out || jsonb_build_array(jsonb_build_object('room_type_id', x->>'room_type_id', 'code', '', 'name', x->>'name', 'unit_idx', u, 'line', i,
                 'guest', coalesce(x->'guest_names'->>u, ''), 'phone', coalesce(x->'guest_phones'->>u, ''), 'note', coalesce(x->'guest_notes'->>u, ''),
                 'kids', coalesce(x->'child_ages'->u, '[]'::jsonb),
                 'sell', round((full_p->>'sell')::numeric - (less->>'sell')::numeric, 2),
                 'cost', round((full_p->>'cost')::numeric - (less->>'cost')::numeric, 2),
                 'nights', n, 'check_in', ci, 'check_out', co, 'hotel', true));
      END LOOP;
    END LOOP;
  ELSE
    n := greatest(coalesce(e.persons, 1), 1);
    tot_s := e.sell_unit * e.qty;
    SELECT c.cost_unit * e.qty INTO tot_c FROM public.reservation_extra_costs c WHERE c.extra_id = e.id;
    FOR u IN 0 .. n - 1 LOOP
      out := out || jsonb_build_array(jsonb_build_object('room_type_id', ops_private.ext_person_key(e.id), 'code', '',
               'name', ops_private.ext_unit_word(e.service_kind), 'unit_idx', u, 'line', NULL,
               'guest', coalesce(e.guest_names[u + 1], ''), 'phone', coalesce(e.details->'person_phones'->>u, ''), 'note', '', 'kids', '[]'::jsonb,
               'sell', round(tot_s / n, 2), 'cost', CASE WHEN tot_c IS NOT NULL THEN round(tot_c / n, 2) END,
               'nights', 1, 'check_in', e.service_date, 'check_out', e.service_date, 'hotel', false));
    END LOOP;
  END IF;
  RETURN out;
END $f$;

-- عدد الوحدات (رخيص — لكشف الوصول)
CREATE OR REPLACE FUNCTION ops_private.ext_unit_count(e public.reservation_extras) RETURNS int
 LANGUAGE sql STABLE AS $f$
  SELECT CASE WHEN e.id IS NULL THEN 0
              WHEN e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array'
                THEN (SELECT coalesce(sum(greatest(coalesce((l->>'qty')::int, 1), 1)), 0)::int FROM jsonb_array_elements(e.details->'room_lines') l)
              ELSE greatest(coalesce(e.persons, 1), 1) END
$f$;

-- شيل وحدات من سطر الخدمة (بغرامتين)، ونقل حالات وأرقام الوحدات اللي فضلت لمكانها الجديد، ورجّع الزيادة لرصيد العميل
CREATE OR REPLACE FUNCTION ops_private.ext_units_drop(_reservation uuid, _drops jsonb, _cf numeric, _hf numeric, _why text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; units jsonb; dl jsonb := '[]'; d jsonb; x jsonb; old_s numeric; old_c numeric; new_s numeric; new_c numeric;
        oldp jsonb; newp jsonb; ci date; co date; wk int[]; pol jsonb; det jsonb; rooms jsonb; rooming jsonb := '{}'; m jsonb; nl jsonb; k int;
        names jsonb; phones jsonb; v_notes jsonb; key_map jsonb := '{}'; keep int[] := '{}'; u int; n int; gn text[]; pph jsonb; rel jsonb;
        arr jsonb; inf jsonb; dropped numeric := 0; dropped_c numeric := 0; text_rooms text;
BEGIN
  SELECT x2.* INTO e FROM public.reservation_extras x2 JOIN public.hotel_bookings b ON b.extra_id = x2.id WHERE b.reservation_id = _reservation FOR UPDATE OF x2;
  IF e.id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش خدمة' USING ERRCODE = '22023'; END IF;
  units := ops_private.ext_units(e);
  FOR x IN SELECT value FROM jsonb_array_elements(units) LOOP
    IF EXISTS (SELECT 1 FROM jsonb_array_elements(coalesce(_drops, '[]')) z
                WHERE z->>'room_type_id' = x->>'room_type_id' AND (z->>'unit_idx')::int = (x->>'unit_idx')::int) THEN
      dl := dl || jsonb_build_array(jsonb_build_object('line', x->'line', 'unit', x->'unit_idx'));
      dropped := dropped + (x->>'sell')::numeric; dropped_c := dropped_c + coalesce((x->>'cost')::numeric, 0);
    END IF;
  END LOOP;
  IF jsonb_array_length(dl) = 0 THEN RAISE EXCEPTION 'مفيش وحدات تتشال' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(dl) >= jsonb_array_length(units) THEN RAISE EXCEPTION 'مفيش وحدات هتفضل في الحجز' USING ERRCODE = '22023'; END IF;
  old_s := e.sell_unit * e.qty;
  SELECT c.cost_unit * e.qty INTO old_c FROM public.reservation_extra_costs c WHERE c.extra_id = e.id;
  det := e.details;
  IF e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array' THEN
    ci := ops_private.as_date(e.details->>'check_in'); co := ops_private.as_date(e.details->>'check_out');
    wk := ops_private.ub_ints(e.details->'weekend_days'); pol := e.details->'child_policy';
    d := ops_private.ext_lines_drop(e.details->'room_lines', dl);
    oldp := ops_private.ext_lines_price(e.details->'room_lines', ci, co, wk, pol);
    newp := ops_private.ext_lines_price(d->'lines', ci, co, wk, pol);
    new_s := old_s - ((oldp->>'sell')::numeric - (newp->>'sell')::numeric) + coalesce(_cf, 0);
    new_c := coalesce(old_c, 0) - ((oldp->>'cost')::numeric - (newp->>'cost')::numeric) + coalesce(_hf, 0);
    -- names / phones / v_notes follow their room to its new place
    rooms := ops_private.ext_rooms(e);
    FOR k IN 0 .. jsonb_array_length(d->'lines') - 1 LOOP
      names := '[]'; phones := '[]'; v_notes := '[]';
      FOR m IN SELECT value FROM jsonb_array_elements(d->'map') WHERE (value->>'new_line')::int = k ORDER BY (value->>'new_unit')::int LOOP
        names := names || to_jsonb(coalesce(rooms->((m->>'old_line')::int)->'guest_names'->>((m->>'old_unit')::int), ''));
        phones := phones || to_jsonb(coalesce(rooms->((m->>'old_line')::int)->'guest_phones'->>((m->>'old_unit')::int), ''));
        v_notes := v_notes || to_jsonb(coalesce(rooms->((m->>'old_line')::int)->'guest_notes'->>((m->>'old_unit')::int), ''));
        key_map := key_map || jsonb_build_object(ops_private.ext_room_id(e.id, (m->>'old_line')::int + 1)::text || ':' || (m->>'old_unit'),
                     jsonb_build_object('tid', ops_private.ext_room_id(e.id, k + 1), 'u', (m->>'new_unit')::int));
      END LOOP;
      rooming := rooming || jsonb_build_object(k::text || ':' || coalesce(d->'lines'->k->>'room', ''),
                   jsonb_build_object('names', names, 'phones', phones, 'notes', v_notes));
    END LOOP;
    text_rooms := newp->>'text';
    det := (det - 'child_lines' - 'children' - 'children_cost' - 'children_sell')
           || jsonb_build_object('room_lines', newp->'lines', 'rooms', text_rooms, 'rooming', rooming);
    IF ((newp->'kids')->>'count')::int > 0 THEN
      det := det || jsonb_build_object('child_lines', newp->'kids'->'lines', 'children', ((newp->'kids')->>'count')::int,
                                       'children_cost', newp->'kids'->'cost', 'children_sell', newp->'kids'->'sell',
                                       'rooms', text_rooms || ' + ' || ((newp->'kids')->>'count') || ' طفل');
    END IF;
    UPDATE public.reservation_extras SET details = det,
           guest_names = coalesce((SELECT array_agg(btrim(z.g) ORDER BY t.i, z.k)
              FROM jsonb_array_elements(det->'room_lines') WITH ORDINALITY AS t(l, i),
                   LATERAL jsonb_array_elements_text(coalesce(rooming->((t.i - 1)::text || ':' || coalesce(t.l->>'room', ''))->'names', '[]')) WITH ORDINALITY AS z(g, k)
             WHERE btrim(z.g) <> ''), '{}'),
           sell_unit = round(new_s / greatest(e.qty, 1), 2)
     WHERE id = e.id;
  ELSE
    n := greatest(coalesce(e.persons, 1), 1);
    FOR u IN 0 .. n - 1 LOOP
      IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(dl) z WHERE (z->>'unit')::int = u) THEN
        keep := keep || u;
        key_map := key_map || jsonb_build_object(ops_private.ext_person_key(e.id)::text || ':' || u,
                     jsonb_build_object('tid', ops_private.ext_person_key(e.id), 'u', cardinality(keep) - 1));
      END IF;
    END LOOP;
    gn := ARRAY(SELECT coalesce(e.guest_names[k2 + 1], '') FROM unnest(keep) k2);
    pph := (SELECT coalesce(jsonb_agg(coalesce(e.details->'person_phones'->>k2, '')), '[]') FROM unnest(keep) k2);
    new_s := old_s - dropped + coalesce(_cf, 0);
    new_c := coalesce(old_c, 0) - dropped_c + coalesce(_hf, 0);
    det := det || CASE WHEN jsonb_typeof(e.details->'person_phones') = 'array' THEN jsonb_build_object('person_phones', pph) ELSE '{}'::jsonb END;
    UPDATE public.reservation_extras SET details = det, persons = cardinality(keep), guest_names = gn,
           sell_unit = round(new_s / greatest(e.qty, 1), 2)
     WHERE id = e.id;
  END IF;
  IF new_s < 0 OR new_c < 0 THEN RAISE EXCEPTION 'الغرامة أكبر من السعر' USING ERRCODE = '23514'; END IF;
  UPDATE public.reservation_extra_costs SET cost_unit = round(new_c / greatest(e.qty, 1), 2) WHERE extra_id = e.id;
  IF NOT FOUND AND coalesce(_hf, 0) > 0 THEN RAISE EXCEPTION 'مفيش تكلفة مسجلة للحجز لتسجيل غرامة المورد' USING ERRCODE = '23514'; END IF;

  -- حالات الوحدات وأرقامها بتمشي معاها؛ الوحدات اللي اتشالت بتتمسح من الكشف
  SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]') INTO arr FROM public.hotel_room_arrivals a WHERE a.reservation_id = _reservation;
  SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]') INTO inf FROM public.hotel_room_info a WHERE a.reservation_id = _reservation;
  DELETE FROM public.hotel_room_arrivals WHERE reservation_id = _reservation;
  DELETE FROM public.hotel_room_info WHERE reservation_id = _reservation;
  FOR x IN SELECT value FROM jsonb_array_elements(arr) LOOP
    m := key_map->((x->>'room_type_id') || ':' || (x->>'unit_idx'));
    CONTINUE WHEN m IS NULL;
    INSERT INTO public.hotel_room_arrivals SELECT * FROM jsonb_populate_record(NULL::public.hotel_room_arrivals,
      x || jsonb_build_object('room_type_id', m->>'tid', 'unit_idx', (m->>'u')::int));
  END LOOP;
  FOR x IN SELECT value FROM jsonb_array_elements(inf) LOOP
    m := key_map->((x->>'room_type_id') || ':' || (x->>'unit_idx'));
    CONTINUE WHEN m IS NULL;
    INSERT INTO public.hotel_room_info SELECT * FROM jsonb_populate_record(NULL::public.hotel_room_info,
      x || jsonb_build_object('room_type_id', m->>'tid', 'unit_idx', (m->>'u')::int));
  END LOOP;

  rel := ops_private.hb_release_over(_reservation, _why);
  PERFORM ops_private.res_event(_reservation, 'units_removed', 'extra', e.id, _why,
    jsonb_build_object('units', dl, 'sell_before', old_s, 'sell_after', round(new_s, 2), 'customer_fee', _cf, 'hotel_fee', _hf,
                       'back_to_customer', rel->'back_to_customer'));
  RETURN rel || jsonb_build_object('sell_after', round(new_s, 2));
END $f$;

-- سطر حجز جديد (ub_create) لوحدات من الخدمة على تواريخ تانية، بأسعارها اللي اتحجزت بيها
CREATE OR REPLACE FUNCTION ops_private.ext_clone_line(e public.reservation_extras, _units jsonb, _in date, _out date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE lines jsonb := '[]'; li int; l jsonb; cnt int; kids jsonb; chan text; s numeric := 0; c numeric := 0; x jsonb;
BEGIN
  IF e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array' THEN
    FOR li IN SELECT DISTINCT (u->>'line')::int FROM jsonb_array_elements(_units) u ORDER BY 1 LOOP
      l := e.details->'room_lines'->li;
      SELECT count(*), coalesce(jsonb_agg(coalesce(u->'kids', '[]'::jsonb) ORDER BY (u->>'unit_idx')::int), '[]')
        INTO cnt, kids FROM jsonb_array_elements(_units) u WHERE (u->>'line')::int = li;
      l := (l - 'children') || jsonb_build_object('qty', cnt);
      IF EXISTS (SELECT 1 FROM jsonb_array_elements(kids) z WHERE jsonb_array_length(z) > 0) THEN l := l || jsonb_build_object('children', kids); END IF;
      lines := lines || jsonb_build_array(l);
    END LOOP;
    chan := CASE WHEN e.details->>'channel' = 'direct' AND nullif(e.details->>'hotel_id', '') IS NOT NULL THEN 'direct' ELSE 'intermediary' END;
    RETURN jsonb_build_object('type', 'external_hotel', 'channel', chan,
             'hotel_id', CASE WHEN chan = 'direct' THEN e.details->>'hotel_id' ELSE '' END,
             'supplier_id', CASE WHEN chan = 'intermediary' THEN coalesce(e.supplier_party_id::text, '') ELSE '' END,
             'hotel_name', coalesce(e.details->>'hotel_name', ''), 'city', coalesce(e.details->>'city', ''), 'address', coalesce(e.details->>'address', ''),
             'check_in', _in, 'check_out', _out, 'meal_plan', coalesce(e.details->>'meal_plan', ''),
             'room_lines', lines, 'weekend_days', coalesce(e.details->'weekend_days', '[]'::jsonb),
             'currency', e.currency, 'passengers', '[]'::jsonb)
           || CASE WHEN jsonb_typeof(e.details->'child_policy') = 'object' THEN jsonb_build_object('child_policy', e.details->'child_policy') ELSE '{}'::jsonb END;
  END IF;
  FOR x IN SELECT value FROM jsonb_array_elements(_units) LOOP
    s := s + (x->>'sell')::numeric; c := c + coalesce((x->>'cost')::numeric, 0);
  END LOOP;
  RETURN jsonb_build_object('type', 'service', 'kind', e.service_kind, 'supplier_id', coalesce(e.supplier_party_id::text, ''),
           'title', coalesce(e.description, ''), 'service_date', _in, 'currency', e.currency, 'cost', round(c, 2), 'sell', round(s, 2),
           'details', e.details - 'margin_floor' - 'offer_id' - 'person_phones',
           -- a name per unit; with no name at all the first one is the booking's receiver (ub_create needs one)
           'seat_names', (SELECT coalesce(jsonb_agg(CASE WHEN o = 1 AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(_units) w WHERE btrim(coalesce(w->>'guest', '')) <> '')
                                                         THEN coalesce((SELECT nullif(btrim(r.lead_guest), '') FROM public.reservations r WHERE r.id = e.reservation_id), '')
                                                         ELSE coalesce(u->>'guest', '') END ORDER BY o), '[]')
                            FROM jsonb_array_elements(_units) WITH ORDINALITY AS t(u, o)),
           'passengers', '[]'::jsonb);
END $f$;

-- أسماء وتليفونات الوحدات في الحجز الجديد
CREATE OR REPLACE FUNCTION ops_private.ext_units_names(_reservation uuid, _units jsonb) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; rooming jsonb := '{}'; li int; i int := -1; k text;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN; END IF;
  IF e.service_kind = 'hotel' AND jsonb_typeof(e.details->'room_lines') = 'array' THEN
    FOR li IN SELECT DISTINCT (u->>'line')::int FROM jsonb_array_elements(_units) u ORDER BY 1 LOOP
      i := i + 1;
      k := i::text || ':' || coalesce(e.details->'room_lines'->i->>'room', '');
      rooming := rooming || jsonb_build_object(k, jsonb_build_object(
        'names', (SELECT jsonb_agg(coalesce(u->>'guest', '') ORDER BY (u->>'unit_idx')::int) FROM jsonb_array_elements(_units) u WHERE (u->>'line')::int = li),
        'phones', (SELECT jsonb_agg(coalesce(u->>'phone', '') ORDER BY (u->>'unit_idx')::int) FROM jsonb_array_elements(_units) u WHERE (u->>'line')::int = li),
        'notes', (SELECT jsonb_agg(coalesce(u->>'note', '') ORDER BY (u->>'unit_idx')::int) FROM jsonb_array_elements(_units) u WHERE (u->>'line')::int = li)));
    END LOOP;
    UPDATE public.reservation_extras SET details = details || jsonb_build_object('rooming', rooming),
           guest_names = ARRAY(SELECT btrim(u->>'guest') FROM jsonb_array_elements(_units) u WHERE btrim(coalesce(u->>'guest', '')) <> ''
                                ORDER BY (u->>'line')::int, (u->>'unit_idx')::int)
     WHERE id = e.id;
  ELSE
    UPDATE public.reservation_extras SET details = details || jsonb_build_object('person_phones',
             (SELECT jsonb_agg(coalesce(u->>'phone', '') ORDER BY (u->>'unit_idx')::int) FROM jsonb_array_elements(_units) u))
     WHERE id = e.id;
  END IF;
END $f$;

-- 3) الدوال القديمة (فندق متعاقد) بقت *_stay
ALTER FUNCTION ops_private.hb_room_arrivals(uuid) RENAME TO hb_room_arrivals_stay;
ALTER FUNCTION ops_private.hb_room_mark(uuid, jsonb) RENAME TO hb_room_mark_stay;
ALTER FUNCTION ops_private.hb_room_info(uuid) RENAME TO hb_room_info_stay;
ALTER FUNCTION ops_private.hb_room_info_set(uuid, uuid, integer, text, text, text) RENAME TO hb_room_info_set_stay;
ALTER FUNCTION ops_private.hb_room_settlement(uuid) RENAME TO hb_room_settlement_stay;
ALTER FUNCTION ops_private.hb_room_noshow_decide(uuid, boolean, numeric, numeric, text, date) RENAME TO hb_room_noshow_decide_stay;
ALTER FUNCTION ops_private.hb_room_move_quote(uuid, uuid, integer, date, date) RENAME TO hb_room_move_quote_stay;
ALTER FUNCTION ops_private.hb_room_move(uuid, uuid, integer, date, date, numeric, numeric, numeric, text, text, date) RENAME TO hb_room_move_stay;
ALTER FUNCTION ops_private.hb_early_exit_quote(uuid, uuid, integer, date) RENAME TO hb_early_exit_quote_stay;
ALTER FUNCTION ops_private.hb_early_exit_decide(uuid, boolean, numeric, numeric, text) RENAME TO hb_early_exit_decide_stay;

-- 4) الوحدات وحالتها
CREATE OR REPLACE FUNCTION ops_private.hb_room_arrivals(_reservation uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; out jsonb := '[]'; x jsonb; a public.hotel_room_arrivals;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_room_arrivals_stay(_reservation); END IF;
  PERFORM ops_private.hb_require();
  FOR x IN SELECT value FROM jsonb_array_elements(ops_private.ext_units(e)) LOOP
    SELECT * INTO a FROM public.hotel_room_arrivals w
     WHERE w.reservation_id = _reservation AND w.room_type_id = (x->>'room_type_id')::uuid AND w.unit_idx = (x->>'unit_idx')::int;
    out := out || jsonb_build_array(jsonb_build_object('room_type_id', x->'room_type_id', 'code', '', 'name', x->'name', 'unit_idx', x->'unit_idx',
             'guest', x->'guest', 'status', a.status, 'note', coalesce(a.note, ''), 'postpone_to', a.postpone_to,
             'sell', x->'sell', 'nights', x->'nights', 'external', true, 'hotel', x->'hotel'));
    a := NULL;
  END LOOP;
  RETURN out;
END $f$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_mark(_reservation uuid, _marks jsonb) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; b public.hotel_bookings; m jsonb; s text; to_d date; blk text; units jsonb;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_room_mark_stay(_reservation, _marks); END IF;
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.stage NOT IN ('hotel_confirmation', 'confirmed') THEN
    RAISE EXCEPTION 'التنفيذ لحجز اتبعت للمورد ولسه ما اتنفذش' USING ERRCODE = '23514';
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
  units := ops_private.ext_units(e);
  FOR m IN SELECT value FROM jsonb_array_elements(_marks) LOOP
    s := m->>'status';
    IF NOT EXISTS (SELECT 1 FROM jsonb_array_elements(units) x WHERE x->>'room_type_id' = m->>'room_type_id'
                     AND (x->>'unit_idx')::int = (m->>'unit_idx')::int) THEN
      RAISE EXCEPTION 'غرفة / فرد غير موجود في الحجز' USING ERRCODE = '22023';
    END IF;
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
  PERFORM ops_private.res_event(_reservation, 'rooms_marked', 'extra', e.id, '', jsonb_build_object('marks', _marks));
  RETURN ops_private.hb_room_arrivals(_reservation);
END $f$;

-- رقم الغرفة والتليفون
CREATE OR REPLACE FUNCTION ops_private.hb_room_info(_reservation uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; units jsonb;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_room_info_stay(_reservation); END IF;
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  units := ops_private.ext_units(e);
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('room_type_id', x->'room_type_id', 'unit_idx', x->'unit_idx',
            'room_no', coalesce(i.room_no, ''), 'phone', coalesce(x->>'phone', '')))
     FROM jsonb_array_elements(units) x
     LEFT JOIN public.hotel_room_info i ON i.reservation_id = _reservation AND i.room_type_id = (x->>'room_type_id')::uuid AND i.unit_idx = (x->>'unit_idx')::int
    WHERE i.reservation_id IS NOT NULL OR coalesce(x->>'phone', '') <> ''), '[]'::jsonb);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_info_set(_reservation uuid, _room_type uuid, _unit integer, _guest text, _phone text, _room_no text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; b public.hotel_bookings; x jsonb; li int; key text; ent jsonb; q int; i int; names jsonb; phones jsonb; v_notes jsonb;
        gn text[]; pph jsonb;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN PERFORM ops_private.hb_room_info_set_stay(_reservation, _room_type, _unit, _guest, _phone, _room_no); RETURN; END IF;
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting', 'hotel_confirmation', 'confirmed']);
  SELECT * INTO e FROM public.reservation_extras WHERE id = e.id FOR UPDATE;
  SELECT value INTO x FROM jsonb_array_elements(ops_private.ext_units(e)) WHERE value->>'room_type_id' = _room_type::text AND (value->>'unit_idx')::int = _unit;
  IF x IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  IF (x->>'hotel')::boolean THEN
    li := (x->>'line')::int;
    q := greatest(coalesce((e.details->'room_lines'->li->>'qty')::int, 1), 1);
    key := li::text || ':' || coalesce(e.details->'room_lines'->li->>'room', '');
    ent := (ops_private.ext_rooms(e))->li;
    names := '[]'; phones := '[]'; v_notes := '[]';
    FOR i IN 0 .. q - 1 LOOP
      names := names || to_jsonb(CASE WHEN i = _unit THEN left(btrim(coalesce(_guest, '')), 120) ELSE coalesce(ent->'guest_names'->>i, '') END);
      phones := phones || to_jsonb(CASE WHEN i = _unit THEN left(btrim(coalesce(_phone, '')), 30) ELSE coalesce(ent->'guest_phones'->>i, '') END);
      v_notes := v_notes || to_jsonb(coalesce(ent->'guest_notes'->>i, ''));
    END LOOP;
    UPDATE public.reservation_extras SET details = jsonb_set(coalesce(details, '{}'), '{rooming}',
             coalesce(details->'rooming', '{}') || jsonb_build_object(key, jsonb_build_object('names', names, 'phones', phones, 'notes', v_notes)))
     WHERE id = e.id RETURNING * INTO e;
    UPDATE public.reservation_extras SET guest_names = coalesce((SELECT array_agg(btrim(g) ORDER BY o)
        FROM jsonb_array_elements(ops_private.ext_rooms(e)) WITH ORDINALITY AS t(r, o), jsonb_array_elements_text(t.r->'guest_names') g
       WHERE btrim(g) <> ''), '{}') WHERE id = e.id;
  ELSE
    gn := coalesce(e.guest_names, '{}');
    FOR i IN 1 .. greatest(coalesce(e.persons, 1), 1) LOOP
      IF coalesce(array_length(gn, 1), 0) < i THEN gn := gn || ''::text; END IF;
    END LOOP;
    gn[_unit + 1] := left(btrim(coalesce(_guest, '')), 120);
    pph := (SELECT coalesce(jsonb_agg(CASE WHEN g - 1 = _unit THEN left(btrim(coalesce(_phone, '')), 30) ELSE coalesce(e.details->'person_phones'->>(g - 1), '') END), '[]')
              FROM generate_series(1, greatest(coalesce(e.persons, 1), 1)) g);
    UPDATE public.reservation_extras SET guest_names = gn, details = coalesce(details, '{}') || jsonb_build_object('person_phones', pph) WHERE id = e.id;
  END IF;
  INSERT INTO public.hotel_room_info(reservation_id, room_type_id, unit_idx, room_no)
  VALUES (_reservation, _room_type, _unit, left(btrim(coalesce(_room_no, '')), 20))
  ON CONFLICT (reservation_id, room_type_id, unit_idx) DO UPDATE SET room_no = excluded.room_no;
  PERFORM ops_private.res_event(_reservation, 'room_info_saved', 'extra', e.id, '', jsonb_build_object('room_type', _room_type, 'unit', _unit));
END $f$;

-- 5) أرقام التسوية
CREATE OR REPLACE FUNCTION ops_private.hb_room_settlement(_reservation uuid) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; units jsonb; x jsonb; a record; paid numeric; due numeric; rooms jsonb := '[]'; pp jsonb := '[]';
        ns numeric := 0; nsc numeric := 0; pp_old numeric := 0; pp_new numeric := 0; marked int; total int; nd date; n int; newp jsonb; ns_new numeric;
        l jsonb;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_room_settlement_stay(_reservation); END IF;
  PERFORM ops_private.hb_require();
  paid := (ops_private.hb_money(_reservation)).paid; due := (ops_private.hb_money(_reservation)).due;
  units := ops_private.ext_units(e);
  total := jsonb_array_length(units);
  SELECT count(*) INTO marked FROM public.hotel_room_arrivals WHERE reservation_id = _reservation;
  FOR x IN SELECT value FROM jsonb_array_elements(units) ORDER BY (value->>'line')::int NULLS FIRST, (value->>'unit_idx')::int LOOP
    SELECT * INTO a FROM public.hotel_room_arrivals w
     WHERE w.reservation_id = _reservation AND w.room_type_id = (x->>'room_type_id')::uuid AND w.unit_idx = (x->>'unit_idx')::int;
    CONTINUE WHEN a.status IS NULL OR a.status = 'in';
    IF a.status = 'no_show' THEN
      rooms := rooms || jsonb_build_array(jsonb_build_object('room_type_id', x->'room_type_id', 'code', '', 'name', x->'name', 'unit_idx', x->'unit_idx',
                 'note', a.note, 'sell', x->'sell', 'cost', x->'cost', 'guest', x->'guest'));
      ns := ns + (x->>'sell')::numeric; nsc := nsc + coalesce((x->>'cost')::numeric, 0);
    ELSE
      nd := a.postpone_to; n := (x->>'nights')::int;
      IF (x->>'hotel')::boolean THEN
        l := ((e.details->'room_lines'->((x->>'line')::int)) - 'children') || jsonb_build_object('qty', 1)
             || CASE WHEN jsonb_array_length(coalesce(x->'kids', '[]')) > 0 THEN jsonb_build_object('children', jsonb_build_array(x->'kids')) ELSE '{}'::jsonb END;
        newp := ops_private.ext_lines_price(jsonb_build_array(l), nd, nd + n, ops_private.ub_ints(e.details->'weekend_days'), e.details->'child_policy');
        ns_new := round((newp->>'sell')::numeric, 2);
      ELSE
        ns_new := (x->>'sell')::numeric; n := 0;
      END IF;
      pp := pp || jsonb_build_array(jsonb_build_object('room_type_id', x->'room_type_id', 'code', '', 'name', x->'name', 'unit_idx', x->'unit_idx',
              'guest', x->'guest', 'phone', x->'phone', 'to', nd, 'check_out', nd + n, 'old_sell', x->'sell',
              'new_sell', ns_new, 'priced', true, 'price_up', ns_new > (x->>'sell')::numeric));
      pp_old := pp_old + (x->>'sell')::numeric; pp_new := pp_new + ns_new;
    END IF;
    a := NULL;
  END LOOP;
  RETURN jsonb_build_object('currency', e.currency, 'paid', paid, 'due', due, 'rooms', rooms, 'ns_sell', ns, 'ns_cost', nsc,
                            'postponed', pp, 'pp_old', pp_old, 'pp_new', pp_new, 'pp_priced', true,
                            'kept_sell', greatest(due - ns - pp_old, 0), 'total_rooms', total, 'marked', marked, 'external', true,
                            'open', (SELECT to_jsonb(q) FROM public.room_noshow_requests q WHERE q.reservation_id = _reservation AND q.status = 'pending' LIMIT 1));
END $f$;

-- 6) قرار المدير العام
CREATE OR REPLACE FUNCTION ops_private.hb_room_noshow_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text,
                                                             _pay_date date DEFAULT NULL)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE q public.room_noshow_requests; e public.reservation_extras; r public.reservations; b public.hotel_bookings; units jsonb; x jsonb;
        hf numeric; cf numeric; why text; cur text; drops jsonb := '[]'; kept_n int := 0; res jsonb; back_c numeric := 0; credit numeric; have numeric;
        decide_owes numeric := 0; refs text[] := '{}'; rids uuid[] := '{}'; d date; grp record; pu jsonb; nsum numeric; n int; ln jsonb; p jsonb; out jsonb;
        nid uuid; leftover numeric; ref_leftover jsonb; checkin_stage text;
BEGIN
  SELECT * INTO q FROM public.room_noshow_requests WHERE id = _request;
  e := ops_private.hb_unit_extra(q.reservation_id);
  IF q.id IS NULL OR e.id IS NULL THEN
    RETURN ops_private.hb_room_noshow_decide_stay(_request, _approve, _hotel_fee, _customer_fee, _note, _pay_date);
  END IF;
  PERFORM ops_private.hb_require();
  IF NOT ops_private.cancel_can_decide() THEN RAISE EXCEPTION 'القرار للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.room_noshow_requests WHERE id = _request FOR UPDATE;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = q.reservation_id;
  IF NOT coalesce(_approve, false) THEN
    UPDATE public.room_noshow_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, ''))
     WHERE id = q.id;
    PERFORM ops_private.res_event(q.reservation_id, 'rooms_noshow_rejected', NULL, NULL, btrim(coalesce(_note, '')), jsonb_build_object('request', q.id));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;
  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2); cf := round(coalesce(_customer_fee, q.customer_fee), 2);
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > q.ns_sell + coalesce((SELECT sum((x2->>'old_sell')::numeric) FROM jsonb_array_elements(q.postponed) x2), 0) THEN
    RAISE EXCEPTION 'غرامة العميل أكبر من سعر الغرف اللي لم تسكن أو اتأجلت' USING ERRCODE = '23514';
  END IF;
  why := 'تسوية وحدات: ' || q.reason;
  cur := q.currency;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(q.reservation_id, ARRAY['hotel_confirmation', 'confirmed']);
  checkin_stage := b.stage;
  SELECT * INTO e FROM public.reservation_extras WHERE id = e.id FOR UPDATE;
  units := ops_private.ext_units(e);   -- before anything changes: the postponed units keep their line / children / prices
  FOR x IN SELECT value FROM jsonb_array_elements(units) LOOP
    IF EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = q.reservation_id AND w.room_type_id = (x->>'room_type_id')::uuid
                  AND w.unit_idx = (x->>'unit_idx')::int AND w.status = 'in') THEN
      kept_n := kept_n + 1;
    ELSE
      drops := drops || jsonb_build_array(jsonb_build_object('room_type_id', x->'room_type_id', 'unit_idx', x->'unit_idx'));
    END IF;
  END LOOP;

  IF kept_n = 0 THEN
    res := ops_private.hb_cancel_settle(q.reservation_id, why, cf, hf);
    back_c := coalesce((res->>'back_to_customer')::numeric, 0);
  ELSE
    res := ops_private.ext_units_drop(q.reservation_id, drops, cf, hf, why);
    back_c := coalesce((res->>'back_to_customer')::numeric, 0);
  END IF;
  credit := back_c;

  -- الوحدات المؤجلة: حجز جديد على نفس المجموعة بتواريخها الجديدة وأسعارها اللي اتحجزت بيها
  FOR grp IN SELECT DISTINCT (x2->>'to')::date AS d FROM jsonb_array_elements(q.postponed) x2 ORDER BY 1 LOOP
    d := grp.d;
    SELECT coalesce(jsonb_agg(u ORDER BY (u->>'line')::int NULLS FIRST, (u->>'unit_idx')::int), '[]') INTO pu
      FROM jsonb_array_elements(units) u
     WHERE EXISTS (SELECT 1 FROM jsonb_array_elements(q.postponed) z WHERE (z->>'to')::date = d
                     AND z->>'room_type_id' = u->>'room_type_id' AND (z->>'unit_idx')::int = (u->>'unit_idx')::int);
    CONTINUE WHEN jsonb_array_length(pu) = 0;
    SELECT coalesce(sum((z->>'new_sell')::numeric), 0) INTO nsum FROM jsonb_array_elements(q.postponed) z WHERE (z->>'to')::date = d;
    n := greatest(coalesce((pu->0->>'nights')::int, 1), 1);
    ln := ops_private.ext_clone_line(e, pu, d, CASE WHEN (pu->0->>'hotel')::boolean THEN d + n ELSE d END);
    have := least(greatest(credit, 0), nsum, coalesce(fin_private.confirmed_credit(r.customer_party_id, cur), 0));
    p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', cur, 'into', q.reservation_id, 'passengers', '[]'::jsonb,
           'below_reason', why, 'lines', jsonb_build_array(ln),
           'payment', jsonb_build_object('use_balance', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE '{}'::jsonb END,
                                         'due_date', coalesce(_pay_date, q.pay_date), 'rest_way', q.pay_way));
    out := ops_private.ub_create(p);
    nid := (out->'bookings'->0->>'id')::uuid;
    IF nid IS NOT NULL THEN PERFORM ops_private.ext_units_names(nid, pu); END IF;
    credit := credit - have; decide_owes := decide_owes + (nsum - have);
    refs := refs || ARRAY(SELECT x2->>'ref' FROM jsonb_array_elements(out->'bookings') x2);
    rids := rids || ARRAY(SELECT (x2->>'id')::uuid FROM jsonb_array_elements(out->'bookings') x2);
  END LOOP;
  IF decide_owes > 0.005 AND cardinality(rids) > 0 THEN
    UPDATE public.reservations SET customer_due_date = coalesce(_pay_date, q.pay_date), customer_pay_way = q.pay_way WHERE id = ANY(rids);
  END IF;

  leftover := round(greatest(credit, 0), 2);
  IF leftover > 0.005 THEN
    IF q.refund IS NULL THEN
      RAISE EXCEPTION 'المبلغ الراجع للعميل (%) زاد بعد تعديلك؛ ارفض الطلب عشان الموظف يبعته بحساب الرد', leftover USING ERRCODE = '23514';
    END IF;
    ref_leftover := ops_private.hb_amend_refund(q.reservation_id, leftover, cur, q.refund, why);
  END IF;

  UPDATE public.room_noshow_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')),
         hotel_fee = hf, customer_fee = cf, refund_amount = coalesce((ref_leftover->>'amount')::numeric, 0), owes = round(decide_owes, 2)
   WHERE id = q.id;
  PERFORM ops_private.res_event(q.reservation_id, 'rooms_noshow_approved', NULL, NULL, btrim(coalesce(_note, '')),
    jsonb_build_object('request', q.id, 'hotel_fee', hf, 'customer_fee', cf, 'new_bookings', to_jsonb(refs), 'owes', round(decide_owes, 2),
                       'refund', ref_leftover));
  RETURN jsonb_build_object('status', 'approved', 'new_bookings', to_jsonb(refs), 'owes', round(decide_owes, 2), 'refund', ref_leftover);
END $f$;

-- 7) تغيير تاريخ وحدة واحدة (من غير المدير العام، زي الداخلي)
CREATE OR REPLACE FUNCTION ops_private.hb_room_move_quote(_reservation uuid, _room_type uuid, _unit integer, _in date, _out date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; x jsonb; n int; l jsonb; newp jsonb; s numeric;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_room_move_quote_stay(_reservation, _room_type, _unit, _in, _out); END IF;
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT value INTO x FROM jsonb_array_elements(ops_private.ext_units(e)) WHERE value->>'room_type_id' = _room_type::text AND (value->>'unit_idx')::int = _unit;
  IF x IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  IF (x->>'hotel')::boolean THEN
    n := _out - _in;
    IF n IS NULL OR n < 1 OR n > 60 THEN RAISE EXCEPTION 'عدد الليالي لازم يكون من 1 لـ 60' USING ERRCODE = '22023'; END IF;
    l := ((e.details->'room_lines'->((x->>'line')::int)) - 'children') || jsonb_build_object('qty', 1)
         || CASE WHEN jsonb_array_length(coalesce(x->'kids', '[]')) > 0 THEN jsonb_build_object('children', jsonb_build_array(x->'kids')) ELSE '{}'::jsonb END;
    newp := ops_private.ext_lines_price(jsonb_build_array(l), _in, _out, ops_private.ub_ints(e.details->'weekend_days'), e.details->'child_policy');
    s := round((newp->>'sell')::numeric, 2);
  ELSE
    n := 0; s := (x->>'sell')::numeric;
  END IF;
  RETURN jsonb_build_object('currency', e.currency, 'nights', n, 'old_sell', x->'sell', 'old_nights', x->'nights',
                            'list_sell', s, 'min_sell', NULL, 'priced', true, 'external', true);
END $f$;

CREATE OR REPLACE FUNCTION ops_private.hb_room_move(_reservation uuid, _room_type uuid, _unit integer, _in date, _out date, _sell numeric,
                                                    _customer_fee numeric, _hotel_fee numeric, _reason text, _pay_way text, _pay_date date)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; r public.reservations; b public.hotel_bookings; x jsonb; units jsonb; qt jsonb; why text := btrim(coalesce(_reason, ''));
        cf numeric := round(coalesce(_customer_fee, 0), 2); hf numeric := round(coalesce(_hotel_fee, 0), 2); cur text; new_sell numeric; is_in boolean;
        old_out date; old_in date; hotel boolean; res jsonb; back_c numeric := 0; have numeric; ln jsonb; p jsonb; out jsonb; new_id uuid; new_ref text;
        owes numeric; one jsonb; stage_before text; old_s numeric;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN
    RETURN ops_private.hb_room_move_stay(_reservation, _room_type, _unit, _in, _out, _sell, _customer_fee, _hotel_fee, _reason, _pay_way, _pay_date);
  END IF;
  PERFORM ops_private.hb_require();
  IF cf < 0 OR hf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF _in IS NULL THEN RAISE EXCEPTION 'حدد التاريخ الجديد' USING ERRCODE = '22023'; END IF;
  IF _in < ops_private.hb_today() THEN RAISE EXCEPTION 'التاريخ الجديد فات' USING ERRCODE = '22023'; END IF;
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب سبب التغيير' USING ERRCODE = '23514'; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['hotel_confirmation', 'confirmed', 'checked_in']);
  stage_before := b.stage;
  SELECT * INTO e FROM public.reservation_extras WHERE id = e.id FOR UPDATE;
  units := ops_private.ext_units(e);
  SELECT value INTO x FROM jsonb_array_elements(units) WHERE value->>'room_type_id' = _room_type::text AND (value->>'unit_idx')::int = _unit;
  IF x IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  hotel := (x->>'hotel')::boolean;
  old_in := (x->>'check_in')::date; old_out := (x->>'check_out')::date;
  IF hotel AND (_out IS NULL OR _out <= _in) THEN RAISE EXCEPTION 'حدد تاريخ الدخول والخروج الجديد' USING ERRCODE = '22023'; END IF;
  IF NOT hotel THEN _out := _in; END IF;
  is_in := EXISTS (SELECT 1 FROM public.hotel_room_arrivals w WHERE w.reservation_id = _reservation AND w.room_type_id = _room_type AND w.unit_idx = _unit AND w.status = 'in');
  IF is_in AND (NOT hotel OR _in < old_out) THEN RAISE EXCEPTION 'الوحدة دي اتنفذت — مينفعش تغيّر تاريخها' USING ERRCODE = '23514'; END IF;
  IF _in = old_in AND _out = old_out THEN RAISE EXCEPTION 'نفس تاريخ الحجز — مفيش تغيير' USING ERRCODE = '22023'; END IF;
  cur := e.currency;
  qt := ops_private.hb_room_move_quote(_reservation, _room_type, _unit, _in, _out);
  new_sell := coalesce(round(_sell, 2), (qt->>'list_sell')::numeric);
  IF new_sell IS NULL OR new_sell <= 0 THEN RAISE EXCEPTION 'اكتب سعر البيع' USING ERRCODE = '23514'; END IF;
  one := jsonb_build_array(x || jsonb_build_object('sell', new_sell, 'cost', CASE WHEN (x->>'sell')::numeric > 0 AND x->>'cost' IS NOT NULL
           THEN round((x->>'cost')::numeric * new_sell / (x->>'sell')::numeric, 2) END));

  IF NOT (is_in AND hotel AND _in >= old_out) THEN
    IF jsonb_array_length(units) = 1 THEN
      -- الوحدة الوحيدة: الحجز نفسه بيتنقل لتاريخها الجديد (والغرامتين عليه)
      IF hotel THEN
        PERFORM set_config('vx.skip_refund', 'on', true);
        res := ops_private.hb_amend_external(_reservation, jsonb_build_object('check_in', _in, 'check_out', _out,
                 'meal_plan', e.details->>'meal_plan', 'room_lines', e.details->'room_lines', 'weekend_days', e.details->'weekend_days'), why);
        PERFORM set_config('vx.skip_refund', '', true);
      ELSE
        res := ops_private.svc_update(_reservation, _in, NULL, NULL, NULL, NULL, NULL, why);
      END IF;
      IF cf > 0 OR hf > 0 OR (_sell IS NOT NULL AND NOT hotel) THEN
        SELECT * INTO e FROM public.reservation_extras WHERE id = e.id;
        old_s := e.sell_unit * e.qty;
        UPDATE public.reservation_extras SET sell_unit = round((CASE WHEN _sell IS NOT NULL AND NOT hotel THEN new_sell ELSE old_s END + cf) / greatest(e.qty, 1), 2)
         WHERE id = e.id;
        IF hf > 0 THEN UPDATE public.reservation_extra_costs SET cost_unit = cost_unit + round(hf / greatest(e.qty, 1), 2) WHERE extra_id = e.id; END IF;
        PERFORM ops_private.hb_release_over(_reservation, why);
      END IF;
      PERFORM ops_private.res_event(_reservation, 'room_moved', 'extra', e.id, why,
        jsonb_build_object('room_type', _room_type, 'unit', _unit, 'to', jsonb_build_object('in', _in, 'out', _out), 'customer_fee', cf, 'hotel_fee', hf));
      RETURN jsonb_build_object('mode', 'in_place', 'new_booking', NULL, 'amend', res);
    END IF;
    res := ops_private.ext_units_drop(_reservation, jsonb_build_array(jsonb_build_object('room_type_id', _room_type, 'unit_idx', _unit)), cf, hf, why);
    back_c := coalesce((res->>'back_to_customer')::numeric, 0);
  END IF;

  ln := ops_private.ext_clone_line(e, one, _in, _out);
  have := least(greatest(back_c, 0), new_sell, coalesce(fin_private.confirmed_credit(r.customer_party_id, cur), 0));
  p := jsonb_build_object('idem_key', gen_random_uuid(), 'currency', cur, 'into', _reservation, 'passengers', '[]'::jsonb,
         'below_reason', why, 'lines', jsonb_build_array(ln),
         'payment', jsonb_build_object('use_balance', CASE WHEN have > 0 THEN jsonb_build_object(cur, have) ELSE '{}'::jsonb END,
                                       'due_date', _pay_date, 'rest_way', _pay_way));
  out := ops_private.ub_create(p);
  new_id := (out->'bookings'->0->>'id')::uuid; new_ref := out->'bookings'->0->>'ref';
  IF new_id IS NOT NULL THEN
    PERFORM ops_private.ext_units_names(new_id, one);
    IF hotel AND _sell IS NOT NULL AND round(new_sell, 2) <> round((qt->>'list_sell')::numeric, 2) THEN
      UPDATE public.reservation_extras x2 SET sell_unit = round(new_sell / greatest(x2.qty, 1), 2)
       WHERE x2.id = (SELECT extra_id FROM public.hotel_bookings WHERE reservation_id = new_id);
    END IF;
  END IF;
  owes := greatest(new_sell - have, 0);
  IF owes > 0.005 AND new_id IS NOT NULL AND _pay_date IS NOT NULL THEN
    UPDATE public.reservations SET customer_due_date = _pay_date, customer_pay_way = coalesce(_pay_way, customer_pay_way) WHERE id = new_id;
  END IF;
  PERFORM ops_private.res_event(_reservation, CASE WHEN is_in THEN 'room_extended' ELSE 'room_moved' END, 'extra', e.id, why,
    jsonb_build_object('room_type', _room_type, 'unit', _unit, 'from', jsonb_build_object('in', old_in, 'out', old_out),
                       'to', jsonb_build_object('in', _in, 'out', _out), 'new_booking', new_ref, 'sell', new_sell,
                       'customer_fee', cf, 'hotel_fee', hf, 'owes', round(owes, 2)));
  RETURN jsonb_build_object('mode', CASE WHEN is_in THEN 'extension' ELSE 'split' END, 'new_booking', new_ref, 'new_id', new_id, 'sell', new_sell,
                            'owes', round(owes, 2), 'credit_left', round(greatest(back_c - have, 0), 2));
END $f$;

-- 8) الخروج المبكر (غرف الفندق الخارجي)
CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_quote(_reservation uuid, _room_type uuid, _unit integer, _new_out date) RETURNS jsonb
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE e public.reservation_extras; x jsonb; n int; used int; cut int; m record; ci date; co date;
BEGIN
  e := ops_private.hb_unit_extra(_reservation);
  IF e.id IS NULL THEN RETURN ops_private.hb_early_exit_quote_stay(_reservation, _room_type, _unit, _new_out); END IF;
  IF NOT (ops_private.hb_can_view() AND ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501';
  END IF;
  SELECT value INTO x FROM jsonb_array_elements(ops_private.ext_units(e)) WHERE value->>'room_type_id' = _room_type::text AND (value->>'unit_idx')::int = _unit;
  IF x IS NULL THEN RAISE EXCEPTION 'الغرفة غير موجودة في الحجز' USING ERRCODE = '23503'; END IF;
  IF NOT (x->>'hotel')::boolean THEN RAISE EXCEPTION 'الخروج المبكر للفنادق بس' USING ERRCODE = '22023'; END IF;
  ci := (x->>'check_in')::date; co := (x->>'check_out')::date; n := greatest(co - ci, 1);
  used := _new_out - ci; cut := co - _new_out;
  IF used < 1 OR cut < 1 THEN RAISE EXCEPTION 'يوم الخروج لازم يكون بعد الدخول وقبل الخروج الأصلي' USING ERRCODE = '22023'; END IF;
  SELECT * INTO m FROM ops_private.hb_money(_reservation);
  RETURN jsonb_build_object('currency', e.currency, 'nights', n, 'nights_used', used, 'nights_cut', cut, 'old_out', co,
    'unit_sell', x->'sell', 'cut_sell', round((x->>'sell')::numeric / n * cut, 2),
    'unit_cost', x->'cost', 'cut_cost', CASE WHEN x->>'cost' IS NOT NULL THEN round((x->>'cost')::numeric / n * cut, 2) END,
    'paid', coalesce(m.paid, 0), 'due', coalesce(m.due, 0));
END $f$;

CREATE OR REPLACE FUNCTION ops_private.hb_early_exit_decide(_request uuid, _approve boolean, _hotel_fee numeric, _customer_fee numeric, _note text) RETURNS jsonb
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $f$
DECLARE q public.room_early_exit_requests; e public.reservation_extras; r public.reservations; hf numeric; cf numeric; m record; back numeric; ref jsonb; why text;
BEGIN
  SELECT * INTO q FROM public.room_early_exit_requests WHERE id = _request;
  e := ops_private.hb_unit_extra(q.reservation_id);
  IF q.id IS NULL OR e.id IS NULL THEN RETURN ops_private.hb_early_exit_decide_stay(_request, _approve, _hotel_fee, _customer_fee, _note); END IF;
  PERFORM ops_private.hb_require();
  IF NOT ops_private.cancel_can_decide() THEN RAISE EXCEPTION 'القرار للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT * INTO q FROM public.room_early_exit_requests WHERE id = _request FOR UPDATE;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر فيه قبل كده' USING ERRCODE = '23514'; END IF;
  IF NOT coalesce(_approve, false) THEN
    UPDATE public.room_early_exit_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')) WHERE id = q.id;
    PERFORM ops_private.res_event(q.reservation_id, 'early_exit_rejected', NULL, NULL, btrim(coalesce(_note, '')), jsonb_build_object('request', q.id));
    RETURN jsonb_build_object('status', 'rejected');
  END IF;
  hf := round(coalesce(_hotel_fee, q.hotel_fee), 2); cf := round(coalesce(_customer_fee, q.customer_fee), 2);
  IF hf < 0 OR cf < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cf > q.cut_sell THEN RAISE EXCEPTION 'غرامة العميل أكبر من سعر الليالي اللي اتخصمت' USING ERRCODE = '23514'; END IF;
  why := 'خروج مبكر: ' || q.reason;
  SELECT * INTO r FROM public.reservations WHERE id = q.reservation_id;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  PERFORM 1 FROM public.hotel_bookings WHERE reservation_id = q.reservation_id FOR UPDATE;
  SELECT * INTO e FROM public.reservation_extras WHERE id = e.id FOR UPDATE;
  UPDATE public.reservation_extras SET sell_unit = round((sell_unit * qty - q.cut_sell + cf) / greatest(qty, 1), 2),
         details = details || jsonb_build_object('early_exits', coalesce(details->'early_exits', '[]'::jsonb)
                     || jsonb_build_array(jsonb_build_object('room_type_id', q.room_type_id, 'unit', q.unit_idx, 'out', q.new_out, 'reason', q.reason)))
   WHERE id = e.id;
  IF q.cut_cost IS NOT NULL OR hf > 0 THEN
    UPDATE public.reservation_extra_costs SET cost_unit = round((cost_unit * e.qty - coalesce(q.cut_cost, 0) + hf) / greatest(e.qty, 1), 2) WHERE extra_id = e.id;
    IF NOT FOUND THEN RAISE EXCEPTION 'مفيش تكلفة مسجلة للحجز' USING ERRCODE = '23514'; END IF;
  END IF;
  SELECT * INTO m FROM ops_private.hb_money(q.reservation_id);
  back := greatest(round(coalesce(m.paid, 0) - coalesce(m.due, 0), 2), 0);
  IF back > 0.005 THEN
    IF q.refund IS NULL THEN
      RAISE EXCEPTION 'المبلغ الراجع للعميل (%) زاد بعد تعديلك؛ ارفض الطلب عشان الموظف يبعته بحساب الرد', back USING ERRCODE = '23514';
    END IF;
    ref := ops_private.hb_amend_refund(q.reservation_id, back, q.currency, q.refund, why);
  END IF;
  UPDATE public.room_early_exit_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(), decision_note = btrim(coalesce(_note, '')),
         hotel_fee = hf, customer_fee = cf, refund_amount = coalesce((ref->>'amount')::numeric, 0), refund_ref = ref->>'ref' WHERE id = q.id;
  PERFORM ops_private.res_event(q.reservation_id, 'early_exit_approved', NULL, NULL, btrim(coalesce(_note, '')),
    jsonb_build_object('request', q.id, 'hotel_fee', hf, 'customer_fee', cf, 'cut_sell', q.cut_sell, 'refund', ref));
  RETURN jsonb_build_object('status', 'approved', 'refund', ref);
END $f$;

-- 9) القوايم عند المدير العام وكشف الوصول بتقرا الخارجي كمان
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_noshow_list(text)'::regprocedure);
  d2 := replace(d, '''hotel'', a.name,', '''hotel'', coalesce(a.name, ex.details->>''hotel_name'', ex.description),');
  d2 := replace(d2, '''check_in'', s.check_in, ''check_out'', s.check_out)',
    '''check_in'', coalesce(s.check_in, ops_private.as_date(ex.details->>''check_in''), ex.service_date), ''check_out'', coalesce(s.check_out, ops_private.as_date(ex.details->>''check_out''), ex.service_date))');
  d2 := replace(d2, 'LEFT JOIN public.accommodations a ON a.id = s.accommodation_id',
    'LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
      LEFT JOIN public.reservation_extras ex ON ex.id = hb.extra_id');
  IF d2 = d OR position('ex.details' in d2) = 0 OR position('LEFT JOIN public.reservation_extras ex' in d2) = 0 THEN
    RAISE EXCEPTION 'noshow_list patch did not match';
  END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.hb_early_exit_list(text,uuid)'::regprocedure);
  d2 := replace(d, '''hotel'', a.name, ''room'', t.name_ar,',
    '''hotel'', coalesce(a.name, ex.details->>''hotel_name'', ex.description),
             ''room'', coalesce(t.name_ar, (SELECT u->>''name'' FROM jsonb_array_elements(ops_private.ext_units(ex)) u WHERE u->>''room_type_id'' = q.room_type_id::text LIMIT 1)),');
  d2 := replace(d2, '''check_in'', s.check_in,', '''check_in'', coalesce(s.check_in, ops_private.as_date(ex.details->>''check_in''), ex.service_date),');
  d2 := replace(d2, 'LEFT JOIN public.accommodations a ON a.id = s.accommodation_id',
    'LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
      LEFT JOIN public.reservation_extras ex ON ex.id = hb.extra_id');
  IF d2 = d OR position('ext_units(ex)' in d2) = 0 OR position('LEFT JOIN public.reservation_extras ex' in d2) = 0 THEN
    RAISE EXCEPTION 'early_exit_list patch did not match';
  END IF;
  EXECUTE d2;

  d := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  d2 := replace(d, '''rooms_total'', CASE WHEN b.kind = ''hotel'' THEN (SELECT coalesce(sum(rm2.qty), 0) FROM public.reservation_stay_rooms rm2 WHERE rm2.stay_id = s.id) END',
    '''rooms_total'', CASE WHEN b.kind = ''hotel'' THEN (SELECT coalesce(sum(rm2.qty), 0) FROM public.reservation_stay_rooms rm2 WHERE rm2.stay_id = s.id) ELSE ops_private.ext_unit_count(e) END');
  d2 := replace(d2, '''rooms_marked'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id) END',
    '''rooms_marked'', (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id)');
  d2 := replace(d2, '''rooms_in'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id AND ra.status = ''in'') END',
    '''rooms_in'', (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id AND ra.status = ''in'')');
  IF d2 = d OR position('ext_unit_count(e)' in d2) = 0 OR position('''rooms_in'', (SELECT' in d2) = 0 THEN
    RAISE EXCEPTION 'manifest patch did not match';
  END IF;
  EXECUTE d2;
END $m$;
