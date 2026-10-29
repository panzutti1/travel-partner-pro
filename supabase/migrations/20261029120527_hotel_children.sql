-- Children in hotel bookings (الأطفال في حجز الفنادق).
-- * Seasons carry an age policy per child order: stay_rates.child_bands
--   [{child_no 1..4, age_from, age_to, price, weekend_price, min_price, min_weekend_price}] (per night;
--   0 = free). A child not covered by a band falls back to the season's single child price.
-- * Each room type has a maximum number of children per room (room_types.max_children).
-- * A booking keeps the ages per room (reservation_stay_rooms.child_ages: one array of ages per room);
--   in each room the oldest child is the first child. Children are priced for the whole stay from the
--   sell and cost seasons (ops_private.hb_children_price) into the stay's existing child totals.

ALTER TABLE public.room_types
  ADD COLUMN IF NOT EXISTS max_children smallint NOT NULL DEFAULT 2 CHECK (max_children BETWEEN 0 AND 6);

ALTER TABLE public.stay_rates
  ADD COLUMN IF NOT EXISTS child_bands jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(child_bands) = 'array');

ALTER TABLE public.reservation_stay_rooms
  ADD COLUMN IF NOT EXISTS child_ages jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(child_ages) = 'array');

ALTER TABLE public.reservation_stays
  ADD COLUMN IF NOT EXISTS child_details jsonb NOT NULL DEFAULT '[]'::jsonb;

-- ------------------------------------------------------------------ season age bands
CREATE OR REPLACE FUNCTION ops_private.stay_rate_child_bands()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $$
DECLARE b jsonb; out jsonb := '[]'; no int; af numeric; at numeric; p numeric; wp numeric; mp numeric; mwp numeric;
BEGIN
  IF NEW.child_bands IS NULL OR jsonb_typeof(NEW.child_bands) <> 'array' THEN NEW.child_bands := '[]'; END IF;
  IF jsonb_array_length(NEW.child_bands) > 16 THEN
    RAISE EXCEPTION 'شرائح الأطفال: 16 بحد أقصى' USING ERRCODE = '23514';
  END IF;
  FOR b IN SELECT value FROM jsonb_array_elements(NEW.child_bands) LOOP
    IF jsonb_typeof(b) <> 'object' THEN RAISE EXCEPTION 'شريحة أطفال غير صحيحة' USING ERRCODE = '22023'; END IF;
    BEGIN
      no := (b->>'child_no')::int;
      af := (b->>'age_from')::numeric;
      at := (b->>'age_to')::numeric;
      p := (b->>'price')::numeric;
      wp := nullif(b->>'weekend_price', '')::numeric;
      mp := nullif(b->>'min_price', '')::numeric;
      mwp := nullif(b->>'min_weekend_price', '')::numeric;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'شريحة أطفال: أرقام غير صحيحة' USING ERRCODE = '22023';
    END;
    IF no IS NULL OR no NOT BETWEEN 1 AND 4 THEN RAISE EXCEPTION 'ترتيب الطفل من 1 لـ 4' USING ERRCODE = '23514'; END IF;
    IF af IS NULL OR at IS NULL OR af < 0 OR at > 17.99 OR at <= af THEN
      RAISE EXCEPTION 'سن الشريحة غير صحيح (من 0 لحد 17.99، والنهاية بعد البداية)' USING ERRCODE = '23514';
    END IF;
    IF p IS NULL OR p < 0 OR coalesce(wp, 0) < 0 OR coalesce(mp, 0) < 0 OR coalesce(mwp, 0) < 0 THEN
      RAISE EXCEPTION 'سعر الطفل لازم يكون صفر أو أكتر' USING ERRCODE = '23514';
    END IF;
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'child_no', no, 'age_from', round(af, 2), 'age_to', round(at, 2), 'price', round(p, 2),
      'weekend_price', round(wp, 2),
      'min_price', CASE WHEN NEW.kind = 'sell' THEN round(least(mp, p), 2) END,
      'min_weekend_price', CASE WHEN NEW.kind = 'sell' THEN round(least(mwp, coalesce(wp, p)), 2) END)));
  END LOOP;
  -- sort and refuse overlapping ages for the same child
  SELECT coalesce(jsonb_agg(x ORDER BY (x->>'child_no')::int, (x->>'age_from')::numeric), '[]') INTO out
    FROM jsonb_array_elements(out) x;
  IF EXISTS (
    SELECT 1 FROM jsonb_array_elements(out) WITH ORDINALITY a(x, i)
    JOIN jsonb_array_elements(out) WITH ORDINALITY c(y, j) ON j = i + 1
    WHERE (a.x->>'child_no') = (c.y->>'child_no') AND (c.y->>'age_from')::numeric <= (a.x->>'age_to')::numeric) THEN
    RAISE EXCEPTION 'شرائح الأطفال متداخلة لنفس الطفل' USING ERRCODE = '23514';
  END IF;
  NEW.child_bands := out;
  RETURN NEW;
