-- Requirements and booking documents (المتطلبات والمستندات).
--  • Contracting lists what a service needs from the customer, per service kind (visa also per
--    country) and extra per supplier / hotel: service_requirements (label, per person or per booking).
--  • The booking file shows a checklist (requirement × traveller); the team uploads into the private
--    «booking-docs» bucket at {reservation_id}/… and registers it in reservation_documents.
--  • The supplier's answer (visa, e-ticket, confirmation letter) is a document of kind 'result';
--    visas and flights can only be confirmed with one.
CREATE TABLE public.service_requirements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind text NOT NULL CHECK (kind IN ('hotel','flight','visa','transport','umrah','hajj','other')),
  country text NOT NULL DEFAULT '',
  party_id uuid REFERENCES public.parties(id),
  accommodation_id uuid REFERENCES public.accommodations(id),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 2 AND 120),
  per text NOT NULL DEFAULT 'person' CHECK (per IN ('person','booking')),
  required boolean NOT NULL DEFAULT true,
  hint text NOT NULL DEFAULT '',
  sort_no int NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  CONSTRAINT service_requirements_scope CHECK (party_id IS NULL OR accommodation_id IS NULL)
);
COMMENT ON TABLE public.service_requirements IS 'What a service needs from the customer (per kind/country, plus supplier or hotel extras); saved by public.service_requirement_save.';
CREATE TRIGGER md_stamp BEFORE INSERT OR UPDATE ON public.service_requirements FOR EACH ROW EXECUTE FUNCTION md_private.stamp();
CREATE TRIGGER md_audit AFTER INSERT OR UPDATE ON public.service_requirements FOR EACH ROW EXECUTE FUNCTION md_private.audit();
ALTER TABLE public.service_requirements ENABLE ROW LEVEL SECURITY;
CREATE POLICY sr_read ON public.service_requirements FOR SELECT TO authenticated USING (public.access_can('workspace.view'));
REVOKE INSERT, UPDATE, DELETE ON public.service_requirements FROM anon, authenticated;
GRANT SELECT ON public.service_requirements TO authenticated;

CREATE TABLE public.reservation_documents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  requirement_id uuid REFERENCES public.service_requirements(id),
  doc_kind text NOT NULL DEFAULT 'requirement' CHECK (doc_kind IN ('requirement','result','other')),
  label text NOT NULL DEFAULT '',
  guest_no int NOT NULL DEFAULT 0,
  guest_name text NOT NULL DEFAULT '',
  storage_path text NOT NULL,
  file_name text NOT NULL DEFAULT '',
  mime text NOT NULL DEFAULT '',
  size_bytes bigint NOT NULL DEFAULT 0,
  via text NOT NULL DEFAULT 'staff' CHECK (via IN ('staff','supplier')),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  removed_at timestamptz,
  removed_by uuid
);
CREATE INDEX reservation_documents_res_idx ON public.reservation_documents(reservation_id) WHERE is_active;
COMMENT ON TABLE public.reservation_documents IS 'Files of a booking (customer papers, supplier result); written only by public.booking_doc_* RPCs; never deleted (is_active).';
ALTER TABLE public.reservation_documents ENABLE ROW LEVEL SECURITY;
CREATE POLICY rd_read ON public.reservation_documents FOR SELECT TO authenticated USING (ops_private.hb_can_view());
REVOKE INSERT, UPDATE, DELETE ON public.reservation_documents FROM anon, authenticated;
GRANT SELECT ON public.reservation_documents TO authenticated;

