-- FX-1 — a manual exchange rate is used only after a General Manager approves it (H4 / J4, Product Owner 2026-11-24).
--
-- STATUS: PROPOSED, NOT APPLIED. Needs the Product Owner's separate approval before it is applied.
-- Planned as the first financial migration (docs/strategy/technical-notes.md §7.4, step 2).
--
-- Why: ops_private.fx_today_rate (20261124170000_checkin_fx_cover) and ops_private.fx_rate (the ledger) read
-- public.fx_rates whatever the row's source, and fx_rate_set wrote a typed («manual») rate straight into it.
-- An unapproved rate could therefore post currency conversions at check-in and ledger values at once.
--
-- What changes:
--   1. public.fx_rate_requests: a typed rate is a REQUEST (pending → approved | rejected | cancelled;
--      approved → superseded by a later approved revision). One pending and one approved request at most per
--      currency and day (exclusion constraints). The creator never decides his own request (CHECK + function).
--   2. Permission fx.approve for the general_manager role only. Deciding also checks the general_manager role
--      itself, so granting fx.approve to another role later is not enough.
--   3. Approving writes the rate into public.fx_rates (source 'manual', request_id set) for every day of the
--      window; the row it replaces is kept in public.fx_rate_history first. Rejecting writes nothing.
--   4. public.fx_rates gets request_id: a manual row must point to an APPROVED request of the same currency,
--      window and rate (CHECK + trigger) — no code path can write an unapproved manual rate any more.
--   5. ops_private.fx_rate_set keeps its signature and its checks but now creates a pending request (the
--      screen's response keeps currency / date / rate and adds status, request_id, message).
-- What does NOT change: fx_today_rate, fx_cover, fx_autocover, fx_rate, fx_cross, fx_fetch, ledger functions,
-- posted documents and ledger lines. Once fx_rates can hold only approved manual rates they comply as they are.
-- Until a GM approves, the automatic rate of the same day is used (or none: a conversion then says why).
--
-- Precondition: there are no manual rows today (verified 0 on 2026-11-24). If any exists the migration stops,
-- so an old unapproved rate is never adopted silently.

DO $pre$
BEGIN
  IF EXISTS (SELECT 1 FROM public.fx_rates WHERE source = 'manual') THEN
    RAISE EXCEPTION 'FX-1: public.fx_rates has manual rates with no approval record — review them with the owner first';
  END IF;
END $pre$;

CREATE EXTENSION IF NOT EXISTS btree_gist WITH SCHEMA extensions;

INSERT INTO public.access_permissions(role_code, permission) VALUES ('general_manager', 'fx.approve')
ON CONFLICT DO NOTHING;

-- ───────────────────────── requests ─────────────────────────
CREATE TABLE public.fx_rate_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  currency text NOT NULL REFERENCES public.currencies(code) CHECK (currency <> 'EGP'),
  valid_from date NOT NULL,
  valid_to date NOT NULL,
  rate numeric(14,6) NOT NULL CHECK (rate > 0 AND rate <= 100000),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 1000),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected', 'superseded', 'cancelled')),
  supersedes_id uuid REFERENCES public.fx_rate_requests(id),
  idempotency_key uuid UNIQUE,
  created_by uuid NOT NULL REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  decided_by uuid REFERENCES public.profiles(id),
  decided_at timestamptz,
  decision_note text NOT NULL DEFAULT '' CHECK (length(decision_note) <= 1000),
  closed_by uuid REFERENCES public.profiles(id),
  closed_at timestamptz,
  closed_note text NOT NULL DEFAULT '' CHECK (length(closed_note) <= 1000),
  CONSTRAINT fx_rate_requests_window CHECK (valid_to >= valid_from AND valid_to - valid_from <= 30),
  -- J4: the creator of a request can never approve or reject it, even a GM
  CONSTRAINT fx_rate_requests_not_own CHECK (decided_by IS NULL OR decided_by <> created_by),
  CONSTRAINT fx_rate_requests_decided CHECK (
    CASE status WHEN 'pending' THEN decided_by IS NULL AND closed_at IS NULL
                WHEN 'cancelled' THEN decided_by IS NULL AND closed_at IS NOT NULL
                WHEN 'superseded' THEN decided_by IS NOT NULL AND decided_at IS NOT NULL AND closed_at IS NOT NULL
                ELSE decided_by IS NOT NULL AND decided_at IS NOT NULL END),
  CONSTRAINT fx_rate_requests_one_approved EXCLUDE USING gist
    (currency WITH =, daterange(valid_from, valid_to, '[]') WITH &&) WHERE (status = 'approved'),
  CONSTRAINT fx_rate_requests_one_pending EXCLUDE USING gist
    (currency WITH =, daterange(valid_from, valid_to, '[]') WITH &&) WHERE (status = 'pending')
);
CREATE INDEX fx_rate_requests_status_idx ON public.fx_rate_requests(status, created_at DESC);
ALTER TABLE public.fx_rate_requests ENABLE ROW LEVEL SECURITY;
CREATE POLICY fx_rate_requests_read ON public.fx_rate_requests FOR SELECT TO authenticated
  USING (public.access_can('fx.manage') OR public.access_can('fx.approve') OR public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.fx_rate_requests FROM anon, authenticated;

-- what an approval replaced (append-only)
CREATE TABLE public.fx_rate_history (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  currency text NOT NULL,
  rate_date date NOT NULL,
  old_rate numeric(14,6),
  old_source text,
  old_updated_at timestamptz,
  old_updated_by uuid,
  old_request_id uuid,
  new_rate numeric(14,6) NOT NULL,
  request_id uuid NOT NULL REFERENCES public.fx_rate_requests(id),
  replaced_at timestamptz NOT NULL DEFAULT now(),
  replaced_by uuid
);
CREATE INDEX fx_rate_history_day_idx ON public.fx_rate_history(currency, rate_date);
ALTER TABLE public.fx_rate_history ENABLE ROW LEVEL SECURITY;
CREATE POLICY fx_rate_history_read ON public.fx_rate_history FOR SELECT TO authenticated
  USING (public.access_can('fx.manage') OR public.access_can('fx.approve') OR public.access_can('finance.view'));
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.fx_rate_history FROM anon, authenticated;

-- requests are never deleted; only the decision columns move, and only forward
CREATE FUNCTION ops_private.fx_requests_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'طلبات سعر الصرف مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF (NEW.id, NEW.currency, NEW.valid_from, NEW.valid_to, NEW.rate, NEW.reason, NEW.supersedes_id, NEW.idempotency_key,
      NEW.created_by, NEW.created_at)
     IS DISTINCT FROM
     (OLD.id, OLD.currency, OLD.valid_from, OLD.valid_to, OLD.rate, OLD.reason, OLD.supersedes_id, OLD.idempotency_key,
      OLD.created_by, OLD.created_at) THEN
    RAISE EXCEPTION 'الطلب نفسه مايتعدلش — اعمل طلب جديد' USING ERRCODE = '42501';
  END IF;
  IF NOT ((OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected', 'cancelled'))
          OR (OLD.status = 'approved' AND NEW.status = 'superseded')) THEN
    RAISE EXCEPTION 'حالة الطلب مينفعش تتغير من % لـ %', OLD.status, NEW.status USING ERRCODE = '23514';
  END IF;
  IF OLD.status = 'approved' AND (NEW.decided_by, NEW.decided_at, NEW.decision_note)
                                 IS DISTINCT FROM (OLD.decided_by, OLD.decided_at, OLD.decision_note) THEN
    RAISE EXCEPTION 'قرار الاعتماد مايتعدلش' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fx_rate_requests_guard BEFORE UPDATE OR DELETE ON public.fx_rate_requests
  FOR EACH ROW EXECUTE FUNCTION ops_private.fx_requests_guard();

CREATE FUNCTION ops_private.fx_history_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  RAISE EXCEPTION 'سجل أسعار الصرف مايتعدلش ومايتمسحش' USING ERRCODE = '42501';
END $$;
CREATE TRIGGER fx_rate_history_guard BEFORE UPDATE OR DELETE ON public.fx_rate_history
  FOR EACH ROW EXECUTE FUNCTION ops_private.fx_history_guard();

-- ───────────────────────── fx_rates: a manual row needs an approved request ─────────────────────────
ALTER TABLE public.fx_rates ADD COLUMN request_id uuid REFERENCES public.fx_rate_requests(id);
ALTER TABLE public.fx_rates ADD CONSTRAINT fx_rates_manual_is_approved CHECK ((source = 'manual') = (request_id IS NOT NULL));

CREATE FUNCTION ops_private.fx_rates_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
DECLARE q public.fx_rate_requests;
BEGIN
  IF NEW.source = 'manual' THEN
    SELECT * INTO q FROM public.fx_rate_requests WHERE id = NEW.request_id;
    IF q.id IS NULL OR q.status <> 'approved' OR q.currency <> NEW.currency
       OR NEW.rate_date NOT BETWEEN q.valid_from AND q.valid_to OR round(NEW.rate, 6) <> q.rate THEN
      RAISE EXCEPTION 'سعر الصرف اليدوي محتاج اعتماد المدير العام الأول' USING ERRCODE = '42501';
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER fx_rates_manual_guard BEFORE INSERT OR UPDATE ON public.fx_rates
  FOR EACH ROW EXECUTE FUNCTION ops_private.fx_rates_guard();

-- ───────────────────────── functions ─────────────────────────
-- J4: a General Manager only (the permission AND the role)
CREATE FUNCTION ops_private.fx_can_approve() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('fx.approve')
     AND EXISTS (SELECT 1 FROM public.access_assignments a WHERE a.user_id = auth.uid() AND a.role_code = 'general_manager')
$$;

CREATE FUNCTION ops_private.fx_request_json(q public.fx_rate_requests) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'id', q.id, 'currency', q.currency, 'valid_from', q.valid_from, 'valid_to', q.valid_to, 'rate', q.rate,
    'reason', q.reason, 'status', q.status, 'supersedes_id', q.supersedes_id,
    'created_by', q.created_by, 'created_by_name', (SELECT full_name FROM public.profiles WHERE id = q.created_by),
    'created_at', q.created_at,
    'decided_by', q.decided_by, 'decided_by_name', (SELECT full_name FROM public.profiles WHERE id = q.decided_by),
    'decided_at', q.decided_at, 'decision_note', q.decision_note,
    'closed_at', q.closed_at, 'closed_note', q.closed_note,
    -- what is used today for the first day of the window (automatic, or an approved manual rate)
    'current_rate', (SELECT r.rate FROM public.fx_rates r WHERE r.currency = q.currency AND r.rate_date = q.valid_from),
    'current_source', (SELECT r.source FROM public.fx_rates r WHERE r.currency = q.currency AND r.rate_date = q.valid_from),
    'can_decide', q.status = 'pending' AND ops_private.fx_can_approve() AND q.created_by IS DISTINCT FROM auth.uid(),
    'can_cancel', q.status = 'pending' AND (q.created_by = auth.uid() OR ops_private.fx_can_approve()))