END $$;

CREATE TRIGGER stay_rate_child_bands BEFORE INSERT OR UPDATE OF child_bands, kind ON public.stay_rates
  FOR EACH ROW EXECUTE FUNCTION ops_private.stay_rate_child_bands();

-- One child's price for the whole stay: per night, the season of that night (same choice as the room
-- prices), its band for (child order, age), else the season's single child price.
CREATE OR REPLACE FUNCTION ops_private.child_stay_price(
  _kind text, _hotel uuid, _supplier uuid, _customer uuid, _meal text, _currency text,
  _check_in date, _check_out date, _child_no int, _age numeric)
RETURNS jsonb
LANGUAGE sql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
  WITH s AS (
    SELECT DISTINCT ON (f.night) f.night, f.weekend, f.rate_id
    FROM ops_private.price_nights_full(_kind, _hotel, _supplier, _customer, _meal, _currency, _check_in, _check_out) f
    ORDER BY f.night),
  p AS (
    SELECT s.night,
      CASE WHEN r.id IS NULL THEN NULL
           ELSE coalesce(bp.price, CASE WHEN s.weekend AND r.child_weekend_price IS NOT NULL THEN r.child_weekend_price ELSE r.child_price END) END AS price,
      CASE WHEN r.id IS NULL THEN NULL
           WHEN bp.price IS NOT NULL THEN bp.minp
           WHEN s.weekend AND r.child_weekend_price IS NOT NULL THEN r.child_min_weekend_price
           WHEN s.weekend THEN coalesce(r.child_min_weekend_price, r.child_min_price)
           ELSE r.child_min_price END AS min_raw
    FROM s
    LEFT JOIN public.stay_rates r ON r.id = s.rate_id
    LEFT JOIN LATERAL (
      SELECT CASE WHEN s.weekend AND b ? 'weekend_price' THEN (b->>'weekend_price')::numeric ELSE (b->>'price')::numeric END AS price,
             CASE WHEN s.weekend AND b ? 'weekend_price' THEN (b->>'min_weekend_price')::numeric ELSE (b->>'min_price')::numeric END AS minp
      FROM jsonb_array_elements(coalesce(r.child_bands, '[]'::jsonb)) b
      WHERE (b->>'child_no')::int = _child_no
        AND _age >= (b->>'age_from')::numeric AND _age <= (b->>'age_to')::numeric
      LIMIT 1) bp ON true)
  SELECT jsonb_build_object(
    'complete', count(p.price) = (_check_out - _check_in),
    'total', CASE WHEN count(p.price) = (_check_out - _check_in) THEN round(sum(p.price), 2) END,
    'min_total', CASE WHEN count(p.price) = (_check_out - _check_in) THEN round(sum(least(coalesce(p.min_raw, p.price), p.price)), 2) END)
  FROM p