INSERT INTO storage.buckets(id, name, public, file_size_limit)
VALUES ('booking-docs', 'booking-docs', false, 15728640)
ON CONFLICT (id) DO NOTHING;
CREATE POLICY booking_docs_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'booking-docs' AND ops_private.hb_can_view());
CREATE POLICY booking_docs_upload ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'booking-docs' AND (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')));

-- ------------------------------------------------------------------ requirements
CREATE OR REPLACE FUNCTION ops_private.req_json(r public.service_requirements)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT jsonb_build_object('id', r.id, 'kind', r.kind, 'country', r.country, 'party_id', r.party_id,
    'accommodation_id', r.accommodation_id, 'label', r.label, 'per', r.per, 'required', r.required,
    'hint', r.hint, 'sort_no', r.sort_no)
$$;

/** Contracting: replaces the requirement list of one scope (kind[+country], or a supplier, or a hotel). */
CREATE OR REPLACE FUNCTION ops_private.req_save(_scope jsonb, _items jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE k text := _scope->>'kind'; c text := btrim(coalesce(_scope->>'country', ''));
        pty uuid := nullif(_scope->>'party_id', '')::uuid; acc uuid := nullif(_scope->>'accommodation_id', '')::uuid;
        it jsonb; i int := 0; keep uuid[] := '{}'; rid uuid;
BEGIN
  IF NOT (public.access_can('hotels.manage') OR public.access_can('rates.manage') OR public.access_can('suppliers.edit')) THEN
    RAISE EXCEPTION 'المتطلبات للتعاقدات' USING ERRCODE = '42501';
  END IF;
  IF acc IS NOT NULL THEN k := 'hotel'; END IF;
  IF k IS NULL OR k NOT IN ('hotel','flight','visa','transport','umrah','hajj','other') THEN
    RAISE EXCEPTION 'اختار نوع الخدمة' USING ERRCODE = '22023';
  END IF;
  IF pty IS NOT NULL AND acc IS NOT NULL THEN RAISE EXCEPTION 'مورد أو فندق، مش الاتنين' USING ERRCODE = '22023'; END IF;
  IF jsonb_typeof(_items) <> 'array' OR jsonb_array_length(_items) > 30 THEN
    RAISE EXCEPTION 'قائمة المتطلبات غير صحيحة' USING ERRCODE = '22023';
  END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    CONTINUE WHEN length(btrim(coalesce(it->>'label', ''))) < 2;
    i := i + 1;
    rid := nullif(it->>'id', '')::uuid;
    IF rid IS NOT NULL AND EXISTS (SELECT 1 FROM public.service_requirements WHERE id = rid AND kind = k AND country = c
                                    AND party_id IS NOT DISTINCT FROM pty AND accommodation_id IS NOT DISTINCT FROM acc) THEN
      UPDATE public.service_requirements SET label = left(btrim(it->>'label'), 120),
             per = CASE WHEN it->>'per' = 'booking' THEN 'booking' ELSE 'person' END,
             required = coalesce((it->>'required')::boolean, true), hint = left(btrim(coalesce(it->>'hint', '')), 300),
             sort_no = i, is_active = true
       WHERE id = rid;
    ELSE
      INSERT INTO public.service_requirements(kind, country, party_id, accommodation_id, label, per, required, hint, sort_no)
      VALUES (k, c, pty, acc, left(btrim(it->>'label'), 120), CASE WHEN it->>'per' = 'booking' THEN 'booking' ELSE 'person' END,
              coalesce((it->>'required')::boolean, true), left(btrim(coalesce(it->>'hint', '')), 300), i)
      RETURNING id INTO rid;
    END IF;
    keep := keep || rid;
  END LOOP;
  UPDATE public.service_requirements SET is_active = false
   WHERE kind = k AND country = c AND party_id IS NOT DISTINCT FROM pty AND accommodation_id IS NOT DISTINCT FROM acc
     AND is_active AND NOT (id = ANY(keep));
  RETURN (SELECT coalesce(jsonb_agg(ops_private.req_json(r) ORDER BY r.sort_no), '[]') FROM public.service_requirements r WHERE r.id = ANY(keep));
END $$;

/** Every requirement list (contracting screens). */
CREATE OR REPLACE FUNCTION ops_private.req_list()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('workspace.view') THEN RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(ops_private.req_json(r) ORDER BY r.kind, r.country, r.sort_no), '[]')
          FROM public.service_requirements r WHERE r.is_active);
