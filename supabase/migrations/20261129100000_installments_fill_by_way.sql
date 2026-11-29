-- Customer instalments are filled by HOW the money came (found in the money test, owner 2026-11-29): what the
-- hotel / supplier collected from the customer (method hotel_cash) fills «في الفندق» instalments first,
-- every other payment fills the transfer / cash / arrival ones first; leftovers then flow to the rest by date.
-- Before: money filled instalments by date only, so with a 30,000 transfer and a 36,900 hotel instalment on the
-- same day the hotel's 36,900 paid the transfer one and the late list showed «29,100 في الفندق» while it was the
-- customer's transfer that was late (R26-00771).
CREATE OR REPLACE FUNCTION ops_private.inst_state(_anchor uuid)
 RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE r record; rids uuid[]; total numeric := 0; owed numeric; got numeric; take numeric; lft numeric;
        today date := ops_private.hb_today(); items jsonb := '[]'; nxt jsonb; cur text;
        late_n int := 0; late_amt numeric := 0; got_h numeric; got_o numeric; paid jsonb := '{}'; t numeric;
BEGIN
  SELECT array_agg(DISTINCT x) INTO rids
  FROM public.customer_installments i CROSS JOIN LATERAL unnest(i.reservation_ids) x
  WHERE i.anchor_id = _anchor AND i.replaced_at IS NULL;
  IF rids IS NULL THEN RETURN NULL; END IF;
  SELECT sum(amount), min(currency) INTO total, cur
  FROM public.customer_installments WHERE anchor_id = _anchor AND replaced_at IS NULL;
  owed := ops_private.inst_outstanding(rids);
  got := greatest(0, total - owed);
  -- money the hotel / supplier collected directly (its cost part = direct_payment, the part above his cost = a NET
  -- receipt; both carry the method «تحصيل نقدي في الفندق»)
  SELECT coalesce(sum(a.amount), 0) INTO got_h
    FROM public.fin_allocations a JOIN public.fin_documents d ON d.id = a.document_id
    JOIN public.payment_methods m ON m.id = d.payment_method_id
   WHERE a.reservation_id = ANY(rids) AND a.status = 'active' AND a.side IN ('customer', 'direct')
     AND d.status = 'posted' AND m.code = 'hotel_cash' AND a.currency = cur;
  got_h := least(got_h, got);
  got_o := got - got_h;
  -- pass 1: each kind of money fills its own instalments, by date
  FOR r IN SELECT * FROM public.customer_installments
           WHERE anchor_id = _anchor AND replaced_at IS NULL ORDER BY due_date, seq LOOP
    IF r.way = 'hotel' THEN take := least(got_h, r.amount); got_h := got_h - take;
    ELSE take := least(got_o, r.amount); got_o := got_o - take; END IF;
    paid := paid || jsonb_build_object(r.id::text, take);
  END LOOP;
  -- pass 2: what is left of either kind fills whatever is still open, by date
  got := got_h + got_o;
  FOR r IN SELECT * FROM public.customer_installments
           WHERE anchor_id = _anchor AND replaced_at IS NULL ORDER BY due_date, seq LOOP
    EXIT WHEN got <= 0.005;
    t := (paid->>r.id::text)::numeric;
    take := least(got, r.amount - t); got := got - take;
    paid := paid || jsonb_build_object(r.id::text, t + take);
  END LOOP;
  FOR r IN SELECT * FROM public.customer_installments
           WHERE anchor_id = _anchor AND replaced_at IS NULL ORDER BY due_date, seq LOOP
    take := (paid->>r.id::text)::numeric; lft := r.amount - take;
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
END $function$;
