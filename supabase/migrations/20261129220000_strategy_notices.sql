-- «ميعاده عدّى ولسه ما اتسجلش إنه اتنفذ» + notices to employees (owner 2026-11-29, on screen):
--  * a fifth new alert `not_executed`: a live booking whose last day (last service start, or the supplier's end —
--    hotel check-out) is `after_days` (1) behind and that is not executed yet (strat_private.booking_completion:
--    hotel checked out, round trip back, others checked in). Shown to the GM with the other alerts; the seller of the
--    booking (owner of its first live line) gets ONE bell notice per booking (no amounts) asking to record it — only
--    for a last day within 30 days, never for a no-show (`no_show_at`, shown to the GM as «اتسجل لم يسكن»).
--  * a decision with a responsible employee rings his bell at once («مطلوب منك»), and once more when its review date
--    passed while it is still open. Wording only: never the alert's amounts or name.
-- Notices go through ops_private.notify (inbox_items, kinds 'assigned' / 'booking_update'); a daily job
-- (vx-strategy-notify, 05:10 UTC) sends the reminders, each once (strat_notices). Nothing touches money or bookings.

ALTER TABLE public.strat_alert_settings DROP CONSTRAINT IF EXISTS strat_alert_settings_kind_check;
ALTER TABLE public.strat_alert_settings ADD CONSTRAINT strat_alert_settings_kind_check CHECK (kind IN (
  'stopped_customer', 'debt', 'delayed_target', 'falling_margin',
  'unclosed_booking', 'not_executed', 'falling_sales', 'supplier_owed', 'cost_loss'));
INSERT INTO public.strat_alert_settings (kind, settings) VALUES ('not_executed', '{"after_days": 1}')
ON CONFLICT (kind) DO NOTHING;

ALTER TABLE public.strat_decisions DROP CONSTRAINT IF EXISTS strat_decisions_alert_kind_check;
ALTER TABLE public.strat_decisions ADD CONSTRAINT strat_decisions_alert_kind_check CHECK (alert_kind IN (
  'stopped_customer', 'debt', 'delayed_target', 'falling_margin', 'unclosed_booking', 'not_executed',
  'falling_sales', 'supplier_owed', 'cost_loss', 'general'));

-- what was already sent, so every notice goes once
CREATE TABLE IF NOT EXISTS public.strat_notices (
  kind text NOT NULL,
  key text NOT NULL,
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  sent_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (kind, key, user_id)
);
ALTER TABLE public.strat_notices ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_notices FROM PUBLIC, anon, authenticated;

