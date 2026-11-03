-- «جدول الدفع للمورد»: contracting writes once, on the hotel or the supplier (same row as the customer
-- payment terms), when we pay them: a list of instalments, each a % / a fixed amount / «الباقي», due
-- on sending, on the supplier's confirmation, N days before / on / after arrival, after departure, or
-- on a day of the month after the service (credit). Every booking sent to the supplier gets its
-- instalments with dates; finance sees what is due and requests the transfer (approval as today).
-- A supplier without a schedule keeps today's rule: everything N days before arrival
-- (parties.payment_due_days, default 3).
ALTER TABLE public.payment_terms ADD COLUMN IF NOT EXISTS supplier_schedule jsonb NOT NULL DEFAULT '[]'::jsonb;
COMMENT ON COLUMN public.payment_terms.supplier_schedule IS
  'When we pay the hotel / supplier: [{anchor sent|confirmed|start|end|month, days (signed; month = day 1..28 of the month after the service), kind pct|fixed|rest, value}].';

/** Validates and normalises a schedule. */
CREATE OR REPLACE FUNCTION ops_private.sup_rules_clean(_j jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE r jsonb; o jsonb := '[]'; pct numeric := 0; rests int := 0; a text; k text; d int; v numeric;
BEGIN
  IF _j IS NULL OR jsonb_typeof(_j) <> 'array' THEN RETURN '[]'; END IF;
  IF jsonb_array_length(_j) > 8 THEN RAISE EXCEPTION 'أقصى حاجة 8 أقساط' USING ERRCODE = '23514'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(_j) LOOP
    a := r->>'anchor'; k := coalesce(nullif(r->>'kind', ''), 'pct');
    d := coalesce(nullif(r->>'days', '')::int, 0); v := coalesce(nullif(r->>'value', '')::numeric, 0);
    IF a IS NULL OR a NOT IN ('sent', 'confirmed', 'start', 'end', 'month') THEN
      RAISE EXCEPTION 'ميعاد القسط غير معروف' USING ERRCODE = '22023';
    END IF;
    IF k NOT IN ('pct', 'fixed', 'rest') THEN RAISE EXCEPTION 'نوع القسط غير معروف' USING ERRCODE = '22023'; END IF;
    IF a = 'month' AND (d < 1 OR d > 28) THEN RAISE EXCEPTION 'يوم الدفع في الشهر من 1 لحد 28' USING ERRCODE = '23514'; END IF;
    IF a <> 'month' AND abs(d) > 365 THEN RAISE EXCEPTION 'عدد الأيام كبير أوي' USING ERRCODE = '23514'; END IF;
    IF a IN ('sent', 'confirmed') AND d < 0 THEN RAISE EXCEPTION 'القسط ده بيتدفع بعد الإرسال أو التأكيد مش قبلهم' USING ERRCODE = '23514'; END IF;
    IF k = 'rest' THEN rests := rests + 1; v := 0;
    ELSIF v <= 0 THEN RAISE EXCEPTION 'اكتب نسبة أو مبلغ كل قسط' USING ERRCODE = '23514';
    END IF;
    IF k = 'pct' THEN pct := pct + v; END IF;
    o := o || jsonb_build_array(jsonb_build_object('anchor', a, 'days', d, 'kind', k, 'value', round(v, 2)));
  END LOOP;
  IF pct > 100 THEN RAISE EXCEPTION 'مجموع النسب أكبر من 100%%' USING ERRCODE = '23514'; END IF;
  IF rests > 1 THEN RAISE EXCEPTION 'سطر «الباقي» مرة واحدة بس' USING ERRCODE = '23514'; END IF;
  IF jsonb_array_length(o) > 0 AND rests = 0 AND pct <> 100 THEN
    RAISE EXCEPTION 'زوّد سطر «الباقي» أو خلّي النسب توصل 100%%' USING ERRCODE = '23514';
  END IF;
  RETURN o;
END $$;

-- terms carry the schedule; saving takes it when sent (left out = kept)
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.pay_terms_json(public.payment_terms)'::regprocedure);
  nw := replace(src, $a$'notes', t.notes) END$a$, $a$'notes', t.notes, 'supplier_schedule', t.supplier_schedule) END$a$);
  IF nw = src THEN RAISE EXCEPTION 'pay_terms_json patch failed'; END IF;
  EXECUTE nw;

  src := pg_get_functiondef('ops_private.pay_terms_save(jsonb)'::regprocedure);
  nw := replace(src, $a$  RETURN ops_private.pay_terms_json(t);
END$a$, $a$  IF _p ? 'supplier_schedule' THEN
    UPDATE public.payment_terms SET supplier_schedule = ops_private.sup_rules_clean(_p->'supplier_schedule')
     WHERE id = t.id RETURNING * INTO t;
  END IF;
  RETURN ops_private.pay_terms_json(t);
END$a$);
  IF nw = src THEN RAISE EXCEPTION 'pay_terms_save patch failed'; END IF;
  EXECUTE nw;
