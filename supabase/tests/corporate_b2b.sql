-- Rollback-only test for 20261220084514_corporate_b2b.sql (run AFTER the migration, or prefix it in the same call).
-- Ends with RAISE EXCEPTION 'R:ok …' so nothing is kept.
DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; sales uuid := 'ee115521-5bb9-473b-a97c-9de212895aa1';
  h uuid; ph text; p1 uuid; p2 uuid; p3 uuid; res jsonb; cat jsonb; slug text; out text := '';
  d0 date := (now() AT TIME ZONE 'Africa/Cairo')::date; n int;
BEGIN
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', gm), true);
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  SELECT a.id INTO h FROM public.accommodations a
   WHERE a.status = 'active' AND NOT EXISTS (SELECT 1 FROM public.corporate_hotels c WHERE c.accommodation_id = a.id)
     AND cardinality(ops_private.corp_hotel_photos(a.id)) > 0 ORDER BY a.is_demo DESC, a.created_at LIMIT 1;
  ASSERT h IS NOT NULL, 'need an active hotel with a photo';
  ph := (ops_private.corp_hotel_photos(h))[1];

  -- 1. someone without corporate.manage is refused
  PERFORM set_config('request.jwt.claim.sub', sales::text, true);
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', sales), true);
  BEGIN PERFORM ops_private.corp_dashboard(); ASSERT false, 'sales should be refused';
  EXCEPTION WHEN insufficient_privilege THEN out := out || 'refused; '; END;
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', gm), true);

  -- 2. picker finds it, adding links by hotel_id (no copy), a foreign photo is refused
  ASSERT NOT (SELECT bool_or((e->>'added')::boolean) FROM jsonb_array_elements(ops_private.corp_hotel_search('')) e WHERE e->>'id' = h::text) IS TRUE, 'not added yet';
  BEGIN PERFORM ops_private.corp_hotel_save(h, '{"hero":"someone/else.jpg"}'); ASSERT false, 'foreign photo';
  EXCEPTION WHEN raise_exception THEN out := out || 'foreign-photo-refused; '; END;
  res := ops_private.corp_hotel_save(h, jsonb_build_object('meal_plan', 'Soft All Inclusive', 'gallery', jsonb_build_array(ph)));
  slug := res->>'slug';
  ASSERT slug ~ '^[a-z0-9][a-z0-9-]*$', format('slug %s', slug);
  res := ops_private.corp_hotel_get(h);
  ASSERT res->'hotel'->>'name' = (SELECT name FROM public.accommodations WHERE id = h), 'name read from the hotel';

  -- 3. periods: save, overlap refused, other room ok, zero price refused, to < from refused
  p1 := (ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 1, 'to', d0 + 20, 'meal', 'Soft AI', 'sgl', 7350, 'dbl', '9800', 'tpl', 14700, 'notes', 'عائلات فقط'))->>'id')::uuid;
  BEGIN PERFORM ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 10, 'to', d0 + 30, 'meal', 'soft ai', 'dbl', 1)); ASSERT false, 'overlap';
  EXCEPTION WHEN raise_exception THEN out := out || 'overlap-refused; '; END;
  p2 := (ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 10, 'to', d0 + 30, 'room', 'Sea View', 'meal', 'Soft AI', 'dbl', 11500))->>'id')::uuid;
  BEGIN PERFORM ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 40, 'to', d0 + 41, 'dbl', 0)); ASSERT false, 'zero';
  EXCEPTION WHEN raise_exception OR check_violation THEN out := out || 'zero-refused; '; END;
  BEGIN PERFORM ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 41, 'to', d0 + 40, 'dbl', 5)); ASSERT false, 'to<from';
  EXCEPTION WHEN raise_exception THEN out := out || 'to-before-from-refused; '; END;
  -- an expired period is kept but never on the site
  p3 := (ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 - 30, 'to', d0 - 1, 'meal', 'Soft AI', 'dbl', 5000))->>'id')::uuid;

  -- 4. edit keeps the other periods; the log has before / after
  PERFORM ops_private.corp_period_save(h, p1, '{"dbl": 9900}');
  ASSERT (SELECT dbl FROM public.corporate_rate_periods WHERE id = p1) = 9900, 'edited';
  ASSERT (SELECT count(*) FROM public.corporate_rate_periods WHERE accommodation_id = h AND active) = 3, 'others kept';
  ASSERT EXISTS (SELECT 1 FROM public.corporate_rate_log WHERE period_id = p1 AND action = 'update' AND (before->>'dbl')::numeric = 9800 AND (after->>'dbl')::numeric = 9900), 'log';

  -- 5. whole sheet: swapping dates of two rows in one save works; a clash inside the sheet is refused as a whole
  res := ops_private.corp_sheet_save(h, jsonb_build_array(
    jsonb_build_object('id', p1, 'from', d0 + 10, 'to', d0 + 30, 'room', 'Sea View', 'meal', 'Soft AI', 'dbl', 9900),
    jsonb_build_object('id', p2, 'from', d0 + 1, 'to', d0 + 20, 'room', 'Sea View', 'meal', 'Soft AI', 'dbl', 11500)), '{}');
  ASSERT false, 'p1 and p2 now overlap on Sea View — must be refused';
