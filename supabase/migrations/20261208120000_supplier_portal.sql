-- Supplier portal: a secure link to the supplier's statement of account (owner 2026-12-08: «create link جنب
-- أيكون الـ PDF … نفس المحتوى والأرقام اللي في كشف المورد PDF»). Additions only.
--
-- * The link shows a FIXED snapshot of the statement as the PDF draws it (`SupplierView`, built by the app with
--   the same code as the PDF). Its keys are checked against a whitelist, so nothing else (our selling price,
--   our profit, our customer) can ride in it.
-- * Only the token's sha256 is stored; the token is returned once, at creation.
-- * Anyone who may see the supplier's statement creates / revokes / replaces links and answers comments:
--   (statements.view or finance.view) and supplier_costs.view — the rule of party_statement_detail for a supplier.
-- * The supplier comments on the statement, a booking or a payment, with attachments (private bucket
--   `supplier-portal`, uploaded under p/{token}/… while the token is usable). Each new comment notifies the
--   link's creator + finance (receipts.create) + the GMs.
-- * No money is written anywhere.

CREATE TABLE public.supplier_portal_links (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  token_hash text NOT NULL UNIQUE,
  party_id uuid NOT NULL REFERENCES public.parties(id),
  currency text NOT NULL,
  period_from date,
  period_to date,
  snapshot jsonb NOT NULL,
  note text NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  revoked_at timestamptz,
  revoked_by uuid,
  revoke_reason text,
  replaced_by uuid REFERENCES public.supplier_portal_links(id),
  views integer NOT NULL DEFAULT 0,
  last_viewed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid NOT NULL DEFAULT auth.uid()
);
CREATE INDEX supplier_portal_links_party ON public.supplier_portal_links(party_id, created_at DESC);

CREATE TABLE public.supplier_portal_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  link_id uuid NOT NULL REFERENCES public.supplier_portal_links(id),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  parent_id uuid REFERENCES public.supplier_portal_comments(id),
  scope text NOT NULL DEFAULT 'statement' CHECK (scope IN ('statement', 'booking', 'payment')),
  ref text NOT NULL DEFAULT '',
  author text NOT NULL CHECK (author IN ('supplier', 'staff')),
  author_name text NOT NULL DEFAULT '',
  staff_id uuid,
  body text NOT NULL CHECK (length(btrim(body)) BETWEEN 1 AND 2000),
  files jsonb NOT NULL DEFAULT '[]',
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'review', 'replied', 'resolved', 'closed')),
  status_at timestamptz,
  status_by uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX supplier_portal_comments_link ON public.supplier_portal_comments(link_id, created_at);
CREATE INDEX supplier_portal_comments_party ON public.supplier_portal_comments(party_id, created_at DESC);

ALTER TABLE public.supplier_portal_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.supplier_portal_comments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.supplier_portal_links, public.supplier_portal_comments FROM anon, authenticated;

-- ---------------------------------------------------------------- helpers

CREATE OR REPLACE FUNCTION ops_private.sp_can() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.access_can('supplier_costs.view') AND (public.access_can('statements.view') OR public.access_can('finance.view')) $$;