$$;

CREATE FUNCTION ops_private.fx_rate_request_submit(_currency text, _from date, _to date, _rate numeric, _reason text,
                                                   _supersedes uuid, _key uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.fx_rate_requests; s public.fx_rate_requests; f date := _from; t date := coalesce(_to, _from);
BEGIN
  IF auth.uid() IS NULL OR NOT public.access_can('fx.manage') THEN
    RAISE EXCEPTION 'سعر الصرف بتسجله الحسابات' USING ERRCODE = '42501';
  END IF;
  IF _key IS NOT NULL THEN
    SELECT * INTO q FROM public.fx_rate_requests WHERE idempotency_key = _key;
    IF q.id IS NOT NULL THEN
      IF q.created_by <> auth.uid() THEN RAISE EXCEPTION 'مفتاح الطلب مستخدم' USING ERRCODE = '23505'; END IF;
      RETURN ops_private.fx_request_json(q);
    END IF;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = _currency AND is_active AND code <> 'EGP') THEN
    RAISE EXCEPTION 'اختار العملة' USING ERRCODE = '22023';
  END IF;
  IF _rate IS NULL OR _rate <= 0 OR _rate > 100000 THEN RAISE EXCEPTION 'اكتب السعر بالجنيه' USING ERRCODE = '22023'; END IF;
  IF f IS NULL THEN RAISE EXCEPTION 'اختار اليوم' USING ERRCODE = '22023'; END IF;
  IF t < f THEN RAISE EXCEPTION 'آخر يوم قبل أول يوم' USING ERRCODE = '22023'; END IF;
  IF t - f > 30 THEN RAISE EXCEPTION 'الطلب الواحد لحد 31 يوم' USING ERRCODE = '22023'; END IF;
  IF t > ops_private.ledger_today() THEN RAISE EXCEPTION 'مينفعش تسجّل سعر ليوم لسه ماجاش' USING ERRCODE = '22023'; END IF;

  PERFORM pg_advisory_xact_lock(hashtext('vx.fx_rate:' || _currency));
  IF _supersedes IS NOT NULL THEN
    SELECT * INTO s FROM public.fx_rate_requests WHERE id = _supersedes;
    IF s.id IS NULL OR s.status <> 'approved' OR s.currency <> _currency THEN
      RAISE EXCEPTION 'التعديل يكون على سعر معتمد لنفس العملة' USING ERRCODE = '23514';
    END IF;
  END IF;
  IF EXISTS (SELECT 1 FROM public.fx_rate_requests x WHERE x.currency = _currency AND x.status = 'pending'
              AND daterange(x.valid_from, x.valid_to, '[]') && daterange(f, t, '[]')) THEN
    RAISE EXCEPTION 'فيه طلب سعر % لسه مستني اعتماد المدير العام في نفس الأيام', _currency USING ERRCODE = '23514';
  END IF;
  IF EXISTS (SELECT 1 FROM public.fx_rate_requests x WHERE x.currency = _currency AND x.status = 'approved'
              AND x.id IS DISTINCT FROM _supersedes
              AND daterange(x.valid_from, x.valid_to, '[]') && daterange(f, t, '[]')) THEN
    RAISE EXCEPTION 'فيه سعر % معتمد لنفس الأيام — اعمل طلب تعديل عليه', _currency USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.fx_rate_requests(currency, valid_from, valid_to, rate, reason, supersedes_id, idempotency_key, created_by)
  VALUES (_currency, f, t, round(_rate, 6), left(btrim(coalesce(_reason, '')), 1000), _supersedes, _key, auth.uid())
  RETURNING * INTO q;
  RETURN ops_private.fx_request_json(q);
