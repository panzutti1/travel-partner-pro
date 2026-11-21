-- CRM «العملاء المحتملين» (owner 2026-11-21): the sales team calls company lists, logs every call in one tap
-- (مهتم / مش مهتم + السبب + فيه أمل؟ / مردش / كلّمني بعدين / عرض سعر), follows up on dates, and a lead that
-- closes becomes a customer of the system. Reports per employee for the general manager, and one page with
-- everything about an employee (staff_overview). Additive only: two new tables, new functions, new permissions.


INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'crm.use' FROM unnest(ARRAY['sales', 'reservations_manager', 'general_manager', 'system_administrator']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;
INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'crm.manage' FROM unnest(ARRAY['general_manager', 'system_administrator']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

-- ── tables ───────────────────────────────────────────────────────────────────────────────────────────────
CREATE TABLE public.crm_leads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  company text NOT NULL CHECK (length(btrim(company)) BETWEEN 1 AND 200),
  name_key text NOT NULL DEFAULT '',
  kind text NOT NULL DEFAULT 'company' CHECK (kind IN ('company', 'authority', 'individual')),
  contact_name text NOT NULL DEFAULT '' CHECK (length(contact_name) <= 120),
  contact_job text NOT NULL DEFAULT '' CHECK (length(contact_job) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 40),
  phone_key text NOT NULL DEFAULT '',
  phone2 text NOT NULL DEFAULT '' CHECK (length(phone2) <= 40),
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 200),
  city text NOT NULL DEFAULT '' CHECK (length(city) <= 120),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 500),
  source text NOT NULL DEFAULT '' CHECK (length(source) <= 120),
  interest text NOT NULL DEFAULT '' CHECK (length(interest) <= 300),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 2000),
  stage text NOT NULL DEFAULT 'new'
    CHECK (stage IN ('new', 'contacted', 'interested', 'quote', 'later', 'won', 'lost')),
  next_call_at timestamptz,
  lost_reason text NOT NULL DEFAULT '' CHECK (length(lost_reason) <= 300),
  owner_id uuid REFERENCES public.profiles(id),
  party_id uuid REFERENCES public.parties(id),
  calls integer NOT NULL DEFAULT 0,
  last_call_at timestamptz,
  last_outcome text NOT NULL DEFAULT '',
  import_batch uuid,
  won_at timestamptz,
  lost_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
CREATE UNIQUE INDEX crm_leads_phone_uq ON public.crm_leads(phone_key) WHERE phone_key <> '';
CREATE INDEX crm_leads_owner_idx ON public.crm_leads(owner_id, stage);
CREATE INDEX crm_leads_next_idx ON public.crm_leads(next_call_at) WHERE next_call_at IS NOT NULL;
CREATE INDEX crm_leads_name_idx ON public.crm_leads(name_key);
ALTER TABLE public.crm_leads ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.crm_activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  lead_id uuid NOT NULL REFERENCES public.crm_leads(id),
  user_id uuid REFERENCES public.profiles(id) DEFAULT auth.uid(),
  kind text NOT NULL CHECK (kind IN ('call', 'note', 'stage', 'assign', 'import', 'convert', 'edit')),
  outcome text NOT NULL DEFAULT '',
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 2000),
  next_call_at timestamptz,
  stage_from text,
  stage_to text,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX crm_activities_lead_idx ON public.crm_activities(lead_id, created_at DESC);
CREATE INDEX crm_activities_user_idx ON public.crm_activities(user_id, created_at);
ALTER TABLE public.crm_activities ENABLE ROW LEVEL SECURITY;

-- keys + stamps on leads; the activity log is append-only
CREATE OR REPLACE FUNCTION ops_private.crm_lead_stamp() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  NEW.company := btrim(NEW.company);
  NEW.name_key := public.md_name_key(NEW.company);
  NEW.phone_key := regexp_replace(coalesce(NEW.phone, ''), '\D', '', 'g');
  IF NEW.phone_key <> '' AND length(NEW.phone_key) < 7 THEN
    RAISE EXCEPTION 'رقم التليفون مش صحيح: %', NEW.phone USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
    NEW.updated_by := coalesce(auth.uid(), NEW.updated_by);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER crm_lead_stamp BEFORE INSERT OR UPDATE ON public.crm_leads
FOR EACH ROW EXECUTE FUNCTION ops_private.crm_lead_stamp();

CREATE OR REPLACE FUNCTION ops_private.crm_activity_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'سجل المتابعة مايتعدلش ولا يتمسح' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER crm_activity_guard BEFORE UPDATE OR DELETE ON public.crm_activities
FOR EACH ROW EXECUTE FUNCTION ops_private.crm_activity_guard();