CREATE OR REPLACE FUNCTION ops_private.sp_require() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT ops_private.sp_can() THEN
    RAISE EXCEPTION 'مش مسموح: لازم تكون بتشوف كشف حساب المورد' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_hash(_token text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public
AS $$ SELECT encode(extensions.digest(lower(btrim(coalesce(_token, ''))), 'sha256'), 'hex') $$;

/** every key in the snapshot must be one the statement paper uses (no selling price, profit or customer) */
CREATE OR REPLACE FUNCTION ops_private.sp_keys_ok(_j jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE k text; v jsonb;
  allowed text[] := ARRAY['v','key','number','party','name','code','kind','place','currency','period','from','to','issued',
    'standing','insurance','net','owesUs','weOwe','coming','comingRefs','bookings','register','n','ref','start','title',
    'service','checkIn','checkOut','roomType','meal','rooms','countWord','nights','total','paid','remaining','under',
    'totals','payments','date','type','desc','amount','refund','recon','opening','charged','openingDue','additions',
    'discounts','wht','closing','company','name_en','logo_path'];
BEGIN
  IF jsonb_typeof(_j) = 'object' THEN
    FOR k, v IN SELECT * FROM jsonb_each(_j) LOOP
      IF NOT k = ANY (allowed) OR NOT ops_private.sp_keys_ok(v) THEN RETURN false; END IF;
    END LOOP;
  ELSIF jsonb_typeof(_j) = 'array' THEN
    FOR v IN SELECT * FROM jsonb_array_elements(_j) LOOP
      IF NOT ops_private.sp_keys_ok(v) THEN RETURN false; END IF;
    END LOOP;
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_check_snapshot(_party uuid, _currency text, _snapshot jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;
BEGIN
  SELECT id, code, is_supplier INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL OR NOT p.is_supplier THEN RAISE EXCEPTION 'المورد مش موجود'; END IF;
  IF _snapshot IS NULL OR jsonb_typeof(_snapshot) <> 'object' OR (_snapshot->>'v') IS DISTINCT FROM '1' THEN
    RAISE EXCEPTION 'كشف الحساب مش مكتمل — افتح الكشف تاني';
  END IF;
  IF (_snapshot->'party'->>'code') IS DISTINCT FROM p.code OR (_snapshot->>'currency') IS DISTINCT FROM _currency THEN
    RAISE EXCEPTION 'الكشف مش بتاع المورد ده أو العملة دي';
  END IF;
  IF octet_length(_snapshot::text) > 3000000 THEN RAISE EXCEPTION 'الكشف كبير قوي — اختار فترة أقصر'; END IF;
  IF NOT ops_private.sp_keys_ok(_snapshot) THEN RAISE EXCEPTION 'الكشف فيه بيانات مش مسموح تطلع للمورد'; END IF;
END $$;

/** the usable link behind a token (not revoked, not expired), else NULL */
CREATE OR REPLACE FUNCTION ops_private.sp_link(_token text) RETURNS public.supplier_portal_links
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT l.* FROM public.supplier_portal_links l
   WHERE length(btrim(coalesce(_token, ''))) >= 32 AND l.token_hash = ops_private.sp_hash(_token)
     AND l.revoked_at IS NULL AND l.expires_at > now()
$$;

CREATE OR REPLACE FUNCTION ops_private.sp_insert(_party uuid, _currency text, _from date, _to date, _expires timestamptz,
  _snapshot jsonb, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tok text := encode(extensions.gen_random_bytes(24), 'hex'); nid uuid;
BEGIN
  IF _expires IS NULL OR _expires < now() + interval '1 hour' OR _expires > now() + interval '90 days' THEN
    RAISE EXCEPTION 'مدة اللينك من ساعة لحد 90 يوم';
  END IF;
  PERFORM ops_private.sp_check_snapshot(_party, _currency, _snapshot);
  INSERT INTO public.supplier_portal_links(token_hash, party_id, currency, period_from, period_to, snapshot, note, expires_at, created_by)
  VALUES (ops_private.sp_hash(tok), _party, _currency, _from, _to, _snapshot, left(coalesce(btrim(_note), ''), 300), _expires, auth.uid())
  RETURNING id INTO nid;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'supplier_portal_create', 'supplier_portal_links', nid,
          jsonb_build_object('party', _party, 'currency', _currency, 'expires_at', _expires));
  RETURN jsonb_build_object('id', nid, 'token', tok, 'expires_at', _expires);
END $$;

-- ---------------------------------------------------------------- staff

CREATE OR REPLACE FUNCTION ops_private.sp_create(_party uuid, _currency text, _from date, _to date, _expires timestamptz,
  _snapshot jsonb, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  RETURN ops_private.sp_insert(_party, _currency, _from, _to, _expires, _snapshot, _note);
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_revoke(_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  UPDATE public.supplier_portal_links
     SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(coalesce(btrim(_reason), ''), 300)
   WHERE id = _id AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'اللينك مش موجود أو اتلغى قبل كده'; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'supplier_portal_revoke', 'supplier_portal_links', _id, jsonb_build_object('reason', _reason));
END $$;

/** a new link (fresh token, current statement) in place of an old one; the old one stops at once */
CREATE OR REPLACE FUNCTION ops_private.sp_replace(_id uuid, _expires timestamptz, _snapshot jsonb, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.supplier_portal_links; r jsonb;
BEGIN
  PERFORM ops_private.sp_require();
  SELECT * INTO o FROM public.supplier_portal_links WHERE id = _id FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'اللينك مش موجود'; END IF;
  r := ops_private.sp_insert(o.party_id, o.currency, _from, _to, _expires, _snapshot, o.note);
  UPDATE public.supplier_portal_links
     SET revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, auth.uid()),
         revoke_reason = coalesce(revoke_reason, 'اتعمل لينك جديد مكانه'), replaced_by = (r->>'id')::uuid
   WHERE id = _id;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_links(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', l.id, 'currency', l.currency, 'from', l.period_from, 'to', l.period_to, 'note', l.note,
      'created_at', l.created_at, 'created_by', coalesce(p.full_name, ''), 'expires_at', l.expires_at,
      'revoked_at', l.revoked_at, 'revoke_reason', l.revoke_reason, 'replaced_by', l.replaced_by,
      'views', l.views, 'last_viewed_at', l.last_viewed_at,
      'state', CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' WHEN l.expires_at <= now() THEN 'expired' ELSE 'active' END,
      'closing', l.snapshot->'recon'->'closing',
      'open_comments', (SELECT count(*) FROM public.supplier_portal_comments c
                         WHERE c.link_id = l.id AND c.parent_id IS NULL AND c.status IN ('new', 'review'))
    ) ORDER BY l.created_at DESC)
    FROM public.supplier_portal_links l LEFT JOIN public.profiles p ON p.id = l.created_by
   WHERE l.party_id = _party), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_thread_json(_root uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'author', c.author, 'author_name', c.author_name,
           'body', c.body, 'files', c.files, 'created_at', c.created_at) ORDER BY c.created_at), '[]')
    FROM public.supplier_portal_comments c WHERE c.parent_id = _root
