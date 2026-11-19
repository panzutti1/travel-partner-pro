-- Minimum profit on outside services (owner 2026-11-19): for anything booked «خارجي» (the employee calls the company
-- and types the cost) the general manager sets a minimum profit per service kind, in pounds: hotels per person per
-- night, flights / transport / visas / umrah / hajj / day trips per person, anything else per booking. Selling with
-- less profit than that goes the way of selling under the minimum (reason → held → the GM approves). Offers and
-- contracted hotels keep their own minimum prices. Additions only.

CREATE TABLE IF NOT EXISTS public.min_margins (
  kind text PRIMARY KEY CHECK (kind IN ('hotel','flight','transport','visa','umrah','hajj','daytrip','other')),
  amount numeric(14,2) NOT NULL DEFAULT 0 CHECK (amount >= 0),
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid DEFAULT auth.uid()
);
ALTER TABLE public.min_margins ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.min_margins FROM anon, authenticated;
INSERT INTO public.min_margins(kind, amount) VALUES
  ('hotel', 0), ('flight', 0), ('transport', 0), ('visa', 0), ('umrah', 0), ('hajj', 0), ('daytrip', 0), ('other', 0)
ON CONFLICT (kind) DO NOTHING;

-- how a kind's minimum is counted
CREATE OR REPLACE FUNCTION ops_private.margin_unit(_kind text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _kind WHEN 'hotel' THEN 'person_night' WHEN 'other' THEN 'booking' ELSE 'person' END
$$;

/** The minimum profit (in the line's currency) for an outside line; null when no minimum is set. */
CREATE OR REPLACE FUNCTION ops_private.margin_floor(_kind text, _details jsonb, _persons int, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m numeric; unit text := ops_private.margin_unit(_kind); n int := 1; nights int := 1; rate numeric := 1; need numeric;
BEGIN
  SELECT amount INTO m FROM public.min_margins WHERE kind = coalesce(_kind, 'other');
  IF coalesce(m, 0) <= 0 THEN RETURN NULL; END IF;
  IF unit IN ('person', 'person_night') THEN n := greatest(coalesce(_persons, 1), 1); END IF;
  IF unit = 'person_night' THEN
    nights := greatest(coalesce(nullif(_details->>'nights', '')::int,
                (ops_private.as_date(_details->>'check_out') - ops_private.as_date(_details->>'check_in')), 1), 1);
  END IF;
  IF coalesce(_currency, 'EGP') <> 'EGP' THEN
    rate := ops_private.fx_cross('EGP', _currency, ops_private.hb_today());
    IF rate IS NULL OR rate <= 0 THEN RETURN NULL; END IF;
  END IF;
  need := round(m * n * nights * rate, 2);
  RETURN jsonb_build_object('kind', _kind, 'unit', unit, 'egp', m, 'persons', n, 'nights', nights,
                            'currency', coalesce(_currency, 'EGP'), 'profit', need);
END $$;

CREATE OR REPLACE FUNCTION ops_private.margin_gate(_kind text, _details jsonb, _persons int, _currency text,
                                                   _cost numeric, _sell numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f jsonb := ops_private.margin_floor(_kind, _details, _persons, _currency); need numeric;
BEGIN
  IF f IS NULL OR _cost IS NULL OR _sell IS NULL THEN RETURN NULL; END IF;
  need := (f->>'profit')::numeric;
  IF _sell - _cost < need THEN
    PERFORM ops_private.below_gate(format('المكسب (%s %s) أقل من الحد الأدنى للمكسب (%s %s — %s ج %s)',
      round(_sell - _cost, 2), _currency, need, _currency, (f->>'egp')::numeric,
      CASE f->>'unit' WHEN 'person_night' THEN format('للفرد في الليلة × %s فرد × %s ليلة', f->>'persons', f->>'nights')
                      WHEN 'person' THEN format('للفرد × %s فرد', f->>'persons') ELSE 'للحجز' END));
  END IF;
  RETURN f || jsonb_build_object('floor', round(_cost + need, 2));
END $$;

-- booking an outside line checks it and keeps the floor on the line (for «الحجوزات المستنية موافقة»)
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.ub_create'::regproc); n text; k int;
BEGIN
  k := (length(s) - length(replace(s, '      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons,', ''))) /
       length('      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons,');
  IF k <> 1 THEN RAISE EXCEPTION 'ub_create anchor found % times', k; END IF;
  n := replace(s, '      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons,',
$x$      IF nullif(ln->>'offer_id', '') IS NULL THEN
        mg := ops_private.margin_gate(kd, det, persons, lcur, round(cost, 2), round(sell, 2));
        IF mg IS NOT NULL THEN det := det || jsonb_build_object('margin_floor', mg); END IF;
      END IF;
      res := ops_private.svc_create(sup, kd, ttl, sdate, det, persons,$x$);
  n := regexp_replace(n, 'DECLARE', 'DECLARE mg jsonb;', '');
  EXECUTE n;

  -- a held outside line is «fine» again only once its profit is back above the floor
  s := pg_get_functiondef('ops_private.price_snapshot'::regproc);
  n := replace(s, $x$              FROM public.reservation_stays s WHERE s.reservation_id = _reservation))$x$,
                  $x$              FROM public.reservation_stays s WHERE s.reservation_id = _reservation),
    'margin_floor', (SELECT sum((e.details->'margin_floor'->>'floor')::numeric) FROM public.reservation_extras e
                      WHERE e.reservation_id = _reservation AND e.status <> 'cancelled' AND e.details ? 'margin_floor'))$x$);
  IF n = s THEN RAISE EXCEPTION 'price_snapshot not patched'; END IF;
  EXECUTE n;
  s := pg_get_functiondef('ops_private.price_ok'::regproc);
  n := replace(s, $x$AND (s->>'sell')::numeric >= coalesce((s->>'min')::numeric, 0), true)$x$,
                  $x$AND (s->>'sell')::numeric >= coalesce((s->>'min')::numeric, 0)
              AND (s->>'sell')::numeric >= coalesce((s->>'margin_floor')::numeric, 0), true)$x$);
  IF n = s THEN RAISE EXCEPTION 'price_ok not patched'; END IF;
  EXECUTE n;
