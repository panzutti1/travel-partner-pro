-- Strategy plan «الأهداف والتوزيع» (owner 2026-11-29; decisions S1, S7, T3, J3, P2, P3, P5, P7).
-- The General Manager writes the plan inside the system: objectives (metric + weight), a target typed for every month
-- of the period, and its allocation to employees (seller), customer segments, customer companies or service types.
-- Additive targets must be fully allocated before approval (S7); ratios / balances are allocated freely.
-- Each plan is versioned (P7): a revision is a new version; achievement reads the latest approved version, the first
-- approved one stays visible. Approval: any one General Manager by role (S1). Employees read only their own targets.
-- Actuals come from the measurement layer (strat_private.line_facts / collection_facts) — nothing financial is written.
-- Departments (S2) are not part of this version (owner: «الشركة + موظفين + نوع عميل/عميل/خدمة»).

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'strategy.manage'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.strat_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (length(btrim(name)) BETWEEN 2 AND 120),
  period_from date NOT NULL CHECK (period_from = date_trunc('month', period_from)::date),
  period_to date NOT NULL CHECK (period_to = date_trunc('month', period_to)::date),
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (period_to >= period_from AND period_to < (period_from + interval '24 months'))
);
CREATE TABLE IF NOT EXISTS public.strat_plan_versions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  plan_id uuid NOT NULL REFERENCES public.strat_plans(id),
  version int NOT NULL,
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'approved', 'superseded', 'discarded')),
  content jsonb NOT NULL DEFAULT '{"objectives": []}',
  content_hash text,
  reason text,
  created_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  approved_by uuid REFERENCES public.profiles(id),
  approved_at timestamptz,
  UNIQUE (plan_id, version)
);
CREATE UNIQUE INDEX IF NOT EXISTS strat_plan_one_draft ON public.strat_plan_versions (plan_id) WHERE status = 'draft';
CREATE UNIQUE INDEX IF NOT EXISTS strat_plan_one_approved ON public.strat_plan_versions (plan_id) WHERE status = 'approved';
ALTER TABLE public.strat_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.strat_plan_versions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.strat_plans, public.strat_plan_versions FROM PUBLIC, anon, authenticated;

-- an approved version is frozen: only approved → superseded; drafts change freely; nothing is deleted
CREATE OR REPLACE FUNCTION strat_private.plan_version_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'الخطة مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF OLD.status IN ('approved', 'superseded', 'discarded') THEN
    IF OLD.status = 'approved' AND NEW.status = 'superseded' AND NEW.content = OLD.content
       AND NEW.content_hash IS NOT DISTINCT FROM OLD.content_hash THEN RETURN NEW; END IF;
    RAISE EXCEPTION 'نسخة الخطة دي اتقفلت — اعمل نسخة معدّلة' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE OR REPLACE TRIGGER strat_plan_version_guard BEFORE UPDATE OR DELETE ON public.strat_plan_versions
  FOR EACH ROW EXECUTE FUNCTION strat_private.plan_version_guard();

-- ── metrics and how they may be split ────────────────────────────────────────────────────────────────────
-- kind: sum (additive, fully allocated) | ratio (margin %) | stock (balance at the date, lower is better)
CREATE OR REPLACE FUNCTION strat_private.plan_metric(_metric text) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _metric
    WHEN 'sales'         THEN '{"kind":"sum","dims":["employee","segment","customer","service"]}'
    WHEN 'bookings'      THEN '{"kind":"sum","dims":["employee","segment","customer"]}'
    WHEN 'profit'        THEN '{"kind":"sum","dims":["employee","segment","customer","service"]}'
    WHEN 'margin'        THEN '{"kind":"ratio","dims":["employee","segment","customer","service"]}'
    WHEN 'collections'   THEN '{"kind":"sum","dims":["employee","segment","customer"]}'
    WHEN 'receivables'   THEN '{"kind":"stock","dims":["segment","customer"]}'
    WHEN 'new_customers' THEN '{"kind":"sum","dims":["employee","segment"]}'
  END::jsonb
$$;

CREATE OR REPLACE FUNCTION strat_private.plan_months(_from date, _to date) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
  SELECT array_agg(to_char(m, 'YYYY-MM') ORDER BY m) FROM generate_series(_from, _to, interval '1 month') m
$$;

-- Shape check (every save) and approval check (S7 + weights). Returns {errors: [...], warnings: [...]}.
CREATE OR REPLACE FUNCTION strat_private.plan_check(_content jsonb, _from date, _to date, _for_approval boolean)
RETURNS jsonb LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE
  months text[] := strat_private.plan_months(_from, _to);
  errs text[] := '{}'; o jsonb; a jsonb; m text; k text; v jsonb; meta jsonb; w numeric := 0; metrics text[] := '{}';
  seen text[]; dimsum numeric; comp numeric; d text; label text;
