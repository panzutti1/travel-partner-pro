-- «التنبيهات والقرارات» (owner 2026-11-29). The owner changed decision P6 («للعلم بس»): the GM can now record a decision
-- on an alert, with a responsible employee and a review date, then close it with the outcome. Nothing here touches money,
-- bookings or balances: the only writes are the GM's thresholds and decisions (audited).
-- Four new alerts (GM sets the thresholds, defaults below), next to the four of 20261128190000 (left unchanged):
--   5. unclosed_booking — a booking that finished (ops done) and its money is still not settled after N days
--   6. falling_sales    — sales (by booking day) month to date vs the previous month to the same day, company and per segment
--   7. supplier_owed    — what we still owe a supplier on bookings that finished N days ago, at or above an amount
--   8. cost_loss        — a live service with no cost, or sold under its cost (prices waiting for the GM are left out:
--                         they are already in the GM desk)
-- A decision follows its alert by kind + key (customer / booking / supplier / segment / target). It stays on the list with
-- a mark; when the review date passes and the alert is still there it shows as late. The employee in charge sees his own
-- open decisions only (wording, subject, date) on «مؤشرات الأداء» — no amounts.

ALTER TABLE public.strat_alert_settings DROP CONSTRAINT IF EXISTS strat_alert_settings_kind_check;
ALTER TABLE public.strat_alert_settings ADD CONSTRAINT strat_alert_settings_kind_check CHECK (kind IN (
  'stopped_customer', 'debt', 'delayed_target', 'falling_margin',
  'unclosed_booking', 'falling_sales', 'supplier_owed', 'cost_loss'));

INSERT INTO public.strat_alert_settings (kind, settings) VALUES
  ('unclosed_booking', '{"after_days": 7}'),
  ('falling_sales', '{"drop_pct": 15, "min_sales": 50000}'),
  ('supplier_owed', '{"after_days": 7, "min_amount": 5000}'),
  ('cost_loss', '{"min_loss": 0, "days_back": 90}')
ON CONFLICT (kind) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.strat_decisions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_kind text NOT NULL CHECK (alert_kind IN ('stopped_customer', 'debt', 'delayed_target', 'falling_margin',
                                                 'unclosed_booking', 'falling_sales', 'supplier_owed', 'cost_loss', 'general')),
  subject_key text NOT NULL DEFAULT '',
  subject_label text NOT NULL DEFAULT '',
  alert_snapshot jsonb,
  decision text NOT NULL CHECK (length(btrim(decision)) BETWEEN 3 AND 2000),
  assignee uuid REFERENCES public.profiles(id),
  review_on date NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed', 'cancelled')),
  outcome text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  closed_by uuid REFERENCES public.profiles(id),
  closed_at timestamptz,
  CHECK (status = 'open' OR (closed_at IS NOT NULL AND length(btrim(coalesce(outcome, ''))) >= 2))
);
COMMENT ON TABLE public.strat_decisions IS 'قرارات المدير العام على التنبيهات (مسؤول + موعد مراجعة + النتيجة). مش بتغيّر فلوس ولا حجوزات.';
ALTER TABLE public.strat_decisions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_decisions FROM PUBLIC, anon, authenticated;
-- one open decision per alert item (a general decision can repeat)
CREATE UNIQUE INDEX IF NOT EXISTS strat_decisions_open ON public.strat_decisions (alert_kind, subject_key)
  WHERE status = 'open' AND alert_kind <> 'general';
CREATE INDEX IF NOT EXISTS strat_decisions_assignee ON public.strat_decisions (assignee) WHERE status = 'open';

