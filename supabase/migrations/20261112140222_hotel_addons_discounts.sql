-- «إضافات وخصومات» on a hotel in «إنشاء حجز» (owner's decision 2026-11-12), contracted or outside:
--   extras the hotel has that we don't list (name + what it costs us + what we sell it for),
--   a discount we give the customer (lowers what the customer owes) and
--   a discount the hotel / supplier gives us (lowers what we owe it).
-- They are part of the booking line, so the customer's and the supplier's statements, balances,
-- payables and the books follow. Selling below cost after the discounts needs discounts.approve.
-- Contracted stay: sell side on reservation_stays (addons {extras:[{name,sell}], customer_discount},
-- addons_sell = extras − customer discount); cost side on reservation_stay_costs (addons
-- {extras:[{name,cost}], supplier_discount}, addons_cost = extras − supplier discount), added in
-- reservation_line_totals. Outside hotel: folded into the line's cost / sell, kept in details
-- (addons = sell side, addons_cost = cost side; the customer statement drops addons_cost).

ALTER TABLE public.reservation_stays
  ADD COLUMN IF NOT EXISTS addons jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS addons_sell numeric(14,2) NOT NULL DEFAULT 0;
ALTER TABLE public.reservation_stay_costs
  ADD COLUMN IF NOT EXISTS addons jsonb NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS addons_cost numeric(14,2) NOT NULL DEFAULT 0;

CREATE OR REPLACE VIEW public.reservation_line_totals AS
 SELECT 'stay'::text AS line_kind,
    s.id AS line_id,
    s.reservation_id,
    s.currency,
    s.status,
    round(
        CASE
            WHEN (s.status = 'cancelled'::text) THEN s.cancel_fee
            ELSE ((((COALESCE(( SELECT sum(rm.sell_total) AS sum
               FROM reservation_stay_rooms rm
              WHERE (rm.stay_id = s.id)), (0)::numeric) + s.child_sell_total) - s.free_sell_total) + s.sell_adjustment) + s.addons_sell)
        END, 2) AS sell_total,
    round(
        CASE
            WHEN (c.stay_id IS NULL) THEN NULL::numeric
            WHEN (s.status = 'cancelled'::text) THEN c.cancel_fee_cost
            ELSE ((((COALESCE(( SELECT sum(COALESCE(((c.room_cost_totals ->> rm.room_type_code))::numeric, (0)::numeric)) AS sum
               FROM reservation_stay_rooms rm
              WHERE (rm.stay_id = s.id)), (0)::numeric) + c.child_cost_total) - c.free_cost_total) + c.cost_adjustment) + c.addons_cost)
        END, 2) AS cost_total,
    s.supplier_party_id
   FROM (reservation_stays s
     LEFT JOIN reservation_stay_costs c ON ((c.stay_id = s.id)))
UNION ALL
 SELECT 'transfer'::text AS line_kind,
    t.id AS line_id,
    t.reservation_id,
    t.currency,
    t.status,
    round(
        CASE
            WHEN (t.status = 'cancelled'::text) THEN t.cancel_fee
            ELSE (((t.seats)::numeric * t.sell_per_seat) + t.sell_adjustment)
        END, 2) AS sell_total,
    round(
        CASE
            WHEN (c.transfer_id IS NULL) THEN NULL::numeric
            WHEN (t.status = 'cancelled'::text) THEN c.cancel_fee_cost
            ELSE (((t.seats)::numeric * c.cost_per_seat) + c.cost_adjustment)
        END, 2) AS cost_total,
    t.supplier_party_id
   FROM (reservation_transfers t
     LEFT JOIN reservation_transfer_costs c ON ((c.transfer_id = t.id)))
UNION ALL
 SELECT 'extra'::text AS line_kind,
    e.id AS line_id,
    e.reservation_id,
    e.currency,
    e.status,
        CASE
            WHEN (e.status = 'cancelled'::text) THEN e.cancel_fee
            ELSE round((e.qty * e.sell_unit), 2)
        END AS sell_total,
        CASE
            WHEN (c.extra_id IS NULL) THEN NULL::numeric
            WHEN (e.status = 'cancelled'::text) THEN c.cancel_fee_cost
            ELSE round((e.qty * c.cost_unit), 2)
        END AS cost_total,
    e.supplier_party_id
   FROM (reservation_extras e
     LEFT JOIN reservation_extra_costs c ON ((c.extra_id = e.id)));

-- cleans the «إضافات وخصومات» of a hotel line
CREATE OR REPLACE FUNCTION ops_private.ub_addons(_a jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path TO 'public' AS $$
DECLARE x jsonb; ex jsonb := '[]'; nm text; c numeric; s numeric; ec numeric := 0; es numeric := 0;
        cd numeric; sd numeric;
BEGIN
  IF _a IS NULL OR jsonb_typeof(_a) <> 'object' THEN _a := '{}'; END IF;
  IF jsonb_typeof(_a->'extras') = 'array' THEN
    IF jsonb_array_length(_a->'extras') > 20 THEN RAISE EXCEPTION 'الإضافات كتير أوي (20 بحد أقصى)' USING ERRCODE = '22023'; END IF;
    FOR x IN SELECT value FROM jsonb_array_elements(_a->'extras') LOOP
      nm := left(btrim(coalesce(x->>'name', '')), 120);
      c := round(coalesce(nullif(x->>'cost', '')::numeric, 0), 2);
      s := round(coalesce(nullif(x->>'sell', '')::numeric, 0), 2);
      CONTINUE WHEN nm = '' AND c = 0 AND s = 0;
      IF nm = '' THEN RAISE EXCEPTION 'اكتب اسم كل إضافة' USING ERRCODE = '22023'; END IF;
      IF c < 0 OR s < 0 THEN RAISE EXCEPTION 'أسعار الإضافة «%» مينفعش تبقى بالسالب', nm USING ERRCODE = '22023'; END IF;
      ex := ex || jsonb_build_array(jsonb_build_object('name', nm, 'cost', c, 'sell', s));
      ec := ec + c; es := es + s;
    END LOOP;
  END IF;
  cd := round(coalesce(nullif(_a->>'customer_discount', '')::numeric, 0), 2);
  sd := round(coalesce(nullif(_a->>'supplier_discount', '')::numeric, 0), 2);
  IF cd < 0 OR sd < 0 THEN RAISE EXCEPTION 'الخصم مينفعش يبقى بالسالب' USING ERRCODE = '22023'; END IF;
  RETURN jsonb_build_object('extras', ex, 'extras_cost', ec, 'extras_sell', es,
    'customer_discount', cd, 'supplier_discount', sd, 'sell_delta', es - cd, 'cost_delta', ec - sd,
    'any', jsonb_array_length(ex) > 0 OR cd > 0 OR sd > 0,
    'sell_side', jsonb_build_object('extras', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', e->>'name', 'sell', e->'sell')), '[]')
                                                FROM jsonb_array_elements(ex) e), 'customer_discount', cd),
    'cost_side', jsonb_build_object('extras', (SELECT coalesce(jsonb_agg(jsonb_build_object('name', e->>'name', 'cost', e->'cost')), '[]')
                                                FROM jsonb_array_elements(ex) e), 'supplier_discount', sd));
END $$;

-- writes them on a contracted stay and checks the result
CREATE OR REPLACE FUNCTION ops_private.hb_set_addons(_stay uuid, _a jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE x jsonb := ops_private.ub_addons(_a); t record;
BEGIN
  IF NOT (x->>'any')::boolean THEN RETURN; END IF;
  UPDATE public.reservation_stays SET addons = x->'sell_side', addons_sell = (x->>'sell_delta')::numeric WHERE id = _stay;
  UPDATE public.reservation_stay_costs SET addons = x->'cost_side', addons_cost = (x->>'cost_delta')::numeric WHERE stay_id = _stay;
  SELECT sell_total, cost_total, currency INTO t FROM public.reservation_line_totals WHERE line_id = _stay;
  IF t.sell_total < 0 THEN
    RAISE EXCEPTION 'خصم العميل أكبر من سعر الفندق' USING ERRCODE = '23514';
  END IF;
  IF t.cost_total IS NOT NULL AND t.cost_total < 0 THEN
    RAISE EXCEPTION 'خصم الفندق أكبر من التكلفة' USING ERRCODE = '23514';
  END IF;
  IF t.cost_total IS NOT NULL AND t.sell_total < t.cost_total AND NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'بعد الإضافات والخصومات سعر البيع (% %) أقل من التكلفة (%)؛ محتاج موافقة على الخصم',
      t.sell_total, t.currency, t.cost_total USING ERRCODE = '23514';
  END IF;
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_set_addons(uuid, jsonb) FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE src text; out text;
BEGIN
  -- «إنشاء حجز»: contracted hotel → on the stay; outside hotel → in the line's cost / sell and details
  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := replace(src, $o$xh public.accommodations; chan text;$o$, $n$xh public.accommodations; chan text; xa jsonb;$n$);
  out := replace(out,
    $o$      SELECT stay_id INTO sid FROM public.hotel_bookings WHERE reservation_id = rid;
      FOR rm IN SELECT value FROM jsonb_array_elements(rooms) LOOP$o$,
    $n$      SELECT stay_id INTO sid FROM public.hotel_bookings WHERE reservation_id = rid;
      IF jsonb_typeof(ln->'addons') = 'object' THEN PERFORM ops_private.hb_set_addons(sid, ln->'addons'); END IF;
      FOR rm IN SELECT value FROM jsonb_array_elements(rooms) LOOP$n$);
  out := replace(out,
    $o$        det := det || jsonb_build_object('channel', chan, 'hotel_id', coalesce(xh.id::text, ''),$o$,
    $n$        IF jsonb_typeof(ln->'addons') = 'object' THEN
          xa := ops_private.ub_addons(ln->'addons');
          IF (xa->>'any')::boolean THEN
            cost := coalesce(cost, 0) + (xa->>'cost_delta')::numeric;
            sell := coalesce(sell, 0) + (xa->>'sell_delta')::numeric;
            IF sell <= 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الفندق' USING ERRCODE = '23514'; END IF;
            IF cost < 0 THEN RAISE EXCEPTION 'خصم الفندق أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
            det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
          END IF;
        END IF;
        det := det || jsonb_build_object('channel', chan, 'hotel_id', coalesce(xh.id::text, ''),$n$);
  IF position('hb_set_addons' in out) = 0 OR position('xa := ops_private.ub_addons' in out) = 0
     OR position('chan text; xa jsonb;' in out) = 0 THEN
    RAISE EXCEPTION 'ub_create: pattern not found';
  END IF;
  EXECUTE out;

  -- the booking file / documents see the sell side
  src := pg_get_functiondef('ops_private.hb_detail'::regproc);
  out := replace(src,
    $o$    'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,$o$,
    $n$    'addons', CASE WHEN s.id IS NULL THEN e.details->'addons' ELSE nullif(s.addons, '{}'::jsonb) END,
    'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,$n$);
  IF out = src THEN RAISE EXCEPTION 'hb_detail: pattern not found'; END IF;
  EXECUTE out;

  -- the customer statement never carries the cost side
  src := pg_get_functiondef('ops_private.party_statement_detail'::regproc);
  out := replace(src, $o$- 'cost' - 'cost_total')$o$, $n$- 'cost' - 'cost_total' - 'addons_cost')$n$);
  IF out = src THEN RAISE EXCEPTION 'party_statement_detail: pattern not found'; END IF;
  EXECUTE out;
END $mig$;