BEGIN
  IF jsonb_typeof(_content->'objectives') IS DISTINCT FROM 'array' THEN
    RETURN jsonb_build_object('errors', jsonb_build_array('شكل الخطة غلط'));
  END IF;
  IF jsonb_array_length(_content->'objectives') > 12 THEN errs := errs || 'أقصى عدد 12 هدف'::text; END IF;
  FOR o IN SELECT * FROM jsonb_array_elements(_content->'objectives') LOOP
    meta := strat_private.plan_metric(o->>'metric');
    label := coalesce(nullif(o->>'title', ''), CASE o->>'metric' WHEN 'sales' THEN 'المبيعات' WHEN 'bookings' THEN 'عدد الحجوزات'
               WHEN 'profit' THEN 'مجمل ربح الحجوزات المحقق' WHEN 'margin' THEN 'هامش الربح' WHEN 'collections' THEN 'التحصيل المؤكد'
               WHEN 'receivables' THEN 'المديونية على العملاء' WHEN 'new_customers' THEN 'عملاء جدد' ELSE o->>'metric' END);
    IF meta IS NULL THEN errs := errs || ('مؤشر غير معروف: ' || coalesce(o->>'metric', '—')); CONTINUE; END IF;
    IF o->>'metric' = ANY(metrics) THEN errs := errs || ('المؤشر «' || label || '» متكرر'); END IF;
    metrics := metrics || (o->>'metric');
    IF (CASE WHEN jsonb_typeof(o->'weight') = 'number' THEN (o->>'weight')::numeric NOT BETWEEN 0 AND 100 ELSE true END) THEN
      errs := errs || ('وزن «' || label || '» لازم يكون من 0 لـ 100');
    ELSE w := w + (o->>'weight')::numeric; END IF;
    -- company months
    FOR k, v IN SELECT * FROM jsonb_each(coalesce(o->'months', '{}'::jsonb)) LOOP
      IF NOT k = ANY(months) THEN errs := errs || ('«' || label || '»: الشهر ' || k || ' برّه فترة الخطة'); END IF;
      IF (CASE WHEN jsonb_typeof(v) = 'number' THEN (v::text)::numeric < 0 ELSE true END) THEN errs := errs || ('«' || label || '»: هدف ' || k || ' لازم رقم موجب'); END IF;
      IF meta->>'kind' = 'ratio' AND (CASE WHEN jsonb_typeof(v) = 'number' THEN (v::text)::numeric > 100 ELSE false END) THEN
        errs := errs || ('«' || label || '»: الهامش أكتر من 100%'); END IF;
    END LOOP;
    IF _for_approval THEN
      FOREACH m IN ARRAY months LOOP
        IF NOT coalesce(o->'months', '{}'::jsonb) ? m THEN errs := errs || ('«' || label || '»: اكتب هدف شهر ' || m); END IF;
      END LOOP;
    END IF;
    -- allocations
    seen := '{}';
    FOR a IN SELECT * FROM jsonb_array_elements(coalesce(o->'allocations', '[]'::jsonb)) LOOP
      IF a->>'dim' IS NULL OR NOT (meta->'dims') ? (a->>'dim') THEN
        errs := errs || ('«' || label || '» مايتوزعش على ' || coalesce(a->>'dim', '—')); CONTINUE; END IF;
      IF coalesce(a->>'ref', '') = '' THEN errs := errs || ('«' || label || '»: سطر توزيع من غير اختيار'); CONTINUE; END IF;
      IF (a->>'dim') || ':' || (a->>'ref') = ANY(seen) THEN errs := errs || ('«' || label || '»: «' || coalesce(a->>'label', a->>'ref') || '» متكرر'); END IF;
      seen := seen || ((a->>'dim') || ':' || (a->>'ref'));
      IF a->>'dim' = 'employee' AND NOT EXISTS (SELECT 1 FROM public.profiles WHERE id::text = a->>'ref') THEN
        errs := errs || ('موظف مش موجود في «' || label || '»'); END IF;
      IF a->>'dim' = 'customer' AND NOT EXISTS (SELECT 1 FROM public.parties WHERE id::text = a->>'ref') THEN
        errs := errs || ('عميل مش موجود في «' || label || '»'); END IF;
      IF a->>'dim' = 'segment' AND NOT a->>'ref' = ANY(ARRAY['travel_agency', 'staff_travel', 'authority', 'individual', 'unclassified']) THEN
        errs := errs || ('نوع عميل غلط في «' || label || '»'); END IF;
      IF a->>'dim' = 'service' AND NOT a->>'ref' = ANY(ARRAY['hotel', 'transport', 'flight', 'visa', 'umrah', 'hajj', 'daytrip', 'other']) THEN
        errs := errs || ('خدمة غلط في «' || label || '»'); END IF;
      FOR k, v IN SELECT * FROM jsonb_each(coalesce(a->'months', '{}'::jsonb)) LOOP
        IF NOT k = ANY(months) OR (CASE WHEN jsonb_typeof(v) = 'number' THEN (v::text)::numeric < 0 ELSE true END) THEN
          errs := errs || ('«' || label || '»: هدف توزيع غلط في ' || k); END IF;
      END LOOP;
    END LOOP;
    -- S7: an additive target is split exactly, month by month, for each split used
    IF _for_approval AND meta->>'kind' = 'sum' THEN
      FOR d IN SELECT DISTINCT x->>'dim' FROM jsonb_array_elements(coalesce(o->'allocations', '[]'::jsonb)) x
                WHERE (meta->'dims') ? (x->>'dim') LOOP
        FOREACH m IN ARRAY months LOOP
          comp := coalesce((o->'months'->>m)::numeric, 0);
          SELECT coalesce(sum((x->'months'->>m)::numeric), 0) INTO dimsum
            FROM jsonb_array_elements(o->'allocations') x WHERE x->>'dim' = d;
          IF abs(dimsum - comp) >= 0.01 THEN
            errs := errs || format('«%s» شهر %s: توزيع %s = %s والهدف %s', label, m,
                                   CASE d WHEN 'employee' THEN 'الموظفين' WHEN 'segment' THEN 'أنواع العملاء'
                                          WHEN 'customer' THEN 'العملاء' ELSE 'الخدمات' END, dimsum, comp);
          END IF;
        END LOOP;
      END LOOP;
    END IF;
  END LOOP;
  IF _for_approval THEN
    IF jsonb_array_length(_content->'objectives') = 0 THEN errs := errs || 'ضيف هدف واحد على الأقل'::text; END IF;
    IF w IS NULL OR abs(w - 100) >= 0.01 THEN errs := errs || format('مجموع الأوزان %s%% ولازم يكون 100%%', w); END IF;
  END IF;
  RETURN jsonb_build_object('errors', to_jsonb(errs), 'weights', w);
