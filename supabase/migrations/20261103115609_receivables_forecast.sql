-- «متابعة التحصيل» (who owes us, how late, reminders and promises) and «توقع الكاش» (money in and out
-- over the coming weeks).
--
-- A booking's money is due by its first service date (arrival / service day); after that it is late.
-- Finance and the booking team log every reminder sent on WhatsApp and any date the customer promised
-- to pay (`collection_notes`); a promise moves the expected date in the forecast.
-- The forecast lists dated items: customer money still due (promise date, else due date, never before
-- today), supplier instalments still unpaid (`sup_schedule`), monthly fixed expenses, and transfer
-- requests the GM approved that are not paid yet. Opening = today's cash and bank balances.

CREATE TABLE public.collection_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  party_id uuid NOT NULL REFERENCES public.parties(id),
  kind text NOT NULL CHECK (kind IN ('reminder','promise','note')),
  promised_date date,
  amount numeric(14,2),
  currency char(3),
  refs text[] NOT NULL DEFAULT '{}',
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid,
  CHECK ((kind = 'promise') = (promised_date IS NOT NULL))
);
CREATE INDEX collection_notes_party ON public.collection_notes(party_id, created_at DESC);
ALTER TABLE public.collection_notes ENABLE ROW LEVEL SECURITY;
CREATE POLICY collection_notes_read ON public.collection_notes FOR SELECT TO authenticated
  USING (public.access_can('finance.view') OR public.access_can('receipts.create'));
REVOKE INSERT, UPDATE, DELETE ON public.collection_notes FROM anon, authenticated;

CREATE FUNCTION ops_private.rcv_can() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS
$$ SELECT public.access_can('finance.view') OR public.access_can('receipts.create') $$;

-- every booking with money still owed by the customer
CREATE FUNCTION ops_private.rcv_open()
RETURNS TABLE(reservation_id uuid, ref text, customer_id uuid, currency text, due numeric, paid numeric,
              outstanding numeric, start_date date, end_date date, status text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  WITH l AS (
    SELECT t.reservation_id AS rid, t.currency::text AS cur, sum(coalesce(t.sell_total, 0)) AS due,
           min(coalesce(s.check_in, tr.service_date, e.service_date)) AS sd,
           max(coalesce(s.check_out, tr.service_date, e.service_date)) AS ed
    FROM public.reservation_line_totals t
    LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
    LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
    LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
    GROUP BY 1, 2
  )
  SELECT r.id, r.ref, r.customer_party_id, l.cur, l.due, p.paid, l.due - p.paid, l.sd, l.ed, r.status
  FROM l
  JOIN public.reservations r ON r.id = l.rid
  CROSS JOIN LATERAL (SELECT fin_private.cust_paid(r.id, l.cur) AS paid) p
  WHERE r.status <> 'draft' AND l.due - p.paid > 0.005
$$;

CREATE FUNCTION ops_private.receivables() RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF NOT ops_private.rcv_can() THEN RAISE EXCEPTION 'ليس لديك صلاحية على التحصيل' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.start_date, z.ref) FROM (
      SELECT o.reservation_id, o.ref, o.customer_id, cp.name AS customer_name, cp.payment_mode, coalesce(cp.is_demo, false) AS is_demo,
             (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = cp.id AND c.is_active AND c.phone <> ''
               ORDER BY c.is_primary DESC, c.created_at LIMIT 1) AS phone,
             o.currency, o.due, o.paid, o.outstanding, o.start_date, o.end_date, o.status,
             today - o.start_date AS days_late,
             (SELECT string_agg(DISTINCT CASE WHEN t.line_kind = 'stay' THEN coalesce(a.name, 'فندق') ELSE coalesce(e.description, tr.route_from || ' ← ' || tr.route_to) END, ' + ')
                FROM public.reservation_line_totals t
                LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
                LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
                LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
                LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
                WHERE t.reservation_id = o.reservation_id AND t.status <> 'cancelled') AS title,
             pr.full_name AS created_by_name
      FROM ops_private.rcv_open() o
      JOIN public.reservations r ON r.id = o.reservation_id
      LEFT JOIN public.parties cp ON cp.id = o.customer_id
      LEFT JOIN public.profiles pr ON pr.id = r.created_by
    ) z), '[]'::jsonb);
