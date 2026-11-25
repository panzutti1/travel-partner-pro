-- The email leaves from the employee's OWN mailbox (owner 2026-11-25: «يفتح في الإيميل بتاعه … من الإيميل بتاعي»;
-- supersedes sending from the company mailbox through the Edge Function `send-email` and its SMTP password).
-- The system prepares it (text, PDFs) and opens it in Outlook / Gmail / the mail program; the employee presses
-- Send there. What the system knows is that it was OPENED in the employee's mailbox: status `opened`, recorded
-- by `email_opened` with the same checks as before (rights, addresses, «لا ترسل له إيميلات»).

ALTER TABLE public.email_outbox DROP CONSTRAINT IF EXISTS email_outbox_status_check;
ALTER TABLE public.email_outbox ADD CONSTRAINT email_outbox_status_check
  CHECK (status IN ('sending', 'sent', 'failed', 'opened'));
ALTER TABLE public.email_outbox ADD COLUMN IF NOT EXISTS way text NOT NULL DEFAULT ''
  CHECK (way IN ('', 'outlook', 'gmail', 'mailto', 'smtp'));

/** Checks + the record, then «opened» (the booking's log says it went to the employee's mailbox). */
CREATE OR REPLACE FUNCTION ops_private.email_opened(
  _kind text, _side text, _reservation uuid, _party uuid, _hotel uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachments text[], _attachment_bytes integer,
  _way text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  o public.email_outbox%ROWTYPE;
BEGIN
  v_id := ops_private.email_send_begin(_kind, _side, _reservation, _party, _hotel, _doc_ref, _to, _cc, _subject,
            _body, _lang, _attachments, _attachment_bytes);
  UPDATE public.email_outbox SET status = 'opened', sent_at = now(),
         way = CASE WHEN _way IN ('outlook', 'gmail', 'mailto') THEN _way ELSE '' END
   WHERE id = v_id
  RETURNING * INTO o;
  IF o.reservation_id IS NOT NULL THEN
    INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
    VALUES (o.reservation_id, 'email_sent', left(o.subject, 300),
            jsonb_build_object('kind', o.kind, 'side', o.side, 'to', o.to_emails, 'attachments', o.attachment_names,
                               'way', o.way, 'own_mailbox', true),
            auth.uid());
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.email_opened(
  _kind text, _side text, _reservation uuid, _party uuid, _hotel uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachments text[], _attachment_bytes integer,
  _way text)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_opened(_kind, _side, _reservation, _party, _hotel, _doc_ref, _to, _cc, _subject, _body,
    _lang, _attachments, _attachment_bytes, _way)
$$;

-- «اتبعت قبل كده» and «you changed the booking after writing to the supplier» count emails opened too
CREATE OR REPLACE FUNCTION ops_private.email_compose(
  _kind text, _side text, _reservation uuid, _party uuid, _hotel uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_party uuid := _party;
  v_hotel uuid := _hotel;
  v_res public.reservations%ROWTYPE;
BEGIN
  IF NOT ops_private.mail_can(_kind, _reservation) THEN
    RAISE EXCEPTION 'مش مسموحلك تبعت الإيميل ده.' USING ERRCODE = '42501';
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT * INTO v_res FROM public.reservations r WHERE r.id = _reservation;
    IF _side = 'customer' THEN
      v_party := coalesce(v_party, v_res.customer_party_id);
    ELSE
      v_hotel := coalesce(v_hotel, ops_private.mail_hotel_of(_reservation));
      v_party := coalesce(v_party, ops_private.mail_supplier_of(_reservation));
    END IF;
  END IF;
  IF v_hotel IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = v_hotel) THEN
    v_hotel := NULL;
  END IF;
  IF v_party IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = v_party) THEN
    v_party := NULL;
  END IF;
  IF v_party IS NULL AND v_hotel IS NOT NULL THEN
    v_party := (SELECT a.supplier_party_id FROM public.accommodations a WHERE a.id = v_hotel);
  END IF;
  RETURN jsonb_build_object(
    'party', (SELECT jsonb_build_object('id', p.id, 'name', p.name, 'individual', p.is_individual,
                     'org_kind', p.org_kind, 'is_supplier', p.is_supplier)
                FROM public.parties p WHERE p.id = v_party),
    'hotel', (SELECT jsonb_build_object('id', a.id, 'name', a.name) FROM public.accommodations a WHERE a.id = v_hotel),
    'recipients', ops_private.mail_recipients(v_party, v_hotel),
    'off', coalesce((SELECT e.off FROM public.email_party_prefs e WHERE e.party_id = v_party), false),
    'ref', v_res.ref,
    'receiver', v_res.lead_guest,
    'settings', (SELECT jsonb_build_object('reply_to', s.reply_to, 'bcc', s.bcc, 'signature_ar', s.signature_ar,
                   'signature_en', s.signature_en) FROM public.email_settings s WHERE s.id = 1),
    'sent', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', o.kind, 'sent_at', o.sent_at, 'to', o.to_emails,
                   'subject', o.subject) ORDER BY o.sent_at DESC), '[]'::jsonb)
               FROM (SELECT * FROM public.email_outbox o
                      WHERE o.status IN ('sent', 'opened') AND o.side = _side
                        AND ((_reservation IS NOT NULL AND o.reservation_id = _reservation)
                          OR (_reservation IS NULL AND o.party_id IS NOT DISTINCT FROM v_party AND o.kind = _kind))
                      ORDER BY o.sent_at DESC LIMIT 5) o)
  );
