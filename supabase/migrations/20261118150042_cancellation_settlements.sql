-- «الإلغاء» (owner's decisions 2026-11-18): the booking is cancelled at once by the booking team (with the
-- fees they propose); the money waits in «الإلغاء» (finance and the GM). There finance / the GM may change
-- the fees, choose what happens to the customer's money (stays as his balance, or a transfer request to pay
-- it back) and press «تمام»: the hotel's fee then shows in «مستحقات الدفع» and both statements follow.
-- Additions only: table cancellation_settlements, functions, patches to hb_cancel_settle (records the
-- settlement row), supplier_payables (settled cancellations owe the hotel its fee), tr_create (a supplier
-- deposit may pay a settled cancellation fee), gm_inbox (`cancels`).

CREATE TABLE IF NOT EXISTS public.cancellation_settlements (
  reservation_id uuid PRIMARY KEY REFERENCES public.reservations(id),
  currency text NOT NULL,
  sell numeric(14,2),
  cost numeric(14,2),
  paid numeric(14,2) NOT NULL DEFAULT 0,
  supplier_paid numeric(14,2) NOT NULL DEFAULT 0,
  proposed_customer_fee numeric(14,2) NOT NULL DEFAULT 0,
  proposed_supplier_fee numeric(14,2) NOT NULL DEFAULT 0,
  reason text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'done')),
  way text CHECK (way IN ('balance', 'refund', 'none')),
  refund_amount numeric(14,2),
  request_id uuid,
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  decided_by uuid,
  decided_at timestamptz
);
CREATE INDEX IF NOT EXISTS cancellation_settlements_pending_idx ON public.cancellation_settlements (created_at) WHERE status = 'pending';
ALTER TABLE public.cancellation_settlements ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.cancellation_settlements FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.cancellation_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'تسويات الإلغاء مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF OLD.status = 'done' THEN RAISE EXCEPTION 'التسوية دي اتقفلت' USING ERRCODE = '42501'; END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER cancellation_guard BEFORE UPDATE OR DELETE ON public.cancellation_settlements
  FOR EACH ROW EXECUTE FUNCTION ops_private.cancellation_guard();

CREATE OR REPLACE FUNCTION ops_private.cancel_can_decide() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT public.access_can('receipts.create') OR public.access_can('transfer_requests.approve')
$$;

-- ── cancelling records what was there before the money moved ─────────────────────────────────────
DO $do$
DECLARE s text; n text;
BEGIN
  s := pg_get_functiondef('ops_private.hb_cancel_settle'::regproc);
  n := replace(s, $x$  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'cancelled', cancel_fee = cfee$x$, $x$  INSERT INTO public.cancellation_settlements(reservation_id, currency, sell, cost, paid, supplier_paid,
                                               proposed_customer_fee, proposed_supplier_fee, reason)
  VALUES (_reservation, cur, sell, cost,
          (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
            WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = cur),
          (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
            WHERE reservation_id = _reservation AND status = 'active' AND side = 'supplier' AND currency = cur),
          cfee, sfee, why)
  ON CONFLICT (reservation_id) DO NOTHING;
  IF b.kind = 'service' THEN
    UPDATE public.reservation_extras SET status = 'cancelled', cancel_fee = cfee$x$);
  IF n = s THEN RAISE EXCEPTION 'hb_cancel_settle not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.supplier_payables'::regproc);
  n := replace(s, $x$    WHERE b.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')$x$,
                  $x$    LEFT JOIN public.cancellation_settlements cs ON cs.reservation_id = b.reservation_id
    WHERE (b.stage IN ('hotel_confirmation', 'confirmed', 'checked_in') OR (b.stage = 'cancelled' AND cs.status = 'done'))$x$);
  n := replace(n, $x$b.supplier_due_date AS fixed,$x$, $x$coalesce(b.supplier_due_date, CASE WHEN b.stage = 'cancelled' THEN (cs.decided_at AT TIME ZONE 'Africa/Cairo')::date END) AS fixed,$x$);
  IF n = s THEN RAISE EXCEPTION 'supplier_payables not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.tr_create'::regproc);
  n := replace(s, $x$IF l.stage IN ('cancelled','checked_in') THEN$x$,
                  $x$IF l.stage = 'checked_in' OR (l.stage = 'cancelled' AND NOT EXISTS (
         SELECT 1 FROM public.cancellation_settlements cs WHERE cs.reservation_id = _reservation AND cs.status = 'done')) THEN$x$);
  IF n = s THEN RAISE EXCEPTION 'tr_create not patched'; END IF;
  EXECUTE n;
END $do$;