-- live bookings whose last day passed `_after` days ago and are still not executed (no permission check: called only
-- by the GM's board and the daily job; not granted to anybody)
CREATE OR REPLACE FUNCTION strat_private.not_executed(_after int) RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  WITH t AS (SELECT (now() AT TIME ZONE 'Africa/Cairo')::date AS today),
  -- live reservations not executed yet — the same rule as strat_private.booking_completion's `ops_done` (hotel checked
  -- out, round trip back, others checked in); filtered first so the heavier work below runs on these keys only
  ne AS (SELECT coalesce(r.group_id, r.id) AS bk,
                CASE WHEN b.no_show_at IS NOT NULL THEN 'no_show'
                     WHEN b.stage IS NULL THEN 'no_stage'
                     WHEN b.stage <> 'checked_in' THEN b.stage
                     WHEN nullif(e.details->>'return_date', '') IS NOT NULL AND b.return_in_at IS NULL THEN 'return_missing'
                     ELSE 'checkout_missing' END AS why
           FROM public.reservations r
           LEFT JOIN public.hotel_bookings b ON b.reservation_id = r.id
           LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
          WHERE r.status NOT IN ('draft', 'cancelled') AND coalesce(b.stage, '') <> 'cancelled'
            AND NOT coalesce(b.stage = 'checked_in' AND CASE
                  WHEN b.kind = 'hotel' OR e.service_kind = 'hotel' THEN b.checked_out_at IS NOT NULL AND b.checked_out_at <= now()
                  WHEN nullif(e.details->>'return_date', '') IS NOT NULL THEN b.return_in_at IS NOT NULL
                  ELSE true END, false)),
  why AS (SELECT bk, array_agg(DISTINCT why ORDER BY why) AS stages FROM ne GROUP BY bk),
  lf AS (SELECT * FROM strat_private.line_facts() WHERE NOT cancelled AND bk IN (SELECT bk FROM why)),
  own AS (SELECT DISTINCT ON (bk) bk, seller, customer FROM lf ORDER BY bk, created_day, rid),
  cand AS (SELECT bk, max(sdate) AS last_start FROM lf GROUP BY bk
            HAVING max(sdate) <= (SELECT today FROM t) - greatest(_after, 0)),
  st AS (SELECT * FROM (
           SELECT c.bk, greatest(c.last_start,
                    (SELECT max(nullif(ops_private.group_settle_core(c.bk, x.supplier, x.currency)->>'end', '')::date)
                       FROM (SELECT DISTINCT supplier, currency FROM lf WHERE lf.bk = c.bk AND supplier IS NOT NULL) x)) AS last_day
             FROM cand c) z
          WHERE z.last_day <= (SELECT today FROM t) - greatest(_after, 0)),
  rf AS (SELECT coalesce(r.group_id, r.id) AS bk,
                (array_agg(r.id ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS rid,
                (array_agg(r.ref ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS ref
           FROM public.reservations r WHERE r.status <> 'draft' AND coalesce(r.group_id, r.id) IN (SELECT bk FROM st)
          GROUP BY 1)
  SELECT coalesce(jsonb_agg(jsonb_build_object('bk', st.bk, 'rid', rf.rid, 'ref', rf.ref,
           'customer_id', o.customer, 'customer', c.name, 'seller_id', o.seller, 'seller', p.full_name,
           'last_day', st.last_day, 'days', (SELECT today FROM t) - st.last_day,
           'stages', to_jsonb(coalesce(w.stages, '{}'::text[])))
           ORDER BY st.last_day, rf.ref), '[]'::jsonb)
    FROM st LEFT JOIN own o ON o.bk = st.bk LEFT JOIN rf ON rf.bk = st.bk LEFT JOIN why w ON w.bk = st.bk
    LEFT JOIN public.parties c ON c.id = o.customer LEFT JOIN public.profiles p ON p.id = o.seller
$$;

-- the daily job: the seller of each overdue booking (once; only bookings whose last day is within 30 days, so an old
-- backlog doesn't flood anyone, and never a no-show), and the employee of each decision past its review date (once)
CREATE OR REPLACE FUNCTION strat_private.notify_due() RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x jsonb; d record; n int := 0; seller uuid;
BEGIN
  IF (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'not_executed') IS NOT FALSE THEN
    FOR x IN SELECT * FROM jsonb_array_elements(
               strat_private.not_executed(strat_private.alert_setting('not_executed', 'after_days', 1)::int)) LOOP
      seller := nullif(x->>'seller_id', '')::uuid;
      CONTINUE WHEN seller IS NULL OR (x->>'days')::int > 30 OR x->'stages' ? 'no_show'
        OR EXISTS (SELECT 1 FROM public.strat_notices WHERE kind = 'not_executed' AND key = x->>'bk' AND user_id = seller);
      PERFORM ops_private.notify(ARRAY[seller], NULL, 'booking_update', 'حجز محتاج يتسجل إنه اتنفذ',
        concat_ws(' ', 'الحجز', nullif(x->>'ref', ''), CASE WHEN coalesce(x->>'customer', '') <> '' THEN '(' || (x->>'customer') || ')' END,
                  'آخر يوم فيه', x->>'last_day' || '، ولسه ما اتسجلش إنه اتنفذ. افتحه وسجّل التسكين أو الخروج أو العودة.'),
        '/booking-stages?open=' || coalesce(x->>'rid', ''), nullif(x->>'rid', '')::uuid);
      INSERT INTO public.strat_notices (kind, key, user_id) VALUES ('not_executed', x->>'bk', seller) ON CONFLICT DO NOTHING;
      n := n + 1;
    END LOOP;
  END IF;
  FOR d IN SELECT * FROM public.strat_decisions
            WHERE status = 'open' AND assignee IS NOT NULL AND review_on < (now() AT TIME ZONE 'Africa/Cairo')::date
              AND NOT EXISTS (SELECT 1 FROM public.strat_notices s
                               WHERE s.kind = 'decision_late' AND s.key = strat_decisions.id::text AND s.user_id = strat_decisions.assignee) LOOP
    PERFORM ops_private.notify(ARRAY[d.assignee], NULL, 'assigned', 'فات موعد مراجعة قرار مطلوب منك',
      concat_ws(' — ', nullif(d.subject_label, ''), d.decision, 'كان موعده ' || to_char(d.review_on, 'YYYY-MM-DD')), '/kpis', NULL);
    INSERT INTO public.strat_notices (kind, key, user_id) VALUES ('decision_late', d.id::text, d.assignee) ON CONFLICT DO NOTHING;
    n := n + 1;
  END LOOP;
  RETURN n;
END $$;

CREATE OR REPLACE FUNCTION strat_private.alert_key(_kind text, x jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE _kind
    WHEN 'stopped_customer' THEN x->>'customer_id'
    WHEN 'debt' THEN x->>'customer_id'
    WHEN 'delayed_target' THEN concat_ws(':', x->>'metric', coalesce(x->>'dim', ''), coalesce(x->>'ref', ''))
    WHEN 'falling_margin' THEN concat_ws(':', x->>'segment', x->>'from')
    WHEN 'falling_sales' THEN concat_ws(':', x->>'segment', x->>'from')
    WHEN 'unclosed_booking' THEN x->>'bk'
    WHEN 'not_executed' THEN x->>'bk'
    WHEN 'cost_loss' THEN x->>'bk'
    WHEN 'supplier_owed' THEN x->>'supplier_id' END
$$;

CREATE OR REPLACE FUNCTION strat_private.alert_board(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  a jsonb; k text; keyed jsonb := '{}'::jsonb; live text[] := '{}'; off text[];
  kinds text[] := ARRAY['stopped_customer', 'debt', 'delayed_target', 'falling_margin',
                        'unclosed_booking', 'not_executed', 'falling_sales', 'supplier_owed', 'cost_loss'];
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'التنبيهات والقرارات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  a := strat_private.alerts(_to) || strat_private.alerts_more(_to)
       || jsonb_build_object('not_executed',
            CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'not_executed') IS NOT FALSE
                 THEN strat_private.not_executed(strat_private.alert_setting('not_executed', 'after_days', 1)::int)
                 ELSE '[]'::jsonb END);
  -- an alert switched off (or the plan alert with no approved plan) says nothing about its decisions
  off := ARRAY(SELECT kind FROM public.strat_alert_settings WHERE NOT enabled)
         || CASE WHEN coalesce((a->>'delayed_target_active')::boolean, false) THEN '{}'::text[] ELSE ARRAY['delayed_target'] END
         || CASE WHEN public.access_can('strategy.completion') THEN '{}'::text[] ELSE ARRAY['unclosed_booking', 'supplier_owed'] END;
  FOREACH k IN ARRAY kinds LOOP
    keyed := keyed || jsonb_build_object(k, (
      SELECT coalesce(jsonb_agg(x || jsonb_build_object('key', strat_private.alert_key(k, x)) ORDER BY o), '[]'::jsonb)
        FROM jsonb_array_elements(coalesce(a->k, '[]'::jsonb)) WITH ORDINALITY t(x, o)));
    live := live || ARRAY(SELECT k || '|' || strat_private.alert_key(k, x) FROM jsonb_array_elements(coalesce(a->k, '[]'::jsonb)) x);
  END LOOP;

  RETURN a || keyed || jsonb_build_object(
    'decisions', (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'id', d.id, 'kind', d.alert_kind, 'key', d.subject_key, 'label', d.subject_label, 'snapshot', d.alert_snapshot,
        'decision', d.decision, 'assignee_id', d.assignee, 'assignee', pa.full_name, 'review_on', d.review_on,
        'status', d.status, 'outcome', d.outcome, 'created_at', d.created_at, 'by', pc.full_name,
        'closed_at', d.closed_at, 'closed_by', px.full_name,
        'alert_active', CASE WHEN d.alert_kind = ANY(off) THEN NULL ELSE (d.alert_kind || '|' || d.subject_key) = ANY(live) END,
        'late', d.status = 'open' AND d.review_on < today)
        ORDER BY (d.status = 'open') DESC, d.review_on, d.created_at), '[]'::jsonb)
      FROM public.strat_decisions d
      LEFT JOIN public.profiles pa ON pa.id = d.assignee LEFT JOIN public.profiles pc ON pc.id = d.created_by
      LEFT JOIN public.profiles px ON px.id = d.closed_by
     WHERE d.status = 'open' OR d.closed_at > now() - interval '120 days'),
    'staff', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.full_name, 'job', p.job_title)
                ORDER BY p.full_name), '[]'::jsonb)
                FROM public.profiles p WHERE p.is_active AND NOT coalesce(p.is_demo, false)),
    'today', today);