-- ── helpers ──────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.crm_need(_manage boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _manage AND NOT public.access_can('crm.manage') THEN
    RAISE EXCEPTION 'ده للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF NOT (public.access_can('crm.use') OR public.access_can('crm.manage')) THEN
    RAISE EXCEPTION 'مش مسموحلك تستخدم العملاء المحتملين' USING ERRCODE = '42501';
  END IF;
END $$;

-- a lead this user may work on: a manager sees all; an employee his own and the unassigned pool
CREATE OR REPLACE FUNCTION ops_private.crm_lead_for(_id uuid) RETURNS public.crm_leads
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.crm_leads;
BEGIN
  PERFORM ops_private.crm_need();
  SELECT * INTO l FROM public.crm_leads WHERE id = _id FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'العميل المحتمل مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF NOT public.access_can('crm.manage') AND l.owner_id IS NOT NULL AND l.owner_id <> auth.uid() THEN
    RAISE EXCEPTION 'العميل ده متابعه موظف تاني' USING ERRCODE = '42501';
  END IF;
  RETURN l;
END $$;

CREATE OR REPLACE FUNCTION ops_private.crm_row(l public.crm_leads) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT to_jsonb(l) - 'name_key' - 'phone_key' - 'import_batch' || jsonb_build_object(
    'owner_name', (SELECT full_name FROM public.profiles WHERE id = l.owner_id),
    'party_code', (SELECT code FROM public.parties WHERE id = l.party_id))
$$;

-- ── reads ────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.crm_leads_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE mgr boolean;
BEGIN
  PERFORM ops_private.crm_need();
  mgr := public.access_can('crm.manage');
  RETURN jsonb_build_object(
    'can_manage', mgr,
    'me', auth.uid(),
    'leads', coalesce((SELECT jsonb_agg(ops_private.crm_row(l) ORDER BY l.next_call_at NULLS LAST, l.updated_at DESC)
                         FROM public.crm_leads l
                        WHERE mgr OR l.owner_id = auth.uid() OR l.owner_id IS NULL), '[]'::jsonb),
    'staff', CASE WHEN mgr THEN coalesce((
        SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name) ORDER BY p.full_name)
          FROM public.profiles p
         WHERE p.is_active AND EXISTS (
           SELECT 1 FROM public.access_assignments a JOIN public.access_permissions g ON g.role_code = a.role_code
            WHERE a.user_id = p.id AND g.permission IN ('crm.use', 'crm.manage'))), '[]'::jsonb)
      ELSE '[]'::jsonb END);
END $$;

