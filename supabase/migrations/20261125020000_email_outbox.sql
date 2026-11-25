-- Email to customers and suppliers (owner 2026-11-25: «إيميل سيستم يبعت للموردين والعملاء في كل حاجة…»).
-- Decisions: sent from the company's own mailbox (SMTP on the company server, Edge Function `send-email`);
-- the system PREPARES a draft automatically on every event, an employee reviews it and presses «ابعت»;
-- the document goes as a PDF attachment (made in the browser at send time, from the same papers);
-- customer emails go to the party the booking belongs to («حجز تابع لـ»).
-- Drafts never block anything: every automatic hook swallows its own errors.

-- ------------------------------------------------------------------ tables
CREATE TABLE IF NOT EXISTS public.email_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN (
    -- customer
    'invoice', 'invoice_update', 'payment', 'voucher', 'cancellation', 'refund', 'receipt',
    'quote', 'cash_receipt', 'collection', 'statement',
    -- supplier
    'supplier_request', 'supplier_amendment', 'supplier_cancellation', 'supplier_payment',
    'supplier_statement')),
  side text NOT NULL CHECK (side IN ('customer', 'supplier')),
  party_id uuid REFERENCES public.parties(id),
  reservation_id uuid REFERENCES public.reservations(id),
  group_id uuid,
  doc_ref text NOT NULL DEFAULT '' CHECK (length(doc_ref) <= 400),
  -- a money email (payment advice, refund): the amount as it was paid
  amount numeric,
  currency text,
  anchor text NOT NULL DEFAULT '' CHECK (length(anchor) <= 200),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 300),
  auto boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'sending', 'sent', 'failed', 'dismissed')),
  to_emails text[] NOT NULL DEFAULT '{}',
  cc_emails text[] NOT NULL DEFAULT '{}',
  subject text NOT NULL DEFAULT '' CHECK (length(subject) <= 300),
  body text NOT NULL DEFAULT '' CHECK (length(body) <= 20000),
  lang text NOT NULL DEFAULT 'ar' CHECK (lang IN ('ar', 'en')),
  attachment_name text NOT NULL DEFAULT '' CHECK (length(attachment_name) <= 300),
  attachment_bytes integer NOT NULL DEFAULT 0,
  message_id text NOT NULL DEFAULT '',
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  sent_at timestamptz,
  sent_by uuid,
  dismissed_at timestamptz,
  dismissed_by uuid,
  dismiss_note text NOT NULL DEFAULT ''
);
-- one open draft per thing; «once» hooks also look at sent / dismissed rows
CREATE UNIQUE INDEX IF NOT EXISTS email_outbox_draft_uq
  ON public.email_outbox(anchor) WHERE status = 'draft' AND anchor <> '';
CREATE INDEX IF NOT EXISTS email_outbox_anchor_ix ON public.email_outbox(anchor) WHERE anchor <> '';
CREATE INDEX IF NOT EXISTS email_outbox_status_ix ON public.email_outbox(status, created_at DESC);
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

-- one row: reply-to, a copy for the company, signatures, which events prepare drafts
CREATE TABLE IF NOT EXISTS public.email_settings (
  id smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  reply_to text NOT NULL DEFAULT '' CHECK (length(reply_to) <= 200),
  bcc text NOT NULL DEFAULT '' CHECK (length(bcc) <= 200),
  signature_ar text NOT NULL DEFAULT '' CHECK (length(signature_ar) <= 1000),
  signature_en text NOT NULL DEFAULT '' CHECK (length(signature_en) <= 1000),
  auto_kinds text[] NOT NULL DEFAULT ARRAY[
    'invoice', 'invoice_update', 'payment', 'voucher', 'cancellation', 'refund', 'collection',
    'statement', 'supplier_request', 'supplier_amendment', 'supplier_cancellation',
    'supplier_payment', 'supplier_statement'],
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);
INSERT INTO public.email_settings(id) VALUES (1) ON CONFLICT DO NOTHING;

ALTER TABLE public.email_outbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_party_prefs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.email_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.email_outbox, public.email_party_prefs, public.email_settings FROM anon, authenticated;

-- ------------------------------------------------------------------ helpers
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

