-- Email drafts (rollback-only): one draft per thing, documents gathered on one draft, «once» never repeats,
-- a party who asked for no emails gets none, a stage change prepares the supplier email, nothing raises.
BEGIN;
DO $t$
DECLARE r uuid; p uuid; n int; v text;
BEGIN
  SELECT h.reservation_id, x.customer_party_id INTO r, p
    FROM public.hotel_bookings h JOIN public.reservations x ON x.id = h.reservation_id
   WHERE h.stage = 'confirmed' LIMIT 1;
  IF r IS NULL THEN RAISE NOTICE 'no confirmed booking — skipped'; RETURN; END IF;
  DELETE FROM public.email_outbox WHERE reservation_id = r OR party_id = p;

  PERFORM ops_private.mail_draft('invoice', 'customer', r, NULL, '', 'invoice:t', 'x', true);
  PERFORM ops_private.mail_draft('invoice', 'customer', r, NULL, '', 'invoice:t', 'x', true);
  SELECT count(*) INTO n FROM public.email_outbox WHERE anchor = 'invoice:t';
  IF n <> 1 THEN RAISE EXCEPTION 'once: % drafts', n; END IF;

  PERFORM ops_private.mail_draft('payment', 'customer', r, NULL, 'RC1', 'payment:t', 'x', false);
  PERFORM ops_private.mail_draft('payment', 'customer', r, NULL, 'RC2', 'payment:t', 'x', false);
  PERFORM ops_private.mail_draft('payment', 'customer', r, NULL, 'RC1', 'payment:t', 'x', false);
  SELECT doc_ref INTO v FROM public.email_outbox WHERE anchor = 'payment:t' AND status = 'draft';
  IF v <> 'RC1,RC2' THEN RAISE EXCEPTION 'doc refs %', v; END IF;

  -- dismissed «once» never comes back
  UPDATE public.email_outbox SET status = 'dismissed' WHERE anchor = 'invoice:t';
  PERFORM ops_private.mail_draft('invoice', 'customer', r, NULL, '', 'invoice:t', 'x', true);
  SELECT count(*) INTO n FROM public.email_outbox WHERE anchor = 'invoice:t';
  IF n <> 1 THEN RAISE EXCEPTION 'dismissed came back'; END IF;

  -- the customer asked for no emails
  INSERT INTO public.email_party_prefs(party_id, off) VALUES (p, true)
    ON CONFLICT (party_id) DO UPDATE SET off = true;
  PERFORM ops_private.mail_draft('voucher', 'customer', r, NULL, '', 'voucher:t', 'x', true);
  SELECT count(*) INTO n FROM public.email_outbox WHERE anchor = 'voucher:t';
  IF n <> 0 THEN RAISE EXCEPTION 'opted-out party got a draft'; END IF;

  -- back to the supplier after confirmation → amendment request
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation' WHERE reservation_id = r;
  SELECT count(*) INTO n FROM public.email_outbox WHERE kind = 'supplier_amendment' AND reservation_id = r;
  IF n <> 1 THEN RAISE EXCEPTION 'amendment drafts %', n; END IF;

  -- a kind switched off in the settings prepares nothing
  UPDATE public.email_settings SET auto_kinds = array_remove(auto_kinds, 'supplier_cancellation') WHERE id = 1;
  UPDATE public.hotel_bookings SET stage = 'cancelled' WHERE reservation_id = r;
  SELECT count(*) INTO n FROM public.email_outbox WHERE kind = 'supplier_cancellation' AND reservation_id = r;
  IF n <> 0 THEN RAISE EXCEPTION 'switched-off kind drafted'; END IF;

  PERFORM ops_private.mail_daily();
  RAISE NOTICE 'email_outbox: all checks passed';
END $t$;
ROLLBACK;
