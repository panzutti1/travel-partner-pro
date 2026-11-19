-- Minimum profit, round 2 (owner 2026-11-19: «حط 100 في الليلة وعدّل بمكسب أقل ومشي عادي»):
-- 1) changing an outside hotel (hb_amend_external) now checks the minimum profit too: under it is refused for the
--    employee («المدير العام بس اللي يعدّل بأقل من كده»), the GM (discounts.approve) may — the same rule amendments
--    already have for selling under cost; the line's margin_floor is refreshed.
-- 2) an outside hotel counts at least one person per booked room (bookings often name only the receiver).
CREATE OR REPLACE FUNCTION ops_private.margin_floor(_kind text, _details jsonb, _persons int, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m numeric; unit text := ops_private.margin_unit(_kind); n int := 1; nights int := 1; rate numeric := 1; need numeric;
        rooms int := 0;
BEGIN
  SELECT amount INTO m FROM public.min_margins WHERE kind = coalesce(_kind, 'other');
  IF coalesce(m, 0) <= 0 THEN RETURN NULL; END IF;
  IF unit IN ('person', 'person_night') THEN n := greatest(coalesce(_persons, 1), 1); END IF;
  IF unit = 'person_night' THEN
    IF jsonb_typeof(_details->'room_lines') = 'array' THEN
      SELECT coalesce(sum(greatest(coalesce(nullif(x->>'qty', '')::int, 1), 0)), 0) INTO rooms
        FROM jsonb_array_elements(_details->'room_lines') x;
    END IF;
    n := greatest(n, rooms);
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
REVOKE ALL ON FUNCTION ops_private.margin_floor(text, jsonb, int, text) FROM PUBLIC, anon;

DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_amend_external'::regproc); n text;
  a text := $x$  IF sell < cost AND NOT public.access_can('discounts.approve') THEN$x$;
BEGIN
  IF (length(s) - length(replace(s, a, ''))) / length(a) <> 1 THEN RAISE EXCEPTION 'hb_amend_external anchor'; END IF;
  n := replace(s, a, $x$  det := det - 'margin_floor';
  mg := ops_private.margin_floor('hotel', det, e.persons, e.currency);
  IF mg IS NOT NULL THEN
    IF sell - cost < (mg->>'profit')::numeric AND NOT public.access_can('discounts.approve') THEN
      RAISE EXCEPTION 'المكسب (% %) أقل من الحد الأدنى للمكسب (% % — % ج للفرد في الليلة × % × % ليلة)؛ المدير العام بس اللي يعدّل بأقل من كده',
        round(sell - cost, 2), e.currency, mg->>'profit', e.currency, mg->>'egp', mg->>'persons', mg->>'nights'
        USING ERRCODE = '23514';
    END IF;
    det := det || jsonb_build_object('margin_floor', mg || jsonb_build_object('floor', round(cost + (mg->>'profit')::numeric, 2)));
  END IF;
$x$ || a);
  n := regexp_replace(n, 'DECLARE', 'DECLARE mg jsonb;', '');
  EXECUTE n;
END $do$;
