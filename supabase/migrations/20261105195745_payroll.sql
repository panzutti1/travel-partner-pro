-- Salaries and sales commissions («المرتبات والعمولات»).
--
-- Business rules (decided by the general manager):
-- • A sales commission is a percentage of the booking's profit (sell − cost), per employee, optionally a
--   different percentage per kind of service. The employee is the one who made the booking.
-- • It is earned when the booking is fully collected AND its service has ended (earned on the later of the
--   two dates); cancelled bookings and bookings with a missing cost earn nothing. Profit in another currency
--   counts in pounds at the rate of the earned day.
-- • A booking already commissioned keeps its rate and exchange rate; a later change of profit (amendment,
--   supplier bill, refund) is settled as a plus/minus line in the next payroll.
-- • Monthly payroll = fixed salary + fixed allowances + bonuses/allowances of the month − deductions of the
--   month + commissions earned up to the month's end − advance instalments.
-- • Finance (payroll.manage) prepares the month, records advances, bonuses and deductions and pays; the
--   general manager (payroll.approve) sets salaries/commission rates and approves the month.
-- • Books: approving posts the month (Dr 6100 salaries, Dr 6150 commissions, Cr 1250 staff advances,
--   Cr 2300 salaries payable per employee); paying an employee is a payment from a cash account against 2300;
--   an advance is a payment against 1250.

INSERT INTO public.access_permissions(role_code, permission) VALUES
  ('finance','payroll.manage'), ('general_manager','payroll.manage'), ('system_administrator','payroll.manage'),
  ('general_manager','payroll.approve'), ('system_administrator','payroll.approve')
ON CONFLICT DO NOTHING;

UPDATE public.ledger_accounts SET system_key = 'salaries' WHERE code = '6100' AND system_key IS NULL;
UPDATE public.ledger_accounts SET system_key = 'payroll_payable' WHERE code = '2300' AND system_key IS NULL;
INSERT INTO public.ledger_accounts(code, name, type, parent_id, is_group, system_key, notes)
SELECT '6150', 'عمولات المبيعات', 'expense', id, false, 'commissions', 'عمولات الموظفين على ربح الحجوزات'
FROM public.ledger_accounts WHERE code = '6' AND NOT EXISTS (SELECT 1 FROM public.ledger_accounts WHERE code = '6150');

-- ───────────────────────── tables ─────────────────────────
CREATE TABLE public.staff_pay (
  user_id uuid PRIMARY KEY REFERENCES public.profiles(id),
  base_salary numeric(12,2) NOT NULL DEFAULT 0 CHECK (base_salary >= 0),
  allowance numeric(12,2) NOT NULL DEFAULT 0 CHECK (allowance >= 0),
  commission_pct numeric(5,2) NOT NULL DEFAULT 0 CHECK (commission_pct BETWEEN 0 AND 100),
  commission_by_kind jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(commission_by_kind) = 'object'),
  is_active boolean NOT NULL DEFAULT true,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 500),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid
);

CREATE TABLE public.staff_advances (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  installment numeric(12,2) NOT NULL CHECK (installment > 0),
  given_on date NOT NULL,
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 500),
  document_id uuid NOT NULL UNIQUE REFERENCES public.fin_documents(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid
);

CREATE TABLE public.payroll_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  status text NOT NULL DEFAULT 'approved' CHECK (status IN ('approved', 'cancelled')),
  entry_id uuid REFERENCES public.ledger_entries(id),
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid,
  cancel_reason text NOT NULL DEFAULT ''
);
CREATE UNIQUE INDEX payroll_runs_month_uq ON public.payroll_runs(month) WHERE status <> 'cancelled';

CREATE TABLE public.payroll_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  base_salary numeric(12,2) NOT NULL DEFAULT 0,
  allowance numeric(12,2) NOT NULL DEFAULT 0,
  bonus numeric(12,2) NOT NULL DEFAULT 0,
  deduction numeric(12,2) NOT NULL DEFAULT 0,
  commission numeric(12,2) NOT NULL DEFAULT 0,
  advance_recovery numeric(12,2) NOT NULL DEFAULT 0,
  net numeric(12,2) NOT NULL CHECK (net >= 0),
  document_id uuid REFERENCES public.fin_documents(id),
  UNIQUE (run_id, user_id)
);

CREATE TABLE public.payroll_adjustments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  month date NOT NULL CHECK (month = date_trunc('month', month)::date),
  kind text NOT NULL CHECK (kind IN ('bonus', 'allowance', 'deduction')),
  amount numeric(12,2) NOT NULL CHECK (amount > 0),
  reason text NOT NULL CHECK (length(btrim(reason)) BETWEEN 1 AND 300),
  run_id uuid REFERENCES public.payroll_runs(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  cancelled_at timestamptz,
  cancelled_by uuid
);

CREATE TABLE public.commission_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id),
  user_id uuid NOT NULL REFERENCES public.profiles(id),
  reservation_id uuid NOT NULL REFERENCES public.reservations(id),
  currency text NOT NULL,
  profit numeric(14,2) NOT NULL,
  rate_pct numeric(5,2) NOT NULL,
  fx numeric(14,6) NOT NULL,
  amount numeric(12,2) NOT NULL,
  earned_on date NOT NULL
);
CREATE INDEX commission_items_res ON public.commission_items(reservation_id);

CREATE TABLE public.advance_recoveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  run_id uuid NOT NULL REFERENCES public.payroll_runs(id),
  advance_id uuid NOT NULL REFERENCES public.staff_advances(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0)
);