$$;
REVOKE ALL ON FUNCTION ops_private.child_stay_price(text, uuid, uuid, uuid, text, text, date, date, int, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.child_stay_price(text, uuid, uuid, uuid, text, text, date, date, int, numeric) TO authenticated, service_role;

-- Ages typed for a room type: one array per room (≤ qty rooms, ≤ max_children each, 0–17 years).
CREATE OR REPLACE FUNCTION ops_private.hb_child_ages(_v jsonb, _qty int, _type uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SET search_path TO 'public'
AS $$
DECLARE out jsonb := '[]'; room jsonb; ages jsonb; a jsonb; mx int; nm text; i int := 0; n numeric;
BEGIN
  IF _v IS NULL OR jsonb_typeof(_v) <> 'array' THEN RETURN '[]'; END IF;
  SELECT max_children, name_ar INTO mx, nm FROM public.room_types WHERE id = _type;
  FOR room IN SELECT value FROM jsonb_array_elements(_v) LOOP
    i := i + 1;
    EXIT WHEN i > coalesce(_qty, 0);
    ages := '[]';
    IF jsonb_typeof(room) = 'array' THEN
      FOR a IN SELECT value FROM jsonb_array_elements(room) LOOP
        IF jsonb_typeof(a) <> 'number' THEN RAISE EXCEPTION 'سن الطفل لازم يكون رقم' USING ERRCODE = '22023'; END IF;
        n := (a #>> '{}')::numeric;
        IF n < 0 OR n > 17 OR n <> round(n, 1) THEN
          RAISE EXCEPTION 'سن الطفل من 0 لـ 17 سنة' USING ERRCODE = '23514';
        END IF;
        ages := ages || to_jsonb(n);
      END LOOP;
    END IF;
    IF jsonb_array_length(ages) > coalesce(mx, 2) THEN
      RAISE EXCEPTION 'الغرفة % تاخد % أطفال بحد أقصى', coalesce(nm, ''), coalesce(mx, 2) USING ERRCODE = '23514';
    END IF;
    out := out || jsonb_build_array(ages);
  END LOOP;
  WHILE jsonb_array_length(out) > 0 AND out -> -1 = '[]'::jsonb LOOP
    out := out - (-1);
  END LOOP;
  RETURN out;
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_child_ages(jsonb, int, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_child_ages(jsonb, int, uuid) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION ops_private.hb_kids_sig(_stay uuid)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $$
  SELECT coalesce(jsonb_object_agg(room_type_code, child_ages) FILTER (WHERE child_ages <> '[]'::jsonb), '{}')
  FROM public.reservation_stay_rooms WHERE stay_id = _stay
$$;
REVOKE ALL ON FUNCTION ops_private.hb_kids_sig(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_kids_sig(uuid) TO authenticated, service_role;

-- Prices every child of the stay (sell for the customer, cost from the supplier) into the stay totals.
CREATE OR REPLACE FUNCTION ops_private.hb_children_price(_stay uuid)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE st public.reservation_stays; r public.reservations; rm record; room jsonb; ages numeric[]; age numeric;
        i int; k int; n int; sp jsonb; cp jsonb; lines jsonb := '[]'; kids int := 0;
        sell numeric := 0; minv numeric := 0; cost numeric := 0;
BEGIN
  SELECT * INTO st FROM public.reservation_stays WHERE id = _stay;
  IF st.id IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO r FROM public.reservations WHERE id = st.reservation_id;
  n := st.check_out - st.check_in;
  FOR rm IN
    SELECT x.room_type_code, x.child_ages, t.name_ar
    FROM public.reservation_stay_rooms x JOIN public.room_types t ON t.id = x.room_type_id
    WHERE x.stay_id = _stay ORDER BY t.sort_order, x.room_type_code
  LOOP
    i := 0;
    FOR room IN SELECT value FROM jsonb_array_elements(rm.child_ages) LOOP
      i := i + 1;
      SELECT array_agg(v::numeric ORDER BY v::numeric DESC) INTO ages FROM jsonb_array_elements_text(room) v;
      k := 0;
      FOREACH age IN ARRAY coalesce(ages, '{}'::numeric[]) LOOP
        k := k + 1;
        sp := ops_private.child_stay_price('sell', st.accommodation_id, NULL, r.customer_party_id, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);
        IF NOT coalesce((sp->>'complete')::boolean, false) THEN
          RAISE EXCEPTION 'لا يوجد سعر بيع لطفل سنه % (الطفل رقم % في غرفة %) لكل الليالي؛ تواصل مع الحسابات لإضافة سعر الأطفال', age, k, rm.name_ar USING ERRCODE = '23514';
        END IF;
        cp := ops_private.child_stay_price('cost', st.accommodation_id, st.supplier_party_id, NULL, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);
        IF NOT coalesce((cp->>'complete')::boolean, false) THEN
          RAISE EXCEPTION 'لا يوجد سعر تكلفة لطفل سنه % (الطفل رقم % في غرفة %) من الفندق؛ تواصل مع التعاقدات', age, k, rm.name_ar USING ERRCODE = '23514';
        END IF;
        kids := kids + 1;
        sell := sell + (sp->>'total')::numeric;
        minv := minv + coalesce((sp->>'min_total')::numeric, (sp->>'total')::numeric);
        cost := cost + (cp->>'total')::numeric;
        lines := lines || jsonb_build_array(jsonb_build_object(
          'room_code', rm.room_type_code, 'room_name', rm.name_ar, 'room_no', i, 'age', age, 'child_no', k,
          'sell', (sp->>'total')::numeric, 'min', coalesce((sp->>'min_total')::numeric, (sp->>'total')::numeric)));
      END LOOP;
    END LOOP;
  END LOOP;
  UPDATE public.reservation_stays SET
    children = kids, child_sell_total = sell, child_details = lines,
    child_sell_unit = CASE WHEN kids > 0 THEN round(sell / kids / n, 2) ELSE 0 END,
    child_min_total = CASE WHEN kids > 0 THEN minv END
  WHERE id = _stay;
  UPDATE public.reservation_stay_costs SET
    child_cost_total = cost,
    child_cost_unit = CASE WHEN kids > 0 THEN round(cost / kids / n, 2) ELSE 0 END
  WHERE stay_id = _stay;
  UPDATE public.reservations SET children = kids WHERE id = st.reservation_id AND children IS DISTINCT FROM kids;
  RETURN jsonb_build_object('children', kids, 'sell', sell, 'min', minv);
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_children_price(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_children_price(uuid) TO authenticated, service_role;

-- Price preview for the booking form (selling prices only).
CREATE OR REPLACE FUNCTION ops_private.hb_child_quote(
  _hotel uuid, _check_in date, _check_out date, _meal text, _currency text, _customer uuid, _rooms jsonb)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $$
DECLARE item jsonb; ages jsonb; room jsonb; sorted numeric[]; age numeric; i int; k int; sp jsonb;
        lines jsonb := '[]'; total numeric := 0; minv numeric := 0; complete boolean := true; tid uuid;
BEGIN
  PERFORM ops_private.hb_require();
  IF _check_in IS NULL OR _check_out IS NULL OR _check_out <= _check_in OR _check_out - _check_in > 60 THEN
    RAISE EXCEPTION 'تاريخ غير صالح' USING ERRCODE = '22023';
  END IF;
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' THEN RETURN jsonb_build_object('lines', '[]'::jsonb, 'total', 0, 'min_total', 0, 'complete', true); END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    tid := (item->>'room_type_id')::uuid;
    ages := ops_private.hb_child_ages(item->'children', coalesce((item->>'qty')::int, 0), tid);
    i := 0;
    FOR room IN SELECT value FROM jsonb_array_elements(ages) LOOP
      i := i + 1;
      SELECT array_agg(v::numeric ORDER BY v::numeric DESC) INTO sorted FROM jsonb_array_elements_text(room) v;
      k := 0;
      FOREACH age IN ARRAY coalesce(sorted, '{}'::numeric[]) LOOP
        k := k + 1;
        sp := ops_private.child_stay_price('sell', _hotel, NULL, _customer, _meal, _currency, _check_in, _check_out, k, age);
        IF coalesce((sp->>'complete')::boolean, false) THEN
          total := total + (sp->>'total')::numeric;
          minv := minv + coalesce((sp->>'min_total')::numeric, (sp->>'total')::numeric);
        ELSE
          complete := false;
        END IF;
        lines := lines || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'room_no', i, 'age', age, 'child_no', k,
          'complete', coalesce((sp->>'complete')::boolean, false), 'sell', (sp->>'total')::numeric, 'min', (sp->>'min_total')::numeric));
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('lines', lines, 'total', total, 'min_total', minv, 'complete', complete);
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_child_quote(uuid, date, date, text, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_child_quote(uuid, date, date, text, text, uuid, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hotel_booking_child_quote(
  _hotel uuid, _check_in date, _check_out date, _meal text, _currency text, _customer uuid, _rooms jsonb)
RETURNS jsonb
LANGUAGE sql
SECURITY INVOKER
SET search_path TO 'public'
AS $$ SELECT ops_private.hb_child_quote(_hotel, _check_in, _check_out, _meal, _currency, _customer, _rooms) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_child_quote(uuid, date, date, text, text, uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_child_quote(uuid, date, date, text, text, uuid, jsonb) TO authenticated, service_role;

-- ------------------------------------------------------------------ booking functions
DO $do$
DECLARE src text; out text;
BEGIN
  -- new booking: ages per room, then price the children
  SELECT pg_get_functiondef('ops_private.hb_create(uuid,date,date,text,text,jsonb,uuid,jsonb,text)'::regprocedure) INTO src;
  out := replace(src,
    $a$     WHERE stay_id = sid AND room_type_id = (item->>'room_type_id')::uuid;$a$,
    $a$     WHERE stay_id = sid AND room_type_id = (item->>'room_type_id')::uuid;
    UPDATE public.reservation_stay_rooms x SET child_ages = ops_private.hb_child_ages(item->'children', x.qty, x.room_type_id)
     WHERE x.stay_id = sid AND x.room_type_id = (item->>'room_type_id')::uuid;$a$);
  out := replace(out,
    $a$  PERFORM ops_private.reservation_set_status(rid, 'submit', 'حجز فنادق');$a$,
    $a$  PERFORM ops_private.hb_children_price(sid);
  PERFORM ops_private.reservation_set_status(rid, 'submit', 'حجز فنادق');$a$);
  IF out = src OR position('hb_children_price' IN out) = 0 OR position('hb_child_ages' IN out) = 0 THEN
    RAISE EXCEPTION 'hb_create did not match the expected text';
  END IF;
  EXECUTE out;

  -- room changes: ages per room ("children" in an item, else kept and trimmed to the rooms left)
  SELECT pg_get_functiondef('ops_private.hb_set_rooms(uuid,jsonb,text)'::regprocedure) INTO src;
  out := replace(src, $a$m_before numeric; m_after numeric;$a$, $a$m_before numeric; m_after numeric; kids_before jsonb;$a$);
  out := replace(out,
    $a$  m_before := (ops_private.hb_money(_reservation)).due;$a$,
    $a$  m_before := (ops_private.hb_money(_reservation)).due;
  kids_before := ops_private.hb_kids_sig(st.id);$a$);
  out := replace(out,
    $a$  IF NOT EXISTS (SELECT 1 FROM public.reservation_stay_rooms WHERE stay_id = st.id) THEN$a$,
    $a$  UPDATE public.reservation_stay_rooms x SET child_ages = ops_private.hb_child_ages(x.child_ages, x.qty, x.room_type_id)
   WHERE x.stay_id = st.id;
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    CONTINUE WHEN NOT (item ? 'children');
    UPDATE public.reservation_stay_rooms x SET child_ages = ops_private.hb_child_ages(item->'children', x.qty, x.room_type_id)
     WHERE x.stay_id = st.id AND x.room_type_id = (item->>'room_type_id')::uuid;
  END LOOP;
  IF ops_private.hb_kids_sig(st.id) IS DISTINCT FROM kids_before THEN
    PERFORM ops_private.hb_children_price(st.id);
    changed := true;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.reservation_stay_rooms WHERE stay_id = st.id) THEN$a$);
  IF out = src OR position('kids_before := ops_private.hb_kids_sig' IN out) = 0 OR position('hb_children_price' IN out) = 0 THEN
    RAISE EXCEPTION 'hb_set_rooms did not match the expected text';
  END IF;
  EXECUTE out;

  -- agreed price covers rooms and children; children keep their price, rooms take the rest
  SELECT pg_get_functiondef('ops_private.hb_apply_total(uuid,numeric)'::regprocedure) INTO src;
  out := replace(src, $a$acc numeric := 0; part numeric;$a$, $a$acc numeric := 0; part numeric; kid_sell numeric := 0;$a$);
  out := replace(out,
    $a$  IF _total <= 0 OR _total <> round(_total, 2) THEN$a$,
    $a$  kid_sell := coalesce(st.child_sell_total, 0);
  list := list + kid_sell;
  minv := minv + coalesce(st.child_min_total, kid_sell);
  cost := cost + coalesce(c.child_cost_total, 0);
  IF _total <= 0 OR _total <> round(_total, 2) THEN$a$);
  out := replace(out,
    $a$part := CASE WHEN i = cnt THEN _total - acc ELSE round(_total * rm.sell_total / list, 2) END;$a$,
    $a$part := CASE WHEN i = cnt THEN (_total - kid_sell) - acc ELSE round((_total - kid_sell) * rm.sell_total / (list - kid_sell), 2) END;$a$);
  IF out = src OR position('kid_sell := coalesce' IN out) = 0 OR position('(_total - kid_sell) - acc' IN out) = 0 THEN
    RAISE EXCEPTION 'hb_apply_total did not match the expected text';
  END IF;
  EXECUTE out;

  -- booking detail: ages per room and the priced children
  SELECT pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure) INTO src;
  out := replace(src,
    $a$'guest_notes', to_jsonb(rm.guest_notes)) ORDER BY t.sort_order$a$,
    $a$'guest_notes', to_jsonb(rm.guest_notes), 'child_ages', rm.child_ages, 'max_children', t.max_children) ORDER BY t.sort_order$a$);
  out := replace(out,
    $a$    'rooms', (SELECT coalesce(jsonb_agg($a$,
    $a$    'children', jsonb_build_object('count', coalesce(s.children, 0), 'sell_total', coalesce(s.child_sell_total, 0),
                                   'lines', coalesce(s.child_details, '[]'::jsonb)),
    'rooms', (SELECT coalesce(jsonb_agg($a$);
  IF out = src OR position('child_ages' IN out) = 0 OR position($a$'children', jsonb_build_object$a$ IN out) = 0 THEN
    RAISE EXCEPTION 'hb_detail did not match the expected text';
  END IF;
  EXECUTE out;
END $do$;
