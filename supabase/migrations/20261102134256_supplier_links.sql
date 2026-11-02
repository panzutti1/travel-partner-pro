-- Supplier link (لينك المورد): the booking team gets a private link per booking and sends it with the
-- request file. The hotel / supplier opens it without an account, sees the request (no prices), and
-- uploads the answer (visa, tickets, confirmation letter) with the confirmation number — the booking
-- is then confirmed from the supplier's side. Links expire (60 days) and stop when the booking is cancelled.
CREATE TABLE public.supplier_links (
  token text PRIMARY KEY CHECK (token ~ '^[0-9a-f]{48}$'),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '60 days',
  revoked_at timestamptz,
  opened_at timestamptz,
  submitted_at timestamptz
);
CREATE INDEX supplier_links_res_idx ON public.supplier_links(reservation_id);
COMMENT ON TABLE public.supplier_links IS 'Private links for suppliers to see a request and upload the answer; used only through public.supplier_link_* functions.';
ALTER TABLE public.supplier_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_links FROM anon, authenticated;

/** The booking behind a usable token (not expired, not revoked, booking not cancelled), else NULL. */
CREATE OR REPLACE FUNCTION ops_private.link_res(_token text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.reservation_id FROM public.supplier_links l JOIN public.hotel_bookings b ON b.reservation_id = l.reservation_id
  WHERE l.token = lower(btrim(coalesce(_token, ''))) AND l.revoked_at IS NULL AND l.expires_at > now() AND b.stage <> 'cancelled'
$$;
REVOKE ALL ON FUNCTION ops_private.link_res(text) FROM PUBLIC, anon;
/** For the storage policy (anon has no access to ops_private): is this token usable? */
CREATE OR REPLACE FUNCTION public.supplier_link_ok(_token text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT ops_private.link_res(_token) IS NOT NULL
$$;
REVOKE ALL ON FUNCTION public.supplier_link_ok(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.supplier_link_ok(text) TO anon, authenticated;

/** Staff: the booking's active link (made on first use). */
CREATE OR REPLACE FUNCTION ops_private.link_get(_reservation uuid)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE t text;
BEGIN
  PERFORM ops_private.hb_require();
  IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation AND stage <> 'cancelled') THEN
    RAISE EXCEPTION 'الحجز غير موجود أو ملغي' USING ERRCODE = '23503';
  END IF;
  SELECT token INTO t FROM public.supplier_links
   WHERE reservation_id = _reservation AND revoked_at IS NULL AND expires_at > now() + interval '7 days'
   ORDER BY created_at DESC LIMIT 1;
  IF t IS NULL THEN
    t := encode(extensions.gen_random_bytes(24), 'hex');
    INSERT INTO public.supplier_links(token, reservation_id) VALUES (t, _reservation);
    PERFORM ops_private.res_event(_reservation, 'supplier_link', NULL, NULL, '', '{}');
  END IF;
  RETURN t;
END $$;

/** Supplier (no login): the request, without prices or costs. */
CREATE OR REPLACE FUNCTION ops_private.link_view(_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE rid uuid := ops_private.link_res(_token); b public.hotel_bookings; s public.reservation_stays; e public.reservation_extras;
        r public.reservations; c public.company_profile;
BEGIN
  IF rid IS NULL THEN RAISE EXCEPTION 'اللينك ده مش شغال (انتهى أو اتلغى)' USING ERRCODE = '42501'; END IF;
  UPDATE public.supplier_links SET opened_at = coalesce(opened_at, now()) WHERE token = lower(btrim(_token));
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = rid;
  SELECT * INTO r FROM public.reservations WHERE id = rid;
  SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
  SELECT * INTO c FROM public.company_profile LIMIT 1;
  RETURN jsonb_build_object(
    'ref', r.ref, 'stage', b.stage, 'kind', b.kind,
    'company', jsonb_build_object('name', c.name, 'phone', c.phone, 'whatsapp', c.whatsapp, 'logo_path', c.logo_path, 'brand_color', c.brand_color),
    'supplier', coalesce((SELECT name FROM public.parties WHERE id = coalesce(e.supplier_party_id, s.supplier_party_id)), ''),
    'hotel', CASE WHEN s.id IS NOT NULL THEN (SELECT name FROM public.accommodations WHERE id = s.accommodation_id) END,
    'service', CASE WHEN e.id IS NOT NULL THEN jsonb_build_object('kind', e.service_kind, 'title', e.description, 'date', e.service_date,
                 'details', e.details - 'seat_price' - 'seat_cost' - 'seat_sell' - 'agreed_sell', 'persons', e.persons) END,
    'check_in', coalesce(s.check_in, e.service_date), 'check_out', coalesce(s.check_out, e.service_date),
    'meal_plan', coalesce(s.meal_plan, ''),
    'rooms', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', t.name_ar, 'qty', rm.qty, 'guest_names', to_jsonb(rm.guest_names),
                'child_ages', rm.child_ages) ORDER BY t.sort_order), '[]')
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id WHERE rm.stay_id = s.id),
    'people', to_jsonb(ops_private.res_people(rid)),
    'confirmation_no', coalesce(nullif(s.hotel_confirmation_no, ''), e.confirmation_no, ''),
    'answers', (SELECT coalesce(jsonb_agg(jsonb_build_object('label', d.label, 'file_name', d.file_name, 'at', d.created_at) ORDER BY d.created_at), '[]')
                FROM public.reservation_documents d WHERE d.reservation_id = rid AND d.is_active AND d.doc_kind = 'result'));
