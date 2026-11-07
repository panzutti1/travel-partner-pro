
CREATE TABLE IF NOT EXISTS public.booking_comments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  author_id uuid NOT NULL REFERENCES public.profiles(id), body text NOT NULL DEFAULT '' CHECK (length(body) <= 3000),
  mentions uuid[] NOT NULL DEFAULT '{}', files jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(files) = 'array'),
  created_at timestamptz NOT NULL DEFAULT now(), deleted_at timestamptz, deleted_by uuid,
  CHECK (length(btrim(body)) > 0 OR jsonb_array_length(files) > 0));
CREATE INDEX IF NOT EXISTS booking_comments_res_idx ON public.booking_comments(reservation_id, created_at);
CREATE TABLE IF NOT EXISTS public.booking_followers (
  reservation_id uuid NOT NULL REFERENCES public.reservations(id), user_id uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (reservation_id, user_id));
CREATE TABLE IF NOT EXISTS public.inbox_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL REFERENCES public.profiles(id),
  kind text NOT NULL CHECK (kind IN ('mention','comment','booking_update','assigned','leave_request','leave_decision')),
  title text NOT NULL, body text NOT NULL DEFAULT '', link text, reservation_id uuid REFERENCES public.reservations(id),
  is_read boolean NOT NULL DEFAULT false, starred boolean NOT NULL DEFAULT false, created_by uuid, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS inbox_items_user_idx ON public.inbox_items(user_id, is_read, created_at DESC);
ALTER TABLE public.booking_comments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_followers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inbox_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY inbox_own_read ON public.inbox_items FOR SELECT TO authenticated USING (user_id = auth.uid());

INSERT INTO storage.buckets (id, name, public, file_size_limit)
  VALUES ('booking-chat', 'booking-chat', false, 10485760) ON CONFLICT (id) DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.chat_user_sees(_user uuid, _reservation uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = _user AND p.is_active) AND (
    EXISTS (SELECT 1 FROM public.reservations r WHERE r.id = _reservation AND r.owner_id = _user)
    OR EXISTS (SELECT 1 FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code = a.role_code
                WHERE a.user_id = _user AND g.permission = 'reservations.view_all')) $$;