END $$;

/** The requirements that apply to one booking (kind, visa country, its supplier or hotel). */
CREATE OR REPLACE FUNCTION ops_private.res_requirements(_reservation uuid)
RETURNS SETOF public.service_requirements LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; s public.reservation_stays; e public.reservation_extras; k text; ctry text := ''; sup uuid; acc uuid;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.stay_id IS NOT NULL THEN
    SELECT * INTO s FROM public.reservation_stays WHERE id = b.stay_id;
    k := 'hotel'; sup := s.supplier_party_id; acc := s.accommodation_id;
  ELSE
    SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
    k := e.service_kind; sup := e.supplier_party_id; ctry := btrim(coalesce(e.details->>'country', ''));
    IF k NOT IN ('hotel','flight','visa','transport','umrah','hajj','other') THEN k := 'other'; END IF;
  END IF;
  RETURN QUERY SELECT r.* FROM public.service_requirements r
   WHERE r.is_active AND r.kind = k
     AND (r.country = '' OR (ctry <> '' AND (ctry ILIKE '%' || r.country || '%' OR r.country ILIKE '%' || ctry || '%')))
     AND (r.party_id IS NULL OR r.party_id = sup)
     AND (r.accommodation_id IS NULL OR r.accommodation_id = acc)
   ORDER BY (r.party_id IS NOT NULL OR r.accommodation_id IS NOT NULL), r.country <> '' , r.sort_no;
END $$;

/** The travellers of a booking for per-person papers: seat/ticket names for services, guests for hotels. */
CREATE OR REPLACE FUNCTION ops_private.res_people(_reservation uuid)
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE
    WHEN b.extra_id IS NOT NULL THEN coalesce((SELECT array_remove(e.guest_names, '') FROM public.reservation_extras e WHERE e.id = b.extra_id), '{}')
    ELSE coalesce((SELECT array_agg(g.full_name ORDER BY g.sort_no = 0, g.room_type_id, g.room_no, g.sort_no, g.created_at)
                   FROM public.reservation_guests g WHERE g.reservation_id = _reservation AND btrim(g.full_name) <> ''), '{}') END
  FROM public.hotel_bookings b WHERE b.reservation_id = _reservation
$$;

/** Checklist + files of a booking. */
CREATE OR REPLACE FUNCTION ops_private.booking_docs(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE people text[]; items jsonb := '[]'; r public.service_requirements; i int; need int := 0; have int := 0; ok boolean;
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501'; END IF;
  people := ops_private.res_people(_reservation);
  FOR r IN SELECT * FROM ops_private.res_requirements(_reservation) LOOP
    IF r.per = 'booking' THEN
      ok := EXISTS (SELECT 1 FROM public.reservation_documents d WHERE d.reservation_id = _reservation AND d.is_active AND d.requirement_id = r.id);
      items := items || jsonb_build_array(ops_private.req_json(r) || jsonb_build_object('guest_no', 0, 'guest_name', '', 'done', ok));
      IF r.required THEN need := need + 1; have := have + ok::int; END IF;
    ELSE
      FOR i IN 1 .. greatest(cardinality(people), 1) LOOP
        ok := EXISTS (SELECT 1 FROM public.reservation_documents d WHERE d.reservation_id = _reservation AND d.is_active
                        AND d.requirement_id = r.id AND d.guest_no = i);
        items := items || jsonb_build_array(ops_private.req_json(r) || jsonb_build_object('guest_no', i,
                   'guest_name', coalesce(people[i], 'مسافر ' || i), 'done', ok));
        IF r.required THEN need := need + 1; have := have + ok::int; END IF;
      END LOOP;
    END IF;
  END LOOP;
  RETURN jsonb_build_object(
    'people', to_jsonb(people), 'items', items, 'need', need, 'have', have,
    'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id, 'requirement_id', d.requirement_id, 'doc_kind', d.doc_kind,
                 'label', d.label, 'guest_no', d.guest_no, 'guest_name', d.guest_name, 'path', d.storage_path,
                 'file_name', d.file_name, 'mime', d.mime, 'size', d.size_bytes, 'via', d.via,
                 'by', coalesce(p.full_name, CASE WHEN d.via = 'supplier' THEN 'المورد' END), 'at', d.created_at) ORDER BY d.created_at), '[]')
              FROM public.reservation_documents d LEFT JOIN public.profiles p ON p.id = d.created_by
              WHERE d.reservation_id = _reservation AND d.is_active));