/** Addresses on file: the party's contacts (primary first) and, for a hotel bought direct, the hotel's own email. */
CREATE OR REPLACE FUNCTION ops_private.mail_recipients(_side text, _party uuid, _reservation uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  WITH c AS (
    SELECT lower(btrim(pc.email)) email, nullif(btrim(pc.name), '') name,
           CASE WHEN pc.is_primary THEN 'المسؤول الأساسي'
                WHEN pc.department = 'reservations' THEN 'الحجوزات'
                WHEN pc.department = 'accounts' THEN 'الحسابات'
                WHEN pc.department = 'management' THEN 'الإدارة'
                WHEN pc.department = 'operations' THEN 'التشغيل'
                ELSE 'جهة اتصال' END source,
           CASE WHEN pc.is_primary THEN 0 ELSE 1 END o, pc.created_at t
      FROM public.party_contacts pc
     WHERE pc.party_id = _party AND pc.is_active AND btrim(coalesce(pc.email, '')) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    UNION ALL
    SELECT lower(btrim(a.email)), a.name, 'إيميل الفندق', 2, a.created_at
      FROM public.reservation_stays s
      JOIN public.accommodations a ON a.id = s.accommodation_id
     WHERE _side = 'supplier' AND s.reservation_id = _reservation
       AND a.supplier_party_id IS NOT DISTINCT FROM s.supplier_party_id
       AND btrim(coalesce(a.email, '')) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
    UNION ALL
    SELECT lower(btrim(a.email)), a.name, 'إيميل الفندق', 2, a.created_at
      FROM public.reservation_extras e
      JOIN public.accommodations a ON a.id::text = e.details->>'hotel_id'
     WHERE _side = 'supplier' AND e.reservation_id = _reservation AND e.service_kind = 'hotel'
       AND coalesce(e.details->>'channel', '') = 'direct'
       AND btrim(coalesce(a.email, '')) ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$'
  ), d AS (
    SELECT DISTINCT ON (email) email, name, source, o, t FROM c ORDER BY email, o, t
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object('email', email, 'name', name, 'source', source) ORDER BY o, t), '[]'::jsonb) FROM d
$$;