CREATE OR REPLACE FUNCTION ops_private.chat_file_ok(_name text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT split_part(_name, '/', 1) ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     AND ops_private.res_visible(split_part(_name, '/', 1)::uuid) $$;
GRANT EXECUTE ON FUNCTION ops_private.chat_file_ok(text), ops_private.chat_user_sees(uuid, uuid) TO authenticated;
CREATE POLICY booking_chat_read ON storage.objects FOR SELECT TO authenticated USING (bucket_id = 'booking-chat' AND ops_private.chat_file_ok(name));
CREATE POLICY booking_chat_upload ON storage.objects FOR INSERT TO authenticated WITH CHECK (bucket_id = 'booking-chat' AND ops_private.chat_file_ok(name));

CREATE OR REPLACE FUNCTION ops_private.chat_audience(_reservation uuid) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT DISTINCT u FROM (SELECT owner_id AS u FROM public.reservations WHERE id = _reservation
                          UNION SELECT user_id FROM public.booking_followers WHERE reservation_id = _reservation) x
   WHERE u IS NOT NULL AND ops_private.chat_user_sees(u, _reservation) $$;

CREATE OR REPLACE FUNCTION ops_private.notify(_users uuid[], _except uuid, _kind text, _title text, _body text, _link text, _reservation uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  INSERT INTO public.inbox_items(user_id, kind, title, body, link, reservation_id, created_by)
  SELECT DISTINCT u, _kind, _title, left(coalesce(_body, ''), 300), _link, _reservation, _except
    FROM unnest(_users) u JOIN public.profiles p ON p.id = u AND p.is_active
   WHERE u IS DISTINCT FROM _except $$;

CREATE OR REPLACE FUNCTION ops_private.chat_event_label(_event text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _event
    WHEN 'sent_to_hotel' THEN 'اتبعت للفندق' WHEN 'sent_to_supplier' THEN 'اتبعت للمورد'
    WHEN 'status_confirmed' THEN 'اتأكد من المورد' WHEN 'transfer_confirmed' THEN 'اتأكد التحويل'
    WHEN 'transfer_rejected' THEN 'التحويل اترفض' WHEN 'payment_allocated' THEN 'اتسجلت دفعة'
    WHEN 'checked_in' THEN 'اتسكّن' WHEN 'checked_out' THEN 'غادر' WHEN 'no_show' THEN 'لم يسكن'
    WHEN 'cancelled' THEN 'اتلغى' WHEN 'credit_approved' THEN 'اتوافق على الحد الائتماني'
    WHEN 'deposit_requested' THEN 'اتطلب عربون' WHEN 'rooming_list_imported' THEN 'اتستورد كشف الغرف'
    WHEN 'guest_names_saved' THEN 'اتحفظت أسماء النزلاء' WHEN 'document_uploaded' THEN 'اترفع مستند'
    WHEN 'result_uploaded' THEN 'اترفعت النتيجة' WHEN 'reassigned' THEN 'اتنقل لموظف تاني'
    ELSE NULL END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_on_event() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE lbl text := ops_private.chat_event_label(NEW.event); ref text; to_u uuid;
BEGIN
  IF lbl IS NULL THEN RETURN NEW; END IF;
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = NEW.reservation_id;
  IF NEW.event = 'reassigned' THEN
    to_u := nullif(NEW.details->>'to', '')::uuid;
    DELETE FROM public.booking_followers f WHERE f.reservation_id = NEW.reservation_id AND NOT ops_private.chat_user_sees(f.user_id, NEW.reservation_id);
    IF to_u IS NOT NULL THEN
      PERFORM ops_private.notify(ARRAY[to_u], NEW.actor_id, 'assigned', 'اتنقل لك الحجز ' || coalesce(ref, ''), NEW.reason, '/hotel-bookings?open=' || NEW.reservation_id, NEW.reservation_id);
    END IF;
    RETURN NEW;
  END IF;
  PERFORM ops_private.notify(ARRAY(SELECT ops_private.chat_audience(NEW.reservation_id)), NEW.actor_id, 'booking_update',
    coalesce(ref, '') || ' — ' || lbl, NEW.reason, '/hotel-bookings?open=' || NEW.reservation_id, NEW.reservation_id);
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS chat_on_event ON public.reservation_events;
CREATE TRIGGER chat_on_event AFTER INSERT ON public.reservation_events FOR EACH ROW EXECUTE FUNCTION ops_private.chat_on_event();

CREATE OR REPLACE FUNCTION ops_private.chat_on_leave() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE who text; boss uuid[];
BEGIN
  SELECT full_name INTO who FROM public.profiles WHERE id = NEW.user_id;
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    boss := ARRAY(SELECT e.manager_id FROM public.hr_employees e WHERE e.user_id = NEW.user_id AND e.manager_id IS NOT NULL
                  UNION SELECT a.user_id FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code = a.role_code WHERE g.permission = 'hr.manage');
    PERFORM ops_private.notify(boss, NEW.user_id, 'leave_request', 'طلب إجازة من ' || coalesce(who, ''),
      NEW.from_date || ' ← ' || NEW.to_date || ' (' || NEW.days || ' يوم)', '/hr', NULL);
  ELSIF TG_OP = 'UPDATE' AND OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') THEN
    PERFORM ops_private.notify(ARRAY[NEW.user_id], NEW.decided_by, 'leave_decision',
      CASE NEW.status WHEN 'approved' THEN 'اتوافق على إجازتك' ELSE 'إجازتك اترفضت' END,
      NEW.from_date || ' ← ' || NEW.to_date || coalesce(' — ' || nullif(NEW.decision_note, ''), ''), '/hr', NULL);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS chat_on_leave ON public.hr_leave_requests;
CREATE TRIGGER chat_on_leave AFTER INSERT OR UPDATE OF status ON public.hr_leave_requests FOR EACH ROW EXECUTE FUNCTION ops_private.chat_on_leave();

CREATE OR REPLACE FUNCTION ops_private.chat_thread(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.res_visible(_reservation) THEN RAISE EXCEPTION 'الحجز ده مش من حجوزاتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(x.j ORDER BY x.at), '[]') FROM (
    SELECT c.created_at AS at, jsonb_build_object('t', 'comment', 'id', c.id, 'at', c.created_at, 'author_id', c.author_id,
             'author', p.full_name, 'mine', c.author_id = auth.uid(), 'deleted', c.deleted_at IS NOT NULL,
             'body', CASE WHEN c.deleted_at IS NULL THEN c.body ELSE '' END,
             'files', CASE WHEN c.deleted_at IS NULL THEN c.files ELSE '[]'::jsonb END,
             'mentions', CASE WHEN c.deleted_at IS NULL THEN to_jsonb(c.mentions) ELSE '[]'::jsonb END) AS j
      FROM public.booking_comments c JOIN public.profiles p ON p.id = c.author_id WHERE c.reservation_id = _reservation
    UNION ALL
    SELECT e.created_at, jsonb_build_object('t', 'event', 'id', e.id, 'at', e.created_at, 'event', e.event,
             'label', ops_private.chat_event_label(e.event), 'actor', p.full_name, 'reason', e.reason)
      FROM public.reservation_events e LEFT JOIN public.profiles p ON p.id = e.actor_id
     WHERE e.reservation_id = _reservation AND ops_private.chat_event_label(e.event) IS NOT NULL) x);
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_mentionables(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.res_visible(_reservation) THEN RAISE EXCEPTION 'الحجز ده مش من حجوزاتك' USING ERRCODE = '42501'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title) ORDER BY p.full_name), '[]')
            FROM public.profiles p WHERE p.is_active AND p.id <> auth.uid() AND ops_private.chat_user_sees(p.id, _reservation));
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_post(_reservation uuid, _body text, _mentions uuid[], _files jsonb) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE nid uuid; ref text; me text; ms uuid[]; f jsonb; files jsonb := '[]'::jsonb; txt text := btrim(coalesce(_body, ''));
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخولك الأول' USING ERRCODE = '28000'; END IF;
  IF NOT ops_private.res_visible(_reservation) THEN RAISE EXCEPTION 'الحجز ده مش من حجوزاتك' USING ERRCODE = '42501'; END IF;
  FOR f IN SELECT * FROM jsonb_array_elements(coalesce(_files, '[]')) LOOP
    IF split_part(f->>'path', '/', 1) <> _reservation::text THEN RAISE EXCEPTION 'مرفق غير صحيح' USING ERRCODE = '22023'; END IF;
    files := files || jsonb_build_array(jsonb_build_object('path', f->>'path', 'name', left(coalesce(f->>'name', 'ملف'), 120),
                'size', coalesce((f->>'size')::bigint, 0), 'type', left(coalesce(f->>'type', ''), 80)));
  END LOOP;
  IF jsonb_array_length(files) > 10 THEN RAISE EXCEPTION 'أقصى عدد المرفقات 10' USING ERRCODE = '22023'; END IF;
  IF txt = '' AND jsonb_array_length(files) = 0 THEN RAISE EXCEPTION 'اكتب رسالة أو أرفق ملف' USING ERRCODE = '22023'; END IF;
  ms := ARRAY(SELECT DISTINCT u FROM unnest(coalesce(_mentions, '{}')) u WHERE u <> auth.uid() AND ops_private.chat_user_sees(u, _reservation));
  INSERT INTO public.booking_comments(reservation_id, author_id, body, mentions, files) VALUES (_reservation, auth.uid(), txt, ms, files) RETURNING id INTO nid;
  INSERT INTO public.booking_followers(reservation_id, user_id) SELECT _reservation, u FROM unnest(ms || auth.uid()) u ON CONFLICT DO NOTHING;
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = _reservation;
  SELECT full_name INTO me FROM public.profiles WHERE id = auth.uid();
  PERFORM ops_private.notify(ms, auth.uid(), 'mention', coalesce(me, '') || ' ذكرك في الحجز ' || coalesce(ref, ''), txt, '/hotel-bookings?open=' || _reservation, _reservation);
  PERFORM ops_private.notify(ARRAY(SELECT a FROM ops_private.chat_audience(_reservation) a WHERE NOT a = ANY (ms)), auth.uid(), 'comment',
    coalesce(me, '') || ' علّق على الحجز ' || coalesce(ref, ''), CASE WHEN txt = '' THEN '📎 مرفق' ELSE txt END, '/hotel-bookings?open=' || _reservation, _reservation);
  RETURN nid;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_delete(_id uuid) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.booking_comments;