EXCEPTION WHEN raise_exception THEN
  IF SQLERRM LIKE 'R:ok%' THEN RAISE; END IF;
  IF SQLERRM NOT LIKE '%متداخلتين%' THEN RAISE EXCEPTION 'unexpected: % | %', SQLERRM, out; END IF;
  RAISE EXCEPTION 'R:ok-part1 % sheet-clash-refused', out;
END $t$;

DO $t$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  h uuid; ph text; p1 uuid; p2 uuid; res jsonb; cat jsonb; one jsonb; slug text; out text := '';
  d0 date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  PERFORM set_config('request.jwt.claims', format('{"sub":"%s","role":"authenticated"}', gm), true);
  SELECT a.id INTO h FROM public.accommodations a
   WHERE a.status = 'active' AND NOT EXISTS (SELECT 1 FROM public.corporate_hotels c WHERE c.accommodation_id = a.id)
     AND cardinality(ops_private.corp_hotel_photos(a.id)) > 0 ORDER BY a.is_demo DESC, a.created_at LIMIT 1;
  ph := (ops_private.corp_hotel_photos(h))[1];
  slug := ops_private.corp_hotel_save(h, '{}')->>'slug';
  p1 := (ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 1, 'to', d0 + 9, 'meal', 'BB', 'dbl', 1000))->>'id')::uuid;
  p2 := (ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 + 10, 'to', d0 + 19, 'meal', 'BB', 'dbl', 2000))->>'id')::uuid;
  -- 5b. swapping two periods' dates in ONE sheet save is fine
  res := ops_private.corp_sheet_save(h, jsonb_build_array(
    jsonb_build_object('id', p1, 'from', d0 + 10, 'to', d0 + 19, 'meal', 'BB', 'dbl', 1000),
    jsonb_build_object('id', p2, 'from', d0 + 1, 'to', d0 + 9, 'meal', 'BB', 'dbl', 2000),
    jsonb_build_object('from', d0 + 20, 'to', d0 + 25, 'meal', 'BB', 'sgl', 800)), '{}');
  ASSERT (res->>'saved')::int = 3, format('sheet %s', res);
  ASSERT (SELECT date_from FROM public.corporate_rate_periods WHERE id = p1) = d0 + 10, 'swapped';
  out := out || 'sheet-swap-ok; ';

  -- 6. publish is refused without a picture, then works; the site shows it with live periods only
  BEGIN PERFORM ops_private.corp_publish(h, true); ASSERT false, 'no picture';
  EXCEPTION WHEN raise_exception THEN out := out || 'publish-needs-photo; '; END;
  PERFORM ops_private.corp_period_save(h, NULL, jsonb_build_object('from', d0 - 20, 'to', d0 - 1, 'meal', 'BB', 'dbl', 3000));
  PERFORM ops_private.corp_hotel_save(h, jsonb_build_object('card', ph, 'hero', ph, 'published', true));
  ASSERT ops_private.corp_live(h), 'live';
  SET LOCAL ROLE anon;
  cat := public.corp_site_catalog();
  one := public.corp_site_hotel(slug);
  RESET ROLE;
  ASSERT EXISTS (SELECT 1 FROM jsonb_array_elements(cat->'hotels') e WHERE e->>'slug' = slug), 'in catalog';
  ASSERT jsonb_array_length(one->'periods') = 3, format('only live periods: %s', one->'periods');
  ASSERT NOT (one::text ~ '"(cost|supplier|code|id)"'), 'no internal keys';
  out := out || 'site-ok; ';

  -- 7. anon can't touch staff functions; staff functions need the permission
  SET LOCAL ROLE anon;
  BEGIN PERFORM public.corp_dashboard(); ASSERT false, 'anon dashboard';
  EXCEPTION WHEN insufficient_privilege THEN out := out || 'anon-refused; '; END;
  RESET ROLE;

  -- 8. archive = gone from sheet and site, kept in the log; nothing can be deleted
  PERFORM ops_private.corp_period_archive(p1);
  ASSERT NOT EXISTS (SELECT 1 FROM jsonb_array_elements(ops_private.corp_hotel_get(h)->'periods') e WHERE e->>'id' = p1::text), 'archived hidden';
  ASSERT EXISTS (SELECT 1 FROM public.corporate_rate_log WHERE period_id = p1 AND action = 'archive'), 'archive logged';
  BEGIN DELETE FROM public.corporate_rate_periods WHERE id = p2; ASSERT false, 'delete';
  EXCEPTION WHEN raise_exception THEN out := out || 'no-delete; '; END;

  -- 9. once every period is archived or expired, the site hides it by itself
  PERFORM ops_private.corp_period_archive(p2);
  PERFORM ops_private.corp_period_archive(id) FROM public.corporate_rate_periods WHERE accommodation_id = h AND active AND date_to >= d0;
  ASSERT NOT ops_private.corp_live(h), 'hidden when nothing valid';
  ASSERT public.corp_site_hotel(slug) IS NULL, 'page gone';
  ASSERT (ops_private.corp_dashboard()->'stats'->>'expired')::int >= 1, 'counted as expired';

  -- 10. WhatsApp number: digits with country code only
  BEGIN PERFORM ops_private.corp_settings_save('{"whatsapp":"0100"}'); ASSERT false, 'short';
  EXCEPTION WHEN raise_exception THEN out := out || 'wa-refused; '; END;
  ASSERT ops_private.corp_settings_save('{"whatsapp":"+20 100 123 4567"}')->>'whatsapp' = '201001234567', 'wa clean';

  RAISE EXCEPTION 'R:ok %', out;
END $t$;
