
CREATE OR REPLACE FUNCTION ops_private.chat_delete_window() RETURNS interval LANGUAGE sql IMMUTABLE AS $$ SELECT interval '15 minutes' $$;

CREATE OR REPLACE FUNCTION ops_private.chat_supervisor(_user uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.is_active)
     AND EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = _user AND a.role_code = 'general_manager') $$;

CREATE OR REPLACE FUNCTION ops_private.chat_can_read(_user uuid, _room uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.chat_room_ok(_user, _room)
      OR (ops_private.chat_supervisor(_user) AND EXISTS (SELECT 1 FROM public.chat_rooms r WHERE r.id = _room)) $$;

CREATE OR REPLACE FUNCTION ops_private.chat_messages(_room uuid, _limit integer)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.chat_can_read(auth.uid(), _room) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.at), '[]') FROM (
    SELECT m.created_at AS at, jsonb_build_object('id', m.id, 'at', m.created_at, 'author_id', m.author_id, 'author', p.full_name, 'mine', m.author_id = auth.uid(),
      'deleted', m.deleted_at IS NOT NULL, 'body', CASE WHEN m.deleted_at IS NULL THEN m.body ELSE '' END,
      'files', CASE WHEN m.deleted_at IS NULL THEN m.files ELSE '[]'::jsonb END,
      'can_delete', m.deleted_at IS NULL AND m.created_at > now() - ops_private.chat_delete_window()
                    AND (m.author_id = auth.uid() OR EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.room_id = m.room_id AND cm.user_id = auth.uid() AND cm.is_admin))) AS j
    FROM public.chat_messages m JOIN public.profiles p ON p.id = m.author_id WHERE m.room_id = _room
    ORDER BY m.created_at DESC LIMIT least(greatest(coalesce(_limit, 60), 1), 200)) x);
END $function$;

CREATE OR REPLACE FUNCTION ops_private.chat_msg_delete(_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $function$
DECLARE m public.chat_messages;
BEGIN
  SELECT * INTO m FROM public.chat_messages WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'الرسالة غير موجودة' USING ERRCODE = 'P0002'; END IF;
  IF NOT (m.author_id = auth.uid() OR EXISTS (SELECT 1 FROM public.chat_members cm WHERE cm.room_id = m.room_id AND cm.user_id = auth.uid() AND cm.is_admin)) THEN
    RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  IF m.created_at <= now() - ops_private.chat_delete_window() THEN
    RAISE EXCEPTION 'عدّى وقت مسح الرسالة (15 دقيقة)' USING ERRCODE = '22023'; END IF;
  UPDATE public.chat_messages SET deleted_at = now(), deleted_by = auth.uid() WHERE id = _id AND deleted_at IS NULL;
END $function$;

DO $$
DECLARE d text;
BEGIN
  d := pg_get_functiondef('ops_private.chat_rooms_list()'::regprocedure);
  IF position('FROM public.chat_rooms r WHERE r.kind = ''channel'' AND ops_private.chat_room_ok(auth.uid(), r.id)' in d) = 0 THEN RAISE EXCEPTION 'pattern missing'; END IF;
  d := replace(d, 'FROM public.chat_rooms r WHERE r.kind = ''channel'' AND ops_private.chat_room_ok(auth.uid(), r.id)', 'FROM public.chat_rooms r WHERE r.kind = ''channel'' AND ops_private.chat_can_read(auth.uid(), r.id)');
  EXECUTE d;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_all_dms() RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.chat_supervisor(auth.uid()) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.la DESC NULLS LAST), '[]') FROM (
    SELECT r.last_message_at AS la, jsonb_build_object('room_id', r.id, 'last_at', r.last_message_at,
      'a', (SELECT full_name FROM public.profiles WHERE id::text = split_part(r.direct_key, ':', 1)),
      'b', (SELECT full_name FROM public.profiles WHERE id::text = split_part(r.direct_key, ':', 2)),
      'preview', (SELECT left(CASE WHEN m.body = '' THEN '📎 مرفق' ELSE m.body END, 80) FROM public.chat_messages m WHERE m.room_id = r.id AND m.deleted_at IS NULL ORDER BY m.created_at DESC LIMIT 1)) AS j
    FROM public.chat_rooms r WHERE r.kind = 'direct' AND r.last_message_at IS NOT NULL
      AND NOT (auth.uid()::text = ANY (string_to_array(r.direct_key, ':')))) x);
END $function$;

CREATE OR REPLACE FUNCTION public.chat_all_dms() RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_all_dms() $$;
REVOKE EXECUTE ON FUNCTION public.chat_all_dms() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.chat_all_dms() TO authenticated;
REVOKE EXECUTE ON FUNCTION ops_private.chat_all_dms(), ops_private.chat_supervisor(uuid), ops_private.chat_can_read(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.chat_all_dms(), ops_private.chat_supervisor(uuid), ops_private.chat_can_read(uuid, uuid), ops_private.chat_delete_window() TO authenticated;

CREATE OR REPLACE FUNCTION ops_private.chat_file_read_ok(_name text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT split_part(_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND ops_private.chat_can_read(auth.uid(), split_part(_name, '/', 1)::uuid) $$;
GRANT EXECUTE ON FUNCTION ops_private.chat_file_read_ok(text) TO authenticated;
CREATE POLICY chat_files_read_supervisor ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'chat-files' AND ops_private.chat_file_read_ok(name));