BEGIN
  SELECT * INTO c FROM public.booking_comments WHERE id = _id;
  IF NOT FOUND THEN RAISE EXCEPTION 'الرسالة غير موجودة' USING ERRCODE = 'P0002'; END IF;
  IF NOT (c.author_id = auth.uid() OR public.access_can('reservations.assign')) THEN RAISE EXCEPTION 'مش من صلاحيتك' USING ERRCODE = '42501'; END IF;
  UPDATE public.booking_comments SET deleted_at = now(), deleted_by = auth.uid() WHERE id = _id AND deleted_at IS NULL;
END $$;

CREATE OR REPLACE FUNCTION ops_private.chat_following(_reservation uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.res_visible(_reservation) AND (EXISTS (SELECT 1 FROM public.booking_followers WHERE reservation_id = _reservation AND user_id = auth.uid())
    OR EXISTS (SELECT 1 FROM public.reservations WHERE id = _reservation AND owner_id = auth.uid())) $$;

CREATE OR REPLACE FUNCTION ops_private.chat_follow(_reservation uuid, _on boolean) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.res_visible(_reservation) THEN RAISE EXCEPTION 'الحجز ده مش من حجوزاتك' USING ERRCODE = '42501'; END IF;
  IF _on THEN INSERT INTO public.booking_followers(reservation_id, user_id) VALUES (_reservation, auth.uid()) ON CONFLICT DO NOTHING;
  ELSE DELETE FROM public.booking_followers WHERE reservation_id = _reservation AND user_id = auth.uid(); END IF;
END $$;

CREATE OR REPLACE FUNCTION ops_private.notif_list(_filter text, _limit integer) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.created_at DESC), '[]') FROM (
    SELECT n.id, n.kind, n.title, n.body, n.link, n.reservation_id, n.is_read, n.starred, n.created_at, p.full_name AS from_name
      FROM public.inbox_items n LEFT JOIN public.profiles p ON p.id = n.created_by
     WHERE n.user_id = auth.uid()
       AND CASE coalesce(_filter, 'all') WHEN 'unread' THEN NOT n.is_read WHEN 'starred' THEN n.starred WHEN 'mentions' THEN n.kind = 'mention' ELSE true END
     ORDER BY n.created_at DESC LIMIT least(greatest(coalesce(_limit, 50), 1), 200)) x $$;
