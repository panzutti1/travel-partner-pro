-- «الخصم 3%» on the customer's page (owner 2026-12-05: «صفحة تالتة في المية … زي المورد بس fit على العملاء»;
-- on screen: figures + every withholding with «الإشعار وصل», a setting «العميل ده بيخصم دايمًا», «خصم على فترة»,
-- uploading the customer's notice; seen by the booking team, finance and the GM). The customer withholds from us and
-- sends US the notice — we never issue one. Additions only: no money function changes; a period is booked booking by
-- booking through the unchanged `booking_cust_wht_apply`.

-- 1. «العميل ده بيخصم دايمًا X%»
CREATE TABLE IF NOT EXISTS public.party_cust_wht (
  party_id uuid PRIMARY KEY REFERENCES public.parties(id) ON DELETE CASCADE,
  applies boolean NOT NULL DEFAULT false,
  rate numeric(5,2) NOT NULL DEFAULT 3 CHECK (rate IN (1, 3, 5)),
  updated_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.party_cust_wht ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.party_cust_wht FROM anon, authenticated;

-- the setting is the customer's own detail: it never stops «إلغاء العميل» (review 2026-12-05)
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.party_archive_blockers(uuid)'::regprocedure);
        a text := $q$'party_wht', 'email_party_prefs'$q$;
BEGIN
  IF position(a IN def) = 0 THEN RAISE EXCEPTION 'party_archive_blockers changed — not patched'; END IF;
  EXECUTE replace(def, a, $q$'party_wht', 'party_cust_wht', 'email_party_prefs'$q$);
END $do$;

-- 2. the customer's notice file on each withholding
ALTER TABLE public.cust_wht_entries ADD COLUMN IF NOT EXISTS notice_path text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION ops_private.customer_wht_detail(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE y text := to_char((now() AT TIME ZONE 'Africa/Cairo')::date, 'YYYY');
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'للحجوزات أو الحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'settings', coalesce((SELECT jsonb_build_object('applies', s.applies, 'rate', s.rate) FROM public.party_cust_wht s WHERE s.party_id = _party),
                         jsonb_build_object('applies', false, 'rate', 3)),
    'tax_id', coalesce((SELECT p.tax_id FROM public.parties p WHERE p.id = _party), ''),
    'total', coalesce((SELECT sum(e.amount) FROM public.cust_wht_entries e WHERE e.party_id = _party), 0),
    'gross', coalesce((SELECT sum(e.gross) FROM public.cust_wht_entries e WHERE e.party_id = _party), 0),
    'year_total', coalesce((SELECT sum(e.amount) FROM public.cust_wht_entries e WHERE e.party_id = _party AND to_char(e.doc_date, 'YYYY') = y), 0),
    'received', coalesce((SELECT sum(e.amount) FROM public.cust_wht_entries e WHERE e.party_id = _party AND e.notice_received), 0),
    'pending', coalesce((SELECT sum(e.amount) FROM public.cust_wht_entries e WHERE e.party_id = _party AND NOT e.notice_received), 0),
    'can_apply', ops_private.cust_wht_can(),
    'can_notice', ops_private.cust_wht_can() OR public.access_can('supplier_payments.create'),
    'entries', coalesce((SELECT jsonb_agg(jsonb_build_object(
        'id', e.id, 'date', e.doc_date, 'reservation_id', e.reservation_id, 'ref', r.ref,
        'start', ops_private.wht_start(e.reservation_id), 'gross', e.gross, 'base', e.base, 'rate', e.rate, 'amount', e.amount,
        'document', d.ref, 'notice_received', e.notice_received, 'notice_path', e.notice_path,
        'by', (SELECT pr.full_name FROM public.profiles pr WHERE pr.id = e.created_by)) ORDER BY e.doc_date DESC, e.created_at DESC)
      FROM public.cust_wht_entries e
      JOIN public.reservations r ON r.id = e.reservation_id
      JOIN public.fin_documents d ON d.id = e.document_id
      WHERE e.party_id = _party), '[]'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.customer_wht_settings_save(_party uuid, _applies boolean, _rate numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'للحجوزات أو الحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_rate, 0) NOT IN (1, 3, 5) THEN RAISE EXCEPTION 'النسبة 1 أو 3 أو 5%%' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party AND is_customer) THEN
    RAISE EXCEPTION 'العميل غير موجود' USING ERRCODE = '23503';
  END IF;
  INSERT INTO public.party_cust_wht(party_id, applies, rate, updated_by, updated_at)
  VALUES (_party, coalesce(_applies, false), _rate, auth.uid(), now())
  ON CONFLICT (party_id) DO UPDATE SET applies = excluded.applies, rate = excluded.rate, updated_by = excluded.updated_by, updated_at = now();
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'customer_wht_settings', 'parties', _party, jsonb_build_object('applies', coalesce(_applies, false), 'rate', _rate));
  RETURN jsonb_build_object('applies', coalesce(_applies, false), 'rate', _rate);
END $$;

-- 3. «خصم على فترة»: the customer's bookings whose service starts in the period, with what can still be withheld
CREATE OR REPLACE FUNCTION ops_private.customer_wht_period_preview(_party uuid, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.cust_wht_can() THEN RAISE EXCEPTION 'للحجوزات أو الحسابات' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _to IS NULL OR _to < _from THEN RAISE EXCEPTION 'الفترة مش صح' USING ERRCODE = '22023'; END IF;
  IF _to - _from > 400 THEN RAISE EXCEPTION 'الفترة أكتر من سنة' USING ERRCODE = '22023'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x ORDER BY x->>'start', x->>'ref') FROM (
    SELECT jsonb_build_object('reservation_id', r.id, 'ref', r.ref, 'start', ops_private.wht_start(r.id),
             'due', st.due, 'paid', st.paid, 'withheld_gross', st.withheld, 'owed', greatest(st.due - st.paid, 0),
             'gross', greatest(st.due - st.withheld, 0),
             'quote', jsonb_build_object('1', ops_private.wht_calc(greatest(st.due - st.withheld, 0), 1, true),
                                         '3', ops_private.wht_calc(greatest(st.due - st.withheld, 0), 3, true),
                                         '5', ops_private.wht_calc(greatest(st.due - st.withheld, 0), 5, true))) AS x
      FROM public.reservations r
      CROSS JOIN LATERAL ops_private.cust_wht_state(r.id) st
     WHERE r.customer_party_id = _party AND r.status NOT IN ('cancelled', 'draft')
       AND coalesce(ops_private.cancel_state(r.id), 'approved') = 'approved' 
       AND ops_private.wht_start(r.id) BETWEEN _from AND _to
       AND st.due > 0) q), '[]');