END $$;

/** Supplier (no login): the uploaded answer + confirmation number; confirms the booking when it waits for it. */
CREATE OR REPLACE FUNCTION ops_private.link_submit(_token text, _confirmation_no text, _files jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tok text := lower(btrim(coalesce(_token, ''))); rid uuid := ops_private.link_res(_token); f jsonb; n int := 0;
        b public.hotel_bookings; kind text; conf text := left(btrim(coalesce(_confirmation_no, '')), 80); confirmed boolean := false;
BEGIN
  IF rid IS NULL THEN RAISE EXCEPTION 'اللينك ده مش شغال (انتهى أو اتلغى)' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(_files) <> 'array' OR jsonb_array_length(_files) > 20 THEN RAISE EXCEPTION 'الملفات غير صحيحة' USING ERRCODE = '22023'; END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = rid;
  SELECT service_kind INTO kind FROM public.reservation_extras WHERE id = b.extra_id;
  FOR f IN SELECT value FROM jsonb_array_elements(_files) LOOP
    IF coalesce(f->>'path', '') NOT LIKE 's/' || tok || '/%'
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'booking-docs' AND name = f->>'path') THEN
      RAISE EXCEPTION 'ملف مش مرفوع؛ ارفعه تاني' USING ERRCODE = '23514';
    END IF;
    INSERT INTO public.reservation_documents(reservation_id, doc_kind, label, storage_path, file_name, mime, size_bytes, via, created_by)
    VALUES (rid, 'result', CASE kind WHEN 'visa' THEN 'التأشيرة' WHEN 'flight' THEN 'التذكرة' ELSE 'تأكيد المورد' END,
            f->>'path', left(coalesce(f->>'file_name', ''), 200), left(coalesce(f->>'mime', ''), 100),
            coalesce(nullif(f->>'size', '')::bigint, 0), 'supplier', NULL);
    n := n + 1;
  END LOOP;
  IF n = 0 AND conf = '' THEN RAISE EXCEPTION 'ارفع ملف أو اكتب رقم التأكيد' USING ERRCODE = '22023'; END IF;
  UPDATE public.supplier_links SET submitted_at = now() WHERE token = tok;
  PERFORM ops_private.res_event(rid, 'supplier_answered', NULL, NULL, left(btrim(coalesce(_note, '')), 500),
    jsonb_build_object('files', n, 'confirmation_no', conf));
  IF b.stage = 'hotel_confirmation' AND (conf <> '' OR n > 0) THEN
    PERFORM set_config('vx.supplier_link', 'on', true);
    PERFORM ops_private.hb_hotel_confirm(rid, CASE WHEN conf <> '' THEN conf ELSE 'من المورد' END);
    PERFORM set_config('vx.supplier_link', 'off', true);
    confirmed := true;
  END IF;
  RETURN jsonb_build_object('files', n, 'confirmed', confirmed);
END $$;

-- the supplier's confirmation passes the booking team's permission check inside link_submit only
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_require()'::regprocedure);
  nw := replace(src, $a$IF NOT public.access_can('hotel_bookings.manage') THEN$a$,
                     $a$IF NOT (public.access_can('hotel_bookings.manage') OR coalesce(current_setting('vx.supplier_link', true), '') = 'on') THEN$a$);
  IF nw = src THEN RAISE EXCEPTION 'hb_require patch failed'; END IF;
  EXECUTE nw;
END $patch$;

-- suppliers upload into s/{token}/… while the token is usable
CREATE POLICY booking_docs_supplier_upload ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'booking-docs' AND split_part(name, '/', 1) = 's'
              AND public.supplier_link_ok(split_part(name, '/', 2)));

CREATE OR REPLACE FUNCTION public.supplier_link_get(_reservation uuid) RETURNS text LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.link_get(_reservation) $$;
-- the two supplier entry points run as owner (anon has no access to ops_private)
CREATE OR REPLACE FUNCTION public.supplier_link_view(_token text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT ops_private.link_view(_token) $$;
CREATE OR REPLACE FUNCTION public.supplier_link_submit(_token text, _confirmation_no text, _files jsonb, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$ SELECT ops_private.link_submit(_token, _confirmation_no, _files, _note) $$;
REVOKE ALL ON FUNCTION ops_private.link_get(uuid), ops_private.link_view(text), ops_private.link_submit(text, text, jsonb, text),
  public.supplier_link_get(uuid), public.supplier_link_view(text), public.supplier_link_submit(text, text, jsonb, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.link_get(uuid), public.supplier_link_get(uuid) TO authenticated;
REVOKE ALL ON FUNCTION ops_private.link_view(text), ops_private.link_submit(text, text, jsonb, text) FROM anon, authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_link_view(text), public.supplier_link_submit(text, text, jsonb, text) TO anon, authenticated;