$$;

CREATE OR REPLACE FUNCTION ops_private.sp_comments(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'id', c.id, 'link_id', c.link_id, 'scope', c.scope, 'ref', c.ref, 'author_name', c.author_name, 'body', c.body,
      'files', c.files, 'status', c.status, 'status_at', c.status_at, 'created_at', c.created_at,
      'replies', ops_private.sp_thread_json(c.id)
    ) ORDER BY (c.status IN ('new', 'review')) DESC, c.created_at DESC)
    FROM public.supplier_portal_comments c WHERE c.party_id = _party AND c.parent_id IS NULL), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_reply(_comment uuid, _body text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.supplier_portal_comments; nid uuid;
BEGIN
  PERFORM ops_private.sp_require();
  SELECT * INTO r FROM public.supplier_portal_comments WHERE id = _comment AND parent_id IS NULL FOR UPDATE;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
  IF length(btrim(coalesce(_body, ''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'اكتب الرد (لحد 2000 حرف)'; END IF;
  INSERT INTO public.supplier_portal_comments(link_id, party_id, parent_id, scope, ref, author, author_name, staff_id, body)
  VALUES (r.link_id, r.party_id, r.id, r.scope, r.ref, 'staff', 'فريق الحسابات', auth.uid(), btrim(_body))
  RETURNING id INTO nid;
  UPDATE public.supplier_portal_comments SET status = 'replied', status_at = now(), status_by = auth.uid()
   WHERE id = r.id AND status IN ('new', 'review');
  RETURN nid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_set_status(_comment uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  IF _status NOT IN ('new', 'review', 'replied', 'resolved', 'closed') THEN RAISE EXCEPTION 'حالة مش معروفة'; END IF;
  UPDATE public.supplier_portal_comments SET status = _status, status_at = now(), status_by = auth.uid()
   WHERE id = _comment AND parent_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
END $$;

-- ---------------------------------------------------------------- supplier (anon, by token)

CREATE OR REPLACE FUNCTION ops_private.sp_view(_token text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.supplier_portal_links;
BEGIN
  l := ops_private.sp_link(_token);
  IF l.id IS NULL THEN RETURN jsonb_build_object('ok', false); END IF;
  UPDATE public.supplier_portal_links SET views = views + 1, last_viewed_at = now() WHERE id = l.id;
  RETURN jsonb_build_object(
    'ok', true, 'snapshot', l.snapshot, 'expires_at', l.expires_at, 'created_at', l.created_at,
    'comments', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', c.id, 'scope', c.scope, 'ref', c.ref, 'author_name', c.author_name,
               'body', c.body, 'files', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', f->>'name')), '[]')
                                           FROM jsonb_array_elements(c.files) f),
               'status', c.status, 'created_at', c.created_at, 'replies', ops_private.sp_thread_json(c.id))
             ORDER BY c.created_at DESC)
        FROM public.supplier_portal_comments c WHERE c.link_id = l.id AND c.parent_id IS NULL), '[]'));
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_comment(_token text, _scope text, _ref text, _body text, _name text,
  _parent uuid, _files jsonb) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE l public.supplier_portal_links; root public.supplier_portal_comments; nid uuid; f jsonb; pname text;
  fs jsonb := coalesce(_files, '[]'::jsonb);
BEGIN
  l := ops_private.sp_link(_token);
  IF l.id IS NULL THEN RAISE EXCEPTION 'اللينك انتهى أو اتلغى'; END IF;
  IF length(btrim(coalesce(_body, ''))) NOT BETWEEN 1 AND 2000 THEN RAISE EXCEPTION 'اكتب ملاحظتك (لحد 2000 حرف)'; END IF;
  IF (SELECT count(*) FROM public.supplier_portal_comments
       WHERE link_id = l.id AND author = 'supplier' AND created_at > now() - interval '1 hour') >= 20 THEN
    RAISE EXCEPTION 'ملاحظات كتير في وقت قصير — حاول بعد شوية';
  END IF;
  IF jsonb_typeof(fs) <> 'array' OR jsonb_array_length(fs) > 5 THEN RAISE EXCEPTION 'لحد 5 ملفات'; END IF;
  FOR f IN SELECT * FROM jsonb_array_elements(fs) LOOP
    IF NOT (f->>'path') LIKE 'p/' || lower(btrim(_token)) || '/%'
       OR NOT EXISTS (SELECT 1 FROM storage.objects WHERE bucket_id = 'supplier-portal' AND name = f->>'path') THEN
      RAISE EXCEPTION 'ملف مش مرفوع صح';
    END IF;
  END LOOP;
  IF _parent IS NOT NULL THEN
    SELECT * INTO root FROM public.supplier_portal_comments WHERE id = _parent AND link_id = l.id AND parent_id IS NULL FOR UPDATE;
    IF root.id IS NULL THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
  END IF;
  INSERT INTO public.supplier_portal_comments(link_id, party_id, parent_id, scope, ref, author, author_name, body, files)
  VALUES (l.id, l.party_id, root.id,
          CASE WHEN root.id IS NOT NULL THEN root.scope WHEN _scope IN ('booking', 'payment') THEN _scope ELSE 'statement' END,
          CASE WHEN root.id IS NOT NULL THEN root.ref ELSE left(coalesce(btrim(_ref), ''), 60) END,
          'supplier', left(coalesce(btrim(_name), ''), 80), btrim(_body),
          (SELECT coalesce(jsonb_agg(jsonb_build_object('path', x->>'path', 'name', left(coalesce(x->>'name', ''), 120),
                    'size', (x->>'size')::bigint, 'mime', left(coalesce(x->>'mime', ''), 80))), '[]')
             FROM jsonb_array_elements(fs) x))
  RETURNING id INTO nid;
  IF root.id IS NOT NULL THEN
    UPDATE public.supplier_portal_comments SET status = 'new', status_at = now(), status_by = NULL WHERE id = root.id;
  END IF;
  SELECT name INTO pname FROM public.parties WHERE id = l.party_id;
  PERFORM ops_private.notify(
    array_cat(array_cat(ARRAY[l.created_by], ops_private.perm_users('receipts.create')), ops_private.gm_users()),
    NULL, 'comment', 'ملاحظة من المورد ' || coalesce(pname, '') || ' على كشف الحساب',
    btrim(_body), '/suppliers?id=' || l.party_id || '&portal=1', NULL);
  RETURN jsonb_build_object('id', nid);
END $$;

-- storage: the supplier uploads under p/{token}/… while the token is usable; staff who see statements read
CREATE OR REPLACE FUNCTION public.supplier_portal_ok(_token text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$ SELECT ops_private.sp_link(_token) IS NOT NULL $$;

INSERT INTO storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
VALUES ('supplier-portal', 'supplier-portal', false, 10485760,
        ARRAY['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
ON CONFLICT (id) DO NOTHING;

CREATE POLICY supplier_portal_upload ON storage.objects FOR INSERT TO anon, authenticated
  WITH CHECK (bucket_id = 'supplier-portal' AND split_part(name, '/', 1) = 'p'
              AND public.supplier_portal_ok(split_part(name, '/', 2)));
CREATE POLICY supplier_portal_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'supplier-portal' AND ops_private.sp_can());

-- ---------------------------------------------------------------- public wrappers

CREATE OR REPLACE FUNCTION public.supplier_portal_create(_party uuid, _currency text, _from date, _to date,
  _expires_at timestamptz, _snapshot jsonb, _note text DEFAULT '') RETURNS jsonb LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.sp_create(_party, _currency, _from, _to, _expires_at, _snapshot, _note) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_revoke(_id uuid, _reason text DEFAULT '') RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.sp_revoke(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_replace(_id uuid, _expires_at timestamptz, _snapshot jsonb, _from date, _to date)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.sp_replace(_id, _expires_at, _snapshot, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_links(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.sp_links(_party) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_comments(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.sp_comments(_party) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_reply(_comment uuid, _body text) RETURNS uuid LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.sp_reply(_comment, _body) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_set_status(_comment uuid, _status text) RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.sp_set_status(_comment, _status) $$;
-- the supplier's two entry points run as owner (anon has no access to ops_private)
CREATE OR REPLACE FUNCTION public.supplier_portal_view(_token text) RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT ops_private.sp_view(_token) $$;
CREATE OR REPLACE FUNCTION public.supplier_portal_comment(_token text, _scope text, _ref text, _body text, _name text DEFAULT '',
  _parent uuid DEFAULT NULL, _files jsonb DEFAULT '[]') RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path = public
AS $$ SELECT ops_private.sp_comment(_token, _scope, _ref, _body, _name, _parent, _files) $$;

REVOKE ALL ON FUNCTION
  ops_private.sp_can(), ops_private.sp_require(), ops_private.sp_hash(text), ops_private.sp_keys_ok(jsonb),
  ops_private.sp_check_snapshot(uuid, text, jsonb), ops_private.sp_link(text),
  ops_private.sp_insert(uuid, text, date, date, timestamptz, jsonb, text),
  ops_private.sp_create(uuid, text, date, date, timestamptz, jsonb, text), ops_private.sp_revoke(uuid, text),
  ops_private.sp_replace(uuid, timestamptz, jsonb, date, date), ops_private.sp_links(uuid), ops_private.sp_thread_json(uuid),
  ops_private.sp_comments(uuid), ops_private.sp_reply(uuid, text), ops_private.sp_set_status(uuid, text),
  ops_private.sp_view(text), ops_private.sp_comment(text, text, text, text, text, uuid, jsonb),
  public.supplier_portal_ok(text),
  public.supplier_portal_create(uuid, text, date, date, timestamptz, jsonb, text), public.supplier_portal_revoke(uuid, text),
  public.supplier_portal_replace(uuid, timestamptz, jsonb, date, date), public.supplier_portal_links(uuid),
  public.supplier_portal_comments(uuid), public.supplier_portal_reply(uuid, text), public.supplier_portal_set_status(uuid, text),
  public.supplier_portal_view(text), public.supplier_portal_comment(text, text, text, text, text, uuid, jsonb)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  ops_private.sp_can(), ops_private.sp_create(uuid, text, date, date, timestamptz, jsonb, text), ops_private.sp_revoke(uuid, text),
  ops_private.sp_replace(uuid, timestamptz, jsonb, date, date), ops_private.sp_links(uuid), ops_private.sp_comments(uuid),
  ops_private.sp_reply(uuid, text), ops_private.sp_set_status(uuid, text),
  public.supplier_portal_create(uuid, text, date, date, timestamptz, jsonb, text), public.supplier_portal_revoke(uuid, text),
  public.supplier_portal_replace(uuid, timestamptz, jsonb, date, date), public.supplier_portal_links(uuid),
  public.supplier_portal_comments(uuid), public.supplier_portal_reply(uuid, text), public.supplier_portal_set_status(uuid, text)
TO authenticated;
GRANT EXECUTE ON FUNCTION public.supplier_portal_ok(text), public.supplier_portal_view(text),
  public.supplier_portal_comment(text, text, text, text, text, uuid, jsonb) TO anon, authenticated;