END $do$;

-- the page
CREATE OR REPLACE FUNCTION ops_private.min_margins_get() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('discounts.approve')
          OR public.access_can('sell_prices.manage') OR public.access_can('finance.view')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('can_edit', public.access_can('discounts.approve'),
    'items', (SELECT jsonb_agg(jsonb_build_object('kind', m.kind, 'amount', m.amount, 'unit', ops_private.margin_unit(m.kind),
                 'updated_at', m.updated_at, 'updated_by', (SELECT full_name FROM public.profiles WHERE id = m.updated_by))
                 ORDER BY array_position(ARRAY['hotel','flight','transport','visa','umrah','hajj','daytrip','other'], m.kind))
              FROM public.min_margins m));
END $$;

CREATE OR REPLACE FUNCTION ops_private.min_margins_save(_items jsonb) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE it jsonb; a numeric;
BEGIN
  IF NOT public.access_can('discounts.approve') THEN
    RAISE EXCEPTION 'الحد الأدنى للمكسب بيحطه المدير العام' USING ERRCODE = '42501';
  END IF;
  IF jsonb_typeof(_items) <> 'array' THEN RAISE EXCEPTION 'بيانات غير صالحة' USING ERRCODE = '22023'; END IF;
  FOR it IN SELECT value FROM jsonb_array_elements(_items) LOOP
    a := round(coalesce(nullif(it->>'amount', '')::numeric, 0), 2);
    IF a < 0 THEN RAISE EXCEPTION 'المبلغ لا يكون بالسالب' USING ERRCODE = '23514'; END IF;
    UPDATE public.min_margins SET amount = a, updated_at = now(), updated_by = auth.uid()
     WHERE kind = it->>'kind' AND amount IS DISTINCT FROM a;
  END LOOP;
  RETURN ops_private.min_margins_get();
END $$;

CREATE OR REPLACE FUNCTION public.min_margins_get() RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.min_margins_get() $$;
CREATE OR REPLACE FUNCTION public.min_margins_save(_items jsonb) RETURNS jsonb
LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.min_margins_save(_items) $$;

REVOKE ALL ON FUNCTION ops_private.margin_floor(text, jsonb, int, text), ops_private.margin_gate(text, jsonb, int, text, numeric, numeric),
  ops_private.min_margins_get(), ops_private.min_margins_save(jsonb), public.min_margins_get(), public.min_margins_save(jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.min_margins_get(), ops_private.min_margins_save(jsonb),
  public.min_margins_get(), public.min_margins_save(jsonb) TO authenticated;
