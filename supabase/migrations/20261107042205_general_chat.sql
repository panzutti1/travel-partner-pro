
CREATE TABLE IF NOT EXISTS public.chat_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), kind text NOT NULL CHECK (kind IN ('channel','direct')),
  name text NOT NULL DEFAULT '' CHECK (length(name) <= 60), access text NOT NULL DEFAULT 'invite' CHECK (access IN ('all','roles','invite')),
  roles text[] NOT NULL DEFAULT '{}', direct_key text UNIQUE, created_by uuid, created_at timestamptz NOT NULL DEFAULT now(), last_message_at timestamptz);
CREATE TABLE IF NOT EXISTS public.chat_members (
  room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  is_admin boolean NOT NULL DEFAULT false, joined_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS public.chat_reads (
  room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE, user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  last_read_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (room_id, user_id));
CREATE TABLE IF NOT EXISTS public.chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), room_id uuid NOT NULL REFERENCES public.chat_rooms(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id), body text NOT NULL DEFAULT '' CHECK (length(body) <= 3000),
  mentions uuid[] NOT NULL DEFAULT '{}', files jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(files) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz, deleted_by uuid,
  CHECK (length(btrim(body)) > 0 OR jsonb_array_length(files) > 0));
CREATE INDEX IF NOT EXISTS chat_messages_room_idx ON public.chat_messages(room_id, created_at DESC);
CREATE TABLE IF NOT EXISTS public.user_presence (user_id uuid PRIMARY KEY REFERENCES public.profiles(id) ON DELETE CASCADE, last_seen timestamptz NOT NULL DEFAULT now());
ALTER TABLE public.chat_rooms ENABLE ROW LEVEL SECURITY; ALTER TABLE public.chat_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_reads ENABLE ROW LEVEL SECURITY; ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY; ALTER TABLE public.user_presence ENABLE ROW LEVEL SECURITY;

INSERT INTO public.chat_rooms(kind, name, access, roles) SELECT 'channel', v.n, v.a, v.r FROM (VALUES
  ('عام', 'all', '{}'::text[]),
  ('العمليات', 'roles', ARRAY['operations','reservations_manager','general_manager','system_administrator']),
  ('الحسابات', 'roles', ARRAY['finance','general_manager','system_administrator']),
  ('المبيعات', 'roles', ARRAY['sales','general_manager','system_administrator']),
  ('الإدارة', 'roles', ARRAY['general_manager','system_administrator'])) v(n, a, r)
  WHERE NOT EXISTS (SELECT 1 FROM public.chat_rooms WHERE kind = 'channel' AND name = v.n);

INSERT INTO storage.buckets (id, name, public, file_size_limit) VALUES ('chat-files', 'chat-files', false, 10485760) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.chat_room_ok(_user uuid, _room uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.is_active) AND EXISTS (
    SELECT 1 FROM public.chat_rooms r WHERE r.id = _room AND (
      (r.kind = 'channel' AND r.access = 'all')
      OR (r.access = 'roles' AND EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = _user AND a.role_code = ANY (r.roles)))
      OR EXISTS (SELECT 1 FROM public.chat_members m WHERE m.room_id = r.id AND m.user_id = _user))) $$;
