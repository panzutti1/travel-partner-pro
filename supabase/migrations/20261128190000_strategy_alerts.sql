-- Executive alerts (decision P6, owner 2026-11-28 «أبدأ فيهم»): four informational alerts inside «القيادة التنفيذية»,
-- General Manager only, thresholds set by the GM from the screen (defaults below). They open the details; nothing is
-- assigned, approved or closed. Read-only on every business table; the only writes are the GM's thresholds.
--   1. stopped_customer — a customer company (not an individual) that used to book and stopped
--   2. debt             — credit customer above its credit limit or past its due date; cash customer past the
--                         booking's due date (`reservations.customer_due_date`). Confirmed paid money only (J1).
--   3. delayed_target   — needs an approved plan; reported as «not active yet» until plans exist
--   4. falling_margin   — realized margin of the period vs the period before it, company and per segment

CREATE TABLE IF NOT EXISTS public.strat_alert_settings (
  kind text PRIMARY KEY CHECK (kind IN ('stopped_customer', 'debt', 'delayed_target', 'falling_margin')),
  settings jsonb NOT NULL,
  enabled boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid REFERENCES public.profiles(id)
);
COMMENT ON TABLE public.strat_alert_settings IS 'حدود التنبيهات التنفيذية (المدير العام بيحددها من «القيادة التنفيذية»)';
ALTER TABLE public.strat_alert_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_alert_settings FROM PUBLIC, anon, authenticated;

INSERT INTO public.strat_alert_settings (kind, settings) VALUES
  ('stopped_customer', '{"inactive_days": 45, "lookback_days": 180, "min_bookings": 2}'),
  ('debt', '{"grace_days": 0, "min_amount": 1000}'),
  ('delayed_target', '{"below_pct": 80}'),
  ('falling_margin', '{"drop_points": 5, "min_revenue": 50000}')
ON CONFLICT (kind) DO NOTHING;

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'strategy.alerts'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

-- the stored value of one threshold, or its default
CREATE OR REPLACE FUNCTION strat_private.alert_setting(_kind text, _key text, _default numeric) RETURNS numeric
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT coalesce((SELECT (settings->>_key)::numeric FROM public.strat_alert_settings WHERE kind = _kind), _default)
$$;