END $$;

-- ── actual of one metric for one slice, over [from, to] (to capped at the as-of day) ───────────────────────
-- Reads the scratch tables _pl_lines / _pl_money loaded by plan_load().
CREATE OR REPLACE FUNCTION strat_private.plan_load() RETURNS void
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_class WHERE oid IN (to_regclass('pg_temp._pl_lines'), to_regclass('pg_temp._pl_money'))
                AND relowner <> (SELECT oid FROM pg_roles WHERE rolname = current_user)) THEN
    RAISE EXCEPTION 'plan: unexpected scratch table' USING ERRCODE = '42501';
  END IF;
  CREATE TEMP TABLE IF NOT EXISTS _pl_lines ON COMMIT DROP AS SELECT * FROM strat_private.line_facts() LIMIT 0;
  CREATE TEMP TABLE IF NOT EXISTS _pl_money ON COMMIT DROP AS SELECT * FROM strat_private.collection_facts() LIMIT 0;
  TRUNCATE _pl_lines, _pl_money;
  INSERT INTO _pl_lines SELECT * FROM strat_private.line_facts();
  INSERT INTO _pl_money SELECT * FROM strat_private.collection_facts();
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_actual(_metric text, _dim text, _ref text, _from date, _to date, _asof date)
RETURNS numeric LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE t date := least(_to, _asof); r numeric; p numeric;
BEGIN
  IF t < _from THEN RETURN 0; END IF;
  IF _metric = 'sales' THEN
    SELECT coalesce(sum(sell * rate_c), 0) INTO r FROM _pl_lines
     WHERE NOT cancelled AND created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
  ELSIF _metric = 'bookings' THEN
    SELECT count(*) INTO r FROM (
      SELECT bk FROM _pl_lines
       WHERE NOT cancelled
         AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
              OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref))
       GROUP BY bk HAVING min(created_day) BETWEEN _from AND t) z;
  ELSIF _metric IN ('profit', 'margin') THEN
    SELECT coalesce(sum((sell - cost) * rate_s), 0), coalesce(sum(sell * rate_s), 0) INTO p, r FROM _pl_lines
     WHERE NOT cancelled AND cost IS NOT NULL AND sdate BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref) OR (_dim = 'service' AND service = _ref));
    IF _metric = 'profit' THEN RETURN p; END IF;
    RETURN CASE WHEN r > 0 THEN round(100 * p / r, 2) END;
  ELSIF _metric = 'collections' THEN
    SELECT coalesce(sum(amount * strat_private.fx_on(currency, day)), 0) INTO r FROM _pl_money
     WHERE state = 'confirmed' AND day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND seller::text = _ref) OR (_dim = 'segment' AND segment = _ref)
            OR (_dim = 'customer' AND customer::text = _ref));
  ELSIF _metric = 'receivables' THEN
    -- balance now, booking level like measure() (per booking key and currency, then clamped), J1 / K1
    SELECT coalesce(sum(greatest(z.due - z.paid - z.pl, 0) * strat_private.fx_on(z.currency, _asof)), 0) INTO r
      FROM (SELECT l.bk, l.currency, sum(fin_private.cust_due(l.rid, l.currency)) AS due,
                   sum(strat_private.confirmed_paid(l.rid, l.currency)) AS paid,
                   sum(strat_private.planned_at_supplier(l.rid, l.currency)) AS pl
              FROM (SELECT DISTINCT rid, bk, currency, customer, segment FROM _pl_lines) l
             WHERE coalesce(ops_private.cancel_state(l.rid), 'approved') = 'approved'
               AND (_dim IS NULL OR (_dim = 'segment' AND l.segment = _ref) OR (_dim = 'customer' AND l.customer::text = _ref))
             GROUP BY 1, 2) z;
  ELSIF _metric = 'new_customers' THEN
    SELECT count(*) INTO r FROM (
      SELECT DISTINCT ON (customer) customer, seller, segment, created_day FROM _pl_lines
       WHERE NOT cancelled ORDER BY customer, created_day, rid) f
     WHERE f.created_day BETWEEN _from AND t
       AND (_dim IS NULL OR (_dim = 'employee' AND f.seller::text = _ref) OR (_dim = 'segment' AND f.segment = _ref));
  END IF;
  RETURN r;