-- the four new alerts (same window rules as strat_private.alerts)
CREATE OR REPLACE FUNCTION strat_private.alerts_more(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  asof date := least(coalesce(_to, today), today);
  d0 date := date_trunc('month', asof)::date;
  p1 date := (d0 - interval '1 month')::date;
  p1_end date := least((p1 + (asof - d0))::date, (d0 - 1));
  board jsonb := '[]'::jsonb;
  s5 jsonb := '[]'::jsonb; s6 jsonb; s7 jsonb := '[]'::jsonb; s8 jsonb;
  ub_days int; dp numeric; ms numeric; so_days int; so_min numeric; cl_min numeric; cl_back int;
  loaded boolean := false;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'التنبيهات التنفيذية للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  ub_days := strat_private.alert_setting('unclosed_booking', 'after_days', 7);
  dp := strat_private.alert_setting('falling_sales', 'drop_pct', 15);
  ms := strat_private.alert_setting('falling_sales', 'min_sales', 50000);
  so_days := strat_private.alert_setting('supplier_owed', 'after_days', 7);
  so_min := strat_private.alert_setting('supplier_owed', 'min_amount', 5000);
  cl_min := strat_private.alert_setting('cost_loss', 'min_loss', 0);
  cl_back := strat_private.alert_setting('cost_loss', 'days_back', 90);

  -- 5 + 7 read the completion board (as of today); it is GM only too
  IF public.access_can('strategy.completion') THEN
    board := coalesce(strat_private.completion_board()->'bookings', '[]'::jsonb);
    loaded := true;  -- completion_board() filled _pl_lines just now

    SELECT coalesce(jsonb_agg(x ORDER BY (x->>'days')::int DESC), '[]'::jsonb) INTO s5 FROM (
      SELECT jsonb_build_object('bk', b->>'bk', 'rid', b->>'rid', 'ref', b->>'ref',
               'customer_id', b->>'customer_id', 'customer', b->>'customer', 'seller', b->>'seller',
               'last_day', b->>'last_day', 'days', today - (b->>'last_day')::date, 'reasons', b->'reasons',
               'customer_owed', (b->>'customer_owed')::numeric, 'supplier_payable', (b->>'supplier_payable')::numeric,
               'pending', (b->>'pending')::numeric) AS x
        FROM jsonb_array_elements(board) b
       WHERE (b->>'ops_done')::boolean AND NOT (b->>'fin_settled')::boolean
         AND b->>'last_day' IS NOT NULL AND today - (b->>'last_day')::date >= ub_days) z;

    WITH s AS (
      SELECT (x->>'supplier_id')::uuid AS sup, x->>'supplier' AS name, x->>'currency' AS cur,
             (x->>'payable')::numeric AS payable, b->>'bk' AS bk, (b->>'last_day')::date AS last_day
        FROM jsonb_array_elements(board) b, jsonb_array_elements(b->'suppliers') x
       WHERE b->>'last_day' IS NOT NULL AND today - (b->>'last_day')::date >= so_days
         AND (x->>'payable')::numeric > 0.005),
    c AS (SELECT sup, cur, sum(payable) AS amt FROM s GROUP BY 1, 2),
    -- a currency with no automatic rate today is listed apart (fx_missing), never dropped
    g AS (SELECT s.sup, min(s.name) AS name, count(DISTINCT s.bk) AS bookings, min(s.last_day) AS oldest,
                 (SELECT coalesce(sum(c.amt * strat_private.fx_on(c.cur, today)), 0) FROM c WHERE c.sup = s.sup) AS owed,
                 (SELECT jsonb_agg(c.cur ORDER BY c.cur) FROM c WHERE c.sup = s.sup AND strat_private.fx_on(c.cur, today) IS NULL) AS fx_missing,
                 (SELECT jsonb_agg(jsonb_build_object('currency', c.cur, 'amount', round(c.amt, 2)) ORDER BY c.cur)
                    FROM c WHERE c.sup = s.sup) AS by_cur
            FROM s GROUP BY s.sup)
    SELECT coalesce(jsonb_agg(x ORDER BY (x->>'owed')::numeric DESC), '[]'::jsonb) INTO s7 FROM (
      SELECT jsonb_build_object('supplier_id', g.sup, 'supplier', g.name, 'owed', round(g.owed, 2),
               'by_currency', g.by_cur, 'fx_missing', coalesce(g.fx_missing, '[]'::jsonb),
               'bookings', g.bookings, 'oldest_end', g.oldest, 'days', today - g.oldest) AS x
        FROM g WHERE g.owed >= so_min OR g.fx_missing IS NOT NULL) z;
  END IF;

  IF NOT loaded THEN PERFORM strat_private.plan_load(); END IF;

  -- 6. falling sales: booked month to date vs the previous month to the same day, company and per segment
  WITH cur AS (SELECT segment, sum(sell * rate_c) AS s FROM _pl_lines
                WHERE NOT cancelled AND created_day BETWEEN d0 AND asof GROUP BY ROLLUP (segment)),
       prv AS (SELECT segment, sum(sell * rate_c) AS s FROM _pl_lines
                WHERE NOT cancelled AND created_day BETWEEN p1 AND p1_end GROUP BY ROLLUP (segment))
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'drop_pct')::numeric DESC), '[]'::jsonb) INTO s6 FROM (
    SELECT jsonb_build_object('segment', coalesce(p.segment, 'company'),
             'sales', round(coalesce(c.s, 0), 2), 'previous', round(p.s, 2),
             'drop_pct', round(100 * (p.s - coalesce(c.s, 0)) / p.s, 1),
             'from', d0, 'to', asof, 'previous_from', p1, 'previous_to', p1_end) AS x
      FROM prv p LEFT JOIN cur c ON c.segment IS NOT DISTINCT FROM p.segment
     WHERE p.s >= ms AND p.s > 0 AND 100 * (p.s - coalesce(c.s, 0)) / p.s >= dp) z;

  -- 8. a live service with no cost, or sold under its cost (booked in the last `days_back` days); a booking whose price
  --    waits for the GM (or was refused) is in the GM desk, not here
  WITH l AS (
    SELECT l.* FROM _pl_lines l
     WHERE NOT l.cancelled AND l.created_day BETWEEN asof - cl_back AND asof
       AND NOT EXISTS (SELECT 1 FROM public.price_held_sells h
                        WHERE h.status = 'held' AND l.line_kind = 'extra' AND h.extra_id = l.line_id)
       AND NOT ops_private.price_waiting(l.rid)),
  b AS (SELECT bk,
               count(*) FILTER (WHERE cost IS NULL AND sell <> 0) AS missing,
               sum((cost - sell) * rate_c) FILTER (WHERE cost IS NOT NULL AND cost > sell) AS loss,
               (array_agg(customer))[1] AS customer, (array_agg(seller ORDER BY created_day, rid))[1] AS seller,
               min(created_day) AS created
          FROM l GROUP BY bk),
  rf AS (SELECT coalesce(r.group_id, r.id) AS bk,
                (array_agg(r.id ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS rid,
                (array_agg(r.ref ORDER BY (r.status = 'cancelled'), r.created_at, r.ref))[1] AS ref
           FROM public.reservations r WHERE r.status <> 'draft' AND coalesce(r.group_id, r.id) IN (SELECT bk FROM b)
          GROUP BY 1)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'loss')::numeric DESC, (x->>'missing')::int DESC), '[]'::jsonb) INTO s8 FROM (
    SELECT jsonb_build_object('bk', b.bk, 'rid', rf.rid, 'ref', rf.ref, 'customer_id', b.customer, 'customer', c.name,
             'seller', pr.full_name, 'created', b.created, 'missing', b.missing, 'loss', round(coalesce(b.loss, 0), 2),
             'reason', CASE WHEN b.missing > 0 AND coalesce(b.loss, 0) > 0 THEN 'both'
                            WHEN b.missing > 0 THEN 'missing_cost' ELSE 'loss' END) AS x
      FROM b LEFT JOIN rf ON rf.bk = b.bk
      LEFT JOIN public.parties c ON c.id = b.customer LEFT JOIN public.profiles pr ON pr.id = b.seller
     WHERE b.missing > 0 OR coalesce(b.loss, 0) > greatest(cl_min, 0.005)) z;

  RETURN jsonb_build_object(
    'unclosed_booking', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'unclosed_booking') IS NOT FALSE THEN s5 ELSE '[]'::jsonb END,
    'falling_sales', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'falling_sales') IS NOT FALSE THEN s6 ELSE '[]'::jsonb END,
    'supplier_owed', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'supplier_owed') IS NOT FALSE THEN s7 ELSE '[]'::jsonb END,
    'cost_loss', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'cost_loss') IS NOT FALSE THEN s8 ELSE '[]'::jsonb END);