END $patch$;

/** A booking's instalments to its supplier: dates, amounts, what is paid (oldest first), the next one. */
CREATE OR REPLACE FUNCTION ops_private.sup_schedule(_reservation uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; t public.reservation_line_totals; pl public.reservation_payment_plans; tm public.payment_terms;
        sp public.parties; rules jsonb; is_default boolean := false; base numeric; paid numeric; at_hotel numeric;
        sd date; ed date; d_sent date; d_conf date; r jsonb; amt numeric; used numeric := 0; due date; dd int;
        rest_due date; has_rest boolean := false; items jsonb := '[]'; sorted jsonb; p_left numeric; it jsonb; o jsonb := '[]'; nxt jsonb; got numeric;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  IF b.reservation_id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO t FROM public.reservation_line_totals WHERE reservation_id = _reservation AND line_id = coalesce(b.stay_id, b.extra_id);
  IF t.supplier_party_id IS NULL OR t.cost_total IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO sp FROM public.parties WHERE id = t.supplier_party_id;
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _reservation;
  -- the guest pays part of the hotel's due at the hotel: until it is recorded it is not ours to pay
  at_hotel := CASE WHEN pl.reservation_id IS NOT NULL AND pl.hotel_document_id IS NULL THEN coalesce(pl.hotel_amount, 0) ELSE 0 END;
  base := greatest(round(t.cost_total - at_hotel, 2), 0);
  paid := fin_private.sup_paid(_reservation, t.supplier_party_id, t.currency);
  sd := ops_private.hb_start(_reservation);
  SELECT coalesce(s.check_out, ops_private.as_date(e.details->>'check_out'), ops_private.as_date(e.details->>'return_date'), e.service_date)
    INTO ed FROM public.hotel_bookings x
    LEFT JOIN public.reservation_stays s ON s.id = x.stay_id LEFT JOIN public.reservation_extras e ON e.id = x.extra_id
   WHERE x.reservation_id = _reservation;
  ed := coalesce(ed, sd);
  d_sent := (b.sent_to_hotel_at AT TIME ZONE 'Africa/Cairo')::date;
  d_conf := (b.hotel_confirmed_at AT TIME ZONE 'Africa/Cairo')::date;
  tm := ops_private.pay_terms_for(_reservation);
  rules := coalesce(tm.supplier_schedule, '[]');
  IF jsonb_array_length(rules) = 0 THEN
    is_default := true;
    rules := jsonb_build_array(jsonb_build_object('anchor', 'start', 'days', -coalesce(sp.payment_due_days, 3), 'kind', 'rest', 'value', 0));
  END IF;

  FOR r IN SELECT value FROM jsonb_array_elements(rules) LOOP
    dd := coalesce((r->>'days')::int, 0);
    due := CASE r->>'anchor'
             WHEN 'sent' THEN d_sent + dd WHEN 'confirmed' THEN d_conf + dd
             WHEN 'start' THEN sd + dd WHEN 'end' THEN ed + dd
             WHEN 'month' THEN (date_trunc('month', ed) + interval '1 month')::date + (dd - 1) END;
    amt := CASE r->>'kind' WHEN 'pct' THEN round(base * (r->>'value')::numeric / 100, 2)
                           WHEN 'fixed' THEN (r->>'value')::numeric END;
    IF amt IS NOT NULL THEN amt := least(amt, greatest(base - used, 0)); used := used + amt; END IF;
    IF r->>'kind' = 'rest' THEN rest_due := due; has_rest := true; END IF;
    items := items || jsonb_build_array(r || jsonb_build_object('due_date', due, 'amount', amt));
  END LOOP;
  -- «الباقي» takes what is left; with no rest line (100% in parts) any rounding goes to the last one
  SELECT jsonb_agg(CASE WHEN x->>'kind' = 'rest' THEN x || jsonb_build_object('amount', greatest(base - used, 0)) ELSE x END ORDER BY n)
    INTO items FROM jsonb_array_elements(items) WITH ORDINALITY AS q(x, n);
  IF NOT has_rest AND base - used > 0 THEN
    SELECT jsonb_agg(CASE WHEN n = jsonb_array_length(items) THEN x || jsonb_build_object('amount', (x->>'amount')::numeric + (base - used)) ELSE x END ORDER BY n)
      INTO items FROM jsonb_array_elements(items) WITH ORDINALITY AS q(x, n);
  END IF;
  -- when «الباقي» falls before an instalment, that instalment is due with it (Lemax rule)
  IF rest_due IS NOT NULL THEN
    SELECT sum((x->>'amount')::numeric) INTO amt FROM jsonb_array_elements(items) x
     WHERE x->>'kind' <> 'rest' AND (x->>'due_date')::date > rest_due;
    IF coalesce(amt, 0) > 0 THEN
      SELECT jsonb_agg(CASE WHEN x->>'kind' = 'rest' THEN x || jsonb_build_object('amount', (x->>'amount')::numeric + amt)
                            WHEN (x->>'due_date')::date > rest_due THEN x || jsonb_build_object('amount', 0, 'merged', true)
                            ELSE x END ORDER BY n)
        INTO items FROM jsonb_array_elements(items) WITH ORDINALITY AS q(x, n);
    END IF;
  END IF;
  -- oldest first (sending / confirmation not yet happened: as if today); paid money fills them in order
  SELECT jsonb_agg(x ORDER BY coalesce((x->>'due_date')::date,
                                       CASE WHEN x->>'anchor' IN ('sent', 'confirmed') THEN ops_private.hb_today() ELSE sd END), n)
    INTO sorted FROM jsonb_array_elements(items) WITH ORDINALITY AS q(x, n) WHERE (x->>'amount')::numeric > 0;
  p_left := paid;
  FOR it IN SELECT value FROM jsonb_array_elements(coalesce(sorted, '[]')) LOOP
    got := least((it->>'amount')::numeric, greatest(p_left, 0));
    p_left := p_left - got;
    it := it || jsonb_build_object('paid', got, 'remaining', round((it->>'amount')::numeric - got, 2));
    IF nxt IS NULL AND (it->>'remaining')::numeric > 0.005 THEN nxt := it; END IF;
    o := o || jsonb_build_array(it);
  END LOOP;
  RETURN jsonb_build_object('currency', t.currency, 'cost', t.cost_total, 'at_hotel', at_hotel, 'base', base,
    'paid', paid, 'remaining', round(base - paid, 2), 'default', is_default, 'items', o, 'next', nxt,
    'supplier_id', t.supplier_party_id, 'fixed_due', b.supplier_due_date);
END $$;

/** For «مستحقات الدفع»: each booking's instalments. */
CREATE OR REPLACE FUNCTION ops_private.supplier_schedules(_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.access_can('finance.view') OR public.access_can('transfer_requests.execute')
          OR public.access_can('transfer_requests.approve') OR public.access_can('supplier_costs.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على مستحقات الموردين' USING ERRCODE = '42501';
  END IF;
  RETURN (SELECT coalesce(jsonb_object_agg(i, ops_private.sup_schedule(i)), '{}')
            FROM unnest(coalesce(_ids, '{}')) AS i WHERE ops_private.sup_schedule(i) IS NOT NULL);
END $$;

-- «مستحقات الدفع»: the payment date is the next unpaid instalment (or the date finance fixed)
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_payables()'::regprocedure);
  nw := replace(src, $a$           fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid,$a$,
                     $a$           fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid,
           (ops_private.sup_schedule(x.rid)->'next'->>'due_date')::date AS nxt,$a$);
  nw := replace(nw, $a$coalesce(y.fixed, y.sdate - y.days)$a$, $a$coalesce(y.fixed, y.nxt, y.sdate - y.days)$a$);
  IF nw = src OR position('y.nxt' in nw) = 0 THEN RAISE EXCEPTION 'supplier_payables patch failed'; END IF;
  EXECUTE nw;
END $patch$;

CREATE OR REPLACE FUNCTION public.supplier_schedules(_ids uuid[]) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.supplier_schedules(_ids) $$;

REVOKE ALL ON FUNCTION ops_private.sup_rules_clean(jsonb), ops_private.sup_schedule(uuid), ops_private.supplier_schedules(uuid[]),
  public.supplier_schedules(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.sup_schedule(uuid) FROM authenticated;
GRANT EXECUTE ON FUNCTION ops_private.supplier_schedules(uuid[]), public.supplier_schedules(uuid[]) TO authenticated;