END $$;

CREATE OR REPLACE FUNCTION ops_private.email_supplier_state(_reservation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH last AS (
    SELECT o.sent_at, o.kind, o.to_emails FROM public.email_outbox o
     WHERE o.reservation_id = _reservation AND o.side = 'supplier' AND o.status IN ('sent', 'opened')
       AND o.kind IN ('supplier_request', 'supplier_amendment')
     ORDER BY o.sent_at DESC LIMIT 1
  ), changes AS (
    SELECT e.event, e.reason, e.created_at FROM public.reservation_events e, last
     WHERE e.reservation_id = _reservation AND e.created_at > last.sent_at
       AND e.event IN ('hotel_amended', 'rooms_changed', 'rooming_list_imported', 'guest_names_saved',
                       'guest_removed', 'room_moved', 'room_extended', 'units_removed', 'hotel_switched')
  )
  SELECT CASE WHEN NOT ops_private.mail_can('supplier_request', _reservation) THEN NULL ELSE
    jsonb_build_object(
      'sent_at', (SELECT sent_at FROM last),
      'kind', (SELECT kind FROM last),
      'to', (SELECT to_jsonb(to_emails) FROM last),
      'changes', (SELECT coalesce(jsonb_agg(jsonb_build_object('event', event, 'reason', reason, 'at', created_at)
                    ORDER BY created_at), '[]'::jsonb) FROM changes))
  END
$$;

CREATE OR REPLACE FUNCTION ops_private.email_log(_status text, _q text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
    SELECT o.id, o.kind, o.side, o.party_id, p.name party_name, a.name hotel_name, o.reservation_id, r.ref,
           o.doc_ref, o.status, o.way, o.to_emails, o.cc_emails, o.subject, o.lang, o.attachment_names, o.error,
           o.created_at, o.sent_at, (SELECT pr.full_name FROM public.profiles pr WHERE pr.id = o.sent_by) sent_by_name
      FROM public.email_outbox o
      LEFT JOIN public.parties p ON p.id = o.party_id
      LEFT JOIN public.accommodations a ON a.id = o.accommodation_id
      LEFT JOIN public.reservations r ON r.id = o.reservation_id
     WHERE (coalesce(_status, '') = '' OR o.status = _status OR (_status = 'sent' AND o.status = 'opened'))
       AND o.status <> 'sending'
       AND ops_private.mail_can(o.kind, o.reservation_id)
       AND (coalesce(_q, '') = '' OR p.name ILIKE '%' || _q || '%' OR a.name ILIKE '%' || _q || '%'
            OR r.ref ILIKE '%' || _q || '%' OR o.subject ILIKE '%' || _q || '%'
            OR array_to_string(o.to_emails, ' ') ILIKE '%' || _q || '%')
     ORDER BY o.created_at DESC
     LIMIT 300
  ) x
$$;

-- nothing sends from the company mailbox any more
REVOKE ALL ON FUNCTION
  public.email_send_begin(text, text, uuid, uuid, uuid, text, text[], text[], text, text, text, text[], integer),
  public.email_send_finish(uuid, boolean, text, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  public.email_opened(text, text, uuid, uuid, uuid, text, text[], text[], text, text, text, text[], integer, text)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.email_opened(text, text, uuid, uuid, uuid, text, text[], text[], text, text, text, text[], integer, text)
TO authenticated;