/** Who may see / send an email of this kind. */
CREATE OR REPLACE FUNCTION ops_private.mail_can(_kind text, _reservation uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN _kind = 'supplier_payment' THEN public.access_can('transfer_requests.execute') OR public.access_can('finance.view')
    WHEN _kind IN ('statement', 'supplier_statement') THEN public.access_can('statements.view') OR public.access_can('finance.view')
    WHEN _kind = 'refund' THEN public.access_can('finance.view') OR public.access_can('receipts.create')
    WHEN _kind = 'collection' THEN public.access_can('finance.view') OR public.access_can('receipts.create') OR public.access_can('hotel_bookings.manage')
    ELSE ops_private.hb_can_view() AND (
      _reservation IS NULL OR public.access_can('finance.view') OR public.access_can('receipts.create')
      OR ops_private.res_visible(_reservation))
  END
$$;

/**
 * Prepare a draft (never raises). `_once`: only if this anchor never had an email (sent, open or dismissed);
 * otherwise only one open draft per anchor — a second event adds its document to the same draft.
 */
CREATE OR REPLACE FUNCTION ops_private.mail_draft(
  _kind text, _side text, _reservation uuid, _party uuid, _doc_ref text, _anchor text, _reason text, _once boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_party uuid := _party;
  v_group uuid;
BEGIN
  IF NOT coalesce((SELECT _kind = ANY (s.auto_kinds) FROM public.email_settings s WHERE s.id = 1), true) THEN
    RETURN;
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT r.group_id, CASE WHEN _side = 'customer' THEN coalesce(v_party, r.customer_party_id) ELSE v_party END
      INTO v_group, v_party
      FROM public.reservations r WHERE r.id = _reservation;
    IF _side = 'supplier' AND v_party IS NULL THEN v_party := ops_private.mail_supplier_of(_reservation); END IF;
  END IF;
  IF v_party IS NULL THEN RETURN; END IF;
  IF EXISTS (SELECT 1 FROM public.email_party_prefs p WHERE p.party_id = v_party AND p.off) THEN RETURN; END IF;
  IF _once AND EXISTS (SELECT 1 FROM public.email_outbox o WHERE o.anchor = _anchor) THEN RETURN; END IF;
  INSERT INTO public.email_outbox(kind, side, party_id, reservation_id, group_id, doc_ref, anchor, reason, auto, created_by)
  VALUES (_kind, _side, v_party, _reservation, v_group, coalesce(_doc_ref, ''), _anchor, left(coalesce(_reason, ''), 300), true, auth.uid())
  ON CONFLICT (anchor) WHERE status = 'draft' AND anchor <> ''
  DO UPDATE SET doc_ref = CASE
      WHEN EXCLUDED.doc_ref = '' OR (',' || public.email_outbox.doc_ref || ',') LIKE ('%,' || EXCLUDED.doc_ref || ',%')
        THEN public.email_outbox.doc_ref
      WHEN public.email_outbox.doc_ref = '' THEN EXCLUDED.doc_ref
      ELSE left(public.email_outbox.doc_ref || ',' || EXCLUDED.doc_ref, 400) END,
    created_at = now();
EXCEPTION WHEN others THEN
  RAISE WARNING 'mail_draft % %: %', _kind, _anchor, SQLERRM;
END $$;

-- the booking's «key» for customer emails: the whole booking (group) when it has one
CREATE OR REPLACE FUNCTION ops_private.mail_key(_reservation uuid)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(r.group_id, r.id)::text FROM public.reservations r WHERE r.id = _reservation
$$;

-- ------------------------------------------------------------------ automatic drafts
-- new booking → «بيان حساب» to the customer; a service added to a booking whose statement was sent → update;
-- sent to the supplier → booking request; back to the supplier after confirmation → amendment;
-- cancelled after it reached the supplier → cancellation notice.
CREATE OR REPLACE FUNCTION ops_private.mail_on_hotel_booking()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  k text;
BEGIN
  BEGIN
    k := ops_private.mail_key(NEW.reservation_id);
    IF TG_OP = 'INSERT' THEN
      IF EXISTS (SELECT 1 FROM public.email_outbox o WHERE o.anchor = 'invoice:' || k AND o.status IN ('sent', 'failed', 'sending')) THEN
        PERFORM ops_private.mail_draft('invoice_update', 'customer', NEW.reservation_id, NULL, '',
          'invoice_update:' || k, 'خدمة جديدة اتضافت على الحجز', false);
      ELSE
        PERFORM ops_private.mail_draft('invoice', 'customer', NEW.reservation_id, NULL, '',
          'invoice:' || k, 'حجز جديد', true);
      END IF;
      IF NEW.stage = 'hotel_confirmation' THEN
        PERFORM ops_private.mail_draft('supplier_request', 'supplier', NEW.reservation_id, NULL, '',
          'sreq:' || NEW.reservation_id, 'الحجز اتبعت للمورد', true);
      END IF;
    ELSIF NEW.stage IS DISTINCT FROM OLD.stage THEN
      IF NEW.stage = 'hotel_confirmation' AND OLD.stage = 'awaiting' THEN
        PERFORM ops_private.mail_draft('supplier_request', 'supplier', NEW.reservation_id, NULL, '',
          'sreq:' || NEW.reservation_id, 'الحجز اتبعت للمورد', true);
      ELSIF NEW.stage = 'hotel_confirmation' AND OLD.stage = 'confirmed' THEN
        PERFORM ops_private.mail_draft('supplier_amendment', 'supplier', NEW.reservation_id, NULL, '',
          'samend:' || NEW.reservation_id, 'الحجز اتعدّل بعد تأكيد المورد', false);
      ELSIF NEW.stage = 'cancelled' AND (OLD.stage IN ('hotel_confirmation', 'confirmed', 'checked_in') OR OLD.sent_to_hotel_at IS NOT NULL) THEN
        PERFORM ops_private.mail_draft('supplier_cancellation', 'supplier', NEW.reservation_id, NULL, '',
          'scancel:' || NEW.reservation_id, 'الحجز اتلغى', true);
      END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'mail_on_hotel_booking: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS mail_on_hotel_booking ON public.hotel_bookings;
CREATE TRIGGER mail_on_hotel_booking
  AFTER INSERT OR UPDATE OF stage ON public.hotel_bookings
  FOR EACH ROW EXECUTE FUNCTION ops_private.mail_on_hotel_booking();

-- payments, amendments
CREATE OR REPLACE FUNCTION ops_private.mail_on_event()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  k text;
  v_doc uuid;
  v_ref text;
  v_hb public.hotel_bookings%ROWTYPE;
BEGIN
  BEGIN
    IF NEW.event NOT IN ('payment_allocated', 'transfer_confirmed', 'hotel_amended', 'rooms_changed', 'sell_amended') THEN
      RETURN NULL;
    END IF;
    k := ops_private.mail_key(NEW.reservation_id);
    IF NEW.event IN ('payment_allocated', 'transfer_confirmed') THEN
      v_ref := coalesce(NEW.details->>'document', '');
      IF v_ref = '' THEN RETURN NULL; END IF;
      IF NEW.event = 'payment_allocated' THEN
        IF coalesce(NEW.details->>'kind', '') <> 'receipt' THEN RETURN NULL; END IF;
        SELECT d.id INTO v_doc FROM public.fin_documents d WHERE d.ref = v_ref;
        -- a transfer waits for finance: the customer hears about it once it is confirmed
        IF v_doc IS NULL OR fin_private.transfer_state(v_doc) IS NOT NULL THEN RETURN NULL; END IF;
      END IF;
      -- the new booking's statement isn't sent yet: it already shows this payment
      IF EXISTS (SELECT 1 FROM public.email_outbox o WHERE o.anchor = 'invoice:' || k AND o.status = 'draft') THEN
        RETURN NULL;
      END IF;
      PERFORM ops_private.mail_draft('payment', 'customer', NEW.reservation_id, NULL, v_ref,
        'payment:' || k, 'دفعة اتسجلت', false);
    ELSE
      SELECT * INTO v_hb FROM public.hotel_bookings h WHERE h.reservation_id = NEW.reservation_id;
      IF v_hb.stage = 'cancelled' THEN RETURN NULL; END IF;
      -- the customer already has the statement → send the updated one
      IF EXISTS (SELECT 1 FROM public.email_outbox o WHERE o.anchor = 'invoice:' || k AND o.status = 'sent') THEN
        PERFORM ops_private.mail_draft('invoice_update', 'customer', NEW.reservation_id, NULL, '',
          'invoice_update:' || k, 'الحجز اتعدّل', false);
      END IF;
      -- the supplier already has the booking (not in the same transaction that sent it)
      IF NEW.event IN ('hotel_amended', 'rooms_changed') AND v_hb.sent_to_hotel_at IS NOT NULL AND v_hb.sent_to_hotel_at < now() THEN
        PERFORM ops_private.mail_draft('supplier_amendment', 'supplier', NEW.reservation_id, NULL, '',
          'samend:' || NEW.reservation_id, 'الحجز اتعدّل', false);
      END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'mail_on_event: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS mail_on_event ON public.reservation_events;
CREATE TRIGGER mail_on_event
  AFTER INSERT ON public.reservation_events
  FOR EACH ROW EXECUTE FUNCTION ops_private.mail_on_event();

-- voucher confirmed (or a confirmed new version) → to the customer
CREATE OR REPLACE FUNCTION ops_private.mail_on_voucher()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_res uuid;
BEGIN
  BEGIN
    IF NEW.status IN ('confirmed', 'amended') AND NEW.is_current THEN
      v_res := coalesce(NEW.reservation_id,
        (SELECT r.id FROM public.reservations r WHERE r.group_id = NEW.group_id ORDER BY r.created_at LIMIT 1));
      IF v_res IS NOT NULL THEN
        PERFORM ops_private.mail_draft('voucher', 'customer', v_res, NULL, NEW.number,
          'voucher:' || NEW.number || ':' || NEW.version,
          CASE WHEN NEW.status = 'amended' THEN 'فاوتشر معدّل' ELSE 'المورد أكّد الحجز' END, true);
      END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'mail_on_voucher: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS mail_on_voucher ON public.vouchers;
CREATE TRIGGER mail_on_voucher
  AFTER INSERT OR UPDATE OF status ON public.vouchers
  FOR EACH ROW EXECUTE FUNCTION ops_private.mail_on_voucher();

-- cancellation: the customer hears once finance / the GM settled the fees (they are a proposal until then)
CREATE OR REPLACE FUNCTION ops_private.mail_on_cancel_settled()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF NEW.status = 'done' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'done') THEN
      PERFORM ops_private.mail_draft('cancellation', 'customer', NEW.reservation_id, NULL, '',
        'cancel:' || NEW.reservation_id, 'الإلغاء اتقفل', true);
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'mail_on_cancel_settled: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS mail_on_cancel_settled ON public.cancellation_settlements;
CREATE TRIGGER mail_on_cancel_settled
  AFTER INSERT OR UPDATE OF status ON public.cancellation_settlements
  FOR EACH ROW EXECUTE FUNCTION ops_private.mail_on_cancel_settled();

-- money paid out: a supplier payment advice / a customer refund
CREATE OR REPLACE FUNCTION ops_private.mail_on_transfer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  BEGIN
    IF NEW.status = 'executed' AND OLD.status IS DISTINCT FROM 'executed' AND NEW.party_id IS NOT NULL THEN
      IF NEW.purpose IN ('supplier_deposit', 'supplier_balance', 'supplier_insurance') THEN
        PERFORM ops_private.mail_draft('supplier_payment', 'supplier', NEW.reservation_id, NEW.party_id, NEW.ref,
          'spay:' || NEW.id, 'اتحول للمورد', true);
        UPDATE public.email_outbox SET amount = NEW.amount, currency = NEW.currency
         WHERE anchor = 'spay:' || NEW.id AND status = 'draft';
      ELSIF NEW.purpose = 'customer_withdrawal' THEN
        PERFORM ops_private.mail_draft('refund', 'customer', NEW.reservation_id, NEW.party_id, NEW.ref,
          'refund:' || NEW.id, 'اترد للعميل', true);
        UPDATE public.email_outbox SET amount = NEW.amount, currency = NEW.currency
         WHERE anchor = 'refund:' || NEW.id AND status = 'draft';
      END IF;
    END IF;
  EXCEPTION WHEN others THEN
    RAISE WARNING 'mail_on_transfer: %', SQLERRM;
  END;
  RETURN NULL;
END $$;

DROP TRIGGER IF EXISTS mail_on_transfer ON public.transfer_requests;
CREATE TRIGGER mail_on_transfer
  AFTER UPDATE OF status ON public.transfer_requests
  FOR EACH ROW EXECUTE FUNCTION ops_private.mail_on_transfer();

-- every morning: a payment reminder for bookings due within 2 days or late (one per customer and date),
-- and on the 1st a statement for every customer with an open balance (one per customer and month).
-- Amounts are never stored here: the request / statement is computed when the employee opens it.
CREATE OR REPLACE FUNCTION ops_private.mail_daily()
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  r record;
  v_today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  FOR r IN
    SELECT DISTINCT ON (x.customer_party_id) x.customer_party_id, x.customer_due_date
      FROM public.reservations x
      JOIN public.hotel_bookings h ON h.reservation_id = x.id
      CROSS JOIN LATERAL ops_private.hb_money(x.id) m
     WHERE x.customer_party_id IS NOT NULL AND h.stage <> 'cancelled'
       AND x.customer_due_date IS NOT NULL AND x.customer_due_date <= v_today + 2
       AND m.due > m.paid + 0.5
     ORDER BY x.customer_party_id, x.customer_due_date
  LOOP
    PERFORM ops_private.mail_draft('collection', 'customer', NULL, r.customer_party_id, '',
      'collect:' || r.customer_party_id || ':' || r.customer_due_date,
      CASE WHEN r.customer_due_date < v_today THEN 'ميعاد الدفع فات' ELSE 'ميعاد الدفع قرب' END, true);
  END LOOP;

  IF extract(day FROM v_today) = 1 THEN
    FOR r IN
      SELECT DISTINCT x.customer_party_id
        FROM public.reservations x
        JOIN public.hotel_bookings h ON h.reservation_id = x.id
        CROSS JOIN LATERAL ops_private.hb_money(x.id) m
       WHERE x.customer_party_id IS NOT NULL AND h.stage <> 'cancelled' AND m.due > m.paid + 0.5
    LOOP
      PERFORM ops_private.mail_draft('statement', 'customer', NULL, r.customer_party_id, '',
        'statement:' || r.customer_party_id || ':' || to_char(v_today, 'YYYY-MM'), 'كشف حساب الشهر', true);
    END LOOP;
  END IF;
EXCEPTION WHEN others THEN
  RAISE WARNING 'mail_daily: %', SQLERRM;
END $$;

DO $$
BEGIN
  PERFORM cron.unschedule('vx-email-drafts') WHERE EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'vx-email-drafts');
  -- 04:10 UTC = 06:10 Cairo
  PERFORM cron.schedule('vx-email-drafts', '10 4 * * *', 'SELECT ops_private.mail_daily()');
