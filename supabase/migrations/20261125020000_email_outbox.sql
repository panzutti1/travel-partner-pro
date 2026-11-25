-- Email to customers and suppliers (owner 2026-11-25). The owner's way: a «إيميل» button beside every document
-- (booking documents, voucher, quote, statement of account, payment request, the customer / supplier statement,
-- the hotel's arrival list, a transfer that went out, the request to the supplier). The employee picks what to send,
-- the text is written for the case (company / authority / individual), the PDFs go attached, and it leaves at once
-- from the company's own mailbox (Edge Function `send-email`, SMTP). Nothing is prepared or sent by itself.
-- This migration keeps the record of every email (`email_outbox`), who may send what, the addresses on file,
-- the «لا ترسل له إيميلات» flag, the settings, and «you changed the booking after writing to the supplier».

-- ------------------------------------------------------------------ tables
CREATE TABLE IF NOT EXISTS public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN (
    -- customer
    'documents', 'voucher', 'quote', 'invoice', 'receipt', 'cash_receipt', 'collection', 'statement',
    'refund', 'cancellation',
    -- supplier / hotel
    'supplier_request', 'supplier_amendment', 'supplier_cancellation', 'supplier_payment',
    'supplier_statement', 'manifest',
    'other')),
  side text NOT NULL CHECK (side IN ('customer', 'supplier')),
  party_id uuid REFERENCES public.parties(id),
  accommodation_id uuid REFERENCES public.accommodations(id),
  reservation_id uuid REFERENCES public.reservations(id),
  group_id uuid,
  doc_ref text NOT NULL DEFAULT '' CHECK (length(doc_ref) <= 400),
  status text NOT NULL DEFAULT 'sending' CHECK (status IN ('sending', 'sent', 'failed')),
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 300),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 20000),
  lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  attachment_names text[] NOT NULL DEFAULT '{}',
  attachment_bytes integer NOT NULL DEFAULT 0,
  message_id text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  sent_at timestamptz,
  sent_by uuid
);
CREATE INDEX IF NOT EXISTS email_outbox_created_ix ON public.email_outbox(created_at DESC);
CREATE INDEX IF NOT EXISTS email_outbox_res_ix ON public.email_outbox(reservation_id);
CREATE INDEX IF NOT EXISTS email_outbox_party_ix ON public.email_outbox(party_id);

-- a customer / supplier who asked not to get emails
CREATE TABLE IF NOT EXISTS public.email_party_prefs (
  party_id uuid PRIMARY KEY REFERENCES public.parties(id),
  off boolean NOT NULL DEFAULT false,
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 300),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

-- one row: where replies go, a hidden copy for the company, signatures
CREATE TABLE IF NOT EXISTS public.email_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  reply_to text NOT NULL DEFAULT '' CHECK (length(reply_to) <= 200),
  bcc text NOT NULL DEFAULT '' CHECK (length(bcc) <= 200),
  signature_ar text NOT NULL DEFAULT '' CHECK (length(signature_ar) <= 1000),
  signature_en text NOT NULL DEFAULT '' CHECK (length(signature_en) <= 1000),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.email_settings(id) VALUES (1) ON CONFLICT DO NOTHING;

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_party_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_outbox, public.email_party_prefs, public.email_settings FROM anon, authenticated;

