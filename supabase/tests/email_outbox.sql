-- Emails (rollback-only): addresses on file (hotel first, then contacts), a typed address saved once,
-- «you changed the booking after writing to the supplier», ids kept where they belong.
BEGIN;
DO $t$
DECLARE r uuid; p uuid; h uuid; u uuid; eid uuid; j jsonb; n int;
BEGIN
  -- act as an employee of the booking team who also sees finance
  SELECT a.user_id INTO u FROM public.access_assignments a
    JOIN public.access_permissions g ON g.role_code = a.role_code
    JOIN public.profiles pr ON pr.id = a.user_id AND pr.is_active
   WHERE g.permission = 'hotel_bookings.manage'
     AND EXISTS (SELECT 1 FROM public.access_assignments a2 JOIN public.access_permissions g2 ON g2.role_code = a2.role_code
                  WHERE a2.user_id = a.user_id AND g2.permission = 'finance.view')
   LIMIT 1;
  IF u IS NULL THEN RAISE NOTICE 'no employee — skipped'; RETURN; END IF;
  PERFORM set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);

  SELECT x.id, x.customer_party_id INTO r, p
    FROM public.reservations x JOIN public.hotel_bookings b ON b.reservation_id = x.id
   WHERE x.customer_party_id IS NOT NULL AND b.stage <> 'cancelled' LIMIT 1;
  IF r IS NULL THEN RAISE NOTICE 'no booking — skipped'; RETURN; END IF;

  -- a typed address is saved on the party once
  PERFORM ops_private.email_party_add(p, 'Test.Client@Example.com', 'test');
  PERFORM ops_private.email_party_add(p, 'test.client@example.com', 'test');
  SELECT count(*) INTO n FROM public.party_contacts WHERE party_id = p AND lower(email) = 'test.client@example.com';
  IF n <> 1 THEN RAISE EXCEPTION 'saved % times', n; END IF;
  j := ops_private.mail_recipients(p, NULL);
  IF j::text NOT LIKE '%test.client@example.com%' THEN RAISE EXCEPTION 'not in recipients %', j; END IF;

  -- a hotel bought direct: its own email comes first
  h := ops_private.mail_hotel_of(r);
  IF h IS NOT NULL THEN
    UPDATE public.accommodations SET email = 'front@hotel.test' WHERE id = h;
    j := ops_private.mail_recipients(ops_private.mail_supplier_of(r), h);
    IF j->0->>'email' <> 'front@hotel.test' THEN RAISE EXCEPTION 'hotel email not first %', j; END IF;
  END IF;

  -- written to the supplier, then the rooms changed → the warning lists it
  INSERT INTO public.email_outbox(kind, side, party_id, reservation_id, status, to_emails, subject, body, sent_at, created_at)
  VALUES ('supplier_request', 'supplier', ops_private.mail_supplier_of(r), r, 'sent', '{s@x.test}', 'طلب تأكيد حجز', 'x',
          now() - interval '1 hour', now() - interval '1 hour');
  INSERT INTO public.reservation_events(reservation_id, event, reason, details)
  VALUES (r, 'rooms_changed', 'test', '{}'::jsonb), (r, 'payment_allocated', 'not for the supplier', '{}'::jsonb);
  SELECT count(*) INTO n FROM public.email_outbox o, public.reservation_events e
   WHERE o.reservation_id = r AND e.reservation_id = r AND e.created_at > o.sent_at
     AND e.event IN ('hotel_amended', 'rooms_changed', 'rooming_list_imported', 'guest_names_saved',
                     'guest_removed', 'room_moved', 'room_extended', 'units_removed', 'hotel_switched');
  IF n <> 1 THEN RAISE EXCEPTION 'supplier-facing changes %', n; END IF;
  j := ops_private.email_supplier_state(r);
  IF jsonb_array_length(j->'changes') <> 1 THEN RAISE EXCEPTION 'supplier state %', j; END IF;

  -- the composer: the booking's party, how to greet it, its addresses
  j := ops_private.email_compose('documents', 'customer', r, NULL, NULL);
  IF (j->'party'->>'id')::uuid <> p OR j->'recipients' = '[]'::jsonb THEN RAISE EXCEPTION 'compose %', j; END IF;

  -- sending: recorded, double click refused, finished → in the booking log
  eid := ops_private.email_send_begin('documents', 'customer', r, NULL, NULL, 'R-1', ARRAY['A@x.test'], '{}',
          'بيان الحساب — الحجز', 'نص الإيميل للعميل', 'ar', ARRAY['Statement.pdf'], 1000);
  BEGIN
    PERFORM ops_private.email_send_begin('documents', 'customer', r, NULL, NULL, 'R-1', ARRAY['a@x.test'], '{}',
          'بيان الحساب — الحجز', 'نص الإيميل للعميل', 'ar', '{}', 0);
    RAISE EXCEPTION 'double send accepted';
  EXCEPTION WHEN sqlstate '22023' THEN NULL;
  END;
  PERFORM ops_private.email_send_finish(eid, true, '', '<m@x>');
  IF (SELECT status FROM public.email_outbox WHERE email_outbox.id = eid) <> 'sent' THEN RAISE EXCEPTION 'not sent'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reservation_events WHERE reservation_id = r AND event = 'email_sent') THEN
    RAISE EXCEPTION 'no booking log';
  END IF;
  -- a wrong address
  BEGIN
    PERFORM ops_private.email_send_begin('documents', 'customer', r, NULL, NULL, '', ARRAY['nope@'], '{}',
          'موضوع', 'نص الإيميل للعميل', 'ar', '{}', 0);
    RAISE EXCEPTION 'bad address accepted';
  EXCEPTION WHEN sqlstate '22023' THEN NULL;
  END;
  -- the manifest's one id: a hotel id given as «party» is kept as the hotel
  IF h IS NOT NULL THEN
    eid := ops_private.email_send_begin('manifest', 'supplier', NULL, h, h, '', ARRAY['h@x.test'], '{}',
            'كشف الوصول', 'نص الإيميل للفندق', 'ar', '{}', 0);
    IF (SELECT accommodation_id FROM public.email_outbox WHERE email_outbox.id = eid) <> h THEN RAISE EXCEPTION 'hotel lost'; END IF;
  END IF;
  -- «no emails» blocks sending
  INSERT INTO public.email_party_prefs(party_id, off) VALUES (p, true) ON CONFLICT (party_id) DO UPDATE SET off = true;
  BEGIN
    PERFORM ops_private.email_send_begin('invoice', 'customer', r, NULL, NULL, '', ARRAY['z@x.test'], '{}',
          'موضوع آخر', 'نص الإيميل للعميل', 'ar', '{}', 0);
    RAISE EXCEPTION 'opted-out party got an email';
  EXCEPTION WHEN sqlstate '22023' THEN NULL;
  END;
  PERFORM ops_private.email_log('', '');

  RAISE NOTICE 'email: all checks passed';
END $t$;
ROLLBACK;