CREATE OR REPLACE FUNCTION ops_private.crm_lead_get(_id uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.crm_leads;
BEGIN
  l := ops_private.crm_lead_for(_id);
  RETURN ops_private.crm_row(l) || jsonb_build_object('activities', coalesce((
    SELECT jsonb_agg(to_jsonb(a) || jsonb_build_object('user_name', p.full_name) ORDER BY a.created_at DESC)
      FROM public.crm_activities a LEFT JOIN public.profiles p ON p.id = a.user_id
     WHERE a.lead_id = _id), '[]'::jsonb));
END $$;

-- ── writes ───────────────────────────────────────────────────────────────────────────────────────────────
-- create (id null) or edit a lead; a new lead belongs to its creator unless a manager sends `owner_id`
CREATE OR REPLACE FUNCTION ops_private.crm_lead_save(_id uuid, _p jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.crm_leads; dup public.crm_leads; digits text;
        p jsonb := CASE WHEN jsonb_typeof(_p) = 'object' THEN _p ELSE '{}'::jsonb END;
        owner uuid;
BEGIN
  PERFORM ops_private.crm_need();
  IF length(btrim(coalesce(p->>'company', ''))) < 2 THEN RAISE EXCEPTION 'اكتب اسم الشركة / العميل' USING ERRCODE = '23514'; END IF;
  digits := regexp_replace(coalesce(p->>'phone', ''), '\D', '', 'g');
  IF digits = '' THEN RAISE EXCEPTION 'اكتب رقم التليفون' USING ERRCODE = '23514'; END IF;
  SELECT * INTO dup FROM public.crm_leads WHERE phone_key = digits AND id IS DISTINCT FROM _id;
  IF dup.id IS NOT NULL THEN
    RAISE EXCEPTION 'الرقم ده متسجل قبل كده باسم «%»%', dup.company,
      CASE WHEN dup.owner_id IS NOT NULL THEN ' مع ' || coalesce((SELECT full_name FROM public.profiles WHERE id = dup.owner_id), 'موظف') ELSE '' END
      USING ERRCODE = '23505';
  END IF;
  owner := CASE WHEN public.access_can('crm.manage') AND p ? 'owner_id'
                THEN nullif(p->>'owner_id', '')::uuid ELSE NULL END;
  IF _id IS NULL THEN
    INSERT INTO public.crm_leads(company, kind, contact_name, contact_job, phone, phone2, email, city, address,
                                 source, interest, notes, owner_id)
    VALUES (left(btrim(p->>'company'), 200), coalesce(nullif(p->>'kind', ''), 'company'),
            left(coalesce(p->>'contact_name', ''), 120), left(coalesce(p->>'contact_job', ''), 120),
            left(coalesce(p->>'phone', ''), 40), left(coalesce(p->>'phone2', ''), 40),
            left(lower(btrim(coalesce(p->>'email', ''))), 200), left(coalesce(p->>'city', ''), 120),
            left(coalesce(p->>'address', ''), 500), left(coalesce(p->>'source', ''), 120),
            left(coalesce(p->>'interest', ''), 300), left(coalesce(p->>'notes', ''), 2000),
            CASE WHEN public.access_can('crm.manage') AND p ? 'owner_id' THEN owner ELSE auth.uid() END)
    RETURNING * INTO l;
    INSERT INTO public.crm_activities(lead_id, kind, note, stage_to) VALUES (l.id, 'import', 'اتضاف', 'new');
  ELSE
    l := ops_private.crm_lead_for(_id);
    UPDATE public.crm_leads SET
      company = left(btrim(p->>'company'), 200),
      kind = coalesce(nullif(p->>'kind', ''), kind),
      contact_name = left(coalesce(p->>'contact_name', contact_name), 120),
      contact_job = left(coalesce(p->>'contact_job', contact_job), 120),
      phone = left(coalesce(p->>'phone', phone), 40),
      phone2 = left(coalesce(p->>'phone2', phone2), 40),
      email = left(lower(btrim(coalesce(p->>'email', email))), 200),
      city = left(coalesce(p->>'city', city), 120),
      address = left(coalesce(p->>'address', address), 500),
      source = left(coalesce(p->>'source', source), 120),
      interest = left(coalesce(p->>'interest', interest), 300),
      notes = left(coalesce(p->>'notes', notes), 2000)
    WHERE id = _id RETURNING * INTO l;
    INSERT INTO public.crm_activities(lead_id, kind, note) VALUES (l.id, 'edit', 'اتعدلت البيانات');
  END IF;
  RETURN ops_private.crm_row(l);
END $$;

-- many leads at once from a sheet: duplicates (same phone, or same company with no phone) are skipped
CREATE OR REPLACE FUNCTION ops_private.crm_import(_rows jsonb, _source text, _owners uuid[]) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb; batch uuid := gen_random_uuid(); added int := 0; skipped int := 0; bad int := 0;
        digits text; owners uuid[]; i int := 0; owner uuid; lid uuid; dups jsonb := '[]'::jsonb;
BEGIN
  PERFORM ops_private.crm_need();
  IF jsonb_typeof(_rows) <> 'array' OR jsonb_array_length(_rows) = 0 THEN
    RAISE EXCEPTION 'مفيش صفوف' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_rows) > 5000 THEN RAISE EXCEPTION 'أكتر من 5000 صف — قسّم الشيت' USING ERRCODE = '22023'; END IF;
  -- employees import for themselves; a manager chooses (none = unassigned pool, several = in turn)
  owners := CASE WHEN public.access_can('crm.manage') THEN coalesce(_owners, '{}') ELSE ARRAY[auth.uid()] END;
  FOR r IN SELECT * FROM jsonb_array_elements(_rows) LOOP
    digits := regexp_replace(coalesce(r->>'phone', ''), '\D', '', 'g');
    IF length(btrim(coalesce(r->>'company', ''))) < 2 OR (digits <> '' AND length(digits) < 7) OR digits = '' THEN
      bad := bad + 1; CONTINUE;
    END IF;
    IF EXISTS (SELECT 1 FROM public.crm_leads WHERE phone_key = digits) THEN
      skipped := skipped + 1;
      IF jsonb_array_length(dups) < 50 THEN dups := dups || to_jsonb(btrim(r->>'company') || ' — ' || (r->>'phone')); END IF;
      CONTINUE;
    END IF;
    owner := CASE WHEN cardinality(owners) = 0 THEN NULL ELSE owners[1 + (i % cardinality(owners))] END;
    INSERT INTO public.crm_leads(company, kind, contact_name, contact_job, phone, phone2, email, city, address,
                                 source, interest, notes, owner_id, import_batch)
    VALUES (left(btrim(r->>'company'), 200),
            CASE WHEN r->>'kind' IN ('company', 'authority', 'individual') THEN r->>'kind' ELSE 'company' END,
            left(coalesce(r->>'contact_name', ''), 120), left(coalesce(r->>'contact_job', ''), 120),
            left(coalesce(r->>'phone', ''), 40), left(coalesce(r->>'phone2', ''), 40),
            left(lower(btrim(coalesce(r->>'email', ''))), 200), left(coalesce(r->>'city', ''), 120),
            left(coalesce(r->>'address', ''), 500), left(coalesce(nullif(r->>'source', ''), _source, ''), 120),
            left(coalesce(r->>'interest', ''), 300), left(coalesce(r->>'notes', ''), 2000), owner, batch)
    RETURNING id INTO lid;
    INSERT INTO public.crm_activities(lead_id, kind, note, stage_to)
    VALUES (lid, 'import', 'من شيت' || CASE WHEN coalesce(_source, '') <> '' THEN ' «' || _source || '»' ELSE '' END, 'new');
    added := added + 1; i := i + 1;
  END LOOP;
  RETURN jsonb_build_object('added', added, 'skipped', skipped, 'bad', bad, 'duplicates', dups, 'batch', batch);
END $$;

-- one call (or a note): the outcome moves the stage
CREATE OR REPLACE FUNCTION ops_private.crm_log(_lead uuid, _outcome text, _note text, _next timestamptz,
                                               _reason text, _hope boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.crm_leads; st text; prev text; nxt timestamptz := _next; v_kind text := 'call';
        reason text := left(btrim(coalesce(_reason, '')), 300); note text := left(btrim(coalesce(_note, '')), 2000);
BEGIN
  l := ops_private.crm_lead_for(_lead);
  IF l.stage = 'won' THEN RAISE EXCEPTION 'العميل ده اتقفل واتحوّل عميل خلاص' USING ERRCODE = '23514'; END IF;
  st := l.stage; prev := l.stage;
  CASE _outcome
    WHEN 'no_answer', 'busy' THEN st := CASE WHEN l.stage = 'new' THEN 'contacted' ELSE l.stage END;
    WHEN 'call_later' THEN
      IF nxt IS NULL THEN RAISE EXCEPTION 'حدد ميعاد المكالمة الجاية' USING ERRCODE = '23514'; END IF;
      st := CASE WHEN l.stage IN ('new', 'lost') THEN 'contacted' ELSE l.stage END;
    WHEN 'interested' THEN st := 'interested';
    WHEN 'quote_sent' THEN st := 'quote';
    WHEN 'not_interested' THEN
      IF reason = '' THEN RAISE EXCEPTION 'اكتب سبب إنه مش مهتم' USING ERRCODE = '23514'; END IF;
      IF coalesce(_hope, false) THEN
        IF nxt IS NULL THEN RAISE EXCEPTION 'حدد إمتى نرجعله' USING ERRCODE = '23514'; END IF;
        st := 'later';
      ELSE
        st := 'lost'; nxt := NULL;
      END IF;
    WHEN 'wrong_number' THEN st := 'lost'; nxt := NULL; reason := coalesce(nullif(reason, ''), 'رقم غلط');
    WHEN 'note' THEN v_kind := 'note';
      IF note = '' THEN RAISE EXCEPTION 'اكتب الملاحظة' USING ERRCODE = '23514'; END IF;
    ELSE RAISE EXCEPTION 'نتيجة مكالمة غير معروفة' USING ERRCODE = '22023';
  END CASE;
  IF nxt IS NOT NULL AND nxt < now() - interval '1 hour' THEN
    RAISE EXCEPTION 'ميعاد المتابعة لازم يكون جاي مش فات' USING ERRCODE = '23514';
  END IF;
  UPDATE public.crm_leads SET
    stage = st,
    owner_id = coalesce(owner_id, auth.uid()),
    next_call_at = CASE WHEN v_kind = 'note' THEN coalesce(nxt, next_call_at) ELSE nxt END,
    lost_reason = CASE WHEN st IN ('lost', 'later') AND reason <> '' THEN reason
                       WHEN st NOT IN ('lost', 'later') THEN '' ELSE lost_reason END,
    lost_at = CASE WHEN st = 'lost' THEN now() WHEN st <> 'lost' THEN NULL ELSE lost_at END,
    calls = calls + CASE WHEN v_kind = 'call' THEN 1 ELSE 0 END,
    last_call_at = CASE WHEN v_kind = 'call' THEN now() ELSE last_call_at END,
    last_outcome = CASE WHEN v_kind = 'call' THEN _outcome ELSE last_outcome END
  WHERE id = _lead RETURNING * INTO l;
  INSERT INTO public.crm_activities(lead_id, kind, outcome, note, next_call_at, stage_from, stage_to)
  VALUES (_lead, v_kind, CASE WHEN v_kind = 'call' THEN _outcome ELSE '' END,
          concat_ws(' — ', nullif(reason, ''), nullif(note, '')), nxt,
          prev, st);
  RETURN ops_private.crm_lead_get(_lead);
END $$;

-- hand leads to an employee (null = back to the pool); managers only
CREATE OR REPLACE FUNCTION ops_private.crm_assign(_leads uuid[], _to uuid) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n int;
BEGIN
  PERFORM ops_private.crm_need(true);
  IF _to IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _to AND is_active) THEN
    RAISE EXCEPTION 'الموظف مش موجود' USING ERRCODE = 'P0002';
  END IF;
  WITH u AS (
    UPDATE public.crm_leads SET owner_id = _to WHERE id = ANY(_leads) AND stage <> 'won'
      AND owner_id IS DISTINCT FROM _to RETURNING id)
  INSERT INTO public.crm_activities(lead_id, kind, note)
  SELECT id, 'assign', coalesce('اتحوّل لـ ' || (SELECT full_name FROM public.profiles WHERE id = _to), 'رجع للقايمة العامة') FROM u;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;

-- the lead closed: it becomes a customer (same rules as «عميل جديد»; an existing customer is reused)
CREATE OR REPLACE FUNCTION ops_private.crm_convert(_lead uuid, _note text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.crm_leads; c jsonb; st text;
BEGIN
  l := ops_private.crm_lead_for(_lead);
  IF l.stage = 'won' AND l.party_id IS NOT NULL THEN
    RETURN jsonb_build_object('party_id', l.party_id, 'existed', true);
  END IF;
  st := l.stage;
  PERFORM set_config('vx.crm_convert', 'on', true);
  c := ops_private.customer_create(l.kind, l.company, l.phone, jsonb_strip_nulls(jsonb_build_object(
    'email', nullif(l.email, ''), 'address', nullif(concat_ws('، ', nullif(l.address, ''), nullif(l.city, '')), ''),
    'phone2', nullif(l.phone2, ''), 'contact_name', nullif(l.contact_name, ''), 'contact_job', nullif(l.contact_job, ''),
    'notes', nullif(l.notes, ''))));
  PERFORM set_config('vx.crm_convert', 'off', true);
  UPDATE public.crm_leads SET stage = 'won', party_id = (c->>'id')::uuid, won_at = now(), next_call_at = NULL,
         lost_reason = '', lost_at = NULL, owner_id = coalesce(owner_id, auth.uid())
   WHERE id = _lead;
  INSERT INTO public.crm_activities(lead_id, kind, outcome, note, stage_from, stage_to)
  VALUES (_lead, 'convert', 'won', concat_ws(' — ', 'اتقفل واتحوّل عميل ' || (c->>'code'), nullif(btrim(coalesce(_note, '')), '')), st, 'won');
  RETURN jsonb_build_object('party_id', c->>'id', 'code', c->>'code', 'existed', (c->>'existed')::boolean);
END $$;

-- «عميل جديد» also lets a CRM conversion through (crm.use without customers.create)
DO $$
DECLARE d text := pg_get_functiondef('ops_private.customer_create(text,text,text,jsonb)'::regprocedure);
        old text := $o$IF NOT (public.access_can('customers.create') OR public.access_can('hotel_bookings.manage')) THEN$o$;
BEGIN
  IF strpos(d, old) = 0 THEN RAISE EXCEPTION 'customer_create: permission check not found'; END IF;
  EXECUTE replace(d, old, $n$IF NOT (public.access_can('customers.create') OR public.access_can('hotel_bookings.manage')
          OR (current_setting('vx.crm_convert', true) = 'on' AND public.access_can('crm.use'))
          OR (current_setting('vx.crm_convert', true) = 'on' AND public.access_can('crm.manage'))) THEN$n$);
END $$;

-- my follow-ups (late + today, Cairo), for the reminder on the CRM page
CREATE OR REPLACE FUNCTION ops_private.crm_due() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE day_end timestamptz := ((now() AT TIME ZONE 'Africa/Cairo')::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo';
BEGIN
  IF NOT (public.access_can('crm.use') OR public.access_can('crm.manage')) THEN RETURN jsonb_build_object('count', 0); END IF;
  RETURN jsonb_build_object(
    'count', (SELECT count(*) FROM public.crm_leads WHERE owner_id = auth.uid() AND next_call_at < day_end
                AND stage NOT IN ('won', 'lost')),
    'late', (SELECT count(*) FROM public.crm_leads WHERE owner_id = auth.uid() AND next_call_at < now()
                AND stage NOT IN ('won', 'lost')));
END $$;

-- per employee and per source for a period (Cairo days); an employee gets only his own line
CREATE OR REPLACE FUNCTION ops_private.crm_report(_from date, _to date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a timestamptz; b timestamptz; mgr boolean;
BEGIN
  PERFORM ops_private.crm_need();
  mgr := public.access_can('crm.manage');
  a := (coalesce(_from, (now() AT TIME ZONE 'Africa/Cairo')::date))::timestamp AT TIME ZONE 'Africa/Cairo';
  b := (coalesce(_to, (now() AT TIME ZONE 'Africa/Cairo')::date) + 1)::timestamp AT TIME ZONE 'Africa/Cairo';
  RETURN jsonb_build_object(
    'staff', coalesce((
      SELECT jsonb_agg(x ORDER BY (x->>'calls')::int DESC, x->>'name') FROM (
        SELECT jsonb_build_object(
          'id', p.id, 'name', p.full_name,
          'calls', count(*) FILTER (WHERE ac.kind = 'call'),
          'answered', count(*) FILTER (WHERE ac.kind = 'call' AND ac.outcome NOT IN ('no_answer', 'busy', 'wrong_number')),
          'no_answer', count(*) FILTER (WHERE ac.kind = 'call' AND ac.outcome IN ('no_answer', 'busy')),
          'interested', count(*) FILTER (WHERE ac.kind = 'call' AND ac.outcome = 'interested'),
          'not_interested', count(*) FILTER (WHERE ac.kind = 'call' AND ac.outcome = 'not_interested'),
          'quotes', count(*) FILTER (WHERE ac.kind = 'call' AND ac.outcome = 'quote_sent'),
          'won', count(*) FILTER (WHERE ac.kind = 'convert'),
          'leads_called', count(DISTINCT ac.lead_id) FILTER (WHERE ac.kind = 'call'),
          'open', (SELECT count(*) FROM public.crm_leads l WHERE l.owner_id = p.id AND l.stage NOT IN ('won', 'lost')),
          'due', (SELECT count(*) FROM public.crm_leads l WHERE l.owner_id = p.id AND l.stage NOT IN ('won', 'lost')
                     AND l.next_call_at < now())) AS x
          FROM public.profiles p
          LEFT JOIN public.crm_activities ac ON ac.user_id = p.id AND ac.created_at >= a AND ac.created_at < b
         WHERE (mgr OR p.id = auth.uid())
           AND (p.id = auth.uid() OR EXISTS (
                 SELECT 1 FROM public.access_assignments s JOIN public.access_permissions g ON g.role_code = s.role_code
                  WHERE s.user_id = p.id AND g.permission IN ('crm.use', 'crm.manage'))
                OR EXISTS (SELECT 1 FROM public.crm_activities z WHERE z.user_id = p.id AND z.created_at >= a AND z.created_at < b))
           AND p.is_active
         GROUP BY p.id, p.full_name) q), '[]'::jsonb),
    'sources', CASE WHEN mgr THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object('source', s, 'leads', n, 'won', w, 'lost', lo, 'open', op) ORDER BY n DESC)
        FROM (SELECT coalesce(nullif(source, ''), 'من غير مصدر') s, count(*) n,
                     count(*) FILTER (WHERE stage = 'won') w, count(*) FILTER (WHERE stage = 'lost') lo,
                     count(*) FILTER (WHERE stage NOT IN ('won', 'lost')) op
                FROM public.crm_leads GROUP BY 1) t), '[]'::jsonb) ELSE '[]'::jsonb END,
    'reasons', CASE WHEN mgr THEN coalesce((
      SELECT jsonb_agg(jsonb_build_object('reason', r, 'count', n) ORDER BY n DESC)
        FROM (SELECT lost_reason r, count(*) n FROM public.crm_leads WHERE stage IN ('lost', 'later') AND lost_reason <> ''
               GROUP BY 1) t), '[]'::jsonb) ELSE '[]'::jsonb END,
    'stages', (SELECT coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
                 FROM (SELECT stage, count(*) n FROM public.crm_leads WHERE mgr OR owner_id = auth.uid() GROUP BY 1) t),
    'from', a, 'to', b);
END $$;

-- everything about one employee (owner: «يختار أي موظف يطلع له كل حاجة عنه من أول ما جه»)
CREATE OR REPLACE FUNCTION ops_private.staff_overview(_user uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.profiles; e public.hr_employees; since date; cost boolean;
BEGIN
  IF _user IS NULL OR NOT (public.access_can('kpis.view_all') OR public.access_can('crm.manage') OR _user = auth.uid()) THEN
    RAISE EXCEPTION 'تقرير الموظف للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO p FROM public.profiles WHERE id = _user;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الموظف مش موجود' USING ERRCODE = 'P0002'; END IF;
  SELECT * INTO e FROM public.hr_employees WHERE user_id = _user;
  since := coalesce(e.hire_date, (p.created_at AT TIME ZONE 'Africa/Cairo')::date);
  cost := public.access_can('supplier_costs.view');
  RETURN jsonb_build_object(
    'profile', jsonb_build_object(
      'id', p.id, 'name', p.full_name, 'email', p.email, 'job_title', p.job_title, 'active', p.is_active,
      'avatar_path', p.avatar_path, 'since', since, 'hire_date', e.hire_date, 'employee_no', e.employee_no,
      'department', e.department, 'status', e.status, 'phone', e.phone,
      'manager', (SELECT full_name FROM public.profiles WHERE id = e.manager_id),
      'roles', coalesce((SELECT jsonb_agg(r.label_ar ORDER BY r.label_ar) FROM public.access_assignments a
                          JOIN public.access_roles r ON r.code = a.role_code WHERE a.user_id = _user), '[]'::jsonb)),
    'crm', jsonb_build_object(
      'calls', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call'),
      'answered', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call'
                     AND outcome NOT IN ('no_answer', 'busy', 'wrong_number')),
      'interested', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call' AND outcome = 'interested'),
      'quotes', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call' AND outcome = 'quote_sent'),
      'won', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'convert'),
      'leads_added', (SELECT count(*) FROM public.crm_leads WHERE created_by = _user),
      'stages', (SELECT coalesce(jsonb_object_agg(stage, n), '{}'::jsonb)
                   FROM (SELECT stage, count(*) n FROM public.crm_leads WHERE owner_id = _user GROUP BY 1) t),
      'due', (SELECT count(*) FROM public.crm_leads WHERE owner_id = _user AND stage NOT IN ('won', 'lost') AND next_call_at < now())),
    'bookings', jsonb_build_object(
      'count', (SELECT count(*) FROM public.reservations WHERE created_by = _user AND status <> 'draft'),
      'cancelled', (SELECT count(*) FROM public.reservations WHERE created_by = _user AND status = 'cancelled'),
      'following', (SELECT count(*) FROM public.reservations WHERE owner_id = _user AND status NOT IN ('draft', 'cancelled', 'completed')),
      'customers', (SELECT count(DISTINCT customer_party_id) FROM public.reservations WHERE created_by = _user AND status <> 'draft'),
      'money', coalesce((
        SELECT jsonb_agg(jsonb_build_object('currency', currency, 'sold', sold, 'profit', CASE WHEN cost THEN sold - costs END) ORDER BY sold DESC)
          FROM (SELECT t.currency, sum(t.sell_total) sold, sum(t.cost_total) costs
                  FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                 WHERE r.created_by = _user AND r.status NOT IN ('draft', 'cancelled') AND t.status <> 'cancelled'
                 GROUP BY t.currency) m), '[]'::jsonb)),
    'months', coalesce((
      SELECT jsonb_agg(jsonb_build_object('month', mo,
        'calls', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call'
                    AND date_trunc('month', created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'interested', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'call' AND outcome = 'interested'
                    AND date_trunc('month', created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'won', (SELECT count(*) FROM public.crm_activities WHERE user_id = _user AND kind = 'convert'
                    AND date_trunc('month', created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'bookings', (SELECT count(*) FROM public.reservations WHERE created_by = _user AND status <> 'draft'
                    AND date_trunc('month', created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'cancelled', (SELECT count(*) FROM public.reservations WHERE created_by = _user AND status = 'cancelled'
                    AND date_trunc('month', created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'sold', (SELECT coalesce(sum(t.sell_total), 0) FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
                  WHERE r.created_by = _user AND r.status NOT IN ('draft', 'cancelled') AND t.status <> 'cancelled' AND t.currency = 'EGP'
                    AND date_trunc('month', r.created_at AT TIME ZONE 'Africa/Cairo') = mo),
        'present', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND check_in_at IS NOT NULL
                    AND date_trunc('month', work_date) = mo),
        'late', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND coalesce(late_min, 0) > 0
                    AND date_trunc('month', work_date) = mo)) ORDER BY mo DESC)
        FROM generate_series(date_trunc('month', greatest(since, (now() AT TIME ZONE 'Africa/Cairo')::date - interval '23 months')),
                             date_trunc('month', now() AT TIME ZONE 'Africa/Cairo'), interval '1 month') mo), '[]'::jsonb),
    'attendance', jsonb_build_object(
      'days', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND check_in_at IS NOT NULL),
      'late', (SELECT count(*) FROM public.hr_attendance WHERE user_id = _user AND coalesce(late_min, 0) > 0),
      'late_min', (SELECT coalesce(sum(late_min), 0) FROM public.hr_attendance WHERE user_id = _user),
      'leave_days', (SELECT coalesce(sum(days), 0) FROM public.hr_leave_requests WHERE user_id = _user AND status = 'approved')),
    'recent', jsonb_build_object(
      'activities', coalesce((
        SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
          SELECT jsonb_build_object('at', a.created_at, 'kind', a.kind, 'outcome', a.outcome, 'note', a.note,
                                    'lead', l.company, 'lead_id', l.id) x
            FROM public.crm_activities a JOIN public.crm_leads l ON l.id = a.lead_id
           WHERE a.user_id = _user ORDER BY a.created_at DESC LIMIT 20) t), '[]'::jsonb),
      'bookings', coalesce((
        SELECT jsonb_agg(x ORDER BY x->>'at' DESC) FROM (
          SELECT jsonb_build_object('at', r.created_at, 'id', r.id, 'ref', r.ref, 'status', r.status, 'guest', r.lead_guest,
                                    'customer', (SELECT name FROM public.parties WHERE id = r.customer_party_id)) x
            FROM public.reservations r WHERE r.created_by = _user AND r.status <> 'draft'
           ORDER BY r.created_at DESC LIMIT 15) t), '[]'::jsonb)));
END $$;

CREATE OR REPLACE FUNCTION ops_private.staff_list() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('kpis.view_all') OR public.access_can('crm.manage')) THEN
    RAISE EXCEPTION 'للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job_title', p.job_title,
      'active', p.is_active, 'avatar_path', p.avatar_path,
      'roles', (SELECT coalesce(jsonb_agg(r.label_ar), '[]'::jsonb) FROM public.access_assignments a
                  JOIN public.access_roles r ON r.code = a.role_code WHERE a.user_id = p.id))
      ORDER BY p.is_active DESC, p.full_name)
    FROM public.profiles p WHERE NOT coalesce(p.is_demo, false)), '[]'::jsonb);