END $$;

CREATE FUNCTION ops_private.collection_notes_list(_party uuid) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT ops_private.rcv_can() THEN RAISE EXCEPTION 'ليس لديك صلاحية على التحصيل' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', n.id, 'party_id', n.party_id, 'kind', n.kind, 'promised_date', n.promised_date,
             'amount', n.amount, 'currency', n.currency, 'refs', n.refs, 'note', n.note, 'created_at', n.created_at,
             'created_by_name', p.full_name) ORDER BY n.created_at DESC)
    FROM public.collection_notes n LEFT JOIN public.profiles p ON p.id = n.created_by
    WHERE (_party IS NULL OR n.party_id = _party)
      AND (_party IS NOT NULL OR n.created_at > now() - interval '120 days')), '[]'::jsonb);
END $$;

CREATE FUNCTION ops_private.collection_log(_party uuid, _kind text, _note text, _promised date, _amount numeric,
                                           _currency text, _refs text[]) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE nid uuid;
BEGIN
  IF NOT ops_private.rcv_can() THEN RAISE EXCEPTION 'ليس لديك صلاحية على التحصيل' USING ERRCODE = '42501'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = _party) THEN RAISE EXCEPTION 'العميل غير موجود'; END IF;
  IF _kind NOT IN ('reminder', 'promise', 'note') THEN RAISE EXCEPTION 'نوع غير معروف' USING ERRCODE = '22023'; END IF;
  IF _kind = 'promise' AND (_promised IS NULL OR _promised < (now() AT TIME ZONE 'Africa/Cairo')::date) THEN
    RAISE EXCEPTION 'اختار تاريخ الوعد (النهارده أو بعده)' USING ERRCODE = '22023';
  END IF;
  IF _kind = 'note' AND length(btrim(coalesce(_note, ''))) = 0 THEN RAISE EXCEPTION 'اكتب الملاحظة' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.collection_notes(party_id, kind, promised_date, amount, currency, refs, note, created_by)
  VALUES (_party, _kind, CASE WHEN _kind = 'promise' THEN _promised END, _amount, _currency, coalesce(_refs, '{}'),
          left(btrim(coalesce(_note, '')), 1000), auth.uid())
  RETURNING id INTO nid;
  RETURN nid;
END $$;

