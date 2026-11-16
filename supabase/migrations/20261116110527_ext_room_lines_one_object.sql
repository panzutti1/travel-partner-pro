-- Fix: an outside hotel's room line was stored as several array items ({room…}, {cost_weekend}, {sell_weekend},
-- {children}) because «array || object || object» appends each object. Build one object per room, and mend the
-- booked lines (fragments are merged back into the room before them).
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ext_hotel_rooms_dates(jsonb,date,date,integer[])'::regprocedure);
  patched := replace(src,
    $q$    clean := clean || jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s)
                   || CASE WHEN jsonb_typeof(x->'children') = 'array' AND jsonb_array_length(x->'children') > 0
                           THEN jsonb_build_object('children', x->'children') ELSE '{}' END
                   || CASE WHEN cw IS NOT NULL THEN jsonb_build_object('cost_weekend', cw) ELSE '{}' END
                   || CASE WHEN sw IS NOT NULL THEN jsonb_build_object('sell_weekend', sw) ELSE '{}' END;$q$,
    $q$    clean := clean || jsonb_build_array(jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s)
                   || CASE WHEN jsonb_typeof(x->'children') = 'array' AND jsonb_array_length(x->'children') > 0
                           THEN jsonb_build_object('children', x->'children') ELSE '{}'::jsonb END
                   || CASE WHEN cw IS NOT NULL THEN jsonb_build_object('cost_weekend', cw) ELSE '{}'::jsonb END
                   || CASE WHEN sw IS NOT NULL THEN jsonb_build_object('sell_weekend', sw) ELSE '{}'::jsonb END);$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ext_hotel_rooms_dates'; END IF;
  EXECUTE patched;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.mend(_rl jsonb) RETURNS jsonb LANGUAGE plpgsql AS $$
DECLARE out jsonb := '[]'; x jsonb;
BEGIN
  FOR x IN SELECT value FROM jsonb_array_elements(_rl) LOOP
    IF x ? 'room' OR jsonb_array_length(out) = 0 THEN out := out || jsonb_build_array(x);
    ELSE out := jsonb_set(out, ARRAY[(jsonb_array_length(out) - 1)::text], (out -> -1) || x);
    END IF;
  END LOOP;
  RETURN out;
END $$;
UPDATE public.reservation_extras SET details = jsonb_set(details, '{room_lines}', pg_temp.mend(details->'room_lines'))
 WHERE jsonb_typeof(details->'room_lines') = 'array'
   AND EXISTS (SELECT 1 FROM jsonb_array_elements(details->'room_lines') x WHERE NOT x ? 'room');
