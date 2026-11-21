-- CRM (owner 2026-11-21): the next call is asked after every open result, the last note shows in the list,
-- and crm_due lists the calls due now for the reminder.
CREATE OR REPLACE FUNCTION ops_private.crm_row(l public.crm_leads) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT to_jsonb(l) - 'name_key' - 'phone_key' - 'import_batch' || jsonb_build_object(
    'owner_name', (SELECT full_name FROM public.profiles WHERE id = l.owner_id),
    'party_code', (SELECT code FROM public.parties WHERE id = l.party_id),
    'last_note', coalesce((SELECT a.note FROM public.crm_activities a
                            WHERE a.lead_id = l.id AND a.kind IN ('call', 'note') AND a.note <> ''
                            ORDER BY a.created_at DESC LIMIT 1), ''))
$$;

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
  -- every result that keeps the lead open needs the next call (owner 2026-11-21: «عشان السيستم يفكره»)
  IF st NOT IN ('lost', 'won') AND v_kind = 'call' AND nxt IS NULL THEN
    RAISE EXCEPTION 'حدد إمتى نكلمه تاني' USING ERRCODE = '23514';
  END IF;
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

CREATE OR REPLACE FUNCTION ops_private.crm_due() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE day_end timestamptz := ((now() AT TIME ZONE 'Africa/Cairo')::date + 1)::timestamp AT TIME ZONE 'Africa/Cairo';
BEGIN
  IF NOT (public.access_can('crm.use') OR public.access_can('crm.manage')) THEN RETURN jsonb_build_object('count', 0); END IF;
  RETURN jsonb_build_object(
    'count', (SELECT count(*) FROM public.crm_leads WHERE owner_id = auth.uid() AND next_call_at < day_end
                AND stage NOT IN ('won', 'lost')),
    'late', (SELECT count(*) FROM public.crm_leads WHERE owner_id = auth.uid() AND next_call_at < now()
                AND stage NOT IN ('won', 'lost')),
    -- calls due within the next 15 minutes (or already due), for the reminder toast
    'soon', coalesce((SELECT jsonb_agg(jsonb_build_object('id', id, 'company', company, 'phone', phone,
                                                          'next_call_at', next_call_at) ORDER BY next_call_at)
                        FROM (SELECT id, company, phone, next_call_at FROM public.crm_leads
                               WHERE owner_id = auth.uid() AND stage NOT IN ('won', 'lost')
                                 AND next_call_at < now() + interval '15 minutes'
                                 AND next_call_at > now() - interval '12 hours'
                               ORDER BY next_call_at LIMIT 20) t), '[]'::jsonb));
END $$;