CREATE OR REPLACE FUNCTION strat_private.alerts(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  asof date := least(coalesce(_to, today), today);
  d0 date := date_trunc('month', asof)::date;
  -- the period before: the same number of days just before the month (month to date vs the previous month to the same day)
  p1 date := (d0 - interval '1 month')::date;
  p1_end date := least((p1 + (asof - d0))::date, (d0 - 1));
  s1 jsonb; s2 jsonb; s3 jsonb; s4 jsonb;
  inactive int; lookback int; min_b int; grace int; min_amt numeric; drop_pts numeric; min_rev numeric;
BEGIN
  IF NOT public.access_can('strategy.alerts') THEN
    RAISE EXCEPTION 'التنبيهات التنفيذية للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  inactive := strat_private.alert_setting('stopped_customer', 'inactive_days', 45);
  lookback := strat_private.alert_setting('stopped_customer', 'lookback_days', 180);
  min_b := strat_private.alert_setting('stopped_customer', 'min_bookings', 2);
  grace := strat_private.alert_setting('debt', 'grace_days', 0);
  min_amt := strat_private.alert_setting('debt', 'min_amount', 1000);
  drop_pts := strat_private.alert_setting('falling_margin', 'drop_points', 5);
  min_rev := strat_private.alert_setting('falling_margin', 'min_revenue', 50000);

  IF EXISTS (SELECT 1 FROM pg_class WHERE oid = to_regclass('pg_temp._al_lines')
                AND relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'alerts: unexpected scratch table' USING ERRCODE = '42501';
  END IF;
  CREATE TEMP TABLE IF NOT EXISTS _al_lines ON COMMIT DROP AS SELECT * FROM strat_private.line_facts() LIMIT 0;
  TRUNCATE _al_lines; INSERT INTO _al_lines SELECT * FROM strat_private.line_facts();

  -- 1. customer companies that stopped booking: booked at least `min_bookings` times in the `lookback_days`
  --    before their last booking, and nothing for `inactive_days` since
  WITH lc AS (SELECT customer, max(created_day) AS last_day FROM _al_lines
               WHERE NOT cancelled AND segment <> 'individual' AND created_day <= asof GROUP BY customer),
       c AS (SELECT l.customer, min(l.segment) AS segment, lc.last_day,
                    count(DISTINCT l.bk) FILTER (WHERE l.created_day > lc.last_day - lookback) AS n,
                    sum(l.sell * l.rate_c) AS sales
               FROM _al_lines l JOIN lc ON lc.customer = l.customer
              WHERE NOT l.cancelled AND l.created_day <= asof
              GROUP BY l.customer, lc.last_day)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'days')::int DESC), '[]'::jsonb) INTO s1 FROM (
    SELECT jsonb_build_object('customer_id', c.customer, 'customer', p.name, 'segment', c.segment,
             'last_booking', c.last_day, 'days', asof - c.last_day, 'bookings', c.n,
             'sales', round(c.sales, 2)) AS x
      FROM c JOIN public.parties p ON p.id = c.customer AND p.status = 'active'
     WHERE asof - c.last_day >= inactive AND c.n >= min_b) z;

  -- 2. debt: owed now per customer (confirmed paid money only), what is past its due date, and the credit limit
  WITH per AS (
    SELECT l.customer, l.bk, l.rid, l.currency,
           fin_private.cust_due(l.rid, l.currency) - strat_private.confirmed_paid(l.rid, l.currency)
             - strat_private.planned_at_supplier(l.rid, l.currency) AS owed
      FROM (SELECT DISTINCT rid, bk, currency, customer FROM _al_lines) l
     WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'),
  cust AS (
    SELECT per.customer,
           sum(greatest(per.owed, 0) * strat_private.fx_on(per.currency, asof)) AS owed,
           sum(greatest(per.owed, 0) * strat_private.fx_on(per.currency, asof))
             FILTER (WHERE r.customer_due_date IS NOT NULL AND r.customer_due_date + grace < asof) AS overdue,
           min(r.customer_due_date) FILTER (WHERE per.owed > 0.005 AND r.customer_due_date + grace < asof) AS oldest_due,
           count(DISTINCT per.bk) FILTER (WHERE per.owed > 0.005 AND r.customer_due_date + grace < asof) AS overdue_bookings
      FROM per JOIN public.reservations r ON r.id = per.rid
     GROUP BY per.customer)
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'owed')::numeric DESC), '[]'::jsonb) INTO s2 FROM (
    SELECT jsonb_build_object('customer_id', c.customer, 'customer', p.name, 'segment', ops_private.customer_segment(p),
             'mode', coalesce(p.payment_mode, 'cash'), 'credit_limit', p.credit_limit,
             'owed', round(c.owed, 2), 'overdue', round(coalesce(c.overdue, 0), 2), 'oldest_due', c.oldest_due,
             'overdue_bookings', c.overdue_bookings,
             'over_limit', coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit,
             'reason', CASE WHEN coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit
                                 AND coalesce(c.overdue, 0) > 0 THEN 'over_limit_and_overdue'
                            WHEN coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit
                                 THEN 'over_limit'
                            ELSE 'overdue' END) AS x
      FROM cust c JOIN public.parties p ON p.id = c.customer
     WHERE c.owed >= min_amt
       AND ((coalesce(p.payment_mode, 'cash') = 'credit' AND coalesce(p.credit_limit, 0) > 0 AND c.owed > p.credit_limit)
            OR coalesce(c.overdue, 0) >= min_amt)) z;

  -- 3. delayed targets: needs an approved plan (none yet)
  s3 := '[]'::jsonb;

  -- 4. falling margin: realized margin month to date vs the previous month to the same day, company and per segment
  WITH cur AS (SELECT segment, sum(sell * rate_s) AS rev, sum((sell - cost) * rate_s) AS profit FROM _al_lines
                WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN d0 AND asof GROUP BY ROLLUP (segment)),
       prv AS (SELECT segment, sum(sell * rate_s) AS rev, sum((sell - cost) * rate_s) AS profit FROM _al_lines
                WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN p1 AND p1_end GROUP BY ROLLUP (segment))
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'drop')::numeric DESC), '[]'::jsonb) INTO s4 FROM (
    SELECT jsonb_build_object('segment', coalesce(c.segment, 'company'),
             'margin', round(100 * c.profit / c.rev, 1), 'previous', round(100 * p.profit / p.rev, 1),
             'drop', round(100 * p.profit / p.rev - 100 * c.profit / c.rev, 1),
             'revenue', round(c.rev, 2), 'previous_revenue', round(p.rev, 2),
             'from', d0, 'to', asof, 'previous_from', p1, 'previous_to', p1_end) AS x
      FROM cur c JOIN prv p ON p.segment IS NOT DISTINCT FROM c.segment
     WHERE c.rev >= min_rev AND p.rev >= min_rev
       AND 100 * p.profit / p.rev - 100 * c.profit / c.rev >= drop_pts) z;

  RETURN jsonb_build_object('as_of', asof, 'computed_at', now(),
    'settings', (SELECT jsonb_object_agg(kind, jsonb_build_object('settings', settings, 'enabled', enabled,
                    'updated_at', updated_at, 'by', (SELECT full_name FROM public.profiles WHERE id = updated_by)))
                   FROM public.strat_alert_settings),
    'stopped_customer', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'stopped_customer') IS NOT FALSE THEN s1 ELSE '[]'::jsonb END,
    'debt', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'debt') IS NOT FALSE THEN s2 ELSE '[]'::jsonb END,
    'delayed_target', s3,
    'delayed_target_active', false,
    'falling_margin', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'falling_margin') IS NOT FALSE THEN s4 ELSE '[]'::jsonb END);
END $$;

-- the GM changes thresholds (or switches an alert off); unknown keys and negative numbers are refused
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
                        WHEN 'falling_margin' THEN ARRAY['drop_points', 'min_revenue'] END;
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

CREATE OR REPLACE FUNCTION public.strategy_alerts(_to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.alerts(_to) $$;
CREATE OR REPLACE FUNCTION public.strategy_alert_settings_save(_kind text, _settings jsonb, _enabled boolean DEFAULT true)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.alert_settings_save(_kind, _settings, _enabled) $$;

REVOKE ALL ON FUNCTION strat_private.alert_setting(text, text, numeric), strat_private.alerts(date),
                       strat_private.alert_settings_save(text, jsonb, boolean) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION strat_private.alerts(date), strat_private.alert_settings_save(text, jsonb, boolean) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_alerts(date), public.strategy_alert_settings_save(text, jsonb, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_alerts(date), public.strategy_alert_settings_save(text, jsonb, boolean) TO authenticated;