CREATE OR REPLACE FUNCTION ops_private.chat_file_room_ok(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT split_part(_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND ops_private.chat_room_ok(auth.uid(), split_part(_name, '/', 1)::uuid) $$;
GRANT EXECUTE ON FUNCTION ops_private.chat_room_ok(uuid, uuid), ops_private.chat_file_room_ok(text) TO authenticated;
CREATE POLICY chat_files_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat-files' AND ops_private.chat_file_room_ok(name));
CREATE POLICY chat_files_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'chat-files' AND ops_private.chat_file_room_ok(name));

CREATE OR REPLACE FUNCTION ops_private.chat_ensure_reads() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.chat_reads(room_id, user_id) SELECT r.id, auth.uid() FROM public.chat_rooms r
   WHERE r.kind = 'channel' AND auth.uid() IS NOT NULL AND ops_private.chat_room_ok(auth.uid(), r.id) ON CONFLICT DO NOTHING $$;

CREATE OR REPLACE FUNCTION ops_private.chat_rooms_list() RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  PERFORM ops_private.chat_ensure_reads();
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.ord, x.nm), '[]') FROM (
    SELECT CASE r.access WHEN 'all' THEN 0 WHEN 'roles' THEN 1 ELSE 2 END AS ord, r.name AS nm,
      jsonb_build_object('id', r.id, 'name', r.name, 'access', r.access, 'last_at', r.last_message_at,
        'preview', (SELECT left(CASE WHEN m.body = '' THEN '📎 مرفق' ELSE m.body END, 80) FROM public.chat_messages m WHERE m.room_id = r.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1),
        'unread', (SELECT count(*)::int FROM public.chat_messages m WHERE m.room_id = r.id AND m.author_id <> auth.uid() AND m.deleted_at IS NULL
                     AND m.created_at > coalesce((SELECT d.last_read_at FROM public.chat_reads d WHERE d.room_id = r.id AND d.user_id = auth.uid()), now())),
        'members', CASE WHEN r.access = 'invite' THEN (SELECT count(*) FROM public.chat_members cm WHERE cm.room_id = r.id) END,
        'is_admin', EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.room_id = r.id AND cm.user_id = auth.uid() AND cm.is_admin)) AS j
    FROM public.chat_rooms r WHERE r.kind = 'channel' AND ops_private.chat_room_ok(auth.uid(), r.id)) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_people() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := ops_private.hb_today();
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.nm), '[]') FROM (
    SELECT p.full_name AS nm, jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title,
      'online', coalesce((SELECT u.last_seen > now() - interval '2 minutes' FROM public.user_presence u WHERE u.user_id = p.id), false),
      'status', CASE WHEN EXISTS (SELECT 1 FROM public.hr_leave_requests l WHERE l.user_id = p.id AND l.status = 'approved' AND today BETWEEN l.from_date AND l.to_date) THEN 'leave'
                     WHEN EXISTS (SELECT 1 FROM public.hr_attendance a WHERE a.user_id = p.id AND a.work_date = today AND a.check_in_at IS NOT NULL AND a.check_out_at IS NULL) THEN 'working'
                     ELSE 'off' END,
      'room_id', d.id, 'last_at', d.last_message_at,
      'preview', (SELECT left(CASE WHEN m.body = '' THEN '📎 مرفق' ELSE m.body END, 80) FROM public.chat_messages m WHERE m.room_id = d.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1),
      'unread', CASE WHEN d.id IS NULL THEN 0 ELSE (SELECT count(*)::int FROM public.chat_messages m WHERE m.room_id = d.id AND m.author_id <> auth.uid() AND m.deleted_at IS NULL
                     AND m.created_at > coalesce((SELECT rd.last_read_at FROM public.chat_reads rd WHERE rd.room_id = d.id AND rd.user_id = auth.uid()), '-infinity'::timestamptz)) END) AS j
      FROM public.profiles p
      LEFT JOIN public.chat_rooms d ON d.kind = 'direct' AND d.direct_key = least(p.id::text, auth.uid()::text) || ':' || greatest(p.id::text, auth.uid()::text)
     WHERE p.is_active AND p.id <> auth.uid() AND EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = p.id)) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_dm_open(_user uuid) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE k text; rid uuid;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF _user IS NULL OR _user = auth.uid() OR NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user AND is_active) THEN RAISE EXCEPTION 'اختار زميل' USING ERRCODE = '22023'; END IF;
  k := least(_user::text, auth.uid()::text) || ':' || greatest(_user::text, auth.uid()::text);
  SELECT id INTO rid FROM public.chat_rooms WHERE direct_key = k;
  IF rid IS NULL THEN
    INSERT INTO public.chat_rooms(kind, direct_key, created_by) VALUES ('direct', k, auth.uid()) ON CONFLICT (direct_key) DO NOTHING RETURNING id INTO rid;
    IF rid IS NULL THEN SELECT id INTO rid FROM public.chat_rooms WHERE direct_key = k; END IF;
    INSERT INTO public.chat_members(room_id, user_id) VALUES (rid, auth.uid()), (rid, _user) ON CONFLICT DO NOTHING;
  END IF;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_channel_create(_name text, _members uuid[]) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE rid uuid; nm text := btrim(coalesce(_name, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF length(nm) < 2 OR length(nm) > 60 THEN RAISE EXCEPTION 'اسم القناة من 2 إلى 60 حرف' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.chat_rooms WHERE kind = 'channel' AND lower(name) = lower(nm)) THEN RAISE EXCEPTION 'في قناة بنفس الاسم' USING ERRCODE = '23505'; END IF;
  INSERT INTO public.chat_rooms(kind, name, access, created_by) VALUES ('channel', nm, 'invite', auth.uid()) RETURNING id INTO rid;
  INSERT INTO public.chat_members(room_id, user_id, is_admin) VALUES (rid, auth.uid(), true);
  INSERT INTO public.chat_members(room_id, user_id) SELECT rid, p.id FROM public.profiles p WHERE p.is_active AND p.id = ANY (coalesce(_members, '{}')) AND p.id <> auth.uid() ON CONFLICT DO NOTHING;
  INSERT INTO public.chat_reads(room_id, user_id) SELECT rid, user_id FROM public.chat_members WHERE room_id = rid ON CONFLICT DO NOTHING;
  RETURN rid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_channel_add(_room uuid, _users uuid[]) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.chat_rooms r JOIN public.chat_members m ON m.room_id = r.id AND m.user_id = auth.uid() AND m.is_admin WHERE r.id = _room AND r.kind = 'channel' AND r.access = 'invite') THEN
    RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  INSERT INTO public.chat_members(room_id, user_id) SELECT _room, p.id FROM public.profiles p WHERE p.is_active AND p.id = ANY (coalesce(_users, '{}')) ON CONFLICT DO NOTHING;
  INSERT INTO public.chat_reads(room_id, user_id) SELECT _room, user_id FROM public.chat_members WHERE room_id = _room ON CONFLICT DO NOTHING;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_channel_leave(_room uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  DELETE FROM public.chat_members m USING public.chat_rooms r WHERE m.room_id = _room AND m.user_id = auth.uid() AND r.id = m.room_id AND r.kind = 'channel' AND r.access = 'invite' $$;

CREATE OR REPLACE FUNCTION ops_private.chat_messages(_room uuid, _limit integer) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.chat_room_ok(auth.uid(), _room) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.at), '[]') FROM (
    SELECT m.created_at AS at, jsonb_build_object('id', m.id, 'at', m.created_at, 'author_id', m.author_id, 'author', p.full_name, 'mine', m.author_id = auth.uid(),
      'deleted', m.deleted_at IS NOT NULL, 'body', CASE WHEN m.deleted_at IS NULL THEN m.body ELSE '' END,
      'files', CASE WHEN m.deleted_at IS NULL THEN m.files ELSE '[]'::jsonb END) AS j
    FROM public.chat_messages m JOIN public.profiles p ON p.id = m.author_id WHERE m.room_id = _room
    ORDER BY m.created_at DESC LIMIT least(greatest(coalesce(_limit, 60), 1), 200)) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_mark_read(_room uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.chat_reads(room_id, user_id, last_read_at) SELECT _room, auth.uid(), now() WHERE ops_private.chat_room_ok(auth.uid(), _room)
  ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = now() $$;

CREATE OR REPLACE FUNCTION ops_private.chat_send(_room uuid, _body text, _mentions uuid[], _files jsonb) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE nid uuid; r public.chat_rooms; me text; ms uuid[]; f jsonb; files jsonb := '[]'::jsonb; txt text := btrim(coalesce(_body, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.chat_room_ok(auth.uid(), _room) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  SELECT * INTO r FROM public.chat_rooms WHERE id = _room;
  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(_files, '[]')) LOOP
    IF split_part(f->>'path', '/', 1) <> _room::text THEN RAISE EXCEPTION 'مرفق غير صحيح' USING ERRCODE = '22023'; END IF;
    files := files || jsonb_build_array(jsonb_build_object('path', f->>'path', 'name', left(coalesce(f->>'name', 'ملف'), 120),
                'size', coalesce((f->>'size')::bigint, 0), 'type', left(coalesce(f->>'type', ''), 80)));
  END LOOP;
  IF jsonb_array_length(files) > 10 THEN RAISE EXCEPTION 'أقصى عدد المرفقات 10' USING ERRCODE = '22023'; END IF;
  IF txt = '' AND jsonb_array_length(files) = 0 THEN RAISE EXCEPTION 'اكتب رسالة أو أرفق ملف' USING ERRCODE = '22023'; END IF;
  ms := ARRAY(SELECT DISTINCT u FROM unnest(coalesce(_mentions, '{}')) u WHERE u <> auth.uid() AND ops_private.chat_room_ok(u, _room));
  INSERT INTO public.chat_messages(room_id, author_id, body, mentions, files) VALUES (_room, auth.uid(), txt, ms, files) RETURNING id INTO nid;
  UPDATE public.chat_rooms SET last_message_at = now() WHERE id = _room;
  INSERT INTO public.chat_reads(room_id, user_id, last_read_at) VALUES (_room, auth.uid(), now()) ON CONFLICT (room_id, user_id) DO UPDATE SET last_read_at = now();
  IF r.kind = 'channel' AND array_length(ms, 1) > 0 THEN
    SELECT full_name INTO me FROM public.profiles WHERE id = auth.uid();
    PERFORM ops_private.notify(ms, auth.uid(), 'mention', coalesce(me, '') || ' ذكرك في قناة ' || r.name, txt, '/chat?room=' || _room, NULL);
  END IF;
  RETURN nid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_msg_delete(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m public.chat_messages;
BEGIN
  SELECT * INTO m FROM public.chat_messages WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'الرسالة غير موجودة' USING ERRCODE = 'P0002'; END IF;
  IF NOT (m.author_id = auth.uid() OR EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.room_id = m.room_id AND cm.user_id = auth.uid() AND cm.is_admin)) THEN
    RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  UPDATE public.chat_messages SET deleted_at = now(), deleted_by = auth.uid() WHERE id = _id AND deleted_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_unread_total() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RETURN 0; END IF;
  PERFORM ops_private.chat_ensure_reads();
  RETURN (SELECT count(*)::int FROM public.chat_messages m JOIN public.chat_rooms r ON r.id = m.room_id
           WHERE m.author_id <> auth.uid() AND m.deleted_at IS NULL AND ops_private.chat_room_ok(auth.uid(), r.id)
             AND m.created_at > coalesce((SELECT d.last_read_at FROM public.chat_reads d WHERE d.room_id = r.id AND d.user_id = auth.uid()),
                                         CASE WHEN r.kind = 'direct' THEN '-infinity'::timestamptz ELSE now() END));
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_ping() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.user_presence(user_id, last_seen) SELECT auth.uid(), now() WHERE auth.uid() IS NOT NULL
  ON CONFLICT (user_id) DO UPDATE SET last_seen = now() $$;

CREATE OR REPLACE FUNCTION public.chat_rooms_list() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_rooms_list() $$;
CREATE OR REPLACE FUNCTION public.chat_people() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_people() $$;
CREATE OR REPLACE FUNCTION public.chat_dm_open(_user uuid) RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_dm_open(_user) $$;
CREATE OR REPLACE FUNCTION public.chat_channel_create(_name text, _members uuid[] DEFAULT '{}') RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_channel_create(_name, _members) $$;
CREATE OR REPLACE FUNCTION public.chat_channel_add(_room uuid, _users uuid[]) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_channel_add(_room, _users) $$;
CREATE OR REPLACE FUNCTION public.chat_channel_leave(_room uuid) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_channel_leave(_room) $$;
CREATE OR REPLACE FUNCTION public.chat_messages(_room uuid, _limit integer DEFAULT 60) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_messages(_room, _limit) $$;
CREATE OR REPLACE FUNCTION public.chat_mark_read(_room uuid) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_mark_read(_room) $$;
CREATE OR REPLACE FUNCTION public.chat_send(_room uuid, _body text, _mentions uuid[] DEFAULT '{}', _files jsonb DEFAULT '[]') RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_send(_room, _body, _mentions, _files) $$;
CREATE OR REPLACE FUNCTION public.chat_msg_delete(_id uuid) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_msg_delete(_id) $$;
CREATE OR REPLACE FUNCTION public.chat_unread_total() RETURNS integer LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_unread_total() $$;
CREATE OR REPLACE FUNCTION public.chat_ping() RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_ping() $$;

DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, 'ops_private'::regnamespace)
     AND p.proname IN ('chat_rooms_list','chat_people','chat_dm_open','chat_channel_create','chat_channel_add','chat_channel_leave','chat_messages','chat_mark_read','chat_send','chat_msg_delete','chat_unread_total','chat_ping') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END LOOP;
  REVOKE ALL ON FUNCTION ops_private.chat_ensure_reads() FROM PUBLIC, anon, authenticated;
END $$;
