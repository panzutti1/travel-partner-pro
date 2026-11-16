-- شيت المستلمين: عدد الأطفال وسن كل طفل لكل غرفة؛ لو اتغيروا يتحسبوا تاني (hb_set_rooms).
DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_rooming_import'::regproc);
  out := replace(src, $a$    IF n > rm.qty THEN
      grow := grow || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'qty', n));
      added := added || jsonb_build_object(rm.room_type_code, n - rm.qty);
    END IF;$a$, $a$    -- more rooms, or the children of a room type changed: one hb_set_rooms call (prices the children)
    IF n > rm.qty OR jsonb_typeof(item->'children') = 'array' THEN
      grow := grow || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'qty', greatest(n, rm.qty))
                || CASE WHEN jsonb_typeof(item->'children') = 'array'
                        THEN jsonb_build_object('children', item->'children') ELSE '{}'::jsonb END);
    END IF;
    IF n > rm.qty THEN
      added := added || jsonb_build_object(rm.room_type_code, n - rm.qty);
    END IF;$a$);
  IF out = src THEN RAISE EXCEPTION 'hb_rooming_import patch 1 failed'; END IF;
  src := out;
  out := replace(src, $a$    PERFORM ops_private.hb_set_rooms(_reservation, grow, 'زيادة غرف من شيت المستلمين');$a$,
                      $a$    PERFORM ops_private.hb_set_rooms(_reservation, grow, 'من شيت المستلمين (غرف / أطفال)');$a$);
  IF out = src THEN RAISE EXCEPTION 'hb_rooming_import patch 2 failed'; END IF;
  EXECUTE out;
END $do$;
