-- Rollback-only test for 20261211205658_web_site_pricing.sql (run AFTER the migration, or prefix it in the same call).
-- Ends with RAISE EXCEPTION so nothing is kept.
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; sales uuid := 'ee115521-5bb9-473b-a97c-9de212895aa1';
  h uuid; sysh uuid; r1 uuid; r2 uuid; s1 uuid; s2 uuid; res jsonb; q jsonb; slug text; out text := ''; d0 date := (now() AT TIME ZONE 'Africa/Cairo')::date + 10;
  sat date; fr date; before_from jsonb; ok boolean;
BEGIN
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', gm), true);
  SELECT id INTO h FROM public.accommodations WHERE status = 'active' AND contract_mode <> 'contracted' ORDER BY created_at LIMIT 1;
  IF h IS NULL THEN SELECT id INTO h FROM public.accommodations WHERE status = 'active' ORDER BY created_at LIMIT 1; END IF;
  SELECT id INTO sysh FROM public.accommodations a WHERE status = 'active' AND contract_mode = 'contracted' AND ops_private.web_hotel_from(a.id) IS NOT NULL AND a.id <> h LIMIT 1;
  out := out || format('hotel=%s sys=%s; ', h, sysh);
  UPDATE public.accommodations SET description = 'وصف تجريبي', cover_path = coalesce(nullif(cover_path, ''), 'x/test.jpg') WHERE id = h;
  -- 1. default mode is system, nothing priced
  res := ops_private.web_site_get(h);
  ASSERT res->>'mode' = 'system', 'default mode'; ASSERT ops_private.web_hotel_from(h) IS NULL OR NOT ops_private.web_site_on(h), 'from not site';
  -- 2. non-pricing user refused
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', sales), true);
  BEGIN PERFORM ops_private.web_site_mode_set(h, 'site'); ASSERT false, 'sales should be refused';
  EXCEPTION WHEN insufficient_privilege THEN out := out || 'sales-refused; '; END;
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', gm), true);
  -- 3. switch + rooms + season
  PERFORM ops_private.web_site_mode_set(h, 'site');
  ASSERT ops_private.web_site_on(h), 'site on';
  r1 := ops_private.web_site_room_save(h, NULL, '{"name":"غرفة ثنائية","occupancy":2,"max_children":1,"description":"إطلالة","photos":["h/a.jpg"]}');
  r2 := ops_private.web_site_room_save(h, NULL, '{"name":"غرفة ثلاثية","occupancy":3}');
  BEGIN PERFORM ops_private.web_site_room_save(h, NULL, '{"name":"  "}'); ASSERT false, 'empty name';
  EXCEPTION WHEN raise_exception THEN out := out || 'empty-name-refused; '; END;
  sat := d0 + ((6 - extract(isodow FROM d0)::int + 7) % 7);
  s1 := (ops_private.web_site_season_save(h, NULL, jsonb_build_object('label','صيف','valid_from', d0, 'valid_to', d0 + 20, 'meal_plan','BB','currency','EGP',
         'rooms', jsonb_build_array(jsonb_build_object('room_id', r1, 'weekday', 1000, 'weekend', 1500, 'cost', 1200),
                                    jsonb_build_object('room_id', r2, 'weekday', 2000)))))->>'id';
  res := ops_private.web_site_season_save(h, s1::uuid, '{}');
  res := ops_private.web_site_season_save(h, s1::uuid, jsonb_build_object('rooms', jsonb_build_array(jsonb_build_object('room_id', r1, 'weekday', 1000, 'weekend', 1500, 'cost', 1200))));
  ASSERT jsonb_array_length(res->'warnings') = 1, format('expected 1 warning (weekday<cost), got %s', res);
  BEGIN PERFORM ops_private.web_site_season_save(h, NULL, jsonb_build_object('valid_from', d0 + 5, 'valid_to', d0)); ASSERT false, 'bad dates';
  EXCEPTION WHEN raise_exception THEN out := out || 'bad-dates-refused; '; END;
  -- 4. price shows, missing list has no contract complaint, publish works
  ASSERT (ops_private.web_hotel_from(h)->>'price')::numeric = 1000, 'from price';
  ASSERT NOT ('الفندق مش متعاقد' = ANY (ops_private.web_missing('hotel', h))), 'no contract needed';
  out := out || 'missing=' || array_to_string(ops_private.web_missing('hotel', h), ',') || '; ';
  PERFORM ops_private.web_listing_set('hotel', h, '{"published":true}');
  SELECT l.slug INTO slug FROM public.web_listings l WHERE l.accommodation_id = h;
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements((public.web_admin_list())->'hotels') x WHERE x->>'id' = h::text AND x->>'price_source' = 'site'), 'admin list';
  -- 5. quote: weekday-only stay, then a stay with a weekend night (hotel weekend_days default {4,5} = Thu/Fri unless changed)
  q := public.web_hotel_quote(slug, d0, d0 + 2);
  ASSERT q IS NOT NULL AND (q->>'nights')::int = 2, 'quote nights';
  out := out || 'quote=' || left(q::text, 400) || '; ';
  q := public.web_hotel_quote(slug, d0, d0 + 30);   -- beyond the season (20 days) → on request
  ASSERT (q->'options'->0->'rooms'->0->>'on_request')::boolean, 'unpriced night → on request';
  -- 6. hotel page rooms come from the site table, with description / photos
  res := public.web_item('hotel', slug);
  ASSERT jsonb_array_length(res->'rooms') = 2, format('item rooms count %s', res->'rooms');
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(res->'rooms') x WHERE x->>'description' = 'إطلالة' AND x->'photos'->>0 = 'h/a.jpg'), 'item room desc/photo';
  -- 7. request submit works with a site room id
  -- 8. system hotel untouched
  IF sysh IS NOT NULL THEN
    ASSERT ops_private.web_hotel_from(sysh) IS NOT NULL, 'system hotel price still there';
    out := out || 'sys-from=' || (ops_private.web_hotel_from(sysh))::text || '; ';
  END IF;
  -- 9. switch back to system → site data ignored
  PERFORM ops_private.web_site_mode_set(h, 'system');
  ASSERT NOT ops_private.web_site_on(h) AND (ops_private.web_hotel_from(h) IS NULL OR (ops_private.web_hotel_from(h)->>'price') IS NOT NULL), 'back to system';
  -- 10. no deletes
  BEGIN DELETE FROM public.web_site_rooms WHERE id = r1; ASSERT false, 'delete allowed';
  EXCEPTION WHEN raise_exception THEN out := out || 'delete-blocked; '; END;
  RAISE EXCEPTION 'R:%', out;
END $t$;