-- ── reads ─────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.cancellation_json(c public.cancellation_settlements) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT jsonb_build_object(
    'reservation_id', c.reservation_id, 'ref', r.ref, 'status', c.status, 'currency', c.currency,
    'customer_id', r.customer_party_id, 'customer', cp.name,
    'title', coalesce(a.name, e.description, 'خدمة'), 'kind', hb.kind,
    'supplier_id', t.supplier_party_id, 'supplier', (SELECT name FROM public.parties WHERE id = t.supplier_party_id),
    'start', coalesce(s.check_in, e.service_date),
    'sell', c.sell, 'cost', CASE WHEN public.access_can('supplier_costs.view') THEN c.cost END,
    'paid', c.paid, 'supplier_paid', CASE WHEN public.access_can('supplier_costs.view') THEN c.supplier_paid END,
    'proposed_customer_fee', c.proposed_customer_fee, 'proposed_supplier_fee', c.proposed_supplier_fee,
    'customer_fee', coalesce(s.cancel_fee, e.cancel_fee, 0),
    'supplier_fee', coalesce(sc.cancel_fee_cost, ec.cancel_fee_cost, 0),
    'kept', (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
              WHERE reservation_id = c.reservation_id AND status = 'active' AND side = 'customer' AND currency = c.currency),
    'balance', greatest(fin_private.confirmed_credit(r.customer_party_id, c.currency), 0),
    'open_withdrawal', (SELECT q.ref FROM public.transfer_requests q WHERE q.party_id = r.customer_party_id
                         AND q.purpose = 'customer_withdrawal' AND q.status IN ('pending', 'approved') LIMIT 1),
    'reason', c.reason, 'at', c.created_at, 'by', (SELECT full_name FROM public.profiles WHERE id = c.created_by),
    'way', c.way, 'refund_amount', c.refund_amount, 'note', c.note,
    'request_ref', (SELECT ref FROM public.transfer_requests WHERE id = c.request_id),
    'decided_at', c.decided_at, 'decided_by', (SELECT full_name FROM public.profiles WHERE id = c.decided_by))
  FROM public.reservations r
  JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
  LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
  LEFT JOIN public.reservation_stays s ON s.id = hb.stay_id
  LEFT JOIN public.reservation_stay_costs sc ON sc.stay_id = hb.stay_id
  LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = hb.extra_id
  LEFT JOIN public.reservation_extra_costs ec ON ec.extra_id = hb.extra_id
  LEFT JOIN public.reservation_line_totals t ON t.reservation_id = r.id AND t.line_id = coalesce(hb.stay_id, hb.extra_id)
  WHERE r.id = c.reservation_id
$$;