END $$;

-- Target up to the as-of day: sum = past months + the current month pro rata by days; ratio = day-weighted
-- average of the months so far; stock = the month of the as-of day. NULL when the plan hasn't started.
CREATE OR REPLACE FUNCTION strat_private.plan_target(_kind text, _months jsonb, _from date, _to date, _asof date)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE m date; v numeric; tot numeric := 0; days numeric := 0; dm int; used int; any_ boolean := false;
BEGIN
  IF _asof < _from THEN RETURN NULL; END IF;
  IF _kind = 'stock' THEN
    RETURN (_months->>to_char(least(date_trunc('month', _asof)::date, _to), 'YYYY-MM'))::numeric;
  END IF;
  FOR m IN SELECT g::date FROM generate_series(_from, least(_to, date_trunc('month', _asof)::date), interval '1 month') g LOOP
    v := (_months->>to_char(m, 'YYYY-MM'))::numeric;
    IF v IS NULL THEN CONTINUE; END IF;
    any_ := true;
    dm := extract(day FROM (m + interval '1 month' - interval '1 day'))::int;
    used := CASE WHEN m = date_trunc('month', _asof)::date THEN extract(day FROM _asof)::int ELSE dm END;
    IF _kind = 'ratio' THEN tot := tot + v * used; days := days + used;
    ELSE tot := tot + v * used / dm; END IF;
  END LOOP;
  IF NOT any_ THEN RETURN NULL; END IF;
  RETURN CASE WHEN _kind = 'ratio' THEN CASE WHEN days > 0 THEN round(tot / days, 2) END ELSE round(tot, 2) END;
END $$;

-- achievement % of one line (uncapped; the overall score caps each objective at 100, T3)
CREATE OR REPLACE FUNCTION strat_private.plan_ach(_kind text, _target numeric, _actual numeric) RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN _target IS NULL THEN jsonb_build_object('state', 'not_due')
    WHEN _kind = 'stock' THEN jsonb_build_object('state', 'measured', 'pct',
         CASE WHEN coalesce(_actual, 0) <= 0 THEN 100 ELSE round(100 * _target / _actual, 1) END)
    WHEN _actual IS NULL THEN jsonb_build_object('state', 'no_data')
    WHEN _target = 0 THEN jsonb_build_object('state', 'not_due')
    ELSE jsonb_build_object('state', 'measured', 'pct', round(100 * _actual / _target, 1)) END
$$;

