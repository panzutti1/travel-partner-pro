-- Outside hotels: the minimum profit is per ROOM per night (owner 2026-11-19: «per night 3la room mash 3la fard»).
-- Lines already booked keep the floor they were booked with (details.margin_floor).
CREATE OR REPLACE FUNCTION ops_private.margin_unit(_kind text) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE _kind WHEN 'hotel' THEN 'room_night' WHEN 'other' THEN 'booking' ELSE 'person' END
$$;

CREATE OR REPLACE FUNCTION ops_private.margin_floor(_kind text, _details jsonb, _persons integer, _currency text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE m numeric; unit text := ops_private.margin_unit(_kind); n int := 1; nights int := 1; rate numeric := 1; need numeric;
        rooms int := 0;
BEGIN
  SELECT amount INTO m FROM public.min_margins WHERE kind = coalesce(_kind, 'other');
  IF coalesce(m, 0) <= 0 THEN RETURN NULL; END IF;
  IF unit = 'person' THEN n := greatest(coalesce(_persons, 1), 1); END IF;
  IF unit = 'room_night' THEN
    IF jsonb_typeof(_details->'room_lines') = 'array' THEN
      SELECT coalesce(sum(greatest(coalesce(nullif(x->>'qty', '')::int, 1), 0)), 0) INTO rooms
        FROM jsonb_array_elements(_details->'room_lines') x;
    END IF;
    n := greatest(rooms, 1);
    nights := greatest(coalesce(nullif(_details->>'nights', '')::int,
                (ops_private.as_date(_details->>'check_out') - ops_private.as_date(_details->>'check_in')), 1), 1);
  END IF;
  IF coalesce(_currency, 'EGP') <> 'EGP' THEN
    rate := ops_private.fx_cross('EGP', _currency, ops_private.hb_today());
    IF rate IS NULL OR rate <= 0 THEN RETURN NULL; END IF;
  END IF;
  need := round(m * n * nights * rate, 2);
  -- `persons` stays the count the rule multiplies (rooms for a hotel), so older readers still work
  RETURN jsonb_build_object('kind', _kind, 'unit', unit, 'egp', m, 'persons', n, 'rooms', CASE WHEN unit = 'room_night' THEN n END,
                            'nights', nights, 'currency', coalesce(_currency, 'EGP'), 'profit', need);
END $$;

CREATE OR REPLACE FUNCTION ops_private.margin_gate(_kind text, _details jsonb, _persons integer, _currency text,
                                                   _cost numeric, _sell numeric) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE f jsonb := ops_private.margin_floor(_kind, _details, _persons, _currency); need numeric;
BEGIN
  IF f IS NULL OR _cost IS NULL OR _sell IS NULL THEN RETURN NULL; END IF;
  need := (f->>'profit')::numeric;
  IF _sell - _cost < need THEN
    PERFORM ops_private.below_gate(format('المكسب (%s %s) أقل من الحد الأدنى للمكسب (%s %s — %s ج %s)',
      round(_sell - _cost, 2), _currency, need, _currency, (f->>'egp')::numeric,
      CASE f->>'unit' WHEN 'room_night' THEN format('للغرفة في الليلة × %s غرفة × %s ليلة', f->>'persons', f->>'nights')
                      WHEN 'person_night' THEN format('للفرد في الليلة × %s فرد × %s ليلة', f->>'persons', f->>'nights')
                      WHEN 'person' THEN format('للفرد × %s فرد', f->>'persons') ELSE 'للحجز' END));
  END IF;
  RETURN f || jsonb_build_object('floor', round(_cost + need, 2));
END $$;

-- changing an outside hotel: same words
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_amend_external'::regproc); n text;
BEGIN
  n := replace(s, 'ج للفرد في الليلة × % × % ليلة', 'ج للغرفة في الليلة × % غرفة × % ليلة');
  IF n = s THEN RAISE EXCEPTION 'hb_amend_external message not found'; END IF;
  EXECUTE n;
END $do$;
