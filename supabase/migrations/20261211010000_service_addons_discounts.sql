-- «إضافات وخصومات» on every service booking, not only hotels (owner 2026-12-11): flights, transport, hajj, umrah,
-- visas, day trips and other services take extras (cost + sell), a customer discount and a supplier discount,
-- folded into the line like an outside hotel (sell = price + extras sell − customer discount, cost = price +
-- extras cost − supplier discount; `details.addons` sell side, `details.addons_cost` cost side).
-- Changes two functions only, no table / column / grant change:
--   * ops_private.ub_create: a service line reads `addons` (create), then margin_gate / svc_validate see the net
--     prices, so the minimum profit and below-cost gates (GM approval) follow the discounts.
--   * ops_private.svc_update: `_details.addons_input` = extras / discounts typed on edit (then _cost / _sell are the
--     price before them); without it the booked extras are kept.
CREATE OR REPLACE FUNCTION ops_private.ub_create(_p jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE mg jsonb; held uuid[] := '{}'; held_why text[] := '{}'; k uuid; g public.booking_groups; cur text := _p->>'currency'; notes text := left(coalesce(_p->>'notes', ''), 2000);
        cust uuid; pax jsonb := coalesce(_p->'passengers', '[]'); np int; pids uuid[] := '{}'; pnames text[] := '{}';
        pphones text[] := '{}'; ptypes text[] := '{}'; pages numeric[] := '{}';
        ln jsonb; rm jsonb; i int; j int; r int; idx int; lcur text; res jsonb; rid uuid; sid uuid; eid uuid;
        rooms jsonb; names text[]; phones text[]; kids jsonb; members int[]; room_kids jsonb;
        outj jsonb := '[]'; used int[]; t text; kd text; off record; persons int; cost numeric; sell numeric;
        det jsonb; pp jsonb; ttl text; sdate date; sup uuid; gid uuid; nm text; a numeric; mult int;
        rids uuid[] := '{}'; rnotes text[]; ri jsonb; rcv text; lm int[]; paid jsonb; into_r public.reservations; ad jsonb; xr jsonb; xh public.accommodations; chan text; xa jsonb;
BEGIN
  PERFORM set_config('vx.below_reason', left(btrim(coalesce(_p->>'below_reason', '')), 500), true);
  PERFORM set_config('vx.below_hit', '', true);
  PERFORM ops_private.hb_require();
  BEGIN k := (_p->>'idem_key')::uuid; EXCEPTION WHEN others THEN k := NULL; END;
  IF k IS NULL THEN RAISE EXCEPTION 'مفتاح الحجز مفقود؛ أعد تحميل الصفحة' USING ERRCODE = '22023'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(k::text, 7));
  SELECT * INTO g FROM public.booking_groups WHERE idem_key = k;
  IF g.id IS NOT NULL THEN RETURN g.result || jsonb_build_object('replayed', true); END IF;
  SELECT a.result INTO ad FROM public.booking_group_adds a WHERE a.idem_key = k;
  IF ad IS NOT NULL THEN RETURN ad || jsonb_build_object('replayed', true); END IF;
  IF nullif(_p->>'into', '') IS NOT NULL THEN
    SELECT * INTO into_r FROM public.reservations WHERE id = (_p->>'into')::uuid FOR UPDATE;
    IF into_r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
    IF into_r.customer_party_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مالوش عميل' USING ERRCODE = '23514'; END IF;
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur AND is_active) THEN
    RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514';
  END IF;
  IF jsonb_typeof(pax) <> 'array' THEN
    RAISE EXCEPTION 'قائمة المسافرين غير صالحة' USING ERRCODE = '22023';
  END IF;
  np := jsonb_array_length(pax);
  IF np > 500 THEN RAISE EXCEPTION 'عدد المسافرين كبير جدًا' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(_p->'lines') <> 'array' OR jsonb_array_length(_p->'lines') = 0 THEN
    RAISE EXCEPTION 'اختر خدمة واحدة على الأقل' USING ERRCODE = '22023';
  END IF;

  IF into_r.id IS NOT NULL THEN
    cust := into_r.customer_party_id;
  ELSE
    cust := ops_private.ub_customer(nullif(_p->>'customer_id', '')::uuid, _p->'new_customer', cur);
  END IF;

  FOR i IN 0 .. np - 1 LOOP
    t := coalesce(pax->i->>'type', 'adult');
    IF t NOT IN ('adult','child') THEN RAISE EXCEPTION 'نوع المسافر غير صحيح' USING ERRCODE = '22023'; END IF;
    a := nullif(pax->i->>'age', '')::numeric;
    IF t = 'child' AND (a IS NULL OR a < 0 OR a > 17.99) THEN
      RAISE EXCEPTION 'اكتب سن الطفل «%» (من 0 لحد 17)', coalesce(pax->i->>'name', '') USING ERRCODE = '22023';
    END IF;
    pids := array_append(pids, CASE WHEN btrim(coalesce(pax->i->>'name', '')) = '' THEN NULL
                                    ELSE ops_private.ub_traveler(pax->i->>'name', pax->i->>'phone', cust) END);
    pnames := array_append(pnames, left(btrim(coalesce(pax->i->>'name', '')), 120));
    pphones := array_append(pphones, left(btrim(coalesce(pax->i->>'phone', '')), 40));
    ptypes := array_append(ptypes, t);
    pages := array_append(pages, CASE WHEN t = 'child' THEN a END);
  END LOOP;

  IF into_r.id IS NOT NULL THEN
    gid := into_r.group_id;
    IF gid IS NULL THEN
      INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers, result)
      VALUES (gen_random_uuid(), cust, np, jsonb_build_object('bookings', jsonb_build_array(jsonb_build_object('id', into_r.id, 'ref', into_r.ref))))
      RETURNING id INTO gid;
      UPDATE public.reservations SET group_id = gid WHERE id = into_r.id;
    END IF;
  ELSE
    INSERT INTO public.booking_groups(idem_key, customer_party_id, passengers) VALUES (k, cust, np) RETURNING id INTO gid;
  END IF;

  FOR ln IN SELECT value FROM jsonb_array_elements(_p->'lines') LOOP
    lcur := coalesce(nullif(ln->>'currency', ''), cur);
    t := ln->>'type';
    IF t = 'hotel' THEN
      rooms := '[]'; used := '{}';
      FOR rm IN SELECT value FROM jsonb_array_elements(coalesce(ln->'rooms', '[]')) LOOP
        CONTINUE WHEN coalesce((rm->>'qty')::int, 0) = 0;
        names := '{}'; phones := '{}'; kids := '[]'; rnotes := '{}';
        FOR r IN 1 .. (rm->>'qty')::int LOOP
          members := ops_private.ub_ints(rm->'guests'->(r - 1));
          room_kids := '[]'; nm := '';
          FOREACH idx IN ARRAY members LOOP
            IF idx < 0 OR idx >= np THEN RAISE EXCEPTION 'مسافر غير موجود في الغرفة' USING ERRCODE = '22023'; END IF;
            IF idx = ANY(used) THEN
              RAISE EXCEPTION 'المسافر «%» في أكتر من غرفة', pnames[idx + 1] USING ERRCODE = '22023';
            END IF;
            used := array_append(used, idx);
            IF ptypes[idx + 1] = 'child' THEN
              room_kids := room_kids || to_jsonb(pages[idx + 1]);
            ELSIF pnames[idx + 1] <> '' THEN
              nm := CASE WHEN nm = '' THEN pnames[idx + 1] ELSE nm || ' + ' || pnames[idx + 1] END;
            END IF;
          END LOOP;
          IF nm = '' AND cardinality(members) > 0 THEN nm := pnames[members[1] + 1]; END IF;
          names := array_append(names, left(nm, 120));
          phones := array_append(phones, coalesce((SELECT pphones[m + 1] FROM unnest(members) m
                                         WHERE ptypes[m + 1] = 'adult' LIMIT 1),
                                        CASE WHEN cardinality(members) > 0 THEN pphones[members[1] + 1] END, ''));
          kids := kids || jsonb_build_array(room_kids);
          ri := CASE WHEN jsonb_typeof(rm->'info') = 'array' THEN rm->'info'->(r - 1) END;
          IF jsonb_typeof(ri) <> 'object' THEN ri := '{}'; END IF;
          IF btrim(coalesce(ri->>'name', '')) <> '' THEN names[r] := left(btrim(ri->>'name'), 120); END IF;
          IF btrim(coalesce(ri->>'phone', '')) <> '' THEN
            IF length(regexp_replace(ri->>'phone', '\D', '', 'g')) < 7 THEN
              RAISE EXCEPTION 'رقم تليفون الغرفة % مش مظبوط (أو سيبه فاضي)', r USING ERRCODE = '23514';
            END IF;
            phones[r] := left(btrim(ri->>'phone'), 40);
          END IF;
          rnotes := array_append(rnotes, left(btrim(coalesce(ri->>'notes', '')), 300));
        END LOOP;
        rooms := rooms || jsonb_build_array(jsonb_build_object(
          'room_type_id', rm->>'room_type_id', 'qty', (rm->>'qty')::int,
          'guest_names', to_jsonb(names), 'children', kids, '_phones', to_jsonb(phones), '_notes', to_jsonb(rnotes), '_guests', rm->'guests', 'sell_unit', rm->'sell_unit'));
      END LOOP;
      res := ops_private.hb_book(nullif(ln->>'hotel_id', '')::uuid, (ln->>'check_in')::date, (ln->>'check_out')::date,
                                 coalesce(ln->>'meal_plan', ''), lcur, rooms, cust, NULL, notes,
                                 nullif(ln->>'sell_total', '')::numeric);
      rid := (res->>'id')::uuid;
      SELECT stay_id INTO sid FROM public.hotel_bookings WHERE reservation_id = rid;
      IF jsonb_typeof(ln->'addons') = 'object' THEN PERFORM ops_private.hb_set_addons(sid, ln->'addons'); END IF;
      FOR rm IN SELECT value FROM jsonb_array_elements(rooms) LOOP
        UPDATE public.reservation_stay_rooms SET guest_phones = ARRAY(SELECT jsonb_array_elements_text(rm->'_phones')),
                                                 guest_notes = ARRAY(SELECT jsonb_array_elements_text(rm->'_notes'))
         WHERE stay_id = sid AND room_type_id = (rm->>'room_type_id')::uuid;
        FOR r IN 1 .. (rm->>'qty')::int LOOP
          j := 0;
          FOREACH idx IN ARRAY ops_private.ub_ints(rm->'_guests'->(r - 1)) LOOP
            CONTINUE WHEN pnames[idx + 1] = '';
            j := j + 1;
            INSERT INTO public.reservation_guests(reservation_id, stay_id, full_name, guest_type, phone, party_id,
                                                  room_type_id, room_no, age, sort_no)
            VALUES (rid, sid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1],
                    (rm->>'room_type_id')::uuid, r, pages[idx + 1], j);
          END LOOP;
        END LOOP;
      END LOOP;
      FOR idx IN 0 .. np - 1 LOOP
        CONTINUE WHEN idx = ANY(used) OR pnames[idx + 1] = '';
        INSERT INTO public.reservation_guests(reservation_id, stay_id, full_name, guest_type, phone, party_id, age, sort_no)
        VALUES (rid, sid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1], pages[idx + 1], 0);
      END LOOP;
      lm := used;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', 'hotel',
                                                         'auto_sent', coalesce((res->>'auto_sent')::boolean, false)));

    ELSIF t IN ('service', 'external_hotel') THEN
      members := ops_private.ub_ints(ln->'passengers');
      IF cardinality(members) = 0 THEN members := ARRAY(SELECT generate_series(0, np - 1)); END IF;
      FOREACH idx IN ARRAY members LOOP
        IF idx < 0 OR idx >= np THEN RAISE EXCEPTION 'مسافر غير موجود في الخدمة' USING ERRCODE = '22023'; END IF;
      END LOOP;
      persons := cardinality(members);
      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m WHERE pnames[m + 1] <> '');
      IF jsonb_typeof(ln->'seat_names') = 'array' AND jsonb_array_length(ln->'seat_names') > 0 THEN
        IF jsonb_array_length(ln->'seat_names') > 999 THEN
          RAISE EXCEPTION 'عدد الكراسي كبير جدًا' USING ERRCODE = '22023';
        END IF;
        names := ARRAY(SELECT left(btrim(x), 120) FROM jsonb_array_elements_text(ln->'seat_names') x);
        persons := cardinality(names);
        IF persons > 0 AND NOT EXISTS (SELECT 1 FROM unnest(names) x WHERE x <> '') THEN
          names[1] := pnames[coalesce(members[1], 0) + 1];
        END IF;
      END IF;
      IF persons = 0 THEN persons := 1; END IF;  -- no traveller list (optional since 2026-11-15)
      det := CASE WHEN jsonb_typeof(ln->'details') = 'object' THEN ln->'details' ELSE '{}' END;
      cost := nullif(ln->>'cost', '')::numeric;
      sell := nullif(ln->>'sell', '')::numeric;
      sup := nullif(ln->>'supplier_id', '')::uuid;
      ttl := btrim(coalesce(ln->>'title', ''));
      IF t = 'external_hotel' THEN
        kd := 'hotel';
        sdate := (ln->>'check_in')::date;
        xh := NULL; xr := NULL;  -- per line (the loop keeps variables)
        chan := coalesce(nullif(ln->>'channel', ''), 'intermediary');
        IF chan NOT IN ('direct', 'intermediary') THEN RAISE EXCEPTION 'طريقة الحجز غير معروفة' USING ERRCODE = '22023'; END IF;
        IF chan = 'direct' THEN
          -- bought from the hotel itself: its own supplier account (made the first time)
          IF nullif(ln->>'hotel_id', '') IS NULL THEN
            RAISE EXCEPTION 'اختار الفندق اللي هنحجز منه مباشر' USING ERRCODE = '22023';
          END IF;
          SELECT * INTO xh FROM public.accommodations WHERE id = (ln->>'hotel_id')::uuid;
          IF xh.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
          sup := ops_private.hotel_account(xh.id);
          IF length(btrim(coalesce(ln->>'hotel_name', ''))) < 2 THEN ln := ln || jsonb_build_object('hotel_name', xh.name); END IF;
        ELSIF sup IS NULL THEN
          RAISE EXCEPTION 'اختار الشركة الوسيط اللي هنحجز منها' USING ERRCODE = '22023';
        END IF;
        IF jsonb_typeof(ln->'room_lines') = 'array' AND jsonb_array_length(ln->'room_lines') > 0
           AND (ln->>'check_out')::date > sdate THEN
          xr := ops_private.ext_hotel_rooms_dates(ln->'room_lines', sdate, (ln->>'check_out')::date, ops_private.ub_ints(ln->'weekend_days'));
          cost := (xr->>'cost')::numeric;
          sell := (xr->>'sell')::numeric;
          ln := ln || jsonb_build_object('rooms_text', xr->>'text');
          det := det || jsonb_build_object('room_lines', xr->'lines', 'nights', xr->'nights',
                                            'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights');
          IF jsonb_typeof(ln->'child_policy') = 'object' OR EXISTS (SELECT 1 FROM jsonb_array_elements(ln->'room_lines') q WHERE q ? 'children') THEN
            xa := ops_private.ext_hotel_children(ln->'room_lines', sdate, (ln->>'check_out')::date,
                                                 ops_private.ub_ints(ln->'weekend_days'), ln->'child_policy');
            IF (xa->>'count')::int > 0 THEN
              cost := cost + (xa->>'cost')::numeric;
              sell := sell + (xa->>'sell')::numeric;
              ln := ln || jsonb_build_object('rooms_text', (xr->>'text') || ' + ' || (xa->>'count') || ' طفل');
            END IF;
            det := det || jsonb_build_object('child_policy', xa->'policy', 'child_lines', xa->'lines',
                                             'children', (xa->>'count')::int, 'children_cost', xa->'cost', 'children_sell', xa->'sell');
          END IF;
        END IF;
        IF jsonb_typeof(ln->'addons') = 'object' THEN
          xa := ops_private.ub_addons(ln->'addons');
          IF (xa->>'any')::boolean THEN
            cost := coalesce(cost, 0) + (xa->>'cost_delta')::numeric;
            sell := coalesce(sell, 0) + (xa->>'sell_delta')::numeric;
            IF sell < 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الفندق' USING ERRCODE = '23514'; END IF;
            IF cost < 0 THEN RAISE EXCEPTION 'خصم الفندق أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
            det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
          END IF;
        END IF;
        det := det || jsonb_build_object('channel', chan, 'hotel_id', coalesce(xh.id::text, ''),
                                         'address', left(btrim(coalesce(ln->>'address', '')), 300));
        IF sdate IS NULL OR (ln->>'check_out')::date IS NULL OR (ln->>'check_out')::date <= sdate THEN
          RAISE EXCEPTION 'حدد تاريخ الدخول والخروج للفندق الخارجي' USING ERRCODE = '22023';
        END IF;
        IF length(btrim(coalesce(ln->>'hotel_name', ''))) < 2 THEN
          RAISE EXCEPTION 'اكتب اسم الفندق الخارجي' USING ERRCODE = '22023';
        END IF;
        det := det || jsonb_build_object('external', true, 'hotel_name', btrim(ln->>'hotel_name'),
                                         'city', coalesce(ln->>'city', ''), 'check_in', ln->>'check_in',
                                         'check_out', ln->>'check_out', 'meal_plan', coalesce(ln->>'meal_plan', ''),
                                         'rooms', coalesce(ln->>'rooms_text', ''));
        IF ttl = '' THEN
          ttl := CASE WHEN btrim(ln->>'hotel_name') LIKE 'فندق%' THEN '' ELSE 'فندق ' END || btrim(ln->>'hotel_name') || CASE WHEN coalesce(ln->>'city', '') <> '' THEN ' — ' || (ln->>'city') ELSE '' END;
        END IF;
      ELSE
        kd := ln->>'kind';
        sdate := (ln->>'service_date')::date;
        IF nullif(ln->>'offer_id', '') IS NOT NULL THEN
          SELECT o.*, c.cost AS offer_cost INTO off FROM public.service_offers o
            LEFT JOIN public.service_offer_costs c ON c.offer_id = o.id
           WHERE o.id = (ln->>'offer_id')::uuid AND o.is_active;
          IF NOT FOUND THEN RAISE EXCEPTION 'العرض غير متاح' USING ERRCODE = '23514'; END IF;
          IF sdate IS NOT NULL AND ((off.valid_from IS NOT NULL AND sdate < off.valid_from)
                                    OR (off.valid_to IS NOT NULL AND sdate > off.valid_to)) THEN
            RAISE EXCEPTION 'العرض «%» مش ساري في التاريخ ده', off.title USING ERRCODE = '23514';
          END IF;
          kd := off.kind; sup := off.supplier_party_id; lcur := off.currency;
          IF ttl = '' THEN ttl := off.title; END IF;
          det := off.details || det || jsonb_build_object('offer_id', off.id);
          mult := CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END;
          cost := coalesce(off.offer_cost, 0) * mult;
          IF off.kind = 'daytrip' AND off.program <> '{}' THEN
            pp := ops_private.trip_price(off.id, coalesce(ln->'trip', '{}'), sdate);
            -- names are optional on a day trip: the head count comes from the pick
            persons := (pp->>'persons')::int;
            names := ARRAY(SELECT x FROM unnest(names) x WHERE btrim(x) <> '');
            cost := (pp->>'cost')::numeric;
            sell := coalesce(sell, (pp->>'sell')::numeric);
            IF sell < cost THEN PERFORM ops_private.below_gate('سعر البيع أقل من تكلفة الرحلة'); END IF;
            det := det || jsonb_build_object('option', pp->>'option', 'pax', pp->>'pax', 'pickup', pp->>'pickup',
                                             'pickup_time', pp->>'pickup_time', 'trip', off.title,
                                             'destination', coalesce(off.program->>'destination', ''),
                                             'start_time', coalesce(off.program->>'start_time', ''),
                                             'end_time', coalesce(off.program->>'end_time', ''),
                                             'includes', coalesce((SELECT string_agg(x, '، ') FROM jsonb_array_elements_text(off.program->'includes') x), ''),
                                             'excludes', coalesce((SELECT string_agg(x, '، ') FROM jsonb_array_elements_text(off.program->'excludes') x), ''),
                                             'meeting_point', coalesce(off.program->>'meeting_point', ''),
                                             'adults', coalesce(ln->'trip'->>'adults', '0'),
                                             'children', coalesce(ln->'trip'->>'children', '0'),
                                             'infants', coalesce(ln->'trip'->>'infants', '0'));
          ELSIF off.program <> '{}' THEN
            pp := ops_private.program_price(off.id, coalesce(ln->'program', '{}'));
            IF (pp->>'persons')::int <> persons THEN
              RAISE EXCEPTION 'عدد الأسماء (%) لازم يساوي عدد الأفراد في الغرف (%)', persons, pp->>'persons' USING ERRCODE = '22023';
            END IF;
            cost := (pp->>'cost')::numeric;
            sell := coalesce(sell, (pp->>'sell')::numeric);
            det := det || jsonb_build_object('option', pp->>'option', 'rooms', pp->>'rooms', 'stays', coalesce(pp->>'stays', ''),
                                             'program', off.title);
          ELSIF sell IS NULL THEN
            sell := off.sell_price * mult;
          ELSIF off.min_sell_price IS NOT NULL AND sell < off.min_sell_price * mult THEN
            PERFORM ops_private.below_gate(format('السعر أقل من الحد الأدنى للعرض «%s»', off.title));
          END IF;
        END IF;
        -- «إضافات وخصومات» on every other service (owner 2026-12-11): same sums, rules and gates as a hotel
        IF jsonb_typeof(ln->'addons') = 'object' THEN
          xa := ops_private.ub_addons(ln->'addons');
          IF (xa->>'any')::boolean THEN
            cost := coalesce(cost, 0) + (xa->>'cost_delta')::numeric;
            sell := coalesce(sell, 0) + (xa->>'sell_delta')::numeric;
            IF sell < 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الخدمة' USING ERRCODE = '23514'; END IF;
            IF cost < 0 THEN RAISE EXCEPTION 'خصم المورّد أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
            det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
            -- an offer's own minimum price: the customer's discount may not take the sell under it
            IF nullif(ln->>'offer_id', '') IS NOT NULL THEN
              IF off.program = '{}' AND off.min_sell_price IS NOT NULL AND (xa->>'customer_discount')::numeric > 0
                 AND sell < off.min_sell_price * mult + (xa->>'extras_sell')::numeric - (xa->>'supplier_discount')::numeric THEN
                PERFORM ops_private.below_gate(format('السعر أقل من الحد الأدنى للعرض «%s»', off.title));
              END IF;
            END IF;
          END IF;
        END IF;
      END IF;
      IF nullif(ln->>'offer_id', '') IS NULL THEN
        mg := ops_private.margin_gate(kd, det, persons, lcur, round(cost, 2), round(sell, 2));
        IF mg IS NOT NULL THEN det := det || jsonb_build_object('margin_floor', mg); END IF;
      END IF;
      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons, to_jsonb(names), lcur, round(cost, 2), round(sell, 2),
                                    cust, NULL, notes);
      rid := (res->>'id')::uuid;
      SELECT extra_id INTO eid FROM public.hotel_bookings WHERE reservation_id = rid;
      j := 0;
      FOREACH idx IN ARRAY members LOOP
        CONTINUE WHEN pnames[idx + 1] = '';
        j := j + 1;
        INSERT INTO public.reservation_guests(reservation_id, extra_id, full_name, guest_type, phone, party_id, age, sort_no)
        VALUES (rid, eid, pnames[idx + 1], ptypes[idx + 1], pphones[idx + 1], pids[idx + 1], pages[idx + 1], j);
      END LOOP;
      lm := members;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', t, 'kind', kd,
                                                         'auto_sent', coalesce((res->>'auto_sent')::boolean, false)));
    ELSE
      RAISE EXCEPTION 'نوع خدمة غير معروف' USING ERRCODE = '22023';
    END IF;
    IF EXISTS (SELECT 1 FROM unnest(lm) m WHERE pnames[m + 1] = '') THEN
      UPDATE public.reservations SET party_size = jsonb_build_object(
        'adults', (SELECT count(*) FROM unnest(lm) m WHERE ptypes[m + 1] = 'adult'),
        'children', (SELECT count(*) FROM unnest(lm) m WHERE ptypes[m + 1] = 'child'),
        'ages', (SELECT coalesce(jsonb_agg(pages[m + 1] ORDER BY pages[m + 1]), '[]') FROM unnest(lm) m WHERE ptypes[m + 1] = 'child'))
       WHERE id = rid;
    END IF;
    UPDATE public.reservations SET group_id = gid WHERE id = rid;
    rids := array_append(rids, rid);
    IF coalesce(current_setting('vx.below_hit', true), '') <> '' THEN
      held := array_append(held, rid);
      held_why := array_append(held_why, btrim(current_setting('vx.below_hit', true), E'\n'));
      PERFORM set_config('vx.below_hit', '', true);
    END IF;
  END LOOP;

  PERFORM ops_private.ub_people(rids, _p, into_r);
  PERFORM ops_private.price_hold_lines(held, rids, _p->'lines');
  paid := ops_private.ub_pay(rids, _p->'lines', coalesce(_p->'payment', '{}'));
  PERFORM ops_private.ub_customer_due(rids, coalesce(_p->'payment', '{}'));
  FOR i IN 1 .. coalesce(cardinality(held), 0) LOOP
    INSERT INTO public.price_approvals(reservation_id, group_id, reason, issues, snapshot, line)
    VALUES (held[i], gid, current_setting('vx.below_reason', true), held_why[i], ops_private.price_snapshot(held[i]),
            jsonb_build_object('supplier_confirmed', coalesce((_p->'lines'->(array_position(rids, held[i]) - 1)->>'supplier_confirmed')::boolean, false),
                               'confirmation_no', coalesce(_p->'lines'->(array_position(rids, held[i]) - 1)->>'confirmation_no', '')));
    PERFORM ops_private.res_event(held[i], 'price_approval_requested', NULL, NULL, current_setting('vx.below_reason', true),
      jsonb_build_object('issues', held_why[i]));
  END LOOP;
  PERFORM set_config('vx.below_reason', '', true);
  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;
  rcv := left(btrim(coalesce(_p->'receiver'->>'name', '')), 120);
  IF rcv <> '' THEN UPDATE public.reservations SET lead_guest = rcv WHERE id = ANY(rids); END IF;
  FOR i IN 1 .. cardinality(rids) LOOP
    ln := _p->'lines'->(i - 1);
    CONTINUE WHEN NOT (coalesce((ln->>'supplier_confirmed')::boolean, false)
                       OR btrim(coalesce(ln->>'confirmation_no', '')) <> '');
    IF EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = rids[i] AND stage = 'hotel_confirmation') THEN
      PERFORM ops_private.hb_hotel_confirm(rids[i], coalesce(ln->>'confirmation_no', ''));
    END IF;
  END LOOP;
  res := jsonb_build_object('group_id', gid, 'customer_id', cust, 'bookings', (SELECT coalesce(jsonb_agg(q.x || jsonb_build_object('ref', (SELECT rr.ref FROM public.reservations rr WHERE rr.id = (q.x->>'id')::uuid)) ORDER BY q.o), '[]') FROM jsonb_array_elements(outj) WITH ORDINALITY q(x, o)), 'payment', paid, 'held', to_jsonb(held));
  IF into_r.id IS NOT NULL THEN
    INSERT INTO public.booking_group_adds(idem_key, group_id, result) VALUES (k, gid, res || jsonb_build_object('into', into_r.id));
    PERFORM ops_private.res_event(into_r.id, 'service_added', NULL, NULL, '',
      jsonb_build_object('refs', (SELECT jsonb_agg(x->>'ref') FROM jsonb_array_elements(outj) x)));
  ELSE
    UPDATE public.booking_groups SET result = res WHERE id = gid;
  END IF;
  RETURN res;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons integer, _guest_names jsonb, _cost numeric, _sell numeric, _reason text, _refund jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; e public.reservation_extras; c public.reservation_extra_costs; money boolean; rel jsonb; rf jsonb;
        xa jsonb; nd jsonb := _details; nc numeric; ns numeric;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock_live(_reservation);
  IF b.kind <> 'service' THEN RAISE EXCEPTION 'هذا ليس حجز خدمة' USING ERRCODE = '23514'; END IF;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  SELECT * INTO c FROM public.reservation_extra_costs WHERE extra_id = e.id FOR UPDATE;
  nc := coalesce(_cost, c.cost_unit); ns := coalesce(_sell, e.sell_unit);
  IF jsonb_typeof(_details->'addons_input') = 'object' THEN
    -- the typed cost / sell are the booking's own price; the extras and both discounts go on top (owner 2026-12-11)
    xa := ops_private.ub_addons(_details->'addons_input');
    nd := (_details - 'addons_input') - 'addons' - 'addons_cost';
    IF (xa->>'any')::boolean THEN
      nc := nc + (xa->>'cost_delta')::numeric; ns := ns + (xa->>'sell_delta')::numeric;
      IF ns < 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الخدمة' USING ERRCODE = '23514'; END IF;
      IF nc < 0 THEN RAISE EXCEPTION 'خصم المورّد أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
      nd := nd || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
    END IF;
  ELSIF _details IS NOT NULL THEN
    -- details sent without extras keep the ones booked
    IF e.details ? 'addons' AND NOT _details ? 'addons' THEN nd := nd || jsonb_build_object('addons', e.details->'addons'); END IF;
    IF e.details ? 'addons_cost' AND NOT _details ? 'addons_cost' THEN nd := nd || jsonb_build_object('addons_cost', e.details->'addons_cost'); END IF;
  END IF;
  PERFORM ops_private.svc_validate(e.service_kind, nd, nc, ns);
  IF coalesce(_persons, e.persons) < 1 OR coalesce(_persons, e.persons) > 999 THEN RAISE EXCEPTION 'عدد الأفراد غير صالح' USING ERRCODE = '22023'; END IF;
  money := nc <> c.cost_unit OR ns <> e.sell_unit;
  IF money AND b.stage <> 'awaiting' AND btrim(coalesce(_reason, '')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب تعديل السعر' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservation_extras SET
    service_date = coalesce(_service_date, service_date),
    details = coalesce(nd, details),
    persons = coalesce(_persons, persons),
    guest_names = CASE WHEN _guest_names IS NULL THEN guest_names[1:coalesce(_persons, persons)]
                       ELSE ops_private.hb_names(_guest_names, coalesce(_persons, persons)) END,
    sell_unit = ns
  WHERE id = e.id;
  UPDATE public.reservation_extra_costs SET cost_unit = nc WHERE extra_id = e.id;
  PERFORM ops_private.res_event(_reservation, CASE WHEN money THEN 'service_repriced' ELSE 'service_updated' END, 'extra', e.id,
    coalesce(_reason, ''),
    jsonb_build_object('sell_before', e.sell_unit, 'sell_after', ns,
                       'cost_before', c.cost_unit, 'cost_after', nc));
  IF money THEN
    rel := ops_private.hb_release_over(_reservation, coalesce(_reason, ''));
    IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005 AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on' THEN
      rf := ops_private.hb_amend_refund(_reservation, (rel->>'back_to_customer')::numeric, rel->>'currency', _refund, coalesce(_reason, ''));
    END IF;
  END IF;
  RETURN jsonb_build_object('due', (ops_private.hb_money(_reservation)).due, 'back_to_customer', rel->'back_to_customer',
                            'currency', rel->'currency', 'refund_request', rf->>'ref', 'refund_amount', rf->'amount', 'refund_netted', rf->'netted');
END $function$;
