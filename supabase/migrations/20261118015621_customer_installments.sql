-- Customer payment instalments (owner 2026-11-18): what the customer still owes may be split over
-- several dates, each with its own way (transfer / cash / on arrival / at the hotel). A late instalment
-- is a warning only. The booking team and finance edit the schedule later; every edit is logged.
-- Additions only: a new append-only table, new functions, ub_customer_due / booking_set_customer_due
-- extended (old payloads behave exactly as before), gm_inbox gets a «late» list.

CREATE TABLE IF NOT EXISTS public.customer_installments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  anchor_id uuid NOT NULL,              -- the booking group (or the reservation when it has none)
  reservation_ids uuid[] NOT NULL,      -- the services this schedule covers
  seq int NOT NULL,
  due_date date NOT NULL,
  amount numeric(14,2) NOT NULL CHECK (amount > 0),
  currency text NOT NULL,
  way text NOT NULL CHECK (way IN ('transfer', 'cash', 'arrival', 'hotel')),
  note text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  replaced_at timestamptz,
  replaced_by uuid
);
CREATE INDEX IF NOT EXISTS customer_installments_anchor_idx
  ON public.customer_installments (anchor_id) WHERE replaced_at IS NULL;
CREATE INDEX IF NOT EXISTS customer_installments_res_idx
  ON public.customer_installments USING gin (reservation_ids) WHERE replaced_at IS NULL;
ALTER TABLE public.customer_installments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_installments FROM anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.inst_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'دفعات العميل مابتتمسحش' USING ERRCODE = '42501'; END IF;
  IF OLD.replaced_at IS NOT NULL OR NEW.replaced_at IS NULL
     OR (to_jsonb(NEW) - 'replaced_at' - 'replaced_by') <> (to_jsonb(OLD) - 'replaced_at' - 'replaced_by') THEN
    RAISE EXCEPTION 'دفعات العميل مابتتعدلش — اعمل جدول جديد' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER inst_guard BEFORE UPDATE OR DELETE ON public.customer_installments
  FOR EACH ROW EXECUTE FUNCTION ops_private.inst_guard();