END $$;

CREATE FUNCTION ops_private.fx_rate_request_decide(_id uuid, _approve boolean, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.fx_rate_requests; d date; prev public.fx_rates; n int := 0;
BEGIN
  IF auth.uid() IS NULL OR NOT ops_private.fx_can_approve() THEN
    RAISE EXCEPTION 'اعتماد سعر الصرف للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF _approve IS NULL THEN RAISE EXCEPTION 'اعتمد أو ارفض' USING ERRCODE = '22023'; END IF;
  SELECT * INTO q FROM public.fx_rate_requests WHERE id = _id;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = 'P0002'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vx.fx_rate:' || q.currency));
  SELECT * INTO q FROM public.fx_rate_requests WHERE id = _id FOR UPDATE;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  IF q.created_by = auth.uid() THEN
    RAISE EXCEPTION 'مينفعش تعتمد طلب إنت اللي عامله — مدير عام تاني يعتمده' USING ERRCODE = '42501';
  END IF;

  IF NOT _approve THEN
    IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب سبب الرفض' USING ERRCODE = '23514'; END IF;
    UPDATE public.fx_rate_requests SET status = 'rejected', decided_by = auth.uid(), decided_at = now(),
           decision_note = left(btrim(_note), 1000)
     WHERE id = q.id RETURNING * INTO q;
    RETURN ops_private.fx_request_json(q);
  END IF;

  IF q.valid_to > ops_private.ledger_today() THEN
    RAISE EXCEPTION 'مينفعش تعتمد سعر ليوم لسه ماجاش' USING ERRCODE = '22023';
  END IF;
  IF q.supersedes_id IS NOT NULL THEN
    UPDATE public.fx_rate_requests SET status = 'superseded', closed_by = auth.uid(), closed_at = now(),
           closed_note = 'اتعدّل بالطلب ' || q.id
     WHERE id = q.supersedes_id AND status = 'approved';
    IF NOT FOUND THEN RAISE EXCEPTION 'السعر اللي بيتعدّل مابقاش معتمد' USING ERRCODE = '23514'; END IF;
  END IF;
  BEGIN
    UPDATE public.fx_rate_requests SET status = 'approved', decided_by = auth.uid(), decided_at = now(),
           decision_note = left(btrim(coalesce(_note, '')), 1000)
     WHERE id = q.id RETURNING * INTO q;
  EXCEPTION WHEN exclusion_violation THEN
    RAISE EXCEPTION 'فيه سعر % معتمد تاني لنفس الأيام — اعمل طلب تعديل عليه', q.currency USING ERRCODE = '23514';
  END;

  FOR d IN SELECT generate_series(q.valid_from, q.valid_to, interval '1 day')::date LOOP
    SELECT * INTO prev FROM public.fx_rates WHERE currency = q.currency AND rate_date = d FOR UPDATE;
    INSERT INTO public.fx_rate_history(currency, rate_date, old_rate, old_source, old_updated_at, old_updated_by, old_request_id,
                                       new_rate, request_id, replaced_by)
    VALUES (q.currency, d, prev.rate, prev.source, prev.updated_at, prev.updated_by, prev.request_id, q.rate, q.id, auth.uid());
    INSERT INTO public.fx_rates(currency, rate_date, rate, source, updated_at, updated_by, request_id)
    VALUES (q.currency, d, q.rate, 'manual', now(), q.created_by, q.id)
    ON CONFLICT (currency, rate_date) DO UPDATE SET rate = EXCLUDED.rate, source = 'manual', updated_at = now(),
                                                   updated_by = EXCLUDED.updated_by, request_id = EXCLUDED.request_id;
    n := n + 1;
  END LOOP;
  RETURN ops_private.fx_request_json(q) || jsonb_build_object('days_written', n);
END $$;

CREATE FUNCTION ops_private.fx_rate_request_cancel(_id uuid, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q public.fx_rate_requests;
BEGIN
  SELECT * INTO q FROM public.fx_rate_requests WHERE id = _id FOR UPDATE;
  IF q.id IS NULL THEN RAISE EXCEPTION 'الطلب مش موجود' USING ERRCODE = 'P0002'; END IF;
  IF auth.uid() IS NULL OR NOT (q.created_by = auth.uid() OR ops_private.fx_can_approve()) THEN
    RAISE EXCEPTION 'إلغاء الطلب لصاحبه أو للمدير العام' USING ERRCODE = '42501';
  END IF;
  IF q.status <> 'pending' THEN RAISE EXCEPTION 'الطلب ده اتقرر قبل كده' USING ERRCODE = '23514'; END IF;
  UPDATE public.fx_rate_requests SET status = 'cancelled', closed_by = auth.uid(), closed_at = now(),
         closed_note = left(btrim(coalesce(_note, '')), 1000)
   WHERE id = q.id RETURNING * INTO q;
  RETURN ops_private.fx_request_json(q);
END $$;

CREATE FUNCTION ops_private.fx_rate_requests_list(_status text, _days int)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF auth.uid() IS NULL OR NOT (public.access_can('fx.manage') OR public.access_can('fx.approve') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'طلبات أسعار الصرف للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(ops_private.fx_request_json(q) ORDER BY q.created_at DESC)
      FROM public.fx_rate_requests q
     WHERE (coalesce(_status, '') = '' AND (q.status = 'pending' OR q.created_at > now() - make_interval(days => greatest(coalesce(_days, 60), 1))))
        OR q.status = _status), '[]'::jsonb);
END $$;

-- the rate screen keeps calling fx_rate_set: it now asks for approval instead of writing the rate
CREATE OR REPLACE FUNCTION ops_private.fx_rate_set(_currency text, _date date, _rate numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d date := coalesce(_date, ops_private.ledger_today()); q public.fx_rate_requests; j jsonb;
BEGIN
  IF NOT public.access_can('fx.manage') THEN RAISE EXCEPTION 'سعر الصرف بتسجله الحسابات' USING ERRCODE = '42501'; END IF;
  -- the same click twice returns the same pending request
  SELECT * INTO q FROM public.fx_rate_requests
   WHERE currency = _currency AND valid_from = d AND valid_to = d AND status = 'pending'
     AND rate = round(_rate, 6) AND created_by = auth.uid();
  IF q.id IS NOT NULL THEN
    j := ops_private.fx_request_json(q);
  ELSE
    j := ops_private.fx_rate_request_submit(_currency, d, d, _rate, 'من شاشة أسعار الصرف', NULL, NULL);
  END IF;
  RETURN jsonb_build_object('currency', _currency, 'date', d, 'rate', round(_rate, 6),
                            'status', j->>'status', 'request_id', j->>'id',
                            'message', 'السعر اتبعت للمدير العام يعتمده؛ لحد ما يتعتمد بيتستخدم السعر التلقائي');
END $$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.fx_rate_request_submit(_currency text, _from date, _to date, _rate numeric, _reason text DEFAULT '',
                                              _supersedes uuid DEFAULT NULL, _key uuid DEFAULT NULL) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS
$$ SELECT ops_private.fx_rate_request_submit(_currency, _from, _to, _rate, _reason, _supersedes, _key) $$;
CREATE FUNCTION public.fx_rate_request_decide(_id uuid, _approve boolean, _note text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_rate_request_decide(_id, _approve, _note) $$;
CREATE FUNCTION public.fx_rate_request_cancel(_id uuid, _note text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_rate_request_cancel(_id, _note) $$;
CREATE FUNCTION public.fx_rate_requests_list(_status text DEFAULT '', _days int DEFAULT 60) RETURNS jsonb
LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.fx_rate_requests_list(_status, _days) $$;

REVOKE ALL ON FUNCTION ops_private.fx_requests_guard(), ops_private.fx_history_guard(), ops_private.fx_rates_guard(),
  ops_private.fx_request_json(public.fx_rate_requests)
FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION
  ops_private.fx_can_approve(),
  ops_private.fx_rate_request_submit(text, date, date, numeric, text, uuid, uuid),
  ops_private.fx_rate_request_decide(uuid, boolean, text),
  ops_private.fx_rate_request_cancel(uuid, text),
  ops_private.fx_rate_requests_list(text, int),
  public.fx_rate_request_submit(text, date, date, numeric, text, uuid, uuid),
  public.fx_rate_request_decide(uuid, boolean, text),
  public.fx_rate_request_cancel(uuid, text),
  public.fx_rate_requests_list(text, int)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.fx_can_approve(),
  ops_private.fx_rate_request_submit(text, date, date, numeric, text, uuid, uuid),
  ops_private.fx_rate_request_decide(uuid, boolean, text),
  ops_private.fx_rate_request_cancel(uuid, text),
  ops_private.fx_rate_requests_list(text, int),
  public.fx_rate_request_submit(text, date, date, numeric, text, uuid, uuid),
  public.fx_rate_request_decide(uuid, boolean, text),
  public.fx_rate_request_cancel(uuid, text),
  public.fx_rate_requests_list(text, int)
TO authenticated;