END $$;

-- ------------------------------------------------------------------ reads / writes for the app
/** What the composer needs: who it goes to, names, an open draft, whether the party asked for no emails. */
CREATE OR REPLACE FUNCTION ops_private.email_compose(_kind text, _side text, _reservation uuid, _party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_party uuid := _party;
  v_res public.reservations%ROWTYPE;
BEGIN
  IF NOT ops_private.mail_can(_kind, _reservation) THEN
    RAISE EXCEPTION 'مش مسموحلك تبعت الإيميل ده.' USING ERRCODE = '42501';
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT * INTO v_res FROM public.reservations r WHERE r.id = _reservation;
    IF v_party IS NULL THEN
      v_party := CASE WHEN _side = 'customer' THEN v_res.customer_party_id ELSE ops_private.mail_supplier_of(_reservation) END;
    END IF;
  END IF;
  RETURN jsonb_build_object(
    'party', (SELECT jsonb_build_object('id', p.id, 'name', p.name, 'individual', p.is_individual)
                FROM public.parties p WHERE p.id = v_party),
    'recipients', CASE WHEN v_party IS NULL THEN '[]'::jsonb ELSE ops_private.mail_recipients(_side, v_party, _reservation) END,
    'off', coalesce((SELECT e.off FROM public.email_party_prefs e WHERE e.party_id = v_party), false),
    'ref', v_res.ref,
    'receiver', v_res.lead_guest,
    'settings', (SELECT jsonb_build_object('reply_to', s.reply_to, 'bcc', s.bcc, 'signature_ar', s.signature_ar,
                   'signature_en', s.signature_en) FROM public.email_settings s WHERE s.id = 1),
    'sent', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', o.id, 'kind', o.kind, 'sent_at', o.sent_at,
                   'to', o.to_emails, 'subject', o.subject) ORDER BY o.sent_at DESC), '[]'::jsonb)
               FROM (SELECT * FROM public.email_outbox o
                      WHERE o.status = 'sent' AND o.kind = _kind
                        AND ((_reservation IS NOT NULL AND o.reservation_id = _reservation)
                          OR (_reservation IS NULL AND o.party_id = v_party))
                      ORDER BY o.sent_at DESC LIMIT 5) o)
  );
