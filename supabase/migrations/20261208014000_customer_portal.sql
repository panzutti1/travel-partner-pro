-- Customer portal: the supplier portal's secure link, for customers (owner 2026-12-08: «نفس الشغل … لكل العملاء …
-- بنفس التصميم»). Additions, plus four replaced functions that now tell the two sides apart:
--
-- * `supplier_portal_links.side` ('supplier' | 'customer'; every existing link is a supplier's).
-- * The customer's snapshot is the customer statement as the app draws it (`CustomerView`): selling prices only,
--   checked against its own whitelist (`cp_keys_ok`) — no cost, supplier or profit key can ride in it.
-- * Staff: anyone who may see the customer's statement (statements.view or finance.view — the rule of
--   party_statement_detail for a customer) creates / revokes / replaces links and answers his comments
--   (`customer_portal_*`).
-- * The customer opens the same /p/{token} page (`supplier_portal_view`, unchanged) and comments through
--   `supplier_portal_comment`, which now names a customer as one and points the notification to his page.
-- * `sp_links` / `sp_comments` list a supplier's own links only (a party may be both).
-- * No money is written anywhere.

ALTER TABLE public.supplier_portal_links
  ADD COLUMN side text NOT NULL DEFAULT 'supplier' CHECK (side IN ('supplier', 'customer'));
CREATE INDEX supplier_portal_links_party_side ON public.supplier_portal_links(party_id, side, created_at DESC);

-- ---------------------------------------------------------------- helpers

CREATE OR REPLACE FUNCTION ops_private.cp_can() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$ SELECT public.access_can('statements.view') OR public.access_can('finance.view') $$;

CREATE OR REPLACE FUNCTION ops_private.cp_require() RETURNS void LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT ops_private.cp_can() THEN
    RAISE EXCEPTION 'مش مسموح: لازم تكون بتشوف كشف حساب العميل' USING ERRCODE = '42501';
  END IF;
END $$;

/** every key in a customer's snapshot must be one his statement paper uses (no cost, supplier or profit) */
CREATE OR REPLACE FUNCTION ops_private.cp_keys_ok(_j jsonb) RETURNS boolean LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE k text; v jsonb;
  allowed text[] := ARRAY['v','side','key','number','party','name','code','currency','period','from','to','issued',
    'standing','net','owes','credit','paid','bookings','register','n','ref','start','title','service','checkIn',
    'checkOut','roomType','meal','rooms','countWord','nights','total','remaining','totals','payments','date','type',
    'desc','amount','refund','recon','opening','charged','openingDue','additions','discounts','wht','closing',
    'company','name_en','logo_path'];
BEGIN
  IF jsonb_typeof(_j) = 'object' THEN
    FOR k, v IN SELECT * FROM jsonb_each(_j) LOOP
      IF NOT k = ANY (allowed) OR NOT ops_private.cp_keys_ok(v) THEN RETURN false; END IF;
    END LOOP;
  ELSIF jsonb_typeof(_j) = 'array' THEN
    FOR v IN SELECT * FROM jsonb_array_elements(_j) LOOP
      IF NOT ops_private.cp_keys_ok(v) THEN RETURN false; END IF;
    END LOOP;
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION ops_private.cp_check_snapshot(_party uuid, _currency text, _snapshot jsonb) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p record;
BEGIN
  SELECT id, code, is_customer INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL OR NOT p.is_customer THEN RAISE EXCEPTION 'العميل مش موجود'; END IF;
  IF _snapshot IS NULL OR jsonb_typeof(_snapshot) <> 'object' OR (_snapshot->>'v') IS DISTINCT FROM '1'
     OR (_snapshot->>'side') IS DISTINCT FROM 'customer' THEN
    RAISE EXCEPTION 'كشف الحساب مش مكتمل — افتح الكشف تاني';
  END IF;
  IF (_snapshot->'party'->>'code') IS DISTINCT FROM p.code OR (_snapshot->>'currency') IS DISTINCT FROM _currency THEN
    RAISE EXCEPTION 'الكشف مش بتاع العميل ده أو العملة دي';
  END IF;
  IF octet_length(_snapshot::text) > 3000000 THEN RAISE EXCEPTION 'الكشف كبير قوي — اختار فترة أقصر'; END IF;
  IF NOT ops_private.cp_keys_ok(_snapshot) THEN RAISE EXCEPTION 'الكشف فيه بيانات مش مسموح تطلع للعميل'; END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.cp_insert(_party uuid, _currency text, _from date, _to date, _expires timestamptz,
  _snapshot jsonb, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE tok text := encode(extensions.gen_random_bytes(24), 'hex'); nid uuid;
BEGIN
  IF _expires IS NULL OR _expires < now() + interval '1 hour' OR _expires > now() + interval '90 days' THEN
    RAISE EXCEPTION 'مدة اللينك من ساعة لحد 90 يوم';
  END IF;
  PERFORM ops_private.cp_check_snapshot(_party, _currency, _snapshot);
  INSERT INTO public.supplier_portal_links(token_hash, party_id, side, currency, period_from, period_to, snapshot, note,
                                           expires_at, created_by)
  VALUES (ops_private.sp_hash(tok), _party, 'customer', _currency, _from, _to, _snapshot,
          left(coalesce(btrim(_note), ''), 300), _expires, auth.uid())
  RETURNING id INTO nid;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'customer_portal_create', 'supplier_portal_links', nid,
          jsonb_build_object('party', _party, 'currency', _currency, 'expires_at', _expires));
  RETURN jsonb_build_object('id', nid, 'token', tok, 'expires_at', _expires);