END $$;

-- ── public wrappers ──────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.crm_leads_list() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_leads_list() $$;
CREATE OR REPLACE FUNCTION public.crm_lead_get(_id uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_lead_get(_id) $$;
CREATE OR REPLACE FUNCTION public.crm_lead_save(_id uuid, _p jsonb) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_lead_save(_id, _p) $$;
CREATE OR REPLACE FUNCTION public.crm_import(_rows jsonb, _source text, _owners uuid[]) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_import(_rows, _source, _owners) $$;
CREATE OR REPLACE FUNCTION public.crm_log(_lead uuid, _outcome text, _note text, _next timestamptz, _reason text, _hope boolean)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_log(_lead, _outcome, _note, _next, _reason, _hope) $$;
CREATE OR REPLACE FUNCTION public.crm_assign(_leads uuid[], _to uuid) RETURNS integer LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_assign(_leads, _to) $$;
CREATE OR REPLACE FUNCTION public.crm_convert(_lead uuid, _note text) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_convert(_lead, _note) $$;
CREATE OR REPLACE FUNCTION public.crm_due() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_due() $$;
CREATE OR REPLACE FUNCTION public.crm_report(_from date, _to date) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.crm_report(_from, _to) $$;
CREATE OR REPLACE FUNCTION public.staff_overview(_user uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.staff_overview(_user) $$;
CREATE OR REPLACE FUNCTION public.staff_list() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT ops_private.staff_list() $$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'crm_leads_list()', 'crm_lead_get(uuid)', 'crm_lead_save(uuid,jsonb)', 'crm_import(jsonb,text,uuid[])',
    'crm_log(uuid,text,text,timestamptz,text,boolean)', 'crm_assign(uuid[],uuid)', 'crm_convert(uuid,text)',
    'crm_due()', 'crm_report(date,date)', 'staff_overview(uuid)', 'staff_list()'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION public.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION public.%s TO authenticated', f);
    EXECUTE format('REVOKE ALL ON FUNCTION ops_private.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops_private.%s TO authenticated', f);
  END LOOP;
  FOREACH f IN ARRAY ARRAY['crm_need(boolean)', 'crm_lead_for(uuid)', 'crm_row(public.crm_leads)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION ops_private.%s FROM public, anon', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION ops_private.%s TO authenticated', f);
  END LOOP;
END $$;