CREATE OR REPLACE FUNCTION ops_private.cancellations_list(_status text) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (ops_private.cancel_can_decide() OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'قسم الإلغاء للحسابات والمدير العام' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((SELECT jsonb_agg(ops_private.cancellation_json(c) ORDER BY c.created_at DESC)
                     FROM (SELECT * FROM public.cancellation_settlements
                            WHERE status = CASE WHEN coalesce(_status, '') = 'done' THEN 'done' ELSE 'pending' END
                            ORDER BY created_at DESC LIMIT 300) c), '[]');
END $$;

-- ── «تمام» ────────────────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION ops_private.cancellation_settle(_reservation uuid, _customer_fee numeric, _supplier_fee numeric,
                                                           _way text, _refund numeric, _source_kind text, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE c public.cancellation_settlements; r public.reservations; b public.hotel_bookings;
        cfee numeric := round(coalesce(_customer_fee, 0), 2); sfee numeric := round(coalesce(_supplier_fee, 0), 2);
        old_c numeric; old_s numeric; v_note text := left(btrim(coalesce(_note, '')), 500);
        rel jsonb := '{}'; req jsonb; amt numeric; owed numeric;
BEGIN
  IF NOT ops_private.cancel_can_decide() THEN
    RAISE EXCEPTION 'تسوية الإلغاء للحسابات أو المدير العام' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation FOR UPDATE;
  IF c.reservation_id IS NULL THEN RAISE EXCEPTION 'مفيش تسوية إلغاء للحجز ده' USING ERRCODE = '23503'; END IF;
  IF c.status = 'done' THEN RAISE EXCEPTION 'التسوية دي اتقفلت قبل كده' USING ERRCODE = '23514'; END IF;
  IF coalesce(_way, '') NOT IN ('balance', 'refund') THEN RAISE EXCEPTION 'اختار فلوس العميل هتعمل إيه' USING ERRCODE = '22023'; END IF;
  IF cfee < 0 OR sfee < 0 THEN RAISE EXCEPTION 'المبالغ لا تكون بالسالب' USING ERRCODE = '23514'; END IF;
  IF cfee > coalesce(c.sell, 0) THEN
    RAISE EXCEPTION 'غرامة العميل (%) أكبر من سعر الحجز (% %)', cfee, coalesce(c.sell, 0), c.currency USING ERRCODE = '23514';
  END IF;
  IF c.cost IS NOT NULL AND sfee > c.cost THEN
    RAISE EXCEPTION 'اللي هياخده المورد (%) أكبر من تكلفة الحجز (% %)', sfee, c.cost, c.currency USING ERRCODE = '23514';
  END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.kind = 'service' THEN
    SELECT e.cancel_fee, ec.cancel_fee_cost INTO old_c, old_s FROM public.reservation_extras e
      LEFT JOIN public.reservation_extra_costs ec ON ec.extra_id = e.id WHERE e.id = b.extra_id;
    UPDATE public.reservation_extras SET cancel_fee = cfee WHERE id = b.extra_id;
    UPDATE public.reservation_extra_costs SET cancel_fee_cost = sfee WHERE extra_id = b.extra_id;
  ELSE
    SELECT s.cancel_fee, sc.cancel_fee_cost INTO old_c, old_s FROM public.reservation_stays s
      LEFT JOIN public.reservation_stay_costs sc ON sc.stay_id = s.id WHERE s.id = b.stay_id;
    UPDATE public.reservation_stays SET cancel_fee = cfee WHERE id = b.stay_id;
    UPDATE public.reservation_stay_costs SET cancel_fee_cost = sfee WHERE stay_id = b.stay_id;
  END IF;
  -- lower fees: what was kept above them goes back (customer balance / the supplier owes us)
  IF cfee < coalesce(old_c, 0) OR sfee < coalesce(old_s, 0) THEN
    rel := ops_private.hb_release_over(_reservation, 'تسوية الإلغاء');
  END IF;
  -- a higher customer fee is taken from his balance first; the rest he still owes
  owed := cfee - (SELECT coalesce(sum(amount), 0) FROM public.fin_allocations
                   WHERE reservation_id = _reservation AND status = 'active' AND side = 'customer' AND currency = c.currency);
  IF owed > 0 THEN
    BEGIN
      PERFORM set_config('vx.sys_alloc', 'on', true);
      PERFORM ops_private.pay_use_balance(_reservation, owed);
      PERFORM set_config('vx.sys_alloc', '', true);
    EXCEPTION WHEN others THEN PERFORM set_config('vx.sys_alloc', '', true);
    END;
  END IF;
  IF _way = 'refund' THEN
    amt := round(coalesce(_refund, 0), 2);
    IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي هيرجع للعميل' USING ERRCODE = '23514'; END IF;
    req := ops_private.tr_create('customer_withdrawal', '', '', r.customer_party_id, NULL, c.currency, amt,
             'رد فلوس إلغاء الحجز ' || r.ref || CASE WHEN v_note <> '' THEN ' — ' || v_note ELSE '' END,
             CASE WHEN _source_kind = 'cashbox' THEN 'cashbox' ELSE 'bank' END, NULL, '', '', '');
  END IF;
  UPDATE public.cancellation_settlements SET status = 'done', way = _way, refund_amount = amt,
         request_id = nullif(req->>'id', '')::uuid, note = v_note, decided_by = auth.uid(), decided_at = now()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'cancel_settled', NULL, NULL, v_note,
    jsonb_build_object('customer_fee', cfee, 'supplier_fee', sfee, 'before', jsonb_build_object('customer_fee', old_c, 'supplier_fee', old_s),
                       'way', _way, 'refund', amt, 'request', req->>'ref', 'released', rel));
  SELECT * INTO c FROM public.cancellation_settlements WHERE reservation_id = _reservation;
  RETURN ops_private.cancellation_json(c);
END $$;

CREATE OR REPLACE FUNCTION public.cancellations_list(_status text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.cancellations_list(_status) $$;
CREATE OR REPLACE FUNCTION public.cancellation_settle(_reservation uuid, _customer_fee numeric, _supplier_fee numeric,
  _way text, _refund numeric DEFAULT NULL, _source_kind text DEFAULT 'bank', _note text DEFAULT '') RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.cancellation_settle(_reservation, _customer_fee, _supplier_fee, _way, _refund, _source_kind, _note) $$;

REVOKE ALL ON FUNCTION ops_private.cancel_can_decide(), ops_private.cancellation_json(public.cancellation_settlements),
  ops_private.cancellations_list(text), ops_private.cancellation_settle(uuid, numeric, numeric, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.cancellations_list(text),
  ops_private.cancellation_settle(uuid, numeric, numeric, text, numeric, text, text) TO authenticated;
REVOKE ALL ON FUNCTION public.cancellations_list(text),
  public.cancellation_settle(uuid, numeric, numeric, text, numeric, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cancellations_list(text),
  public.cancellation_settle(uuid, numeric, numeric, text, numeric, text, text) TO authenticated;

-- GM desk: «الإلغاء» (the GM or finance decides)
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.gm_inbox'::regproc);
BEGIN
  IF position('cancellation_json' in s) = 0 THEN
    s := replace(s, E'  RETURN out;\nEND', E'  IF public.access_can(''transfer_requests.approve'') THEN\n    out := out || jsonb_build_object(''cancels'', coalesce((SELECT jsonb_agg(ops_private.cancellation_json(c) ORDER BY c.created_at)\n      FROM public.cancellation_settlements c WHERE c.status = ''pending''), ''[]''::jsonb));\n  END IF;\n\n  RETURN out;\nEND');
    IF position('cancellation_json' in s) = 0 THEN RAISE EXCEPTION 'gm_inbox not patched'; END IF;
    EXECUTE s;
  END IF;
END $do$;