END $$;

CREATE OR REPLACE FUNCTION public.email_compose(_kind text, _side text, _reservation uuid, _party uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_compose(_kind, _side, _reservation, _party)
$$;

/** The outbox: drafts to review, what went, what failed, what was dropped. */
CREATE OR REPLACE FUNCTION ops_private.email_outbox_list(_status text, _q text)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(row_to_json(x)::jsonb ORDER BY x.created_at DESC), '[]'::jsonb) FROM (
    SELECT o.id, o.kind, o.side, o.party_id, p.name party_name, o.reservation_id, r.ref, r.lead_guest receiver,
           o.group_id, o.doc_ref, o.amount, o.currency, o.reason, o.auto, o.status, o.to_emails, o.cc_emails, o.subject, o.lang,
           o.attachment_name, o.error, o.created_at, o.sent_at,
           (SELECT pr.full_name FROM public.profiles pr WHERE pr.id = o.sent_by) sent_by_name,
           o.dismissed_at, o.dismiss_note,
           (SELECT e.off FROM public.email_party_prefs e WHERE e.party_id = o.party_id) party_off,
           CASE WHEN o.party_id IS NULL THEN '[]'::jsonb
                ELSE ops_private.mail_recipients(o.side, o.party_id, o.reservation_id) END recipients
      FROM public.email_outbox o
      LEFT JOIN public.parties p ON p.id = o.party_id
      LEFT JOIN public.reservations r ON r.id = o.reservation_id
     WHERE CASE coalesce(_status, '')
             WHEN '' THEN o.status IN ('draft', 'failed', 'sending')
             WHEN 'all' THEN true
             ELSE o.status = _status END
       AND ops_private.mail_can(o.kind, o.reservation_id)
       AND (coalesce(_q, '') = '' OR p.name ILIKE '%' || _q || '%' OR r.ref ILIKE '%' || _q || '%'
            OR o.subject ILIKE '%' || _q || '%' OR array_to_string(o.to_emails, ' ') ILIKE '%' || _q || '%'
            OR coalesce(r.lead_guest, '') ILIKE '%' || _q || '%')
     ORDER BY o.created_at DESC
     LIMIT 300
  ) x