-- ------------------------------------------------------------------ helpers
/** The supplier of a booking line (live lines first). */
CREATE OR REPLACE FUNCTION ops_private.mail_supplier_of(_reservation uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT x.p FROM (
    SELECT s.supplier_party_id p, (s.status = 'cancelled') c, s.created_at t
      FROM public.reservation_stays s WHERE s.reservation_id = _reservation AND s.supplier_party_id IS NOT NULL
    UNION ALL
    SELECT e.supplier_party_id, (e.status = 'cancelled'), e.created_at
      FROM public.reservation_extras e WHERE e.reservation_id = _reservation AND e.supplier_party_id IS NOT NULL
  ) x ORDER BY x.c, x.t LIMIT 1
$$;

/** The hotel itself when it is bought direct (its own email goes first for a hotel). */
CREATE OR REPLACE FUNCTION ops_private.mail_hotel_of(_reservation uuid)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(
    (SELECT a.id FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
      WHERE s.reservation_id = _reservation AND a.supplier_party_id IS NOT DISTINCT FROM s.supplier_party_id
      ORDER BY (s.status = 'cancelled'), s.created_at LIMIT 1),
    (SELECT a.id FROM public.reservation_extras e JOIN public.accommodations a ON a.id::text = e.details->>'hotel_id'
      WHERE e.reservation_id = _reservation AND e.service_kind = 'hotel' AND coalesce(e.details->>'channel', '') = 'direct'
      ORDER BY (e.status = 'cancelled'), e.created_at LIMIT 1))
$$;

/** Addresses on file: the hotel's own email (bought direct), then the party's contacts (primary first). */
CREATE OR REPLACE FUNCTION ops_private.mail_recipients(_party uuid, _hotel uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (
    SELECT lower(btrim(a.email)) email, a.name, 'إيميل الفندق' source, 0 o, a.created_at t
      FROM public.accommodations a
     WHERE a.id = _hotel AND btrim(coalesce(a.email, '')) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    UNION ALL
    SELECT lower(btrim(pc.email)), nullif(btrim(pc.name), ''),
           CASE WHEN pc.is_primary THEN 'المسؤول الأساسي'
                WHEN pc.department = 'reservations' THEN 'الحجوزات'
                WHEN pc.department = 'accounts' THEN 'الحسابات'
                WHEN pc.department = 'management' THEN 'الإدارة'
                WHEN pc.department = 'operations' THEN 'التشغيل'
                ELSE 'جهة اتصال' END,
           CASE WHEN pc.is_primary THEN 1 ELSE 2 END, pc.created_at
      FROM public.party_contacts pc
     WHERE pc.party_id = _party AND pc.is_active AND btrim(coalesce(pc.email, '')) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  ), d AS (
    SELECT DISTINCT ON (email) email, name, source, o, t FROM c ORDER BY email, o, t
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('email', email, 'name', name, 'source', source) ORDER BY o, t), '[]'::jsonb) FROM d
$$;

/** Who may send an email of this kind. */
CREATE OR REPLACE FUNCTION ops_private.mail_can(_kind text, _reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _kind = 'supplier_payment' THEN public.access_can('transfer_requests.execute') OR public.access_can('finance.view')
    WHEN _kind IN ('statement', 'supplier_statement') THEN public.access_can('statements.view') OR public.access_can('finance.view')
    WHEN _kind = 'refund' THEN public.access_can('transfer_requests.execute') OR public.access_can('finance.view') OR public.access_can('receipts.create')
    WHEN _kind = 'collection' THEN public.access_can('finance.view') OR public.access_can('receipts.create') OR public.access_can('hotel_bookings.manage')
    WHEN _kind = 'manifest' THEN ops_private.hb_can_view()
    ELSE ops_private.hb_can_view() AND (
      _reservation IS NULL OR public.access_can('finance.view') OR public.access_can('receipts.create')
      OR ops_private.res_visible(_reservation))
  END
$$;

-- ------------------------------------------------------------------ reads / writes for the app
/**
 * What the email window needs: who it goes to (the booking's party «حجز تابع لـ», or its supplier / hotel),
 * how to greet them (company / authority / individual), the addresses on file, the «no emails» flag,
 * the settings and the last emails of this kind.
 */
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
  -- the manifest knows one id for «the provider»: keep it where it belongs (a hotel or a party)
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
                      WHERE o.status = 'sent' AND o.side = _side
                        AND ((_reservation IS NOT NULL AND o.reservation_id = _reservation)
                          OR (_reservation IS NULL AND o.party_id IS NOT DISTINCT FROM v_party AND o.kind = _kind))
                      ORDER BY o.sent_at DESC LIMIT 5) o)
  );
END $$;