-- Progress of one version at a date: objectives, their allocations, overall (T3 / J3).
CREATE OR REPLACE FUNCTION strat_private.plan_progress_of(_version uuid, _asof date, _only_user uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE
  pv record; o jsonb; a jsonb; meta jsonb; kind text; t numeric; act numeric; ach jsonb; objs jsonb := '[]'; allocs jsonb;
  first_ver jsonb; orig numeric; tw numeric := 0; mw numeric := 0; sc numeric := 0; over jsonb := '[]'; pct numeric;
  cov numeric; score numeric; st text;
  see_profit boolean := public.access_can('supplier_costs.view');
  see_fin boolean := public.access_can('finance.view') OR EXISTS (SELECT 1 FROM public.access_assignments x
                       JOIN public.profiles pr ON pr.id = x.user_id AND pr.is_active
                      WHERE x.user_id = auth.uid() AND x.role_code = 'general_manager');
  hide boolean;
BEGIN
  SELECT v.*, p.period_from, p.period_to, p.name INTO pv FROM public.strat_plan_versions v JOIN public.strat_plans p ON p.id = v.plan_id
   WHERE v.id = _version;
  SELECT content INTO first_ver FROM public.strat_plan_versions
   WHERE plan_id = pv.plan_id AND status IN ('approved', 'superseded') ORDER BY version LIMIT 1;
  FOR o IN SELECT * FROM jsonb_array_elements(pv.content->'objectives') LOOP
    meta := strat_private.plan_metric(o->>'metric'); kind := meta->>'kind';
    allocs := '[]';
    -- T5: an employee's own profit / margin needs supplier_costs.view, collections the financial gate
    hide := _only_user IS NOT NULL AND ((o->>'metric' IN ('profit', 'margin') AND NOT see_profit)
                                        OR (o->>'metric' IN ('collections', 'receivables') AND NOT see_fin));
    FOR a IN SELECT * FROM jsonb_array_elements(coalesce(o->'allocations', '[]'::jsonb)) LOOP
      IF _only_user IS NOT NULL AND NOT (a->>'dim' = 'employee' AND a->>'ref' = _only_user::text) THEN CONTINUE; END IF;
      t := strat_private.plan_target(kind, a->'months', pv.period_from, pv.period_to, _asof);
      act := CASE WHEN hide THEN NULL ELSE strat_private.plan_actual(o->>'metric', a->>'dim', a->>'ref', pv.period_from,
                                       (pv.period_to + interval '1 month' - interval '1 day')::date, _asof) END;
      allocs := allocs || jsonb_build_array(jsonb_build_object('dim', a->>'dim', 'ref', a->>'ref', 'label', a->>'label',
                  'target_cum', t, 'actual', act, 'months', a->'months',
                  'target_total', (SELECT sum(value::numeric) FROM jsonb_each_text(coalesce(a->'months', '{}'::jsonb))))
                  || CASE WHEN hide THEN jsonb_build_object('state', 'hidden') ELSE strat_private.plan_ach(kind, t, act) END);
    END LOOP;
    IF _only_user IS NOT NULL THEN
      IF jsonb_array_length(allocs) > 0 THEN
        objs := objs || jsonb_build_array(jsonb_build_object('metric', o->>'metric', 'title', o->>'title', 'kind', kind, 'allocations', allocs));
      END IF;
      CONTINUE;
    END IF;
    t := strat_private.plan_target(kind, o->'months', pv.period_from, pv.period_to, _asof);
    act := strat_private.plan_actual(o->>'metric', NULL, NULL, pv.period_from,
                                     (pv.period_to + interval '1 month' - interval '1 day')::date, _asof);
    ach := strat_private.plan_ach(kind, t, act);
    orig := (SELECT strat_private.plan_target(kind, x->'months', pv.period_from, pv.period_to, _asof)
               FROM jsonb_array_elements(first_ver->'objectives') x WHERE x->>'metric' = o->>'metric' LIMIT 1);
    tw := tw + coalesce((o->>'weight')::numeric, 0);
    IF ach->>'state' = 'measured' THEN
      pct := (ach->>'pct')::numeric;
      mw := mw + (o->>'weight')::numeric;
      sc := sc + (o->>'weight')::numeric * greatest(least(pct, 100), 0);
      IF pct > 100 THEN over := over || jsonb_build_array(jsonb_build_object('metric', o->>'metric', 'title', o->>'title', 'pct', pct)); END IF;
    END IF;
    objs := objs || jsonb_build_array(jsonb_build_object('metric', o->>'metric', 'title', o->>'title', 'kind', kind, 'weight', o->'weight',
              'months', o->'months', 'target_cum', t, 'original_target_cum', orig, 'actual', act,
              'target_total', (SELECT sum(value::numeric) FROM jsonb_each_text(coalesce(o->'months', '{}'::jsonb))),
              'allocations', allocs) || ach);
  END LOOP;
  IF _only_user IS NOT NULL THEN
    RETURN jsonb_build_object('plan_id', pv.plan_id, 'name', pv.name, 'version', pv.version, 'from', pv.period_from,
                              'to', pv.period_to, 'objectives', objs);
  END IF;
  cov := CASE WHEN tw > 0 THEN 100 * mw / tw ELSE 0 END;
  score := CASE WHEN mw > 0 THEN sc / mw END;
  -- thresholds on the unrounded values (69.995% coverage is still under 70)
  st := CASE WHEN cov < 70 OR score IS NULL THEN 'insufficient' WHEN score >= 95 THEN 'on_track'
             WHEN score >= 80 THEN 'at_risk' ELSE 'behind' END;
  cov := round(cov, 2); score := round(score, 1);
  RETURN jsonb_build_object('plan_id', pv.plan_id, 'version_id', pv.id, 'name', pv.name, 'version', pv.version,
    'from', pv.period_from, 'to', pv.period_to, 'as_of', _asof, 'approved_at', pv.approved_at,
    'approved_by', (SELECT full_name FROM public.profiles WHERE id = pv.approved_by),
    'achievement', score, 'coverage', cov, 'status', st, 'over', over, 'objectives', objs);
END $$;

-- ── reads ────────────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.plans() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('strategy.view') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'from', p.period_from, 'to', p.period_to,
            'created_at', p.created_at,
            'versions', (SELECT jsonb_agg(jsonb_build_object('id', v.id, 'version', v.version, 'status', v.status,
                           'updated_at', v.updated_at, 'approved_at', v.approved_at, 'reason', v.reason,
                           'approved_by', (SELECT full_name FROM public.profiles WHERE id = v.approved_by),
                           'objectives', jsonb_array_length(v.content->'objectives')) ORDER BY v.version DESC)
                           FROM public.strat_plan_versions v WHERE v.plan_id = p.id AND v.status <> 'discarded'))
            ORDER BY p.period_from DESC, p.created_at DESC) FROM public.strat_plans p), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_get(_version uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r jsonb;
BEGIN
  IF NOT public.access_can('strategy.view') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT jsonb_build_object('id', v.id, 'plan_id', p.id, 'name', p.name, 'from', p.period_from, 'to', p.period_to,
           'version', v.version, 'status', v.status, 'content', v.content, 'reason', v.reason, 'updated_at', v.updated_at,
           'months', to_jsonb(strat_private.plan_months(p.period_from, p.period_to)),
           'check', strat_private.plan_check(v.content, p.period_from, p.period_to, true),
           'can_manage', public.access_can('strategy.manage'),
           'can_approve', EXISTS (SELECT 1 FROM public.access_assignments x JOIN public.profiles pr ON pr.id = x.user_id AND pr.is_active
                                   WHERE x.user_id = auth.uid() AND x.role_code = 'general_manager'))
    INTO r FROM public.strat_plan_versions v JOIN public.strat_plans p ON p.id = v.plan_id WHERE v.id = _version;
  IF r IS NULL THEN RAISE EXCEPTION 'نسخة الخطة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  RETURN r;
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_progress(_plan uuid, _asof date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v uuid; today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF NOT public.access_can('strategy.view') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  IF _plan IS NULL THEN   -- the approved plan covering the date, newest first
    SELECT x.id INTO v FROM public.strat_plan_versions x JOIN public.strat_plans p ON p.id = x.plan_id
     WHERE x.status = 'approved' AND least(coalesce(_asof, today), today) BETWEEN p.period_from
           AND (p.period_to + interval '1 month' - interval '1 day')::date
     ORDER BY p.period_from DESC, x.approved_at DESC LIMIT 1;
  ELSE
    SELECT id INTO v FROM public.strat_plan_versions WHERE plan_id = _plan AND status = 'approved';
  END IF;
  IF v IS NULL THEN RETURN NULL; END IF;
  PERFORM strat_private.plan_load();
  RETURN strat_private.plan_progress_of(v, least(coalesce(_asof, today), today));
END $$;

-- an employee's own targets in every approved plan covering the date (P7: only his own)
CREATE OR REPLACE FUNCTION strat_private.my_targets(_asof date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d date := least(coalesce(_asof, (now() AT TIME ZONE 'Africa/Cairo')::date), (now() AT TIME ZONE 'Africa/Cairo')::date);
        v record; out jsonb := '[]'; one jsonb;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'سجّل دخول الأول' USING ERRCODE = '42501'; END IF;
  FOR v IN SELECT x.id FROM public.strat_plan_versions x JOIN public.strat_plans p ON p.id = x.plan_id
            WHERE x.status = 'approved' AND d BETWEEN p.period_from AND (p.period_to + interval '1 month' - interval '1 day')::date
              AND EXISTS (SELECT 1 FROM jsonb_array_elements(x.content->'objectives') o,
                                        jsonb_array_elements(coalesce(o->'allocations', '[]'::jsonb)) a
                           WHERE a->>'dim' = 'employee' AND a->>'ref' = auth.uid()::text)
            ORDER BY p.period_from LOOP
    IF out = '[]'::jsonb THEN PERFORM strat_private.plan_load(); END IF;
    one := strat_private.plan_progress_of(v.id, d, auth.uid());
    out := out || jsonb_build_array(one);
  END LOOP;
  RETURN jsonb_build_object('as_of', d, 'plans', out);
END $$;

-- ── writes (strategy.manage; approval: the general_manager role itself, S1) ──────────────────────────────
CREATE OR REPLACE FUNCTION strat_private.plan_create(_name text, _from date, _to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p uuid; v uuid;
BEGIN
  IF NOT public.access_can('strategy.manage') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  IF _from IS NULL OR _to IS NULL OR date_trunc('month', _to) < date_trunc('month', _from) THEN
    RAISE EXCEPTION 'اختار فترة صح للخطة' USING ERRCODE = '22023'; END IF;
  IF date_trunc('month', _to) >= date_trunc('month', _from) + interval '24 months' THEN
    RAISE EXCEPTION 'أقصى فترة للخطة سنتين' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.strat_plans (name, period_from, period_to, created_by)
  VALUES (btrim(_name), date_trunc('month', _from)::date, date_trunc('month', _to)::date, auth.uid()) RETURNING id INTO p;
  INSERT INTO public.strat_plan_versions (plan_id, version, created_by) VALUES (p, 1, auth.uid()) RETURNING id INTO v;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_plan_create', 'strat_plans', p, jsonb_build_object('name', _name, 'from', _from, 'to', _to));
  RETURN jsonb_build_object('plan_id', p, 'version_id', v);
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_save(_version uuid, _content jsonb, _name text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pv record; chk jsonb;
BEGIN
  IF NOT public.access_can('strategy.manage') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  SELECT v.*, p.period_from, p.period_to INTO pv FROM public.strat_plan_versions v JOIN public.strat_plans p ON p.id = v.plan_id
   WHERE v.id = _version FOR UPDATE OF v;
  IF pv.id IS NULL THEN RAISE EXCEPTION 'نسخة الخطة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  IF pv.status <> 'draft' THEN RAISE EXCEPTION 'النسخة دي اتقفلت — اعمل نسخة معدّلة' USING ERRCODE = '42501'; END IF;
  chk := strat_private.plan_check(_content, pv.period_from, pv.period_to, false);
  IF jsonb_array_length(chk->'errors') > 0 THEN
    RAISE EXCEPTION '%', chk->'errors'->>0 USING ERRCODE = '22023', DETAIL = (chk->'errors')::text;
  END IF;
  UPDATE public.strat_plan_versions SET content = jsonb_build_object('objectives', _content->'objectives'), updated_at = now()
   WHERE id = _version;
  IF coalesce(btrim(_name), '') <> '' THEN UPDATE public.strat_plans SET name = btrim(_name) WHERE id = pv.plan_id; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_plan_save', 'strat_plan_versions', _version,
          jsonb_build_object('plan', pv.plan_id, 'version', pv.version, 'before_hash', md5(pv.content::text),
                             'after_hash', md5(jsonb_build_object('objectives', _content->'objectives')::text)));
  RETURN strat_private.plan_check(_content, pv.period_from, pv.period_to, true);
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_approve(_version uuid, _reason text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pv record; chk jsonb; prev uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments x JOIN public.profiles pr ON pr.id = x.user_id AND pr.is_active
                  WHERE x.user_id = auth.uid() AND x.role_code = 'general_manager') THEN
    RAISE EXCEPTION 'اعتماد الخطة للمدير العام بس' USING ERRCODE = '42501'; END IF;
  SELECT v.*, p.period_from, p.period_to INTO pv FROM public.strat_plan_versions v JOIN public.strat_plans p ON p.id = v.plan_id
   WHERE v.id = _version FOR UPDATE OF v;
  IF pv.id IS NULL THEN RAISE EXCEPTION 'نسخة الخطة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  IF pv.status <> 'draft' THEN
    RAISE EXCEPTION 'النسخة دي اتعتمدت أو اتقفلت قبل كده (%)', (SELECT full_name FROM public.profiles WHERE id = pv.approved_by)
      USING ERRCODE = '40001'; END IF;
  chk := strat_private.plan_check(pv.content, pv.period_from, pv.period_to, true);
  IF jsonb_array_length(chk->'errors') > 0 THEN
    RAISE EXCEPTION '%', chk->'errors'->>0 USING ERRCODE = '22023', DETAIL = (chk->'errors')::text; END IF;
  IF pv.version > 1 AND coalesce(btrim(_reason), '') = '' THEN
    RAISE EXCEPTION 'اكتب سبب تعديل الخطة' USING ERRCODE = '22023'; END IF;
  SELECT id INTO prev FROM public.strat_plan_versions WHERE plan_id = pv.plan_id AND status = 'approved' FOR UPDATE;
  IF prev IS NOT NULL THEN UPDATE public.strat_plan_versions SET status = 'superseded' WHERE id = prev; END IF;
  UPDATE public.strat_plan_versions SET status = 'approved', approved_by = auth.uid(), approved_at = now(),
         reason = nullif(btrim(_reason), ''), content_hash = md5(pv.content::text), updated_at = now()
   WHERE id = _version;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_plan_approve', 'strat_plan_versions', _version,
          jsonb_build_object('plan', pv.plan_id, 'version', pv.version, 'replaces', prev, 'reason', _reason,
                             'hash', md5(pv.content::text)));
  RETURN jsonb_build_object('version_id', _version, 'version', pv.version, 'replaced', prev);
END $$;

-- a revision = a new draft copied from the approved version (or the existing draft)
CREATE OR REPLACE FUNCTION strat_private.plan_revise(_plan uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d uuid; src jsonb; n int;
BEGIN
  IF NOT public.access_can('strategy.manage') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  PERFORM 1 FROM public.strat_plans WHERE id = _plan FOR UPDATE;
  SELECT id INTO d FROM public.strat_plan_versions WHERE plan_id = _plan AND status = 'draft';
  IF d IS NOT NULL THEN RETURN jsonb_build_object('version_id', d, 'existing', true); END IF;
  SELECT content INTO src FROM public.strat_plan_versions WHERE plan_id = _plan AND status = 'approved';
  SELECT coalesce(max(version), 0) + 1 INTO n FROM public.strat_plan_versions WHERE plan_id = _plan;
  INSERT INTO public.strat_plan_versions (plan_id, version, content, created_by)
  VALUES (_plan, n, coalesce(src, '{"objectives": []}'), auth.uid()) RETURNING id INTO d;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_plan_revise', 'strat_plan_versions', d, jsonb_build_object('plan', _plan, 'version', n));
  RETURN jsonb_build_object('version_id', d, 'existing', false);
END $$;

CREATE OR REPLACE FUNCTION strat_private.plan_discard(_version uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('strategy.manage') THEN RAISE EXCEPTION 'خطة الأهداف للمدير العام' USING ERRCODE = '42501'; END IF;
  UPDATE public.strat_plan_versions SET status = 'discarded', updated_at = now() WHERE id = _version AND status = 'draft';
  IF NOT FOUND THEN RAISE EXCEPTION 'مفيش مسودة بالشكل ده' USING ERRCODE = 'P0002'; END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'strategy_plan_discard', 'strat_plan_versions', _version, '{}'::jsonb);
END $$;

-- ── executive alert 3 «هدف متأخر» now reads the approved plan (same function, only part 3 changed) ─────────
CREATE OR REPLACE FUNCTION strat_private.alerts(_to date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  asof date := least(coalesce(_to, today), today);
  d0 date := date_trunc('month', asof)::date;
  -- the period before: the same number of days just before the month (month to date vs the previous month to the same day)
  p1 date := (d0 - interval '1 month')::date;
  p1_end date := least((p1 + (asof - d0))::date, (d0 - 1));
  s1 jsonb; s2 jsonb; s3 jsonb; s4 jsonb; pv uuid; prog jsonb; below numeric;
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
  below := strat_private.alert_setting('delayed_target', 'below_pct', 80);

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

  -- 3. delayed targets (plan, owner 2026-11-29): objectives and their allocations measured under `below_pct`
  SELECT x.id INTO pv FROM public.strat_plan_versions x JOIN public.strat_plans p ON p.id = x.plan_id
   WHERE x.status = 'approved' AND asof BETWEEN p.period_from AND (p.period_to + interval '1 month' - interval '1 day')::date
   ORDER BY p.period_from DESC, x.approved_at DESC LIMIT 1;
  s3 := '[]'::jsonb;
  IF pv IS NOT NULL THEN
    PERFORM strat_private.plan_load();
    prog := strat_private.plan_progress_of(pv, asof);
    SELECT coalesce(jsonb_agg(z.x ORDER BY (z.x->>'pct')::numeric), '[]'::jsonb) INTO s3 FROM (
      SELECT jsonb_build_object('plan_id', prog->'plan_id', 'plan', prog->>'name', 'metric', o->>'metric', 'title', o->>'title',
               'dim', NULL, 'ref', NULL, 'label', NULL, 'target_cum', o->'target_cum', 'actual', o->'actual', 'pct', o->'pct') AS x
        FROM jsonb_array_elements(prog->'objectives') o
       WHERE o->>'state' = 'measured' AND (o->>'pct')::numeric < below
      UNION ALL
      SELECT jsonb_build_object('plan_id', prog->'plan_id', 'plan', prog->>'name', 'metric', o->>'metric', 'title', o->>'title',
               'dim', a->>'dim', 'ref', a->>'ref', 'label', a->>'label', 'target_cum', a->'target_cum', 'actual', a->'actual',
               'pct', a->'pct')
        FROM jsonb_array_elements(prog->'objectives') o, jsonb_array_elements(o->'allocations') a
       WHERE a->>'state' = 'measured' AND (a->>'pct')::numeric < below) z;
  END IF;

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
    'delayed_target', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'delayed_target') IS NOT FALSE THEN s3 ELSE '[]'::jsonb END,
    'delayed_target_active', pv IS NOT NULL,
    'falling_margin', CASE WHEN (SELECT enabled FROM public.strat_alert_settings WHERE kind = 'falling_margin') IS NOT FALSE THEN s4 ELSE '[]'::jsonb END);
END $$;


-- ── public wrappers ──────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION public.strategy_plans() RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
  AS $$ SELECT strat_private.plans() $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_get(_version uuid) RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
  AS $$ SELECT strat_private.plan_get(_version) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_progress(_plan uuid DEFAULT NULL, _asof date DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_progress(_plan, _asof) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_create(_name text, _from date, _to date) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_create(_name, _from, _to) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_save(_version uuid, _content jsonb, _name text DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_save(_version, _content, _name) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_approve(_version uuid, _reason text DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_approve(_version, _reason) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_revise(_plan uuid) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_revise(_plan) $$;
CREATE OR REPLACE FUNCTION public.strategy_plan_discard(_version uuid) RETURNS void
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.plan_discard(_version) $$;
CREATE OR REPLACE FUNCTION public.my_strategy_targets(_asof date DEFAULT NULL) RETURNS jsonb
  LANGUAGE sql SET search_path TO 'public' AS $$ SELECT strat_private.my_targets(_asof) $$;

REVOKE ALL ON FUNCTION strat_private.plan_version_guard(), strat_private.plan_metric(text), strat_private.plan_months(date, date),
  strat_private.plan_check(jsonb, date, date, boolean), strat_private.plan_load(),
  strat_private.plan_actual(text, text, text, date, date, date), strat_private.plan_target(text, jsonb, date, date, date),
  strat_private.plan_ach(text, numeric, numeric), strat_private.plan_progress_of(uuid, date, uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION strat_private.plans(), strat_private.plan_get(uuid), strat_private.plan_progress(uuid, date),
  strat_private.my_targets(date), strat_private.plan_create(text, date, date), strat_private.plan_save(uuid, jsonb, text),
  strat_private.plan_approve(uuid, text), strat_private.plan_revise(uuid), strat_private.plan_discard(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION strat_private.plans(), strat_private.plan_get(uuid), strat_private.plan_progress(uuid, date),
  strat_private.my_targets(date), strat_private.plan_create(text, date, date), strat_private.plan_save(uuid, jsonb, text),
  strat_private.plan_approve(uuid, text), strat_private.plan_revise(uuid), strat_private.plan_discard(uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.strategy_plans(), public.strategy_plan_get(uuid), public.strategy_plan_progress(uuid, date),
  public.strategy_plan_create(text, date, date), public.strategy_plan_save(uuid, jsonb, text),
  public.strategy_plan_approve(uuid, text), public.strategy_plan_revise(uuid), public.strategy_plan_discard(uuid),
  public.my_strategy_targets(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.strategy_plans(), public.strategy_plan_get(uuid), public.strategy_plan_progress(uuid, date),
  public.strategy_plan_create(text, date, date), public.strategy_plan_save(uuid, jsonb, text),
  public.strategy_plan_approve(uuid, text), public.strategy_plan_revise(uuid), public.strategy_plan_discard(uuid),
  public.my_strategy_targets(date) TO authenticated;