-- read: payroll people (everything); every employee reads their own rows
ALTER TABLE public.staff_pay ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.staff_advances ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payroll_adjustments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commission_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.advance_recoveries ENABLE ROW LEVEL SECURITY;
CREATE POLICY staff_pay_read ON public.staff_pay FOR SELECT TO authenticated USING (public.access_can('payroll.manage') OR user_id = auth.uid());
CREATE POLICY staff_advances_read ON public.staff_advances FOR SELECT TO authenticated USING (public.access_can('payroll.manage') OR user_id = auth.uid());
CREATE POLICY payroll_runs_read ON public.payroll_runs FOR SELECT TO authenticated USING (public.access_can('payroll.manage'));
CREATE POLICY payroll_lines_read ON public.payroll_lines FOR SELECT TO authenticated USING (public.access_can('payroll.manage') OR user_id = auth.uid());
CREATE POLICY payroll_adjustments_read ON public.payroll_adjustments FOR SELECT TO authenticated USING (public.access_can('payroll.manage') OR user_id = auth.uid());
CREATE POLICY commission_items_read ON public.commission_items FOR SELECT TO authenticated USING (public.access_can('payroll.manage') OR user_id = auth.uid());
CREATE POLICY advance_recoveries_read ON public.advance_recoveries FOR SELECT TO authenticated USING (public.access_can('payroll.manage'));
REVOKE INSERT, UPDATE, DELETE ON public.staff_pay, public.staff_advances, public.payroll_runs, public.payroll_lines,
  public.payroll_adjustments, public.commission_items, public.advance_recoveries FROM anon, authenticated;

-- ───────────────────────── commissions ─────────────────────────
CREATE FUNCTION ops_private.pay_month_end(_month date) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT (date_trunc('month', _month) + interval '1 month - 1 day')::date
$$;