CREATE OR REPLACE FUNCTION public.email_compose(
  _kind text, _side text, _reservation uuid DEFAULT NULL, _party uuid DEFAULT NULL, _hotel uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_compose(_kind, _side, _reservation, _party, _hotel)
$$;

/**
 * «بعت للمورد وبعدين الحجز اتغيّر»: the last email to the supplier about this booking and what changed after it
 * (dates, rooms, names, another hotel, rooms moved / removed). Booking team only.
 */
CREATE OR REPLACE FUNCTION ops_private.email_supplier_state(_reservation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH last AS (
    SELECT o.sent_at, o.kind, o.to_emails FROM public.email_outbox o
     WHERE o.reservation_id = _reservation AND o.side = 'supplier' AND o.status = 'sent'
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

CREATE OR REPLACE FUNCTION public.email_supplier_state(_reservation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_supplier_state(_reservation)
$$;

/** «سجل الإيميلات»: what went out (and what the mail server refused). */
CREATE OR REPLACE FUNCTION ops_private.email_log(_status text, _q text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
    SELECT o.id, o.kind, o.side, o.party_id, p.name party_name, a.name hotel_name, o.reservation_id, r.ref,
           o.doc_ref, o.status, o.to_emails, o.cc_emails, o.subject, o.lang, o.attachment_names, o.error,
           o.created_at, o.sent_at, (SELECT pr.full_name FROM public.profiles pr WHERE pr.id = o.sent_by) sent_by_name
      FROM public.email_outbox o
      LEFT JOIN public.parties p ON p.id = o.party_id
      LEFT JOIN public.accommodations a ON a.id = o.accommodation_id
      LEFT JOIN public.reservations r ON r.id = o.reservation_id
     WHERE (coalesce(_status, '') = '' OR o.status = _status)
       AND ops_private.mail_can(o.kind, o.reservation_id)
       AND (coalesce(_q, '') = '' OR p.name ILIKE '%' || _q || '%' OR a.name ILIKE '%' || _q || '%'
            OR r.ref ILIKE '%' || _q || '%' OR o.subject ILIKE '%' || _q || '%'
            OR array_to_string(o.to_emails, ' ') ILIKE '%' || _q || '%')
     ORDER BY o.created_at DESC
     LIMIT 300
  ) x
$$;

CREATE OR REPLACE FUNCTION public.email_log(_status text DEFAULT '', _q text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_log(_status, _q)
$$;

/**
 * Called by the Edge Function as the signed-in employee, before it talks to the mail server:
 * checks the right and the addresses, and records the email as «sending». Returns its id.
 */
CREATE OR REPLACE FUNCTION ops_private.email_send_begin(
  _kind text, _side text, _reservation uuid, _party uuid, _hotel uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachments text[], _attachment_bytes integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_id uuid;
  v_party uuid := _party;
  v_hotel uuid := _hotel;
  v_group uuid;
  e text;
  v_to text[] := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(coalesce(_to, '{}')) x WHERE btrim(x) <> '');
  v_cc text[] := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(coalesce(_cc, '{}')) x WHERE btrim(x) <> '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول الأول.' USING ERRCODE = '42501'; END IF;
  IF _side NOT IN ('customer', 'supplier') THEN
    RAISE EXCEPTION 'نوع الإيميل مش معروف.' USING ERRCODE = '22023';
  END IF;
  IF NOT ops_private.mail_can(_kind, _reservation) THEN
    RAISE EXCEPTION 'مش مسموحلك تبعت الإيميل ده.' USING ERRCODE = '42501';
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT r.group_id INTO v_group FROM public.reservations r WHERE r.id = _reservation;
    IF _side = 'customer' THEN
      v_party := coalesce(v_party, (SELECT r.customer_party_id FROM public.reservations r WHERE r.id = _reservation));
    ELSE
      v_hotel := coalesce(v_hotel, ops_private.mail_hotel_of(_reservation));
      v_party := coalesce(v_party, ops_private.mail_supplier_of(_reservation));
    END IF;
  END IF;
  -- the manifest knows one id for «the provider»: keep it where it belongs (a hotel or a party)
  IF v_hotel IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.accommodations a WHERE a.id = v_hotel) THEN
    v_hotel := NULL;
  END IF;
  IF v_party IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = v_party) THEN
    v_party := NULL;
  END IF;
  IF v_party IS NULL AND v_hotel IS NOT NULL THEN
    v_party := (SELECT a.supplier_party_id FROM public.accommodations a WHERE a.id = v_hotel);
  END IF;
  IF v_party IS NOT NULL AND EXISTS (SELECT 1 FROM public.email_party_prefs p WHERE p.party_id = v_party AND p.off) THEN
    RAISE EXCEPTION 'الطرف ده طالب ميوصلهوش إيميلات — شيل الإيقاف الأول لو عايز تبعت.' USING ERRCODE = '22023';
  END IF;
  IF cardinality(v_to) = 0 THEN RAISE EXCEPTION 'اكتب إيميل واحد على الأقل في «إلى».' USING ERRCODE = '22023'; END IF;
  IF cardinality(v_to) + cardinality(v_cc) > 10 THEN
    RAISE EXCEPTION 'أقصى حاجة 10 عناوين في الإيميل الواحد.' USING ERRCODE = '22023';
  END IF;
  FOREACH e IN ARRAY v_to || v_cc LOOP
    IF e !~ '^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$' OR length(e) > 200 THEN
      RAISE EXCEPTION 'الإيميل ده مكتوب غلط: %', e USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF length(btrim(coalesce(_subject, ''))) < 3 THEN RAISE EXCEPTION 'اكتب موضوع الإيميل.' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(_body, ''))) < 10 THEN RAISE EXCEPTION 'اكتب نص الإيميل.' USING ERRCODE = '22023'; END IF;
  -- a double click / a retry within a minute
  IF EXISTS (SELECT 1 FROM public.email_outbox x
              WHERE x.sent_by = auth.uid() AND x.status IN ('sending', 'sent') AND x.subject = btrim(_subject)
                AND x.to_emails = v_to AND x.created_at > now() - interval '1 minute') THEN
    RAISE EXCEPTION 'الإيميل ده لسه متبعت من أقل من دقيقة.' USING ERRCODE = '22023';
  END IF;
  -- no more than 300 emails an hour per employee
  IF (SELECT count(*) FROM public.email_outbox x WHERE x.sent_by = auth.uid() AND x.created_at > now() - interval '1 hour') >= 300 THEN
    RAISE EXCEPTION 'وصلت لأقصى عدد إيميلات في الساعة — استنى شوية.' USING ERRCODE = '22023';
  END IF;

  INSERT INTO public.email_outbox(kind, side, party_id, accommodation_id, reservation_id, group_id, doc_ref, status,
         to_emails, cc_emails, subject, body, lang, attachment_names, attachment_bytes, sent_by)
  VALUES (_kind, _side, v_party, v_hotel, _reservation, v_group, left(coalesce(_doc_ref, ''), 400), 'sending',
         v_to, v_cc, left(btrim(_subject), 300), left(_body, 20000), CASE WHEN _lang = 'en' THEN 'en' ELSE 'ar' END,
         coalesce(_attachments, '{}'), coalesce(_attachment_bytes, 0), auth.uid())
  RETURNING id INTO v_id;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.email_send_begin(
  _kind text, _side text, _reservation uuid, _party uuid, _hotel uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachments text[], _attachment_bytes integer)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_send_begin(_kind, _side, _reservation, _party, _hotel, _doc_ref, _to, _cc, _subject, _body,
    _lang, _attachments, _attachment_bytes)
$$;

/** After the mail server answered: sent (with its message id) or failed (with the reason). */
CREATE OR REPLACE FUNCTION ops_private.email_send_finish(_id uuid, _ok boolean, _error text, _message_id text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.email_outbox%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.email_outbox x WHERE x.id = _id FOR UPDATE;
  IF NOT FOUND OR o.status <> 'sending' OR o.sent_by IS DISTINCT FROM auth.uid() THEN
    RAISE EXCEPTION 'الإيميل ده مش في الإرسال.' USING ERRCODE = '22023';
  END IF;
  IF _ok THEN
    UPDATE public.email_outbox SET status = 'sent', sent_at = now(),
           message_id = left(coalesce(_message_id, ''), 300), error = ''
     WHERE id = _id;
    -- the booking's log shows it
    IF o.reservation_id IS NOT NULL THEN
      INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'email_sent', left(o.subject, 300),
              jsonb_build_object('kind', o.kind, 'side', o.side, 'to', o.to_emails, 'attachments', o.attachment_names),
              auth.uid());
    END IF;
  ELSE
    UPDATE public.email_outbox SET status = 'failed', error = left(coalesce(_error, 'خطأ غير معروف'), 1000)
     WHERE id = _id;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.email_send_finish(_id uuid, _ok boolean, _error text, _message_id text)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_send_finish(_id, _ok, _error, _message_id)
$$;

/** «ميبعتلوش إيميلات» on a customer / supplier (booking team, finance, contracting). */
CREATE OR REPLACE FUNCTION ops_private.email_party_pref_set(_party uuid, _off boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (ops_private.hb_can_view() OR public.access_can('suppliers.edit') OR public.access_can('customers.edit')) THEN
    RAISE EXCEPTION 'مش مسموحلك.' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.email_party_prefs(party_id, off, note, updated_at, updated_by)
  VALUES (_party, coalesce(_off, false), left(coalesce(btrim(_note), ''), 300), now(), auth.uid())
  ON CONFLICT (party_id) DO UPDATE SET off = EXCLUDED.off, note = EXCLUDED.note, updated_at = now(), updated_by = auth.uid();
END $$;

CREATE OR REPLACE FUNCTION public.email_party_pref_set(_party uuid, _off boolean, _note text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_party_pref_set(_party, _off, _note)
$$;

/** «احفظه عنده»: an address typed in the email window becomes the party's contact (most parties have none yet). */
CREATE OR REPLACE FUNCTION ops_private.email_party_add(_party uuid, _email text, _name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_email text := lower(btrim(coalesce(_email, '')));
BEGIN
  IF NOT (ops_private.hb_can_view() OR public.access_can('suppliers.edit') OR public.access_can('customers.edit')) THEN
    RAISE EXCEPTION 'مش مسموحلك.' USING ERRCODE = '42501';
  END IF;
  IF v_email !~ '^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$' OR length(v_email) > 200 THEN
    RAISE EXCEPTION 'الإيميل ده مكتوب غلط: %', v_email USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties p WHERE p.id = _party) THEN
    RAISE EXCEPTION 'العميل / المورد مش موجود.' USING ERRCODE = 'P0002';
  END IF;
  IF EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = _party AND c.is_active AND lower(btrim(c.email)) = v_email) THEN
    RETURN;
  END IF;
  -- the primary contact with no email yet takes it; otherwise a new contact
  UPDATE public.party_contacts c SET email = v_email
   WHERE c.id = (SELECT c2.id FROM public.party_contacts c2
                  WHERE c2.party_id = _party AND c2.is_active AND btrim(coalesce(c2.email, '')) = ''
                  ORDER BY c2.is_primary DESC, c2.created_at LIMIT 1);
  IF NOT FOUND THEN
    INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
    VALUES (_party, 'other', left(coalesce(btrim(_name), ''), 120), '', v_email,
            NOT EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = _party AND c.is_active));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.email_party_add(_party uuid, _email text, _name text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_party_add(_party, _email, _name)
$$;

CREATE OR REPLACE FUNCTION ops_private.email_settings_get()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('reply_to', s.reply_to, 'bcc', s.bcc, 'signature_ar', s.signature_ar,
           'signature_en', s.signature_en, 'can_edit', public.access_can('settings.edit'))
    FROM public.email_settings s
   WHERE s.id = 1 AND (ops_private.hb_can_view() OR public.access_can('statements.view')
                       OR public.access_can('transfer_requests.execute'))
$$;

CREATE OR REPLACE FUNCTION public.email_settings_get()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_settings_get()
$$;

CREATE OR REPLACE FUNCTION ops_private.email_settings_save(_s jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('settings.edit') THEN RAISE EXCEPTION 'مش مسموحلك.' USING ERRCODE = '42501'; END IF;
  IF _s ? 'reply_to' AND btrim(_s->>'reply_to') <> '' AND btrim(_s->>'reply_to') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'إيميل الرد مكتوب غلط.' USING ERRCODE = '22023';
  END IF;
  IF _s ? 'bcc' AND btrim(_s->>'bcc') <> '' AND btrim(_s->>'bcc') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'إيميل النسخة مكتوب غلط.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.email_settings SET
    reply_to = CASE WHEN _s ? 'reply_to' THEN lower(btrim(_s->>'reply_to')) ELSE reply_to END,
    bcc = CASE WHEN _s ? 'bcc' THEN lower(btrim(_s->>'bcc')) ELSE bcc END,
    signature_ar = CASE WHEN _s ? 'signature_ar' THEN left(_s->>'signature_ar', 1000) ELSE signature_ar END,
    signature_en = CASE WHEN _s ? 'signature_en' THEN left(_s->>'signature_en', 1000) ELSE signature_en END,
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
END $$;

CREATE OR REPLACE FUNCTION public.email_settings_save(_s jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_settings_save(_s)
$$;

REVOKE ALL ON FUNCTION
  public.email_compose(text, text, uuid, uuid, uuid), public.email_supplier_state(uuid), public.email_log(text, text),
  public.email_send_begin(text, text, uuid, uuid, uuid, text, text[], text[], text, text, text, text[], integer),
  public.email_send_finish(uuid, boolean, text, text), public.email_party_pref_set(uuid, boolean, text),
  public.email_party_add(uuid, text, text), public.email_settings_get(), public.email_settings_save(jsonb)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.email_compose(text, text, uuid, uuid, uuid), public.email_supplier_state(uuid), public.email_log(text, text),
  public.email_send_begin(text, text, uuid, uuid, uuid, text, text[], text[], text, text, text, text[], integer),
  public.email_send_finish(uuid, boolean, text, text), public.email_party_pref_set(uuid, boolean, text),
  public.email_party_add(uuid, text, text), public.email_settings_get(), public.email_settings_save(jsonb)
TO authenticated;