END $$;

CREATE OR REPLACE FUNCTION ops_private.booking_doc_add(_reservation uuid, _p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE path text := btrim(coalesce(_p->>'path', '')); req uuid := nullif(_p->>'requirement_id', '')::uuid;
        kind text := coalesce(nullif(_p->>'doc_kind', ''), 'requirement'); gno int := coalesce(nullif(_p->>'guest_no', '')::int, 0);
        lbl text; did uuid; people text[];
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'رفع المستندات لفريق الحجوزات' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = _reservation) THEN
    RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503';
  END IF;
  IF path NOT LIKE _reservation::text || '/%' OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'booking-docs' AND name = path) THEN
    RAISE EXCEPTION 'الملف مش موجود؛ ارفعه تاني' USING ERRCODE = '23514';
  END IF;
  IF kind NOT IN ('requirement','result','other') THEN RAISE EXCEPTION 'نوع المستند غير صحيح' USING ERRCODE = '22023'; END IF;
  IF req IS NOT NULL AND NOT EXISTS (SELECT 1 FROM ops_private.res_requirements(_reservation) x WHERE x.id = req) THEN
    RAISE EXCEPTION 'المطلوب ده مش تبع الحجز' USING ERRCODE = '23514';
  END IF;
  people := ops_private.res_people(_reservation);
  lbl := coalesce((SELECT label FROM public.service_requirements WHERE id = req), left(btrim(coalesce(_p->>'label', '')), 120));
  IF req IS NOT NULL THEN
    UPDATE public.reservation_documents SET is_active = false, removed_at = now(), removed_by = auth.uid()
     WHERE reservation_id = _reservation AND requirement_id = req AND guest_no = gno AND is_active;
  END IF;
  INSERT INTO public.reservation_documents(reservation_id, requirement_id, doc_kind, label, guest_no, guest_name, storage_path,
                                           file_name, mime, size_bytes)
  VALUES (_reservation, req, kind, lbl, gno, coalesce(CASE WHEN gno > 0 THEN people[gno] END, left(btrim(coalesce(_p->>'guest_name', '')), 120), ''),
          path, left(coalesce(_p->>'file_name', ''), 200), left(coalesce(_p->>'mime', ''), 100), coalesce(nullif(_p->>'size', '')::bigint, 0))
  RETURNING id INTO did;
  PERFORM ops_private.res_event(_reservation, CASE WHEN kind = 'result' THEN 'result_uploaded' ELSE 'document_uploaded' END, NULL, NULL, '',
    jsonb_build_object('label', lbl, 'guest', coalesce(CASE WHEN gno > 0 THEN people[gno] END, '')));
  RETURN did;
END $$;