END $$;

CREATE OR REPLACE FUNCTION strat_private.decision_save(_kind text, _key text, _label text, _snapshot jsonb,
  _decision text, _assignee uuid, _review_on date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; r public.strat_decisions;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'القرارات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF _kind IS NULL OR _kind NOT IN ('stopped_customer', 'debt', 'delayed_target', 'falling_margin', 'unclosed_booking', 'not_executed',
                                     'falling_sales', 'supplier_owed', 'cost_loss', 'general') THEN
    RAISE EXCEPTION 'تنبيه غير معروف' USING ERRCODE = '22023';
  END IF;
  IF _kind <> 'general' AND EXISTS (SELECT 1 FROM public.strat_decisions
                                     WHERE alert_kind = _kind AND subject_key = coalesce(_key, '') AND status = 'open') THEN
    RAISE EXCEPTION 'فيه قرار مفتوح على التنبيه ده — اقفله الأول' USING ERRCODE = '22023';
  END IF;
  IF length(btrim(coalesce(_decision, ''))) < 3 THEN RAISE EXCEPTION 'اكتب القرار' USING ERRCODE = '22023'; END IF;
  IF _review_on IS NULL OR _review_on < today THEN
    RAISE EXCEPTION 'موعد المراجعة لازم يكون النهارده أو بعده' USING ERRCODE = '22023';
  END IF;
  IF _review_on > today + 366 THEN RAISE EXCEPTION 'موعد المراجعة بعيد قوي (أكتر من سنة)' USING ERRCODE = '22023'; END IF;
  IF _assignee IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _assignee AND is_active AND NOT coalesce(is_demo, false)) THEN
    RAISE EXCEPTION 'الموظف ده مش موجود أو مش شغال' USING ERRCODE = '22023';
  END IF;
  IF coalesce(_kind, '') <> 'general' AND length(coalesce(_key, '')) = 0 THEN
    RAISE EXCEPTION 'القرار لازم يكون على تنبيه' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.strat_decisions (alert_kind, subject_key, subject_label, alert_snapshot, decision, assignee, review_on, created_by)
  VALUES (_kind, coalesce(_key, ''), left(coalesce(_label, ''), 300), _snapshot, btrim(_decision), _assignee, _review_on, auth.uid())
  RETURNING * INTO r;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_decision_create', 'strat_decisions', r.id,
          jsonb_build_object('kind', r.alert_kind, 'key', r.subject_key, 'label', r.subject_label, 'decision', r.decision,
                             'assignee', r.assignee, 'review_on', r.review_on));
  -- the employee in charge hears of it at once (the bell), wording only, never the alert's amounts
  IF r.assignee IS NOT NULL THEN
    PERFORM ops_private.notify(ARRAY[r.assignee], auth.uid(), 'assigned', 'مطلوب منك: قرار من المدير العام',
      concat_ws(' — ', nullif(r.subject_label, ''), r.decision, 'المراجعة ' || to_char(r.review_on, 'YYYY-MM-DD')), '/kpis', NULL);
  END IF;
  RETURN to_jsonb(r);