-- dated money in / out from today on
CREATE FUNCTION ops_private.cash_forecast(_days int) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date; horizon date; items jsonb := '[]'; m date;
BEGIN
  IF NOT public.access_can('finance.view') THEN RAISE EXCEPTION 'ليس لديك صلاحية على توقع الكاش' USING ERRCODE = '42501'; END IF;
  horizon := today + least(greatest(coalesce(_days, 84), 7), 366);

  -- customers: promise date (latest active promise for the customer), else the due date; never before today
  items := items || coalesce((
    SELECT jsonb_agg(jsonb_build_object('date', greatest(today, coalesce(pr.d, o.start_date)), 'kind', 'customer',
             'amount', o.outstanding, 'currency', o.currency, 'ref', o.ref, 'label', coalesce(cp.name, ''),
             'late', o.start_date < today AND pr.d IS NULL, 'promised', pr.d IS NOT NULL, 'id', o.reservation_id))
    FROM ops_private.rcv_open() o
    LEFT JOIN public.parties cp ON cp.id = o.customer_id
    LEFT JOIN LATERAL (SELECT max(n.promised_date) AS d FROM public.collection_notes n
                       WHERE n.party_id = o.customer_id AND n.kind = 'promise' AND n.promised_date >= today) pr ON true), '[]'::jsonb);

  -- suppliers: every unpaid instalment of every booking sent to them
  items := items || coalesce((
    SELECT jsonb_agg(jsonb_build_object('date', greatest(today, (it->>'due_date')::date), 'kind', 'supplier',
             'amount', -(it->>'remaining')::numeric, 'currency', sp.currency, 'ref', sp.ref, 'label', sp.supplier_name,
             'late', (it->>'due_date')::date < today, 'promised', false, 'id', sp.reservation_id))
    FROM ops_private.supplier_payables() sp
    CROSS JOIN LATERAL jsonb_array_elements(coalesce(ops_private.sup_schedule(sp.reservation_id)->'items', '[]')) it
    WHERE (it->>'remaining')::numeric > 0.005), '[]'::jsonb);

  -- transfer requests approved by the GM, not paid yet (customer refunds, deposits, other)
  items := items || coalesce((
    SELECT jsonb_agg(jsonb_build_object('date', today, 'kind', 'request', 'amount', -q.amount, 'currency', q.currency,
             'ref', q.ref, 'label', q.payee_name, 'late', false, 'promised', false, 'id', q.id))
    FROM public.transfer_requests q WHERE q.status = 'approved'), '[]'::jsonb);

  -- monthly fixed expenses until the horizon
  m := date_trunc('month', today)::date;
  WHILE m <= horizon LOOP
    items := items || coalesce((
      SELECT jsonb_agg(jsonb_build_object('date', greatest(today, m + r.day_of_month - 1), 'kind', 'expense',
               'amount', -r.amount, 'currency', ca.currency, 'ref', '', 'label', r.name,
               'late', m + r.day_of_month - 1 < today, 'promised', false, 'id', r.id))
      FROM public.recurring_expenses r JOIN public.cash_accounts ca ON ca.id = r.cash_account_id
      WHERE r.is_active AND (r.last_month IS NULL OR r.last_month < m)
        AND m + r.day_of_month - 1 <= horizon), '[]'::jsonb);
    m := (m + interval '1 month')::date;
  END LOOP;

  RETURN jsonb_build_object(
    'today', today,
    'horizon', horizon,
    'opening', coalesce((SELECT jsonb_object_agg(cur, bal) FROM (
        SELECT a.currency::text AS cur, sum(fin_private.account_balance(a.id)) AS bal
        FROM public.cash_accounts a WHERE a.is_active AND a.code NOT LIKE 'NET-%' GROUP BY 1) b), '{}'::jsonb),
    'items', coalesce((SELECT jsonb_agg(x ORDER BY (x->>'date')::date, x->>'kind') FROM jsonb_array_elements(items) x
                       WHERE (x->>'date')::date <= horizon), '[]'::jsonb),
    'beyond', coalesce((SELECT jsonb_object_agg(cur, amt) FROM (
        SELECT x->>'currency' AS cur, sum((x->>'amount')::numeric) AS amt FROM jsonb_array_elements(items) x
        WHERE (x->>'date')::date > horizon GROUP BY 1) b), '{}'::jsonb));
END $$;

CREATE FUNCTION public.receivables() RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.receivables() $$;
CREATE FUNCTION public.collection_notes_list(_party uuid DEFAULT NULL) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.collection_notes_list(_party) $$;
CREATE FUNCTION public.collection_log(_party uuid, _kind text, _note text DEFAULT '', _promised date DEFAULT NULL,
                                      _amount numeric DEFAULT NULL, _currency text DEFAULT NULL, _refs text[] DEFAULT '{}') RETURNS uuid
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.collection_log(_party, _kind, _note, _promised, _amount, _currency, _refs) $$;
CREATE FUNCTION public.cash_forecast(_days int DEFAULT 84) RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS
$$ SELECT ops_private.cash_forecast(_days) $$;

REVOKE ALL ON FUNCTION ops_private.rcv_can(), ops_private.rcv_open() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.receivables(), ops_private.collection_notes_list(uuid),
  ops_private.collection_log(uuid, text, text, date, numeric, text, text[]), ops_private.cash_forecast(int),
  public.receivables(), public.collection_notes_list(uuid), public.collection_log(uuid, text, text, date, numeric, text, text[]),
  public.cash_forecast(int)
FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.receivables(), ops_private.collection_notes_list(uuid),
  ops_private.collection_log(uuid, text, text, date, numeric, text, text[]), ops_private.cash_forecast(int),
  public.receivables(), public.collection_notes_list(uuid), public.collection_log(uuid, text, text, date, numeric, text, text[]),
  public.cash_forecast(int)
TO authenticated;