CREATE OR REPLACE FUNCTION ops_private.booking_doc_remove(_doc uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.reservation_documents;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501';
  END IF;
  UPDATE public.reservation_documents SET is_active = false, removed_at = now(), removed_by = auth.uid()
   WHERE id = _doc AND is_active RETURNING * INTO d;
  IF d.id IS NULL THEN RAISE EXCEPTION 'المستند غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM ops_private.res_event(d.reservation_id, 'document_removed', NULL, NULL, '', jsonb_build_object('label', d.label, 'guest', d.guest_name));
END $$;

-- ------------------------------------------------------------------ confirmation needs proof (visa, flight)
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_hotel_confirm(uuid,text)'::regprocedure);
  nw := replace(src, $a$  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'confirmed'$a$,
    $a$  IF b.kind = 'service' AND EXISTS (SELECT 1 FROM public.reservation_extras x WHERE x.id = b.extra_id AND x.service_kind IN ('visa','flight'))
     AND NOT EXISTS (SELECT 1 FROM public.reservation_documents d WHERE d.reservation_id = _reservation AND d.is_active AND d.doc_kind = 'result') THEN
    RAISE EXCEPTION '%', CASE WHEN (SELECT service_kind FROM public.reservation_extras WHERE id = b.extra_id) = 'visa'
                              THEN 'ارفع التأشيرة اللي وصلت من الشركة قبل التأكيد' ELSE 'ارفع التذكرة اللي وصلت من الشركة قبل التأكيد' END
      USING ERRCODE = '23514';
  END IF;
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'confirmed'$a$);
  IF nw = src THEN RAISE EXCEPTION 'confirm patch failed'; END IF;
  EXECUTE nw;

  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$    'payment_plan', ops_private.pay_plan_json(r.id),$a$,
                     $a$    'payment_plan', ops_private.pay_plan_json(r.id),
    'docs', ops_private.booking_docs(r.id),$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail patch failed'; END IF;
  EXECUTE nw;
END $patch$;

-- ------------------------------------------------------------------ wrappers
CREATE OR REPLACE FUNCTION public.service_requirement_save(_scope jsonb, _items jsonb) RETURNS jsonb LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.req_save(_scope, _items) $$;
CREATE OR REPLACE FUNCTION public.service_requirements_list() RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.req_list() $$;
CREATE OR REPLACE FUNCTION public.booking_docs(_reservation uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.booking_docs(_reservation) $$;
CREATE OR REPLACE FUNCTION public.booking_doc_add(_reservation uuid, _p jsonb) RETURNS uuid LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.booking_doc_add(_reservation, _p) $$;
CREATE OR REPLACE FUNCTION public.booking_doc_remove(_doc uuid) RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.booking_doc_remove(_doc) $$;
REVOKE ALL ON FUNCTION ops_private.req_save(jsonb, jsonb), ops_private.req_list(), ops_private.res_requirements(uuid),
  ops_private.res_people(uuid), ops_private.booking_docs(uuid), ops_private.booking_doc_add(uuid, jsonb), ops_private.booking_doc_remove(uuid),
  public.service_requirement_save(jsonb, jsonb), public.service_requirements_list(), public.booking_docs(uuid),
  public.booking_doc_add(uuid, jsonb), public.booking_doc_remove(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.req_save(jsonb, jsonb), ops_private.req_list(), ops_private.booking_docs(uuid),
  ops_private.booking_doc_add(uuid, jsonb), ops_private.booking_doc_remove(uuid),
  public.service_requirement_save(jsonb, jsonb), public.service_requirements_list(), public.booking_docs(uuid),
  public.booking_doc_add(uuid, jsonb), public.booking_doc_remove(uuid) TO authenticated;

-- starting lists (contracting edits them on «موردو الخدمات»)
INSERT INTO public.service_requirements(kind, label, per, sort_no) VALUES
  ('visa', 'صورة جواز السفر', 'person', 1), ('visa', 'صورة شخصية خلفية بيضاء', 'person', 2),
  ('flight', 'صورة جواز السفر', 'person', 1),
  ('umrah', 'صورة جواز السفر', 'person', 1), ('umrah', 'صورة شخصية خلفية بيضاء', 'person', 2),
  ('hajj', 'صورة جواز السفر', 'person', 1), ('hajj', 'صورة شخصية خلفية بيضاء', 'person', 2);