END $$;

-- the key a decision follows for each alert item
CREATE OR REPLACE FUNCTION strat_private.alert_key(_kind text, x jsonb) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE _kind
    WHEN 'stopped_customer' THEN x->>'customer_id'
    WHEN 'debt' THEN x->>'customer_id'
    WHEN 'delayed_target' THEN concat_ws(':', x->>'metric', coalesce(x->>'dim', ''), coalesce(x->>'ref', ''))
    WHEN 'falling_margin' THEN concat_ws(':', x->>'segment', x->>'from')
    WHEN 'falling_sales' THEN concat_ws(':', x->>'segment', x->>'from')
    WHEN 'unclosed_booking' THEN x->>'bk'
    WHEN 'cost_loss' THEN x->>'bk'
    WHEN 'supplier_owed' THEN x->>'supplier_id' END
$$;

-- the page: all eight alerts (each item with its key), decisions, and the employees a decision can go to
CREATE OR REPLACE FUNCTION strat_private.alert_board(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  a jsonb; k text; keyed jsonb := '{}'::jsonb; live text[] := '{}'; off text[];
  kinds text[] := ARRAY['stopped_customer', 'debt', 'delayed_target', 'falling_margin',
                        'unclosed_booking', 'falling_sales', 'supplier_owed', 'cost_loss'];
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'التنبيهات والقرارات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  a := strat_private.alerts(_to) || strat_private.alerts_more(_to);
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
  IF _kind IS NULL OR _kind NOT IN ('stopped_customer', 'debt', 'delayed_target', 'falling_margin', 'unclosed_booking',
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
  RETURN to_jsonb(r);
END $$;

-- close (with the outcome) or cancel (a decision made by mistake, with the reason); a closed decision stays as history
CREATE OR REPLACE FUNCTION strat_private.decision_close(_id uuid, _outcome text, _cancel boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.strat_decisions;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'القرارات للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF length(btrim(coalesce(_outcome, ''))) < 2 THEN
    RAISE EXCEPTION '%', CASE WHEN _cancel THEN 'اكتب سبب الإلغاء' ELSE 'اكتب النتيجة' END USING ERRCODE = '22023';
  END IF;
  SELECT * INTO r FROM public.strat_decisions WHERE id = _id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'القرار مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF r.status <> 'open' THEN RAISE EXCEPTION 'القرار ده اتقفل قبل كده' USING ERRCODE = '22023'; END IF;
  UPDATE public.strat_decisions SET status = CASE WHEN _cancel THEN 'cancelled' ELSE 'closed' END,
         outcome = left(btrim(_outcome), 2000), closed_by = auth.uid(), closed_at = now()
   WHERE id = _id RETURNING * INTO r;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), CASE WHEN _cancel THEN 'strategy_decision_cancel' ELSE 'strategy_decision_close' END,
          'strat_decisions', r.id, jsonb_build_object('outcome', r.outcome));
  RETURN to_jsonb(r);
END $$;

-- an employee: his own open decisions only (no amounts, no alert numbers, no alert kind)
CREATE OR REPLACE FUNCTION strat_private.my_decisions() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  -- `topic` is a neutral word (no «خسارة» / «هامش»): the employee never learns profit from it
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', d.id,
           'topic', CASE d.alert_kind WHEN 'debt' THEN 'collection' WHEN 'stopped_customer' THEN 'customer'
                      WHEN 'unclosed_booking' THEN 'booking' WHEN 'cost_loss' THEN 'booking' WHEN 'supplier_owed' THEN 'supplier'
                      WHEN 'falling_sales' THEN 'sales' WHEN 'falling_margin' THEN 'sales' WHEN 'delayed_target' THEN 'target'
                      ELSE 'general' END,
           'label', d.subject_label,
           'decision', d.decision, 'review_on', d.review_on, 'created_at', d.created_at, 'by', p.full_name,
           'late', d.review_on < (now() AT TIME ZONE 'Africa/Cairo')::date) ORDER BY d.review_on, d.created_at), '[]'::jsonb)
    FROM public.strat_decisions d LEFT JOIN public.profiles p ON p.id = d.created_by
   WHERE d.status = 'open' AND d.assignee = auth.uid() AND auth.uid() IS NOT NULL