END $$;

-- ---------------------------------------------------------------- staff (customer links only)

CREATE OR REPLACE FUNCTION ops_private.cp_create(_party uuid, _currency text, _from date, _to date, _expires timestamptz,
  _snapshot jsonb, _note text) RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.cp_require();
  RETURN ops_private.cp_insert(_party, _currency, _from, _to, _expires, _snapshot, _note);
END $$;

CREATE OR REPLACE FUNCTION ops_private.cp_revoke(_id uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.cp_require();
  UPDATE public.supplier_portal_links
     SET revoked_at = now(), revoked_by = auth.uid(), revoke_reason = left(coalesce(btrim(_reason), ''), 300)
   WHERE id = _id AND side = 'customer' AND revoked_at IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'اللينك مش موجود أو اتلغى قبل كده'; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'customer_portal_revoke', 'supplier_portal_links', _id, jsonb_build_object('reason', _reason));
END $$;

CREATE OR REPLACE FUNCTION ops_private.cp_replace(_id uuid, _expires timestamptz, _snapshot jsonb, _from date, _to date)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.supplier_portal_links; r jsonb;
BEGIN
  PERFORM ops_private.cp_require();
  SELECT * INTO o FROM public.supplier_portal_links WHERE id = _id AND side = 'customer' FOR UPDATE;
  IF o.id IS NULL THEN RAISE EXCEPTION 'اللينك مش موجود'; END IF;
  r := ops_private.cp_insert(o.party_id, o.currency, _from, _to, _expires, _snapshot, o.note);
  UPDATE public.supplier_portal_links
     SET revoked_at = coalesce(revoked_at, now()), revoked_by = coalesce(revoked_by, auth.uid()),
         revoke_reason = coalesce(revoke_reason, 'اتعمل لينك جديد مكانه'), replaced_by = (r->>'id')::uuid
   WHERE id = _id;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION ops_private.portal_links_json(_party uuid, _side text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', l.id, 'currency', l.currency, 'from', l.period_from, 'to', l.period_to, 'note', l.note,
      'created_at', l.created_at, 'created_by', coalesce(p.full_name, ''), 'expires_at', l.expires_at,
      'revoked_at', l.revoked_at, 'revoke_reason', l.revoke_reason, 'replaced_by', l.replaced_by,
      'views', l.views, 'last_viewed_at', l.last_viewed_at,
      'state', CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked' WHEN l.expires_at <= now() THEN 'expired' ELSE 'active' END,
      'closing', l.snapshot->'recon'->'closing',
      'open_comments', (SELECT count(*) FROM public.supplier_portal_comments c
                         WHERE c.link_id = l.id AND c.parent_id IS NULL AND c.status IN ('new', 'review'))
    ) ORDER BY l.created_at DESC), '[]')
    FROM public.supplier_portal_links l LEFT JOIN public.profiles p ON p.id = l.created_by
   WHERE l.party_id = _party AND l.side = _side
$$;

CREATE OR REPLACE FUNCTION ops_private.portal_comments_json(_party uuid, _side text) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id', c.id, 'link_id', c.link_id, 'scope', c.scope, 'ref', c.ref, 'author_name', c.author_name, 'body', c.body,
      'files', c.files, 'status', c.status, 'status_at', c.status_at, 'created_at', c.created_at,
      'replies', ops_private.sp_thread_json(c.id)
    ) ORDER BY (c.status IN ('new', 'review')) DESC, c.created_at DESC), '[]')
    FROM public.supplier_portal_comments c JOIN public.supplier_portal_links l ON l.id = c.link_id
   WHERE c.party_id = _party AND c.parent_id IS NULL AND l.side = _side
$$;