CREATE OR REPLACE FUNCTION ops_private.inst_anchor(_reservation uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(group_id, id) FROM public.reservations WHERE id = _reservation
$$;

/** Still owed (to us, on arrival and at the hotel together) on these services. */
CREATE OR REPLACE FUNCTION ops_private.inst_outstanding(_rids uuid[]) RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(sum(greatest(0, m.due - m.paid)), 0)
  FROM unnest(_rids) x CROSS JOIN LATERAL ops_private.hb_money(x) m
$$;

/** Cleans typed instalments: [{date, amount, way, note}] → sorted, checked. */
CREATE OR REPLACE FUNCTION ops_private.inst_clean(_items jsonb) RETURNS jsonb
LANGUAGE plpgsql STABLE SET search_path TO 'public' AS $$
DECLARE it jsonb; d date; a numeric; w text; n int := 0; out jsonb := '[]';
BEGIN
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'جدول الدفعات مش مظبوط' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(_items) > 24 THEN RAISE EXCEPTION 'أكتر حاجة 24 دفعة' USING ERRCODE = '22023'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    BEGIN d := nullif(it->>'date', '')::date; a := round(nullif(it->>'amount', '')::numeric, 2);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'الدفعة %: التاريخ أو المبلغ مش مظبوط', n USING ERRCODE = '22023'; END;
    w := coalesce(it->>'way', '');
    IF d IS NULL THEN RAISE EXCEPTION 'الدفعة %: حدد التاريخ', n USING ERRCODE = '22023'; END IF;
    IF d < ops_private.hb_today() THEN
      RAISE EXCEPTION 'الدفعة %: التاريخ لازم يكون النهارده أو بعده', n USING ERRCODE = '23514';
    END IF;
    IF a IS NULL OR a <= 0 THEN RAISE EXCEPTION 'الدفعة %: اكتب مبلغ أكبر من صفر', n USING ERRCODE = '22023'; END IF;
    IF w NOT IN ('transfer', 'cash', 'arrival', 'hotel') THEN
      RAISE EXCEPTION 'الدفعة %: اختار هتتدفع إزاي', n USING ERRCODE = '22023';
    END IF;
    out := out || jsonb_build_array(jsonb_build_object('date', d, 'amount', a, 'way', w,
      'note', left(btrim(coalesce(it->>'note', '')), 200)));
  END LOOP;
  RETURN (SELECT coalesce(jsonb_agg(e ORDER BY (e->>'date')::date, o), '[]') FROM jsonb_array_elements(out) WITH ORDINALITY t(e, o));
END $$;

/** The current schedule of a booking with what is paid: money received fills instalments oldest first. */
CREATE OR REPLACE FUNCTION ops_private.inst_state(_anchor uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE r record; rids uuid[]; total numeric := 0; owed numeric; got numeric; take numeric; lft numeric;
        today date := ops_private.hb_today(); items jsonb := '[]'; nxt jsonb; cur text;
        late_n int := 0; late_amt numeric := 0;
BEGIN
  SELECT array_agg(DISTINCT x) INTO rids
  FROM public.customer_installments i CROSS JOIN LATERAL unnest(i.reservation_ids) x
  WHERE i.anchor_id = _anchor AND i.replaced_at IS NULL;
  IF rids IS NULL THEN RETURN NULL; END IF;
  SELECT sum(amount), min(currency) INTO total, cur
  FROM public.customer_installments WHERE anchor_id = _anchor AND replaced_at IS NULL;
  owed := ops_private.inst_outstanding(rids);
  got := greatest(0, total - owed);
  FOR r IN SELECT * FROM public.customer_installments
           WHERE anchor_id = _anchor AND replaced_at IS NULL ORDER BY due_date, seq LOOP
    take := least(got, r.amount); got := got - take; lft := r.amount - take;
    IF lft > 0 AND nxt IS NULL THEN nxt := jsonb_build_object('date', r.due_date, 'way', r.way, 'left', lft); END IF;
    IF lft > 0 AND r.due_date < today THEN late_n := late_n + 1; late_amt := late_amt + lft; END IF;
    items := items || jsonb_build_array(jsonb_build_object(
      'id', r.id, 'seq', r.seq, 'date', r.due_date, 'amount', r.amount, 'way', r.way, 'note', r.note,
      'paid', take, 'left', lft,
      'status', CASE WHEN lft = 0 THEN 'paid' WHEN r.due_date < today THEN 'late'
                     WHEN take > 0 THEN 'partial' ELSE 'due' END));
  END LOOP;
  RETURN jsonb_build_object('anchor', _anchor, 'currency', cur, 'reservations', to_jsonb(rids),
    'total', total, 'paid', total - (SELECT coalesce(sum((e->>'left')::numeric), 0) FROM jsonb_array_elements(items) e),
    'left', (SELECT coalesce(sum((e->>'left')::numeric), 0) FROM jsonb_array_elements(items) e),
    'owed', owed, 'items', items, 'next', nxt, 'late_count', late_n, 'late_amount', late_amt);
END $$;

/** Keeps reservations.customer_due_date / customer_pay_way on the next unpaid instalment
    (receivables, collections and the forecast read them). */
CREATE OR REPLACE FUNCTION ops_private.inst_sync(_anchor uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s jsonb := ops_private.inst_state(_anchor); d date; w text;
BEGIN
  IF s IS NULL THEN RETURN; END IF;
  d := nullif(s->'next'->>'date', '')::date;
  w := coalesce(s->'next'->>'way', '');
  UPDATE public.reservations r SET customer_due_date = d, customer_pay_way = w
  WHERE r.id IN (SELECT (x #>> '{}')::uuid FROM jsonb_array_elements(s->'reservations') x)
    AND (r.customer_due_date IS DISTINCT FROM d OR r.customer_pay_way IS DISTINCT FROM w);
END $$;

-- Money in / released → the next instalment moves. Never blocks the payment.
CREATE OR REPLACE FUNCTION ops_private.inst_on_allocation() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a uuid;
BEGIN
  IF NEW.side = 'customer' AND NEW.reservation_id IS NOT NULL THEN
    BEGIN
      FOR a IN SELECT DISTINCT anchor_id FROM public.customer_installments
               WHERE replaced_at IS NULL AND NEW.reservation_id = ANY(reservation_ids) LOOP
        PERFORM ops_private.inst_sync(a);
      END LOOP;
    EXCEPTION WHEN others THEN NULL;
    END;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER inst_on_allocation AFTER INSERT OR UPDATE ON public.fin_allocations
  FOR EACH ROW EXECUTE FUNCTION ops_private.inst_on_allocation();

/** Writes a schedule for these services (checked against what they still owe). */
CREATE OR REPLACE FUNCTION ops_private.inst_write(_anchor uuid, _rids uuid[], _items jsonb, _owed_us numeric,
                                                  _arrival numeric, _hotel numeric, _keep numeric) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE cur text; it jsonb; n int; us numeric; arr numeric; hot numeric; owed numeric;
BEGIN
  SELECT min(m.currency), count(DISTINCT m.currency) INTO cur, n
  FROM unnest(_rids) x CROSS JOIN LATERAL ops_private.hb_money(x) m;
  IF n > 1 THEN RAISE EXCEPTION 'الدفعات بعملة واحدة — الخدمات دي بعملات مختلفة' USING ERRCODE = '23514'; END IF;
  SELECT coalesce(sum((e->>'amount')::numeric) FILTER (WHERE e->>'way' IN ('transfer', 'cash')), 0),
         coalesce(sum((e->>'amount')::numeric) FILTER (WHERE e->>'way' = 'arrival'), 0),
         coalesce(sum((e->>'amount')::numeric) FILTER (WHERE e->>'way' = 'hotel'), 0)
    INTO us, arr, hot FROM jsonb_array_elements(_items) e;
  owed := ops_private.inst_outstanding(_rids) - _keep;
  IF abs(us + arr + hot - owed) > 0.01 THEN
    RAISE EXCEPTION 'مجموع الدفعات (%) لازم يساوي الباقي على العميل (%)', us + arr + hot, owed USING ERRCODE = '23514';
  END IF;
  IF _owed_us IS NOT NULL AND abs(us - _owed_us) > 0.01 THEN
    RAISE EXCEPTION 'دفعات التحويل والكاش (%) لازم تساوي اللي علينا نحصّله (%)', us, _owed_us USING ERRCODE = '23514';
  END IF;
  IF arr > coalesce(_arrival, 0) + 0.01 THEN
    RAISE EXCEPTION 'الدفع عند الوصول (%) أكبر من المسموح للخدمات دي (%)', arr, coalesce(_arrival, 0) USING ERRCODE = '23514';
  END IF;
  IF hot > coalesce(_hotel, 0) + 0.01 THEN
    RAISE EXCEPTION 'الدفع في الفندق (%) أكبر من المسموح للخدمات دي (%)', hot, coalesce(_hotel, 0) USING ERRCODE = '23514';
  END IF;
  n := coalesce((SELECT max(seq) FROM public.customer_installments WHERE anchor_id = _anchor), 0);
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    n := n + 1;
    INSERT INTO public.customer_installments(anchor_id, reservation_ids, seq, due_date, amount, currency, way, note)
    VALUES (_anchor, _rids, n, (it->>'date')::date, (it->>'amount')::numeric, cur, it->>'way', it->>'note');
  END LOOP;
END $$;

-- At booking: payment.installments [{date, amount, way, note}] replaces due_date / rest_way.
CREATE OR REPLACE FUNCTION ops_private.ub_customer_due(_rids uuid[], _pay jsonb)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
  DECLARE d date; w text := coalesce(nullif(_pay->>'rest_way', ''), ''); owed numeric; items jsonb; arr numeric; hot numeric;
  BEGIN
    IF jsonb_typeof(_pay->'installments') = 'array' AND jsonb_array_length(_pay->'installments') > 0 THEN
      items := ops_private.inst_clean(_pay->'installments');
      IF jsonb_array_length(items) < 2 THEN
        RAISE EXCEPTION 'الدفعات لازم تكون دفعتين أو أكتر' USING ERRCODE = '22023';
      END IF;
      SELECT coalesce(sum(greatest(0, m.due - m.paid - coalesce(p.arrival_amount, 0) - coalesce(p.hotel_amount, 0))), 0),
             coalesce(sum(p.arrival_amount), 0), coalesce(sum(p.hotel_amount), 0)
        INTO owed, arr, hot
        FROM unnest(_rids) x
        CROSS JOIN LATERAL ops_private.hb_money(x) m
        LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x;
      PERFORM ops_private.inst_write(ops_private.inst_anchor(_rids[1]), _rids, items, owed, arr, hot, 0);
      PERFORM ops_private.inst_sync(ops_private.inst_anchor(_rids[1]));
      PERFORM ops_private.res_event(x, 'installments_set', NULL, NULL, '', jsonb_build_object('items', items, 'at', 'booking'))
        FROM unnest(_rids) x;
      RETURN;
    END IF;
    BEGIN d := nullif(_pay->>'due_date', '')::date; EXCEPTION WHEN others THEN
      RAISE EXCEPTION 'تاريخ دفع العميل مش مظبوط' USING ERRCODE = '22023';
    END;
    IF w NOT IN ('', 'transfer', 'cash', 'arrival', 'hotel') THEN
      RAISE EXCEPTION 'طريقة دفع الباقي غير معروفة' USING ERRCODE = '22023';
    END IF;
    SELECT coalesce(sum(greatest(0, m.due - m.paid - coalesce(p.arrival_amount, 0) - coalesce(p.hotel_amount, 0))), 0)
      INTO owed
      FROM unnest(_rids) x
      CROSS JOIN LATERAL ops_private.hb_money(x) m
      LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x;
    IF d IS NULL AND owed > 0 THEN
      RAISE EXCEPTION 'حدد العميل هيدفع الباقي إمتى (فاضل %)', owed USING ERRCODE = '23514';
    END IF;
    IF d IS NOT NULL AND d < ops_private.hb_today() THEN
      RAISE EXCEPTION 'تاريخ دفع العميل لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
    END IF;
    UPDATE public.reservations SET customer_due_date = d, customer_pay_way = w WHERE id = ANY(_rids);
  END $function$;

/** The booking's schedule (null when it has none). */
CREATE OR REPLACE FUNCTION ops_private.booking_installments(_reservation uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a uuid := ops_private.inst_anchor(_reservation); s jsonb;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')
          OR public.access_can('finance.view') OR ops_private.res_visible(_reservation)) THEN
    RAISE EXCEPTION 'مش مسموحلك تشوف الحجز ده' USING ERRCODE = '42501';
  END IF;
  s := ops_private.inst_state(a);
  RETURN CASE WHEN s IS NULL THEN NULL ELSE s || jsonb_build_object('can_edit',
    public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) END;
END $$;

/** Edit after booking: paid instalments stay, the rest is replaced by _items (they must add up to what is
    still owed). Empty _items → back to one date (then booking_set_customer_due). Logged. */
CREATE OR REPLACE FUNCTION ops_private.booking_set_customer_installments(_reservation uuid, _items jsonb, _note text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a uuid; s jsonb; rids uuid[]; items jsonb; keep_ids uuid[]; kept numeric := 0; before jsonb; arr numeric; hot numeric;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز أو الحسابات' USING ERRCODE = '42501';
  END IF;
  a := ops_private.inst_anchor(_reservation);
  IF a IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('inst:' || a::text));
  items := ops_private.inst_clean(coalesce(_items, '[]'));
  s := ops_private.inst_state(a);
  before := s->'items';
  IF s IS NOT NULL THEN
    SELECT array_agg((x #>> '{}')::uuid) INTO rids FROM jsonb_array_elements(s->'reservations') x;
    SELECT array_agg((e->>'id')::uuid), coalesce(sum((e->>'amount')::numeric), 0) INTO keep_ids, kept
      FROM jsonb_array_elements(s->'items') e WHERE e->>'status' = 'paid';
  ELSE
    SELECT array_agg(r.id) INTO rids FROM public.reservations r
      LEFT JOIN public.hotel_bookings hb ON hb.reservation_id = r.id
     WHERE coalesce(r.group_id, r.id) = a AND coalesce(hb.stage, '') <> 'cancelled' AND r.status <> 'cancelled'
       AND (SELECT greatest(0, m.due - m.paid) FROM ops_private.hb_money(r.id) m) > 0;
    IF rids IS NULL THEN RAISE EXCEPTION 'مفيش فلوس باقية على الحجز ده' USING ERRCODE = '23514'; END IF;
  END IF;
  IF jsonb_array_length(items) = 1 THEN
    RAISE EXCEPTION 'لدفعة واحدة استخدم «تاريخ الدفع»؛ الجدول دفعتين أو أكتر' USING ERRCODE = '22023';
  END IF;
  UPDATE public.customer_installments SET replaced_at = now(), replaced_by = auth.uid()
   WHERE anchor_id = a AND replaced_at IS NULL AND (jsonb_array_length(items) = 0 OR NOT id = ANY(coalesce(keep_ids, '{}')));
  IF jsonb_array_length(items) > 0 THEN
    -- a paid instalment covers money already in; the new ones must cover what is left
    SELECT coalesce(sum(p.arrival_amount), 0), coalesce(sum(p.hotel_amount), 0) INTO arr, hot
      FROM unnest(rids) x LEFT JOIN public.reservation_payment_plans p ON p.reservation_id = x;
    PERFORM ops_private.inst_write(a, rids, items, NULL, arr, hot, 0);
    PERFORM ops_private.inst_sync(a);
  END IF;
  PERFORM ops_private.res_event(x, 'installments_set', NULL, NULL, left(btrim(coalesce(_note, '')), 300),
    jsonb_build_object('items', items, 'before', coalesce(before, '[]'))) FROM unnest(rids) x;
  RETURN ops_private.inst_state(a);
END $$;

-- One date set by hand ends the schedule (logged by the existing customer_due_set event).
CREATE OR REPLACE FUNCTION ops_private.booking_set_customer_due(_reservation uuid, _date date, _way text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE w text := coalesce(_way, ''); a uuid; rids uuid[];
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز أو الحسابات' USING ERRCODE = '42501';
  END IF;
  IF w NOT IN ('', 'transfer', 'cash', 'arrival', 'hotel') THEN
    RAISE EXCEPTION 'طريقة دفع الباقي غير معروفة' USING ERRCODE = '22023';
  END IF;
  IF _date IS NOT NULL AND _date < ops_private.hb_today() THEN
    RAISE EXCEPTION 'التاريخ لازم يكون النهارده أو بعده' USING ERRCODE = '23514';
  END IF;
  a := ops_private.inst_anchor(_reservation);
  SELECT array_agg(DISTINCT x) INTO rids FROM public.customer_installments i CROSS JOIN LATERAL unnest(i.reservation_ids) x
   WHERE i.anchor_id = a AND i.replaced_at IS NULL AND _reservation = ANY(i.reservation_ids);
  IF rids IS NOT NULL THEN
    UPDATE public.customer_installments SET replaced_at = now(), replaced_by = auth.uid()
     WHERE anchor_id = a AND replaced_at IS NULL;
    UPDATE public.reservations SET customer_due_date = _date, customer_pay_way = w WHERE id = ANY(rids) AND id <> _reservation;
  END IF;
  UPDATE public.reservations SET customer_due_date = _date, customer_pay_way = w WHERE id = _reservation;
  IF NOT FOUND THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM ops_private.res_event(_reservation, 'customer_due_set', NULL, NULL, '',
    jsonb_build_object('date', _date, 'way', w, 'ended_installments', rids IS NOT NULL));
END $function$;

/** Late instalments for collections and the GM desk (warning only). */
CREATE OR REPLACE FUNCTION ops_private.installments_late() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE a uuid; s jsonb; out jsonb := '[]'; r public.reservations; e jsonb;
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('receipts.create')
          OR public.access_can('finance.view') OR public.access_can('transfer_requests.approve')) THEN
    RETURN '[]';
  END IF;
  FOR a IN SELECT DISTINCT anchor_id FROM public.customer_installments
           WHERE replaced_at IS NULL AND due_date < ops_private.hb_today() LOOP
    s := ops_private.inst_state(a);
    CONTINUE WHEN s IS NULL OR (s->>'late_count')::int = 0;
    SELECT * INTO r FROM public.reservations
     WHERE id IN (SELECT (x #>> '{}')::uuid FROM jsonb_array_elements(s->'reservations') x) ORDER BY created_at LIMIT 1;
    SELECT x INTO e FROM jsonb_array_elements(s->'items') x WHERE x->>'status' = 'late' ORDER BY x->>'date' LIMIT 1;
    out := out || jsonb_build_array(jsonb_build_object(
      'reservation_id', r.id, 'ref', r.ref,
      'customer', (SELECT name FROM public.parties WHERE id = r.customer_party_id),
      'currency', s->>'currency', 'late_count', s->'late_count', 'late_amount', s->'late_amount',
      'first_date', e->>'date', 'way', e->>'way', 'days', ops_private.hb_today() - (e->>'date')::date,
      'left', s->'left'));
  END LOOP;
  RETURN (SELECT coalesce(jsonb_agg(x ORDER BY (x->>'days')::int DESC), '[]') FROM jsonb_array_elements(out) x);
END $$;

CREATE OR REPLACE FUNCTION public.booking_installments(_reservation uuid) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.booking_installments(_reservation) $$;
CREATE OR REPLACE FUNCTION public.booking_set_customer_installments(_reservation uuid, _items jsonb, _note text DEFAULT '')
RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.booking_set_customer_installments(_reservation, _items, _note) $$;
CREATE OR REPLACE FUNCTION public.installments_late() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.installments_late() $$;

REVOKE ALL ON FUNCTION ops_private.inst_anchor(uuid), ops_private.inst_outstanding(uuid[]), ops_private.inst_clean(jsonb),
  ops_private.inst_state(uuid), ops_private.inst_sync(uuid),
  ops_private.inst_write(uuid, uuid[], jsonb, numeric, numeric, numeric, numeric),
  ops_private.booking_installments(uuid), ops_private.booking_set_customer_installments(uuid, jsonb, text),
  ops_private.installments_late() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_installments(uuid), ops_private.booking_set_customer_installments(uuid, jsonb, text),
  ops_private.installments_late() TO authenticated;
REVOKE ALL ON FUNCTION public.booking_installments(uuid), public.booking_set_customer_installments(uuid, jsonb, text),
  public.installments_late() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_installments(uuid), public.booking_set_customer_installments(uuid, jsonb, text),
  public.installments_late() TO authenticated;

-- GM desk: late instalments (warning, nothing to decide — links to the booking)
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.gm_inbox'::regproc);
BEGIN
  IF position('installments_late' in s) = 0 THEN
    s := replace(s, E'  RETURN out;\nEND', E'  out := out || jsonb_build_object(''late_pay'', ops_private.installments_late());\n\n  RETURN out;\nEND');
    EXECUTE s;
  END IF;
END $do$;