$$;

-- thresholds for the new alerts too (same rules as before)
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

CREATE OR REPLACE FUNCTION public.strategy_alert_board(_to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.alert_board(_to) $$;
CREATE OR REPLACE FUNCTION public.strategy_decision_save(_kind text, _key text, _label text, _snapshot jsonb,
  _decision text, _assignee uuid, _review_on date) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT strat_private.decision_save(_kind, _key, _label, _snapshot, _decision, _assignee, _review_on) $$;
CREATE OR REPLACE FUNCTION public.strategy_decision_close(_id uuid, _outcome text, _cancel boolean DEFAULT false) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.decision_close(_id, _outcome, _cancel) $$;
CREATE OR REPLACE FUNCTION public.my_strategy_decisions() RETURNS jsonb
LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT strat_private.my_decisions() $$;

REVOKE ALL ON FUNCTION strat_private.alerts_more(date), strat_private.alert_key(text, jsonb), strat_private.alert_board(date),
  strat_private.decision_save(text, text, text, jsonb, text, uuid, date), strat_private.decision_close(uuid, text, boolean),
  strat_private.my_decisions() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION strat_private.alerts_more(date), strat_private.alert_key(text, jsonb), strat_private.alert_board(date),
  strat_private.decision_save(text, text, text, jsonb, text, uuid, date), strat_private.decision_close(uuid, text, boolean),
  strat_private.my_decisions() TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_alert_board(date), public.strategy_decision_save(text, text, text, jsonb, text, uuid, date),
  public.strategy_decision_close(uuid, text, boolean), public.my_strategy_decisions() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_alert_board(date), public.strategy_decision_save(text, text, text, jsonb, text, uuid, date),
  public.strategy_decision_close(uuid, text, boolean), public.my_strategy_decisions() TO authenticated;