CREATE OR REPLACE FUNCTION ops_private.notif_count() RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT count(*)::int FROM public.inbox_items WHERE user_id = auth.uid() AND NOT is_read $$;
CREATE OR REPLACE FUNCTION ops_private.notif_mark(_ids uuid[], _read boolean) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.inbox_items SET is_read = coalesce(_read, true) WHERE user_id = auth.uid() AND (_ids IS NULL OR id = ANY (_ids)) $$;
CREATE OR REPLACE FUNCTION ops_private.notif_star(_id uuid, _on boolean) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path TO 'public' AS $$
  UPDATE public.inbox_items SET starred = coalesce(_on, true) WHERE user_id = auth.uid() AND id = _id $$;

CREATE OR REPLACE FUNCTION public.chat_thread(_reservation uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_thread(_reservation) $$;
CREATE OR REPLACE FUNCTION public.chat_mentionables(_reservation uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_mentionables(_reservation) $$;
CREATE OR REPLACE FUNCTION public.chat_post(_reservation uuid, _body text, _mentions uuid[] DEFAULT '{}', _files jsonb DEFAULT '[]') RETURNS uuid LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_post(_reservation, _body, _mentions, _files) $$;
CREATE OR REPLACE FUNCTION public.chat_delete(_id uuid) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_delete(_id) $$;
CREATE OR REPLACE FUNCTION public.chat_following(_reservation uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.chat_following(_reservation) $$;
CREATE OR REPLACE FUNCTION public.chat_follow(_reservation uuid, _on boolean) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.chat_follow(_reservation, _on) $$;
CREATE OR REPLACE FUNCTION public.notif_list(_filter text DEFAULT 'all', _limit integer DEFAULT 50) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.notif_list(_filter, _limit) $$;
CREATE OR REPLACE FUNCTION public.notif_count() RETURNS integer LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.notif_count() $$;
CREATE OR REPLACE FUNCTION public.notif_mark(_ids uuid[] DEFAULT NULL, _read boolean DEFAULT true) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.notif_mark(_ids, _read) $$;
CREATE OR REPLACE FUNCTION public.notif_star(_id uuid, _on boolean DEFAULT true) RETURNS void LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.notif_star(_id, _on) $$;

DO $$ DECLARE f text; BEGIN
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace IN ('public'::regnamespace, 'ops_private'::regnamespace)
     AND p.proname IN ('chat_thread','chat_mentionables','chat_post','chat_delete','chat_following','chat_follow','notif_list','notif_count','notif_mark','notif_star') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon', f); EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO authenticated', f); END LOOP;
  FOR f IN SELECT p.oid::regprocedure::text FROM pg_proc p WHERE p.pronamespace = 'ops_private'::regnamespace
     AND p.proname IN ('chat_audience','notify','chat_event_label','chat_on_event','chat_on_leave') LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f); END LOOP;
END $$;