END $$;

-- 4. the customer's notice file (it also marks the notice as arrived)
CREATE OR REPLACE FUNCTION ops_private.cust_wht_notice_file_set(_entry uuid, _path text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE e public.cust_wht_entries; p text := btrim(coalesce(_path, ''));
BEGIN
  IF NOT (ops_private.cust_wht_can() OR public.access_can('supplier_payments.create')) THEN
    RAISE EXCEPTION 'للحجوزات أو الحسابات' USING ERRCODE = '42501';
  END IF;
  IF p <> '' AND split_part(p, '/', 1) <> _entry::text THEN RAISE EXCEPTION 'الملف مش بتاع الخصم ده' USING ERRCODE = '22023'; END IF;
  IF p <> '' AND NOT EXISTS (SELECT 1 FROM storage.objects o WHERE o.bucket_id = 'cust-wht-notices' AND o.name = p) THEN
    RAISE EXCEPTION 'الملف مش مرفوع' USING ERRCODE = '22023';
  END IF;
  UPDATE public.cust_wht_entries
     SET notice_path = p,
         notice_received = CASE WHEN p <> '' THEN true ELSE notice_received END,
         notice_marked_at = now(), notice_marked_by = auth.uid()
   WHERE id = _entry RETURNING * INTO e;
  IF e.id IS NULL THEN RAISE EXCEPTION 'الخصم غير موجود' USING ERRCODE = '23503'; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'cust_wht_notice_file', 'reservations', e.reservation_id, jsonb_build_object('entry', e.id, 'path', p));
  RETURN jsonb_build_object('id', e.id, 'notice_received', e.notice_received, 'notice_path', e.notice_path);
END $$;

-- private bucket {entry_id}/…: the booking team / finance upload, they and the GM read
INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('cust-wht-notices', 'cust-wht-notices', false, 10485760,
        ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'])
ON CONFLICT (id) DO NOTHING;
CREATE OR REPLACE FUNCTION ops_private.cust_wht_notice_ok(_name text, _write boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.cust_wht_entries e WHERE e.id::text = split_part(_name, '/', 1))
     AND (ops_private.cust_wht_can() OR public.access_can('supplier_payments.create')
          OR (NOT _write AND public.access_can('transfer_requests.approve')))
$$;
DROP POLICY IF EXISTS cust_wht_notices_upload ON storage.objects;
CREATE POLICY cust_wht_notices_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'cust-wht-notices' AND ops_private.cust_wht_notice_ok(name, true));
DROP POLICY IF EXISTS cust_wht_notices_read ON storage.objects;
CREATE POLICY cust_wht_notices_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'cust-wht-notices' AND ops_private.cust_wht_notice_ok(name, false));

-- public wrappers
CREATE OR REPLACE FUNCTION public.customer_wht_detail(_party uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_wht_detail(_party) $$;
CREATE OR REPLACE FUNCTION public.customer_wht_settings_save(_party uuid, _applies boolean, _rate numeric) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_wht_settings_save(_party, _applies, _rate) $$;
CREATE OR REPLACE FUNCTION public.customer_wht_period_preview(_party uuid, _from date, _to date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.customer_wht_period_preview(_party, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.cust_wht_notice_file_set(_entry uuid, _path text) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.cust_wht_notice_file_set(_entry, _path) $$;

REVOKE EXECUTE ON FUNCTION ops_private.customer_wht_detail(uuid), ops_private.customer_wht_settings_save(uuid, boolean, numeric),
  ops_private.customer_wht_period_preview(uuid, date, date), ops_private.cust_wht_notice_file_set(uuid, text),
  ops_private.cust_wht_notice_ok(text, boolean),
  public.customer_wht_detail(uuid), public.customer_wht_settings_save(uuid, boolean, numeric),
  public.customer_wht_period_preview(uuid, date, date), public.cust_wht_notice_file_set(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customer_wht_detail(uuid), ops_private.customer_wht_settings_save(uuid, boolean, numeric),
  ops_private.customer_wht_period_preview(uuid, date, date), ops_private.cust_wht_notice_file_set(uuid, text),
  ops_private.cust_wht_notice_ok(text, boolean),
  public.customer_wht_detail(uuid), public.customer_wht_settings_save(uuid, boolean, numeric),
  public.customer_wht_period_preview(uuid, date, date), public.cust_wht_notice_file_set(uuid, text) TO authenticated;