CREATE OR REPLACE FUNCTION ops_private.cp_links(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.cp_require();
  RETURN ops_private.portal_links_json(_party, 'customer');
END $$;

CREATE OR REPLACE FUNCTION ops_private.cp_comments(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.cp_require();
  RETURN ops_private.portal_comments_json(_party, 'customer');
END $$;

/** the comment's thread is on a customer link */
CREATE OR REPLACE FUNCTION ops_private.cp_comment_ok(_comment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.supplier_portal_comments c JOIN public.supplier_portal_links l ON l.id = c.link_id
                  WHERE c.id = _comment AND l.side = 'customer')
$$;

CREATE OR REPLACE FUNCTION ops_private.cp_reply(_comment uuid, _body text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r public.supplier_portal_comments; nid uuid;
BEGIN
  PERFORM ops_private.cp_require();
  IF NOT ops_private.cp_comment_ok(_comment) THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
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

CREATE OR REPLACE FUNCTION ops_private.cp_set_status(_comment uuid, _status text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.cp_require();
  IF _status NOT IN ('new', 'review', 'replied', 'resolved', 'closed') THEN RAISE EXCEPTION 'حالة مش معروفة'; END IF;
  IF NOT ops_private.cp_comment_ok(_comment) THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
  UPDATE public.supplier_portal_comments SET status = _status, status_at = now(), status_by = auth.uid()
   WHERE id = _comment AND parent_id IS NULL;
  IF NOT FOUND THEN RAISE EXCEPTION 'الملاحظة مش موجودة'; END IF;
END $$;

-- ---------------------------------------------------------------- supplier lists: his own side only

CREATE OR REPLACE FUNCTION ops_private.sp_links(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  RETURN ops_private.portal_links_json(_party, 'supplier');
END $$;

CREATE OR REPLACE FUNCTION ops_private.sp_comments(_party uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  PERFORM ops_private.sp_require();
  RETURN ops_private.portal_comments_json(_party, 'supplier');
END $$;

-- ---------------------------------------------------------------- the reader's comment: names his side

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
  -- author 'supplier' = the link's reader (a supplier or a customer — the link's side says which)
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
    NULL, 'comment',
    CASE WHEN l.side = 'customer' THEN 'ملاحظة من العميل ' ELSE 'ملاحظة من المورد ' END
      || coalesce(pname, '') || ' على كشف الحساب',
    btrim(_body),
    CASE WHEN l.side = 'customer' THEN '/customer?id=' || l.party_id || '&portal=1'
         ELSE '/suppliers?id=' || l.party_id || '&portal=1' END,
    NULL);
  RETURN jsonb_build_object('id', nid);
END $$;

-- staff who see customer statements read his attachments too
CREATE POLICY customer_portal_staff_read ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'supplier-portal' AND ops_private.cp_can());

-- ---------------------------------------------------------------- public wrappers

CREATE OR REPLACE FUNCTION public.customer_portal_create(_party uuid, _currency text, _from date, _to date,
  _expires_at timestamptz, _snapshot jsonb, _note text DEFAULT '') RETURNS jsonb LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.cp_create(_party, _currency, _from, _to, _expires_at, _snapshot, _note) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_revoke(_id uuid, _reason text DEFAULT '') RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.cp_revoke(_id, _reason) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_replace(_id uuid, _expires_at timestamptz, _snapshot jsonb, _from date, _to date)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.cp_replace(_id, _expires_at, _snapshot, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_links(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.cp_links(_party) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_comments(_party uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.cp_comments(_party) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_reply(_comment uuid, _body text) RETURNS uuid LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.cp_reply(_comment, _body) $$;
CREATE OR REPLACE FUNCTION public.customer_portal_set_status(_comment uuid, _status text) RETURNS void LANGUAGE sql SET search_path = public
AS $$ SELECT ops_private.cp_set_status(_comment, _status) $$;

REVOKE ALL ON FUNCTION
  ops_private.cp_can(), ops_private.cp_require(), ops_private.cp_keys_ok(jsonb),
  ops_private.cp_check_snapshot(uuid, text, jsonb), ops_private.cp_insert(uuid, text, date, date, timestamptz, jsonb, text),
  ops_private.cp_create(uuid, text, date, date, timestamptz, jsonb, text), ops_private.cp_revoke(uuid, text),
  ops_private.cp_replace(uuid, timestamptz, jsonb, date, date), ops_private.portal_links_json(uuid, text),
  ops_private.portal_comments_json(uuid, text), ops_private.cp_links(uuid), ops_private.cp_comments(uuid),
  ops_private.cp_comment_ok(uuid), ops_private.cp_reply(uuid, text), ops_private.cp_set_status(uuid, text),
  public.customer_portal_create(uuid, text, date, date, timestamptz, jsonb, text), public.customer_portal_revoke(uuid, text),
  public.customer_portal_replace(uuid, timestamptz, jsonb, date, date), public.customer_portal_links(uuid),
  public.customer_portal_comments(uuid), public.customer_portal_reply(uuid, text), public.customer_portal_set_status(uuid, text)
FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION
  ops_private.cp_can(), ops_private.cp_create(uuid, text, date, date, timestamptz, jsonb, text), ops_private.cp_revoke(uuid, text),
  ops_private.cp_replace(uuid, timestamptz, jsonb, date, date), ops_private.cp_links(uuid), ops_private.cp_comments(uuid),
  ops_private.cp_reply(uuid, text), ops_private.cp_set_status(uuid, text),
  public.customer_portal_create(uuid, text, date, date, timestamptz, jsonb, text), public.customer_portal_revoke(uuid, text),
  public.customer_portal_replace(uuid, timestamptz, jsonb, date, date), public.customer_portal_links(uuid),
  public.customer_portal_comments(uuid), public.customer_portal_reply(uuid, text), public.customer_portal_set_status(uuid, text)
TO authenticated;