$$;

CREATE OR REPLACE FUNCTION public.email_outbox_list(_status text DEFAULT '', _q text DEFAULT '')
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_outbox_list(_status, _q)
$$;

CREATE OR REPLACE FUNCTION ops_private.email_outbox_count()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT count(*)::int FROM public.email_outbox o
   WHERE o.status IN ('draft', 'failed') AND ops_private.mail_can(o.kind, o.reservation_id)
$$;

CREATE OR REPLACE FUNCTION public.email_outbox_count()
RETURNS integer LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_outbox_count()
$$;

CREATE OR REPLACE FUNCTION ops_private.email_dismiss(_id uuid, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.email_outbox%ROWTYPE;
BEGIN
  SELECT * INTO o FROM public.email_outbox x WHERE x.id = _id FOR UPDATE;
  IF NOT FOUND OR NOT ops_private.mail_can(o.kind, o.reservation_id) THEN
    RAISE EXCEPTION 'الإيميل ده مش موجود.' USING ERRCODE = 'P0002';
  END IF;
  IF o.status NOT IN ('draft', 'failed') THEN
    RAISE EXCEPTION 'الإيميل ده مش مستني إرسال.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.email_outbox SET status = 'dismissed', dismissed_at = now(), dismissed_by = auth.uid(),
         dismiss_note = left(coalesce(btrim(_note), ''), 300)
   WHERE id = _id;
END $$;

CREATE OR REPLACE FUNCTION public.email_dismiss(_id uuid, _note text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_dismiss(_id, _note)
$$;

/**
 * Called by the Edge Function as the signed-in employee, before it talks to the mail server:
 * checks the right and the addresses, and records the email as «sending». Returns its id.
 */
CREATE OR REPLACE FUNCTION ops_private.email_send_begin(
  _id uuid, _kind text, _side text, _reservation uuid, _party uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachment_name text, _attachment_bytes integer)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  o public.email_outbox%ROWTYPE;
  v_id uuid;
  v_party uuid := _party;
  v_group uuid;
  e text;
  v_to text[] := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(coalesce(_to, '{}')) x WHERE btrim(x) <> '');
  v_cc text[] := ARRAY(SELECT DISTINCT lower(btrim(x)) FROM unnest(coalesce(_cc, '{}')) x WHERE btrim(x) <> '');
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل الدخول الأول.' USING ERRCODE = '42501'; END IF;
  IF _id IS NOT NULL THEN
    SELECT * INTO o FROM public.email_outbox x WHERE x.id = _id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'الإيميل ده مش موجود.' USING ERRCODE = 'P0002'; END IF;
    IF o.status NOT IN ('draft', 'failed') THEN
      RAISE EXCEPTION 'الإيميل ده اتبعت أو اتلغى قبل كده.' USING ERRCODE = '22023';
    END IF;
    _kind := o.kind; _side := o.side;
    _reservation := coalesce(o.reservation_id, _reservation);
    v_party := coalesce(o.party_id, v_party);
  END IF;
  IF _kind IS NULL OR _side NOT IN ('customer', 'supplier') THEN
    RAISE EXCEPTION 'نوع الإيميل مش معروف.' USING ERRCODE = '22023';
  END IF;
  IF NOT ops_private.mail_can(_kind, _reservation) THEN
    RAISE EXCEPTION 'مش مسموحلك تبعت الإيميل ده.' USING ERRCODE = '42501';
  END IF;
  IF _reservation IS NOT NULL THEN
    SELECT r.group_id, coalesce(v_party, CASE WHEN _side = 'customer' THEN r.customer_party_id END)
      INTO v_group, v_party FROM public.reservations r WHERE r.id = _reservation;
    IF v_party IS NULL AND _side = 'supplier' THEN v_party := ops_private.mail_supplier_of(_reservation); END IF;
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
                AND x.to_emails = v_to AND x.sent_at > now() - interval '1 minute') THEN
    RAISE EXCEPTION 'الإيميل ده لسه متبعت من أقل من دقيقة.' USING ERRCODE = '22023';
  END IF;
  -- no more than 300 emails an hour per employee
  IF (SELECT count(*) FROM public.email_outbox x WHERE x.sent_by = auth.uid() AND x.sent_at > now() - interval '1 hour') >= 300 THEN
    RAISE EXCEPTION 'وصلت لأقصى عدد إيميلات في الساعة — استنى شوية.' USING ERRCODE = '22023';
  END IF;

  IF _id IS NOT NULL THEN
    UPDATE public.email_outbox SET status = 'sending', to_emails = v_to, cc_emails = v_cc,
           subject = left(btrim(_subject), 300), body = left(_body, 20000), lang = coalesce(_lang, 'ar'),
           attachment_name = left(coalesce(_attachment_name, ''), 300), attachment_bytes = coalesce(_attachment_bytes, 0),
           doc_ref = CASE WHEN coalesce(_doc_ref, '') <> '' THEN left(_doc_ref, 400) ELSE doc_ref END,
           error = '', sent_at = now(), sent_by = auth.uid()
     WHERE id = _id;
    v_id := _id;
  ELSE
    -- sent by hand: close an open automatic draft of the same thing so it doesn't stay waiting
    INSERT INTO public.email_outbox(kind, side, party_id, reservation_id, group_id, doc_ref, reason, auto, status,
           to_emails, cc_emails, subject, body, lang, attachment_name, attachment_bytes, created_by, sent_at, sent_by)
    VALUES (_kind, _side, v_party, _reservation, v_group, left(coalesce(_doc_ref, ''), 400), 'اتبعت يدوي', false, 'sending',
           v_to, v_cc, left(btrim(_subject), 300), left(_body, 20000), coalesce(_lang, 'ar'),
           left(coalesce(_attachment_name, ''), 300), coalesce(_attachment_bytes, 0), auth.uid(), now(), auth.uid())
    RETURNING id INTO v_id;
  END IF;
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION public.email_send_begin(
  _id uuid, _kind text, _side text, _reservation uuid, _party uuid, _doc_ref text,
  _to text[], _cc text[], _subject text, _body text, _lang text, _attachment_name text, _attachment_bytes integer)
RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_send_begin(_id, _kind, _side, _reservation, _party, _doc_ref, _to, _cc, _subject, _body,
    _lang, _attachment_name, _attachment_bytes)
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
    UPDATE public.email_outbox SET status = 'sent', message_id = left(coalesce(_message_id, ''), 300), error = ''
     WHERE id = _id;
    -- an automatic draft of the same thing is answered by this email
    UPDATE public.email_outbox x SET status = 'dismissed', dismissed_at = now(), dismissed_by = auth.uid(),
           dismiss_note = 'اتبعت يدوي'
     WHERE x.status = 'draft' AND x.id <> _id AND x.kind = o.kind AND x.side = o.side
       AND x.party_id IS NOT DISTINCT FROM o.party_id
       AND ((o.reservation_id IS NOT NULL AND (x.reservation_id = o.reservation_id
             OR (o.group_id IS NOT NULL AND x.group_id = o.group_id)))
         OR (o.reservation_id IS NULL AND x.reservation_id IS NULL));
    IF o.reservation_id IS NOT NULL THEN
      INSERT INTO public.reservation_events(reservation_id, event, reason, details, actor_id)
      VALUES (o.reservation_id, 'email_sent', left(o.subject, 300),
              jsonb_build_object('kind', o.kind, 'side', o.side, 'to', o.to_emails, 'attachment', o.attachment_name), auth.uid());
    END IF;
  ELSE
    UPDATE public.email_outbox SET status = 'failed', error = left(coalesce(_error, 'خطأ غير معروف'), 1000),
           sent_at = NULL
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
  IF _off THEN
    UPDATE public.email_outbox SET status = 'dismissed', dismissed_at = now(), dismissed_by = auth.uid(),
           dismiss_note = 'الطرف طالب ميوصلهوش إيميلات'
     WHERE party_id = _party AND status IN ('draft', 'failed');
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.email_party_pref_set(_party uuid, _off boolean, _note text DEFAULT '')
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_party_pref_set(_party, _off, _note)
$$;