-- Every non-draft booking made by an employee with a commission rate: profit, whether it is earned (fully
-- collected and the service ended, by _upto), the rate it uses and what it should pay in pounds.
CREATE FUNCTION ops_private.commission_targets(_upto date)
RETURNS TABLE(user_id uuid, reservation_id uuid, currency text, kind text, sell numeric, cost numeric, paid numeric,
              end_date date, last_paid date, earned boolean, earned_on date, profit numeric, rate_pct numeric,
              fx numeric, amount numeric, missing_cost boolean, cancelled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH l AS (
    SELECT t.reservation_id AS rid, t.currency::text AS cur, t.sell_total, t.cost_total,
           coalesce(s.check_out, tr.service_date, e.service_date) AS edate,
           CASE t.line_kind WHEN 'stay' THEN 'hotel' WHEN 'extra' THEN coalesce(nullif(e.service_kind, ''), 'other')
                ELSE t.line_kind END AS k
    FROM public.reservation_line_totals t
    LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
    LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
    LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
  ), g AS (
    SELECT l.rid, l.cur, min(l.k) AS k, max(l.edate) AS ed,
           sum(coalesce(l.sell_total, 0)) AS sell, sum(coalesce(l.cost_total, 0)) AS cost,
           bool_or(l.cost_total IS NULL AND coalesce(l.sell_total, 0) <> 0) AS miss
    FROM l GROUP BY l.rid, l.cur
  ), x AS (
    SELECT r.created_by AS uid, g.rid, g.cur, g.k, g.sell, g.cost, g.ed, g.miss, r.status = 'cancelled' AS canc,
           fin_private.cust_paid(g.rid, g.cur) AS paid,
           (SELECT max(d.doc_date) FROM public.fin_allocations fa JOIN public.fin_documents d ON d.id = fa.document_id
             WHERE fa.reservation_id = g.rid AND fa.currency = g.cur AND fa.status = 'active'
               AND fa.side IN ('customer', 'direct')) AS lastp,
           sp.commission_pct, sp.commission_by_kind,
           (SELECT ci.rate_pct FROM public.commission_items ci JOIN public.payroll_runs pr ON pr.id = ci.run_id
             WHERE ci.reservation_id = g.rid AND ci.currency = g.cur AND pr.status <> 'cancelled'
             ORDER BY pr.month LIMIT 1) AS old_pct,
           (SELECT ci.fx FROM public.commission_items ci JOIN public.payroll_runs pr ON pr.id = ci.run_id
             WHERE ci.reservation_id = g.rid AND ci.currency = g.cur AND pr.status <> 'cancelled'
             ORDER BY pr.month LIMIT 1) AS old_fx
    FROM g
    JOIN public.reservations r ON r.id = g.rid
    JOIN public.staff_pay sp ON sp.user_id = r.created_by
    WHERE r.status <> 'draft'
  ), y AS (
    SELECT x.*,
           (NOT x.canc AND NOT x.miss AND x.sell > 0 AND x.paid >= x.sell AND x.ed IS NOT NULL
            AND x.ed <= least(_upto, ops_private.ledger_today())
            AND greatest(x.ed, coalesce(x.lastp, x.ed)) <= _upto) AS ok,
           greatest(x.ed, coalesce(x.lastp, x.ed)) AS eon,
           coalesce(x.old_pct, nullif(x.commission_by_kind->>x.k, '')::numeric, x.commission_pct) AS pct
    FROM x
  )
  SELECT y.uid, y.rid, y.cur, y.k, y.sell, y.cost, y.paid, y.ed, y.lastp, y.ok, y.eon,
         greatest(y.sell - y.cost, 0), y.pct,
         coalesce(y.old_fx, ops_private.fx_rate(y.cur, y.eon), 1),
         CASE WHEN y.ok THEN round(greatest(y.sell - y.cost, 0) * coalesce(y.old_fx, ops_private.fx_rate(y.cur, y.eon), 1) * y.pct / 100, 2)
              ELSE 0 END,
         y.miss, y.canc
  FROM y
  WHERE y.pct > 0 OR y.old_pct IS NOT NULL
$$;

-- What a payroll for _month should add per booking: target − what approved payrolls already paid.
CREATE FUNCTION ops_private.commission_due(_month date)
RETURNS TABLE(user_id uuid, reservation_id uuid, currency text, profit numeric, rate_pct numeric, fx numeric,
              amount numeric, earned_on date, adjustment boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH t AS (SELECT * FROM ops_private.commission_targets(ops_private.pay_month_end(_month))),
  done AS (
    SELECT ci.reservation_id, ci.currency, sum(ci.amount) AS paid FROM public.commission_items ci
    JOIN public.payroll_runs pr ON pr.id = ci.run_id AND pr.status <> 'cancelled'
    GROUP BY 1, 2
  )
  SELECT t.user_id, t.reservation_id, t.currency, t.profit, t.rate_pct, t.fx,
         round(t.amount - coalesce(d.paid, 0), 2), coalesce(t.earned_on, ops_private.pay_month_end(_month)), d.paid IS NOT NULL
  FROM t LEFT JOIN done d ON d.reservation_id = t.reservation_id AND d.currency = t.currency
  WHERE abs(t.amount - coalesce(d.paid, 0)) >= 0.01
$$;

-- ───────────────────────── the month ─────────────────────────
CREATE FUNCTION ops_private.payroll_require(_approve boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF _approve AND NOT public.access_can('payroll.approve') THEN
    RAISE EXCEPTION 'دي للمدير العام' USING ERRCODE = '42501';
  END IF;
  IF NOT public.access_can('payroll.manage') THEN
    RAISE EXCEPTION 'المرتبات للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
END $$;

CREATE FUNCTION ops_private.advance_left(_advance uuid) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT a.amount - coalesce((SELECT sum(r.amount) FROM public.advance_recoveries r
                              JOIN public.payroll_runs pr ON pr.id = r.run_id AND pr.status <> 'cancelled'
                              WHERE r.advance_id = a.id), 0)
  FROM public.staff_advances a WHERE a.id = _advance
$$;

-- The month computed live (nothing stored): one line per employee with pay settings or a commission to settle.
CREATE FUNCTION ops_private.payroll_compute(_month date) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', _month)::date; e date := ops_private.pay_month_end(_month);
        out jsonb := '[]'; u record; adj jsonb; com jsonb; adv jsonb; a record;
        bonus numeric; allow numeric; ded numeric; comm numeric; gross numeric; rec numeric; take numeric; room numeric;
BEGIN
  FOR u IN
    SELECT p.id, p.full_name, p.job_title, p.avatar_path, p.is_demo, sp.base_salary, sp.allowance, sp.is_active
    FROM public.profiles p LEFT JOIN public.staff_pay sp ON sp.user_id = p.id
    WHERE (sp.is_active AND (sp.base_salary > 0 OR sp.allowance > 0 OR sp.commission_pct > 0 OR sp.commission_by_kind <> '{}'))
       OR EXISTS (SELECT 1 FROM ops_private.commission_due(m) c WHERE c.user_id = p.id)
       OR EXISTS (SELECT 1 FROM public.payroll_adjustments pa LEFT JOIN public.payroll_runs pr ON pr.id = pa.run_id
                  WHERE pa.user_id = p.id AND pa.month = m AND pa.cancelled_at IS NULL AND (pa.run_id IS NULL OR pr.status = 'cancelled'))
    ORDER BY p.full_name
  LOOP
    SELECT coalesce(jsonb_agg(jsonb_build_object('id', pa.id, 'kind', pa.kind, 'amount', pa.amount, 'reason', pa.reason)
                              ORDER BY pa.created_at), '[]'),
           coalesce(sum(pa.amount) FILTER (WHERE pa.kind = 'bonus'), 0),
           coalesce(sum(pa.amount) FILTER (WHERE pa.kind = 'allowance'), 0),
           coalesce(sum(pa.amount) FILTER (WHERE pa.kind = 'deduction'), 0)
      INTO adj, bonus, allow, ded
    FROM public.payroll_adjustments pa LEFT JOIN public.payroll_runs pr ON pr.id = pa.run_id
    WHERE pa.user_id = u.id AND pa.month = m AND pa.cancelled_at IS NULL AND (pa.run_id IS NULL OR pr.status = 'cancelled');

    SELECT coalesce(jsonb_agg(jsonb_build_object('reservation_id', c.reservation_id, 'ref', r.ref, 'customer', cp.name,
                                                 'currency', c.currency, 'profit', c.profit, 'rate_pct', c.rate_pct, 'fx', c.fx,
                                                 'amount', c.amount, 'earned_on', c.earned_on, 'adjustment', c.adjustment)
                              ORDER BY c.earned_on, r.ref), '[]'),
           coalesce(sum(c.amount), 0)
      INTO com, comm
    FROM ops_private.commission_due(m) c
    JOIN public.reservations r ON r.id = c.reservation_id
    LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
    WHERE c.user_id = u.id;

    gross := CASE WHEN coalesce(u.is_active, false) THEN coalesce(u.base_salary, 0) + coalesce(u.allowance, 0) ELSE 0 END
             + bonus + allow - ded + comm;
    -- advance instalments, oldest first, never more than what is left to pay
    adv := '[]'; rec := 0; room := greatest(gross, 0);
    FOR a IN SELECT sa.id, sa.amount, sa.installment, sa.given_on, ops_private.advance_left(sa.id) AS left_amt
             FROM public.staff_advances sa JOIN public.fin_documents d ON d.id = sa.document_id AND d.status = 'posted'
             WHERE sa.user_id = u.id AND sa.given_on <= e ORDER BY sa.given_on, sa.created_at LOOP
      CONTINUE WHEN a.left_amt <= 0;
      take := least(a.installment, a.left_amt, room - rec);
      IF take > 0 THEN rec := rec + take; END IF;
      adv := adv || jsonb_build_object('id', a.id, 'amount', a.amount, 'given_on', a.given_on, 'left', a.left_amt,
                                       'take', greatest(take, 0));
    END LOOP;

    out := out || jsonb_build_object(
      'user_id', u.id, 'name', u.full_name, 'job_title', u.job_title, 'avatar_path', u.avatar_path, 'is_demo', u.is_demo,
      'base_salary', CASE WHEN coalesce(u.is_active, false) THEN coalesce(u.base_salary, 0) ELSE 0 END,
      'allowance', CASE WHEN coalesce(u.is_active, false) THEN coalesce(u.allowance, 0) ELSE 0 END + allow,
      'bonus', bonus, 'deduction', ded, 'commission', comm, 'advance_recovery', rec,
      'net', round(gross - rec, 2), 'adjustments', adj, 'commissions', com, 'advances', adv);
  END LOOP;
  RETURN out;
END $$;

-- The month as finance and the GM see it: the approved run when there is one, else the live computation.
CREATE FUNCTION ops_private.payroll_month(_month date) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', coalesce(_month, ops_private.ledger_today()))::date; r public.payroll_runs;
BEGIN
  PERFORM ops_private.payroll_require();
  SELECT * INTO r FROM public.payroll_runs WHERE month = m AND status <> 'cancelled';
  IF r.id IS NULL THEN
    RETURN jsonb_build_object('month', m, 'run', NULL, 'lines', ops_private.payroll_compute(m),
                              'can_approve', public.access_can('payroll.approve'));
  END IF;
  RETURN jsonb_build_object('month', m, 'can_approve', public.access_can('payroll.approve'),
    'run', jsonb_build_object('id', r.id, 'status', r.status, 'created_at', r.created_at, 'notes', r.notes,
                              'approved_by', (SELECT full_name FROM public.profiles WHERE id = r.created_by),
                              'entry_ref', (SELECT ref FROM public.ledger_entries WHERE id = r.entry_id)),
    'lines', coalesce((
      SELECT jsonb_agg(jsonb_build_object(
        'line_id', l.id, 'user_id', l.user_id, 'name', p.full_name, 'job_title', p.job_title, 'avatar_path', p.avatar_path,
        'is_demo', p.is_demo, 'base_salary', l.base_salary, 'allowance', l.allowance, 'bonus', l.bonus,
        'deduction', l.deduction, 'commission', l.commission, 'advance_recovery', l.advance_recovery, 'net', l.net,
        'paid', coalesce(d.status = 'posted', false), 'document_ref', CASE WHEN d.status = 'posted' THEN d.ref END,
        'paid_on', CASE WHEN d.status = 'posted' THEN d.doc_date END,
        'adjustments', coalesce((SELECT jsonb_agg(jsonb_build_object('id', pa.id, 'kind', pa.kind, 'amount', pa.amount, 'reason', pa.reason))
                                 FROM public.payroll_adjustments pa WHERE pa.run_id = r.id AND pa.user_id = l.user_id), '[]'),
        'commissions', coalesce((SELECT jsonb_agg(jsonb_build_object('reservation_id', ci.reservation_id, 'ref', rs.ref, 'customer', cp.name,
                                   'currency', ci.currency, 'profit', ci.profit, 'rate_pct', ci.rate_pct, 'fx', ci.fx,
                                   'amount', ci.amount, 'earned_on', ci.earned_on) ORDER BY ci.earned_on, rs.ref)
                                 FROM public.commission_items ci JOIN public.reservations rs ON rs.id = ci.reservation_id
                                 LEFT JOIN public.parties cp ON cp.id = rs.customer_party_id
                                 WHERE ci.run_id = r.id AND ci.user_id = l.user_id), '[]'),
        'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('id', ar.advance_id, 'take', ar.amount))
                              FROM public.advance_recoveries ar JOIN public.staff_advances sa ON sa.id = ar.advance_id
                              WHERE ar.run_id = r.id AND sa.user_id = l.user_id), '[]'))
        ORDER BY p.full_name)
      FROM public.payroll_lines l JOIN public.profiles p ON p.id = l.user_id
      LEFT JOIN public.fin_documents d ON d.id = l.document_id
      WHERE l.run_id = r.id), '[]'));
END $$;

-- GM: freeze the month and post it to the books (dated the month's last day).
CREATE FUNCTION ops_private.payroll_approve(_month date, _notes text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', _month)::date; e date; rid uuid; lid uuid; x jsonb; c jsonb; a jsonb;
        lines jsonb := '[]'; sal numeric := 0; com numeric := 0; rec numeric := 0; n int := 0; eid uuid;
BEGIN
  PERFORM ops_private.payroll_require(true);
  IF _month IS NULL THEN RAISE EXCEPTION 'اختار الشهر' USING ERRCODE = '22023'; END IF;
  e := ops_private.pay_month_end(m);
  IF m > date_trunc('month', ops_private.ledger_today())::date THEN
    RAISE EXCEPTION 'الشهر ده لسه ماجاش' USING ERRCODE = '22023';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('ops_private.payroll'));
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE month = m AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'مرتبات الشهر ده اتعتمدت قبل كده' USING ERRCODE = '23505';
  END IF;
  INSERT INTO public.payroll_runs(month, status, notes, created_by) VALUES (m, 'approved', btrim(coalesce(_notes, '')), auth.uid())
  RETURNING id INTO rid;
  FOR x IN SELECT value FROM jsonb_array_elements(ops_private.payroll_compute(m)) LOOP
    IF (x->>'net')::numeric < 0 THEN
      RAISE EXCEPTION 'صافي % بالسالب (%) — قلّل الخصم أو أجّله', x->>'name', x->>'net' USING ERRCODE = '22023';
    END IF;
    CONTINUE WHEN (x->>'net')::numeric = 0 AND (x->>'advance_recovery')::numeric = 0 AND (x->>'commission')::numeric = 0
                  AND (x->>'deduction')::numeric = 0;
    INSERT INTO public.payroll_lines(run_id, user_id, base_salary, allowance, bonus, deduction, commission, advance_recovery, net)
    VALUES (rid, (x->>'user_id')::uuid, (x->>'base_salary')::numeric, (x->>'allowance')::numeric, (x->>'bonus')::numeric,
            (x->>'deduction')::numeric, (x->>'commission')::numeric, (x->>'advance_recovery')::numeric, (x->>'net')::numeric)
    RETURNING id INTO lid;
    FOR c IN SELECT value FROM jsonb_array_elements(x->'commissions') LOOP
      INSERT INTO public.commission_items(run_id, user_id, reservation_id, currency, profit, rate_pct, fx, amount, earned_on)
      VALUES (rid, (x->>'user_id')::uuid, (c->>'reservation_id')::uuid, c->>'currency', (c->>'profit')::numeric,
              (c->>'rate_pct')::numeric, (c->>'fx')::numeric, (c->>'amount')::numeric, (c->>'earned_on')::date);
    END LOOP;
    FOR a IN SELECT value FROM jsonb_array_elements(x->'advances') LOOP
      CONTINUE WHEN (a->>'take')::numeric <= 0;
      INSERT INTO public.advance_recoveries(run_id, advance_id, amount) VALUES (rid, (a->>'id')::uuid, (a->>'take')::numeric);
    END LOOP;
    UPDATE public.payroll_adjustments pa SET run_id = rid
    WHERE pa.user_id = (x->>'user_id')::uuid AND pa.month = m AND pa.cancelled_at IS NULL
      AND (pa.run_id IS NULL OR EXISTS (SELECT 1 FROM public.payroll_runs pr WHERE pr.id = pa.run_id AND pr.status = 'cancelled'));
    sal := sal + (x->>'base_salary')::numeric + (x->>'allowance')::numeric + (x->>'bonus')::numeric - (x->>'deduction')::numeric;
    com := com + (x->>'commission')::numeric;
    rec := rec + (x->>'advance_recovery')::numeric;
    IF (x->>'net')::numeric > 0 THEN
      lines := lines || ops_private.ledger_line(ops_private.ledger_key('payroll_payable'), -(x->>'net')::numeric, 'EGP',
                                                NULL, NULL, NULL, 'صافي ' || (x->>'name'));
    END IF;
    n := n + 1;
  END LOOP;
  IF n = 0 THEN RAISE EXCEPTION 'مفيش مرتبات ولا عمولات للشهر ده' USING ERRCODE = '22023'; END IF;
  lines := lines || ops_private.ledger_line(ops_private.ledger_key('salaries'), sal, 'EGP', NULL, NULL, NULL, 'مرتبات وبدلات ومكافآت − خصومات')
                 || ops_private.ledger_line(ops_private.ledger_key('commissions'), com, 'EGP', NULL, NULL, NULL, 'عمولات المبيعات')
                 || ops_private.ledger_line(ops_private.ledger_key('staff_advances'), -rec, 'EGP', NULL, NULL, NULL, 'أقساط سلف');
  eid := ops_private.ledger_insert(e, 'manual', NULL, NULL, NULL, 'مرتبات شهر ' || to_char(m, 'YYYY-MM'), lines, rid);
  UPDATE public.payroll_runs SET entry_id = eid WHERE id = rid;
  RETURN rid;
END $$;

-- GM: cancel an approved month that nobody was paid from yet (its entry is reversed; adjustments come back).
CREATE FUNCTION ops_private.payroll_cancel(_run uuid, _reason text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r public.payroll_runs;
BEGIN
  PERFORM ops_private.payroll_require(true);
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = _run FOR UPDATE;
  IF r.id IS NULL OR r.status <> 'approved' THEN RAISE EXCEPTION 'الشهر ده مش معتمد' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_lines l JOIN public.fin_documents d ON d.id = l.document_id
             WHERE l.run_id = r.id AND d.status = 'posted') THEN
    RAISE EXCEPTION 'فيه موظفين اتصرفلهم — اعكس الصرف الأول' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE month > r.month AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'فيه شهر بعده متعتمد — الغيه الأول' USING ERRCODE = '22023';
  END IF;
  PERFORM set_config('vx.payroll', 'on', true);
  IF r.entry_id IS NOT NULL THEN
    PERFORM ops_private.ledger_reverse(r.entry_id, NULL, 'إلغاء مرتبات ' || to_char(r.month, 'YYYY-MM') || ': ' || btrim(_reason));
  END IF;
  PERFORM set_config('vx.payroll', '', true);
  UPDATE public.payroll_runs SET status = 'cancelled', cancelled_at = now(), cancelled_by = auth.uid(), cancel_reason = btrim(_reason)
  WHERE id = r.id;
END $$;

-- the month's entry can only be undone from the payroll screen
DO $do$
DECLARE def text; fixed text;
BEGIN
  def := pg_get_functiondef('ops_private.ledger_reverse(uuid, date, text)'::regprocedure);
  fixed := replace(def, '  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN',
$a$  IF EXISTS (SELECT 1 FROM public.payroll_runs pr WHERE pr.entry_id = e.id)
     AND coalesce(current_setting('vx.payroll', true), '') <> 'on' THEN
    RAISE EXCEPTION 'ده قيد مرتبات — الغيه من شاشة «المرتبات والعمولات»' USING ERRCODE = '22023';
  END IF;
  IF e.reversed_by IS NOT NULL OR e.reversal_of IS NOT NULL THEN$a$);
  IF fixed = def THEN RAISE EXCEPTION 'ledger_reverse patch failed'; END IF;
  EXECUTE fixed;
END $do$;

-- a payment out of a cash account posted against one ledger account (salaries payable / staff advances)
CREATE FUNCTION ops_private.payroll_out(_key uuid, _cash uuid, _account uuid, _amount numeric, _date date,
                                        _payee text, _notes text, _ref text) RETURNS public.fin_documents
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; a public.cash_accounts;
BEGIN
  d := fin_private.existing(_key, 'expense');
  IF d.id IS NOT NULL THEN RETURN d; END IF;
  a := fin_private.active_account(_cash, 'EGP');
  IF a.code LIKE 'NET-%' THEN RAISE EXCEPTION 'اختر الخزنة أو الحساب' USING ERRCODE = '23514'; END IF;
  INSERT INTO public.fin_documents(ref, kind, status, cash_account_id, currency, amount, doc_date, transfer_ref, counterparty_name,
                                   notes, reason, planned_allocations, idempotency_key, posted_at, posted_by, expense_account_id)
  VALUES (fin_private.next_ref('EX'), 'expense', 'posted', a.id, a.currency, fin_private.check_amount(_amount),
          fin_private.check_date(coalesce(_date, ops_private.ledger_today())), btrim(coalesce(_ref, '')),
          left(btrim(coalesce(_payee, '')), 200), left(btrim(coalesce(_notes, '')), 2000), btrim(coalesce(_notes, '')), '[]',
          _key, now(), auth.uid(), _account)
  RETURNING * INTO d;
  PERFORM fin_private.move(d.id, a, (-1)::smallint, d.amount, d.doc_date);
  RETURN d;
END $$;

-- finance: pay one employee's net
CREATE FUNCTION ops_private.payroll_pay(_key uuid, _line uuid, _cash uuid, _date date, _ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE l public.payroll_lines; r public.payroll_runs; d public.fin_documents; nm text;
BEGIN
  PERFORM ops_private.payroll_require();
  SELECT * INTO l FROM public.payroll_lines WHERE id = _line FOR UPDATE;
  IF l.id IS NULL THEN RAISE EXCEPTION 'السطر غير موجود' USING ERRCODE = '23503'; END IF;
  SELECT * INTO r FROM public.payroll_runs WHERE id = l.run_id;
  IF r.status <> 'approved' THEN RAISE EXCEPTION 'الشهر ده مش معتمد' USING ERRCODE = '22023'; END IF;
  IF l.document_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.fin_documents WHERE id = l.document_id AND status = 'posted') THEN
    SELECT * INTO d FROM public.fin_documents WHERE id = l.document_id;
    IF d.idempotency_key = _key THEN RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', true); END IF;
    RAISE EXCEPTION 'اتصرفله قبل كده (%)', d.ref USING ERRCODE = '23505';
  END IF;
  IF l.net <= 0 THEN RAISE EXCEPTION 'مفيش صافي يتصرف' USING ERRCODE = '22023'; END IF;
  SELECT full_name INTO nm FROM public.profiles WHERE id = l.user_id;
  d := ops_private.payroll_out(_key, _cash, ops_private.ledger_key('payroll_payable'), l.net, _date, nm,
                               'مرتب ' || to_char(r.month, 'YYYY-MM') || ' — ' || nm, _ref);
  UPDATE public.payroll_lines SET document_id = d.id WHERE id = l.id;
  RETURN jsonb_build_object('id', d.id, 'ref', d.ref, 'duplicate', false);
END $$;
-- payroll_lines.document_id is the one column that changes after approval (a reversed payment can be paid again)

-- finance: give an advance (paid now, recovered from the coming payrolls)
CREATE FUNCTION ops_private.staff_advance_give(_key uuid, _user uuid, _amount numeric, _installment numeric, _cash uuid,
                                               _date date, _reason text, _ref text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE d public.fin_documents; nm text; aid uuid;
BEGIN
  PERFORM ops_private.payroll_require();
  SELECT full_name INTO nm FROM public.profiles WHERE id = _user AND is_active;
  IF nm IS NULL THEN RAISE EXCEPTION 'اختار الموظف' USING ERRCODE = '22023'; END IF;
  IF _installment IS NULL OR _installment <= 0 OR _installment > _amount THEN
    RAISE EXCEPTION 'القسط الشهري لازم يكون أكبر من صفر ومش أكبر من السلفة' USING ERRCODE = '22023';
  END IF;
  SELECT sa.id INTO aid FROM public.staff_advances sa JOIN public.fin_documents fd ON fd.id = sa.document_id WHERE fd.idempotency_key = _key;
  IF aid IS NOT NULL THEN RETURN jsonb_build_object('id', aid, 'duplicate', true); END IF;
  d := ops_private.payroll_out(_key, _cash, ops_private.ledger_key('staff_advances'), _amount, _date, nm,
                               'سلفة — ' || nm || CASE WHEN btrim(coalesce(_reason, '')) <> '' THEN ' · ' || btrim(_reason) ELSE '' END, _ref);
  INSERT INTO public.staff_advances(user_id, amount, installment, given_on, reason, document_id, created_by)
  VALUES (_user, d.amount, round(_installment, 2), d.doc_date, btrim(coalesce(_reason, '')), d.id, auth.uid())
  RETURNING id INTO aid;
  RETURN jsonb_build_object('id', aid, 'ref', d.ref, 'duplicate', false);
END $$;

CREATE FUNCTION ops_private.payroll_adjust(_user uuid, _month date, _kind text, _amount numeric, _reason text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m date := date_trunc('month', _month)::date; nid uuid;
BEGIN
  PERFORM ops_private.payroll_require();
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user) THEN RAISE EXCEPTION 'اختار الموظف' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.payroll_runs WHERE month = m AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'مرتبات الشهر ده اتعتمدت — سجّلها على الشهر الجاي' USING ERRCODE = '22023';
  END IF;
  IF _amount IS NULL OR _amount <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ' USING ERRCODE = '22023'; END IF;
  IF length(btrim(coalesce(_reason, ''))) = 0 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.payroll_adjustments(user_id, month, kind, amount, reason, created_by)
  VALUES (_user, m, _kind, round(_amount, 2), btrim(_reason), auth.uid()) RETURNING payroll_adjustments.id INTO nid;
  RETURN nid;
END $$;

CREATE FUNCTION ops_private.payroll_adjust_cancel(_id uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE pa public.payroll_adjustments;
BEGIN
  PERFORM ops_private.payroll_require();
  SELECT * INTO pa FROM public.payroll_adjustments WHERE id = _id FOR UPDATE;
  IF pa.id IS NULL OR pa.cancelled_at IS NOT NULL THEN RAISE EXCEPTION 'مش موجود' USING ERRCODE = '22023'; END IF;
  IF pa.run_id IS NOT NULL AND EXISTS (SELECT 1 FROM public.payroll_runs WHERE id = pa.run_id AND status <> 'cancelled') THEN
    RAISE EXCEPTION 'دخل في مرتبات معتمدة' USING ERRCODE = '22023';
  END IF;
  UPDATE public.payroll_adjustments SET cancelled_at = now(), cancelled_by = auth.uid() WHERE id = _id;
END $$;

-- GM: salary, allowances and commission rates
CREATE FUNCTION ops_private.staff_pay_save(_user uuid, _base numeric, _allowance numeric, _pct numeric, _by_kind jsonb,
                                           _active boolean, _notes text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE k text; v jsonb; clean jsonb := '{}';
BEGIN
  PERFORM ops_private.payroll_require(true);
  IF NOT EXISTS (SELECT 1 FROM public.profiles WHERE id = _user) THEN RAISE EXCEPTION 'اختار الموظف' USING ERRCODE = '22023'; END IF;
  FOR k, v IN SELECT key, value FROM jsonb_each(coalesce(_by_kind, '{}')) LOOP
    CONTINUE WHEN v IS NULL OR v = 'null'::jsonb OR v::text = '""';
    IF k NOT IN ('hotel', 'flight', 'visa', 'umrah', 'hajj', 'transport', 'transfer', 'other') THEN
      RAISE EXCEPTION 'نوع خدمة غير معروف (%)', k USING ERRCODE = '22023';
    END IF;
    IF (v#>>'{}')::numeric < 0 OR (v#>>'{}')::numeric > 100 THEN RAISE EXCEPTION 'النسبة من 0 لـ 100' USING ERRCODE = '22023'; END IF;
    clean := clean || jsonb_build_object(k, round((v#>>'{}')::numeric, 2));
  END LOOP;
  INSERT INTO public.staff_pay(user_id, base_salary, allowance, commission_pct, commission_by_kind, is_active, notes, updated_at, updated_by)
  VALUES (_user, coalesce(_base, 0), coalesce(_allowance, 0), coalesce(_pct, 0), clean, coalesce(_active, true),
          btrim(coalesce(_notes, '')), now(), auth.uid())
  ON CONFLICT (user_id) DO UPDATE SET base_salary = EXCLUDED.base_salary, allowance = EXCLUDED.allowance,
    commission_pct = EXCLUDED.commission_pct, commission_by_kind = EXCLUDED.commission_by_kind, is_active = EXCLUDED.is_active,
    notes = EXCLUDED.notes, updated_at = now(), updated_by = auth.uid();
END $$;

-- staff list with pay settings and advances (payroll people)
CREATE FUNCTION ops_private.payroll_staff() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  PERFORM ops_private.payroll_require();
  RETURN jsonb_build_object('can_approve', public.access_can('payroll.approve'), 'staff', coalesce((
    SELECT jsonb_agg(jsonb_build_object(
      'user_id', p.id, 'name', p.full_name, 'job_title', p.job_title, 'avatar_path', p.avatar_path, 'is_demo', p.is_demo,
      'is_active', p.is_active, 'roles', (SELECT coalesce(array_agg(role_code ORDER BY role_code), '{}') FROM public.access_assignments WHERE user_id = p.id),
      'pay', CASE WHEN sp.user_id IS NULL THEN NULL ELSE jsonb_build_object('base_salary', sp.base_salary, 'allowance', sp.allowance,
               'commission_pct', sp.commission_pct, 'commission_by_kind', sp.commission_by_kind, 'is_active', sp.is_active,
               'notes', sp.notes) END,
      'advances', coalesce((SELECT jsonb_agg(jsonb_build_object('id', sa.id, 'amount', sa.amount, 'installment', sa.installment,
                     'given_on', sa.given_on, 'reason', sa.reason, 'ref', d.ref, 'left', ops_private.advance_left(sa.id))
                     ORDER BY sa.given_on DESC)
                   FROM public.staff_advances sa JOIN public.fin_documents d ON d.id = sa.document_id AND d.status = 'posted'
                   WHERE sa.user_id = p.id), '[]'))
      ORDER BY p.is_active DESC, p.full_name)
    FROM public.profiles p LEFT JOIN public.staff_pay sp ON sp.user_id = p.id), '[]'));
END $$;

-- every employee: their own commissions (earned and still waiting) and payslips
CREATE FUNCTION ops_private.my_commissions() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE u uuid := auth.uid();
BEGIN
  IF u IS NULL THEN RAISE EXCEPTION 'سجّل الدخول' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'pay', (SELECT jsonb_build_object('commission_pct', commission_pct, 'commission_by_kind', commission_by_kind)
            FROM public.staff_pay WHERE user_id = u),
    'bookings', coalesce((
      SELECT jsonb_agg(jsonb_build_object('reservation_id', t.reservation_id, 'ref', r.ref, 'customer', cp.name, 'kind', t.kind,
               'currency', t.currency, 'sell', t.sell, 'cost', t.cost, 'paid', t.paid, 'end_date', t.end_date, 'profit', t.profit,
               'rate_pct', t.rate_pct, 'expected', round(t.profit * t.fx * t.rate_pct / 100, 2), 'earned', t.earned,
               'earned_on', CASE WHEN t.earned THEN t.earned_on END, 'missing_cost', t.missing_cost, 'cancelled', t.cancelled,
               'paid_in', (SELECT max(pr.month) FROM public.commission_items ci JOIN public.payroll_runs pr ON pr.id = ci.run_id
                           WHERE ci.reservation_id = t.reservation_id AND pr.status <> 'cancelled'),
               'commissioned', coalesce((SELECT sum(ci.amount) FROM public.commission_items ci JOIN public.payroll_runs pr ON pr.id = ci.run_id
                           WHERE ci.reservation_id = t.reservation_id AND pr.status <> 'cancelled'), 0))
             ORDER BY t.end_date DESC NULLS LAST, r.ref DESC)
      FROM ops_private.commission_targets(ops_private.ledger_today()) t
      JOIN public.reservations r ON r.id = t.reservation_id
      LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
      WHERE t.user_id = u AND (t.end_date IS NULL OR t.end_date > ops_private.ledger_today() - 400)), '[]'),
    'payslips', coalesce((
      SELECT jsonb_agg(jsonb_build_object('month', pr.month, 'base_salary', l.base_salary, 'allowance', l.allowance, 'bonus', l.bonus,
               'deduction', l.deduction, 'commission', l.commission, 'advance_recovery', l.advance_recovery, 'net', l.net,
               'paid', coalesce(d.status = 'posted', false)) ORDER BY pr.month DESC)
      FROM public.payroll_lines l JOIN public.payroll_runs pr ON pr.id = l.run_id AND pr.status <> 'cancelled'
      LEFT JOIN public.fin_documents d ON d.id = l.document_id
      WHERE l.user_id = u), '[]'));
END $$;

-- ───────────────────────── public wrappers ─────────────────────────
CREATE FUNCTION public.payroll_month(_month date DEFAULT NULL) RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.payroll_month(_month) $$;
CREATE FUNCTION public.payroll_approve(_month date, _notes text DEFAULT '') RETURNS uuid LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.payroll_approve(_month, _notes) $$;
CREATE FUNCTION public.payroll_cancel(_run uuid, _reason text) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.payroll_cancel(_run, _reason) $$;
CREATE FUNCTION public.payroll_pay(_key uuid, _line uuid, _cash uuid, _date date DEFAULT NULL, _ref text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.payroll_pay(_key, _line, _cash, _date, _ref) $$;
CREATE FUNCTION public.staff_advance_give(_key uuid, _user uuid, _amount numeric, _installment numeric, _cash uuid,
                                          _date date DEFAULT NULL, _reason text DEFAULT '', _ref text DEFAULT '') RETURNS jsonb
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.staff_advance_give(_key, _user, _amount, _installment, _cash, _date, _reason, _ref) $$;
CREATE FUNCTION public.payroll_adjust(_user uuid, _month date, _kind text, _amount numeric, _reason text) RETURNS uuid
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.payroll_adjust(_user, _month, _kind, _amount, _reason) $$;
CREATE FUNCTION public.payroll_adjust_cancel(_id uuid) RETURNS void LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.payroll_adjust_cancel(_id) $$;
CREATE FUNCTION public.staff_pay_save(_user uuid, _base numeric, _allowance numeric, _pct numeric, _by_kind jsonb,
                                      _active boolean DEFAULT true, _notes text DEFAULT '') RETURNS void
  LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.staff_pay_save(_user, _base, _allowance, _pct, _by_kind, _active, _notes) $$;
CREATE FUNCTION public.payroll_staff() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.payroll_staff() $$;
CREATE FUNCTION public.my_commissions() RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
  AS $$ SELECT ops_private.my_commissions() $$;

REVOKE ALL ON FUNCTION ops_private.pay_month_end(date), ops_private.commission_targets(date), ops_private.commission_due(date),
  ops_private.payroll_require(boolean), ops_private.advance_left(uuid), ops_private.payroll_compute(date),
  ops_private.payroll_out(uuid, uuid, uuid, numeric, date, text, text, text)
FROM PUBLIC, anon, authenticated;

REVOKE ALL ON FUNCTION
  ops_private.payroll_month(date), ops_private.payroll_approve(date, text), ops_private.payroll_cancel(uuid, text),
  ops_private.payroll_pay(uuid, uuid, uuid, date, text),
  ops_private.staff_advance_give(uuid, uuid, numeric, numeric, uuid, date, text, text),
  ops_private.payroll_adjust(uuid, date, text, numeric, text), ops_private.payroll_adjust_cancel(uuid),
  ops_private.staff_pay_save(uuid, numeric, numeric, numeric, jsonb, boolean, text), ops_private.payroll_staff(),
  ops_private.my_commissions(),
  public.payroll_month(date), public.payroll_approve(date, text), public.payroll_cancel(uuid, text),
  public.payroll_pay(uuid, uuid, uuid, date, text),
  public.staff_advance_give(uuid, uuid, numeric, numeric, uuid, date, text, text),
  public.payroll_adjust(uuid, date, text, numeric, text), public.payroll_adjust_cancel(uuid),
  public.staff_pay_save(uuid, numeric, numeric, numeric, jsonb, boolean, text), public.payroll_staff(), public.my_commissions()
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION
  ops_private.payroll_month(date), ops_private.payroll_approve(date, text), ops_private.payroll_cancel(uuid, text),
  ops_private.payroll_pay(uuid, uuid, uuid, date, text),
  ops_private.staff_advance_give(uuid, uuid, numeric, numeric, uuid, date, text, text),
  ops_private.payroll_adjust(uuid, date, text, numeric, text), ops_private.payroll_adjust_cancel(uuid),
  ops_private.staff_pay_save(uuid, numeric, numeric, numeric, jsonb, boolean, text), ops_private.payroll_staff(),
  ops_private.my_commissions(),
  public.payroll_month(date), public.payroll_approve(date, text), public.payroll_cancel(uuid, text),
  public.payroll_pay(uuid, uuid, uuid, date, text),
  public.staff_advance_give(uuid, uuid, numeric, numeric, uuid, date, text, text),
  public.payroll_adjust(uuid, date, text, numeric, text), public.payroll_adjust_cancel(uuid),
  public.staff_pay_save(uuid, numeric, numeric, numeric, jsonb, boolean, text), public.payroll_staff(), public.my_commissions()
TO authenticated;