END $$;

CREATE OR REPLACE FUNCTION strat_private.my_decisions() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  -- `topic` is a neutral word (no «خسارة» / «هامش»): the employee never learns profit from it
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id,
           'topic', CASE d.alert_kind WHEN 'debt' THEN 'collection' WHEN 'stopped_customer' THEN 'customer'
                      WHEN 'unclosed_booking' THEN 'booking' WHEN 'not_executed' THEN 'booking' WHEN 'cost_loss' THEN 'booking' WHEN 'supplier_owed' THEN 'supplier'
                      WHEN 'falling_sales' THEN 'sales' WHEN 'falling_margin' THEN 'sales' WHEN 'delayed_target' THEN 'target'
                      ELSE 'general' END,
           'label', d.subject_label,
           'decision', d.decision, 'review_on', d.review_on, 'created_at', d.created_at, 'by', p.full_name,
           'late', d.review_on < (now() AT TIME ZONE 'Africa/Cairo')::date) ORDER BY d.review_on, d.created_at), '[]'::jsonb)
    FROM public.strat_decisions d LEFT JOIN public.profiles p ON p.id = d.created_by
   WHERE d.status = 'open' AND d.assignee = auth.uid() AND auth.uid() IS NOT NULL
$$;

CREATE OR REPLACE FUNCTION strat_private.alert_settings_save(_kind text, _settings jsonb, _enabled boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE allowed text[]; k text; v jsonb; old jsonb;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'حدود التنبيهات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  allowed := CASE _kind WHEN 'stopped_customer' THEN ARRAY['inactive_days', 'lookback_days', 'min_bookings']
                        WHEN 'debt' THEN ARRAY['grace_days', 'min_amount']
                        WHEN 'delayed_target' THEN ARRAY['below_pct']
                        WHEN 'falling_margin' THEN ARRAY['drop_points', 'min_revenue']
                        WHEN 'unclosed_booking' THEN ARRAY['after_days']
                        WHEN 'not_executed' THEN ARRAY['after_days']
                        WHEN 'falling_sales' THEN ARRAY['drop_pct', 'min_sales']
                        WHEN 'supplier_owed' THEN ARRAY['after_days', 'min_amount']
                        WHEN 'cost_loss' THEN ARRAY['min_loss', 'days_back'] END;
  IF allowed IS NULL THEN RAISE EXCEPTION 'تنبيه غير معروف' USING ERRCODE = '22023'; END IF;
  FOR k, v IN SELECT * FROM jsonb_each(coalesce(_settings, '{}'::jsonb)) LOOP
    IF NOT k = ANY(allowed) THEN RAISE EXCEPTION 'حد غير معروف: %', k USING ERRCODE = '22023'; END IF;
    IF jsonb_typeof(v) <> 'number' OR (v::text)::numeric < 0 THEN
      RAISE EXCEPTION 'اكتب رقم موجب في «%»', k USING ERRCODE = '22023';
    END IF;
  END LOOP;
  IF _kind = 'stopped_customer' AND coalesce((_settings->>'inactive_days')::numeric, 1) < 1 THEN
    RAISE EXCEPTION 'عدد أيام التوقف لازم يكون يوم على الأقل' USING ERRCODE = '22023';
  END IF;
  IF _kind = 'delayed_target' AND coalesce((_settings->>'below_pct')::numeric, 80) > 100 THEN
    RAISE EXCEPTION 'النسبة لازم تكون 100%% أو أقل' USING ERRCODE = '22023';
  END IF;
  IF _kind = 'falling_sales' AND coalesce((_settings->>'drop_pct')::numeric, 15) > 100 THEN
    RAISE EXCEPTION 'النسبة لازم تكون 100%% أو أقل' USING ERRCODE = '22023';
  END IF;
  IF _kind = 'cost_loss' AND coalesce((_settings->>'days_back')::numeric, 90) < 1 THEN
    RAISE EXCEPTION 'عدد الأيام لازم يكون يوم على الأقل' USING ERRCODE = '22023';
  END IF;
  SELECT settings INTO old FROM public.strat_alert_settings WHERE kind = _kind FOR UPDATE;
  INSERT INTO public.strat_alert_settings (kind, settings, enabled, updated_at, updated_by)
  VALUES (_kind, coalesce(old, '{}'::jsonb) || coalesce(_settings, '{}'::jsonb), coalesce(_enabled, true), now(), auth.uid())
  ON CONFLICT (kind) DO UPDATE SET settings = excluded.settings, enabled = excluded.enabled,
                                   updated_at = excluded.updated_at, updated_by = excluded.updated_by;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_alert_settings', 'strat_alert_settings', NULL,
          jsonb_build_object('kind', _kind, 'before', old, 'after', coalesce(old, '{}'::jsonb) || coalesce(_settings, '{}'::jsonb),
                             'enabled', coalesce(_enabled, true)));
  RETURN (SELECT jsonb_build_object('kind', kind, 'settings', settings, 'enabled', enabled)
            FROM public.strat_alert_settings WHERE kind = _kind);
END $$;

REVOKE ALL ON FUNCTION strat_private.not_executed(int), strat_private.notify_due() FROM PUBLIC, anon, authenticated;

DO $cron$ BEGIN
  PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'vx-strategy-notify';
  PERFORM cron.schedule('vx-strategy-notify', '10 5 * * *', 'SELECT strat_private.notify_due()');
END $cron$;