/** «احفظه عنده»: an address typed in the composer becomes the party's contact (most parties have none yet). */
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
REVOKE ALL ON FUNCTION public.email_party_add(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.email_party_add(uuid, text, text) TO authenticated;

CREATE OR REPLACE FUNCTION ops_private.email_settings_get()
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('reply_to', s.reply_to, 'bcc', s.bcc, 'signature_ar', s.signature_ar,
           'signature_en', s.signature_en, 'auto_kinds', to_jsonb(s.auto_kinds),
           'can_edit', public.access_can('settings.edit'))
    FROM public.email_settings s WHERE s.id = 1 AND ops_private.hb_can_view()
$$;

CREATE OR REPLACE FUNCTION public.email_settings_get()
RETURNS jsonb LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_settings_get()
$$;

CREATE OR REPLACE FUNCTION ops_private.email_settings_save(_s jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_kinds text[];
BEGIN
  IF NOT public.access_can('settings.edit') THEN RAISE EXCEPTION 'مش مسموحلك.' USING ERRCODE = '42501'; END IF;
  IF _s ? 'reply_to' AND btrim(_s->>'reply_to') <> '' AND btrim(_s->>'reply_to') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'إيميل الرد مكتوب غلط.' USING ERRCODE = '22023';
  END IF;
  IF _s ? 'bcc' AND btrim(_s->>'bcc') <> '' AND btrim(_s->>'bcc') !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN
    RAISE EXCEPTION 'إيميل النسخة مكتوب غلط.' USING ERRCODE = '22023';
  END IF;
  IF _s ? 'auto_kinds' THEN
    v_kinds := ARRAY(SELECT jsonb_array_elements_text(_s->'auto_kinds'));
  END IF;
  UPDATE public.email_settings SET
    reply_to = CASE WHEN _s ? 'reply_to' THEN lower(btrim(_s->>'reply_to')) ELSE reply_to END,
    bcc = CASE WHEN _s ? 'bcc' THEN lower(btrim(_s->>'bcc')) ELSE bcc END,
    signature_ar = CASE WHEN _s ? 'signature_ar' THEN left(_s->>'signature_ar', 1000) ELSE signature_ar END,
    signature_en = CASE WHEN _s ? 'signature_en' THEN left(_s->>'signature_en', 1000) ELSE signature_en END,
    auto_kinds = coalesce(v_kinds, auto_kinds),
    updated_at = now(), updated_by = auth.uid()
  WHERE id = 1;
END $$;

CREATE OR REPLACE FUNCTION public.email_settings_save(_s jsonb)
RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path = public AS $$
  SELECT ops_private.email_settings_save(_s)
$$;

REVOKE ALL ON FUNCTION
  public.email_compose(text, text, uuid, uuid), public.email_outbox_list(text, text), public.email_outbox_count(),
  public.email_dismiss(uuid, text), public.email_send_begin(uuid, text, text, uuid, uuid, text, text[], text[], text, text, text, text, integer),
  public.email_send_finish(uuid, boolean, text, text), public.email_party_pref_set(uuid, boolean, text),
  public.email_settings_get(), public.email_settings_save(jsonb)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  public.email_compose(text, text, uuid, uuid), public.email_outbox_list(text, text), public.email_outbox_count(),
  public.email_dismiss(uuid, text), public.email_send_begin(uuid, text, text, uuid, uuid, text, text[], text[], text, text, text, text, integer),
  public.email_send_finish(uuid, boolean, text, text), public.email_party_pref_set(uuid, boolean, text),
  public.email_settings_get(), public.email_settings_save(jsonb)
TO authenticated;
