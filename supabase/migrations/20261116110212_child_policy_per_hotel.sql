-- Child policy per hotel (owner's decisions 2026-11-16): one policy for the hotel, all seasons.
--  • who is a child: age < max_age (older = not a child — booked as an adult, never priced as a child);
--  • rules: child order (1st, 2nd, … or 0 = any additional child: positions after the highest specific
--    one) × age range [from, to) × pricing: free | pct of the ROOM price per night | fixed per night
--    (cost + sell) | full room price. Percent / full read the room's own night price — the cost side
--    from the cost season, the sell side from the sell season (weekend / special dates included).
--  • a child with no matching rule is refused with a clear message (never silently free).
--  • hotels without a policy keep the season child prices (stay_rates.child_bands) as before.
--  • outside hotels: the agent types the company's policy on the booking line (same shape, fixed
--    amounts with cost + sell; percents read the typed night prices), children ages per room.
--  • every priced stay keeps a snapshot of the policy used (reservation_stays.child_policy); booked
--    prices are frozen, a later policy change never re-prices them.

ALTER TABLE public.accommodations ADD COLUMN IF NOT EXISTS child_policy jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(child_policy) = 'object');
ALTER TABLE public.reservation_stays ADD COLUMN IF NOT EXISTS child_policy jsonb;

/** Cleans and checks a policy: {max_age, order?, rules:[{child_no 0..9, age_from, age_to, kind, pct?, cost?, sell?, active?}]}.
    Returns '{}' for «no policy». Overlapping active rules of the same child order are refused. */
CREATE OR REPLACE FUNCTION ops_private.child_policy_clean(_p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE mx numeric; r jsonb; out jsonb := '[]'; i int := 0; k text; cn int; af numeric; at numeric; pct numeric;
        c numeric; s numeric; a jsonb; b jsonb; ord text; on_ boolean;
  lbl CONSTANT text[] := ARRAY['الأول','التاني','التالت','الرابع','الخامس','السادس','السابع','التامن','التاسع'];
BEGIN
  IF _p IS NULL OR jsonb_typeof(_p) <> 'object' OR _p = '{}'::jsonb THEN RETURN '{}'; END IF;
  IF jsonb_typeof(_p->'rules') <> 'array' OR jsonb_array_length(_p->'rules') = 0 THEN RETURN '{}'; END IF;
  IF jsonb_array_length(_p->'rules') > 40 THEN RAISE EXCEPTION 'قواعد الأطفال كتير (40 بالكتير)' USING ERRCODE = '22023'; END IF;
  BEGIN
    mx := round((_p->>'max_age')::numeric, 2);
  EXCEPTION WHEN others THEN RAISE EXCEPTION 'سن الطفل الأقصى لازم يكون رقم' USING ERRCODE = '22023';
  END;
  IF mx IS NULL OR mx <= 0 OR mx > 18 THEN
    RAISE EXCEPTION 'اكتب الطفل لحد سن كام (من 1 لـ 18)' USING ERRCODE = '22023';
  END IF;
  ord := CASE WHEN _p->>'order' = 'youngest_first' THEN 'youngest_first' ELSE 'oldest_first' END;
  FOR r IN SELECT value FROM jsonb_array_elements(_p->'rules') LOOP
    i := i + 1;
    k := coalesce(r->>'kind', '');
    IF k NOT IN ('free', 'pct', 'fixed', 'full') THEN RAISE EXCEPTION 'القاعدة %: اختار طريقة السعر', i USING ERRCODE = '22023'; END IF;
    BEGIN
      cn := (r->>'child_no')::int;
      af := round((r->>'age_from')::numeric, 2);
      at := round((r->>'age_to')::numeric, 2);
      pct := round(nullif(r->>'pct', '')::numeric, 2);
      c := round(nullif(r->>'cost', '')::numeric, 2);
      s := round(nullif(r->>'sell', '')::numeric, 2);
    EXCEPTION WHEN others THEN RAISE EXCEPTION 'القاعدة %: فيه رقم غلط', i USING ERRCODE = '22023';
    END;
    IF cn IS NULL OR cn < 0 OR cn > 9 THEN RAISE EXCEPTION 'القاعدة %: ترتيب الطفل غلط', i USING ERRCODE = '22023'; END IF;
    IF af IS NULL OR at IS NULL OR af < 0 OR at <= af THEN
      RAISE EXCEPTION 'القاعدة %: السن «من» لازم يكون أصغر من «لحد»', i USING ERRCODE = '22023';
    END IF;
    IF at > mx THEN RAISE EXCEPTION 'القاعدة %: السن لحد % أكبر من سن الطفل الأقصى (%)', i, at, mx USING ERRCODE = '22023'; END IF;
    IF k = 'pct' AND (pct IS NULL OR pct <= 0 OR pct > 100) THEN
      RAISE EXCEPTION 'القاعدة %: النسبة لازم تكون أكبر من 0 ولحد 100%%', i USING ERRCODE = '22023';
    END IF;
    IF k = 'fixed' THEN
      IF s IS NULL OR s < 0 THEN RAISE EXCEPTION 'القاعدة %: اكتب سعر البيع لليلة', i USING ERRCODE = '22023'; END IF;
      IF c IS NULL OR c < 0 THEN RAISE EXCEPTION 'القاعدة %: اكتب التكلفة لليلة', i USING ERRCODE = '22023'; END IF;
      IF c > s THEN RAISE EXCEPTION 'القاعدة %: التكلفة أعلى من سعر البيع', i USING ERRCODE = '23514'; END IF;
    END IF;
    on_ := coalesce((r->>'active')::boolean, true);
    out := out || jsonb_build_array(jsonb_strip_nulls(jsonb_build_object(
      'child_no', cn, 'age_from', af, 'age_to', at, 'kind', k, 'active', on_,
      'pct', CASE WHEN k = 'pct' THEN pct END,
      'cost', CASE WHEN k = 'fixed' THEN c END,
      'sell', CASE WHEN k = 'fixed' THEN s END)));
  END LOOP;
  -- the same child order may not have two active rules covering the same age
  FOR a IN SELECT value FROM jsonb_array_elements(out) LOOP
    FOR b IN SELECT value FROM jsonb_array_elements(out) LOOP
      CONTINUE WHEN a = b OR NOT (a->>'active')::boolean OR NOT (b->>'active')::boolean;
      IF a->>'child_no' = b->>'child_no' AND (a->>'age_from')::numeric < (b->>'age_to')::numeric
         AND (b->>'age_from')::numeric < (a->>'age_to')::numeric THEN
        RAISE EXCEPTION 'قاعدتين متداخلين لـ%: من % لـ % ومن % لـ % — ظبط السن عشان ماتتلخبطش',
          CASE WHEN (a->>'child_no')::int = 0 THEN 'أي طفل زيادة' ELSE 'الطفل ' || lbl[(a->>'child_no')::int] END,
          a->>'age_from', a->>'age_to', b->>'age_from', b->>'age_to' USING ERRCODE = '23514';
      END IF;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('max_age', mx, 'order', ord, 'rules', out);
END $$;

/** «الطفل التاني من 0 لأقل من 12: 20% من سعر الغرفة» */
CREATE OR REPLACE FUNCTION ops_private.child_rule_label(_r jsonb)
RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE WHEN (_r->>'child_no')::int = 0 THEN 'أي طفل زيادة'
              ELSE 'الطفل ' || (ARRAY['الأول','التاني','التالت','الرابع','الخامس','السادس','السابع','التامن','التاسع'])[(_r->>'child_no')::int] END
      || ' من ' || trim_scale((_r->>'age_from')::numeric) || ' لأقل من ' || trim_scale((_r->>'age_to')::numeric) || ': '
      || CASE _r->>'kind' WHEN 'free' THEN 'مجانًا'
                          WHEN 'full' THEN 'سعر الغرفة كامل'
                          WHEN 'pct' THEN trim_scale((_r->>'pct')::numeric) || '% من سعر الغرفة'
                          ELSE trim_scale((_r->>'sell')::numeric) || ' في الليلة' END
$$;

/** The rule of child number _no (1 = first in the room) aged _age:
    {status ok|not_child|no_rule, rule, label, why}. */
CREATE OR REPLACE FUNCTION ops_private.child_rule_match(_p jsonb, _no int, _age numeric)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE r jsonb; top int;
BEGIN
  IF _age >= (_p->>'max_age')::numeric THEN
    RETURN jsonb_build_object('status', 'not_child',
      'why', format('سن %s مش طفل في الفندق ده (الطفل أقل من %s سنة) — سجّله فرد كبير', trim_scale(_age), trim_scale((_p->>'max_age')::numeric)));
  END IF;
  SELECT x INTO r FROM jsonb_array_elements(_p->'rules') x
   WHERE (x->>'active')::boolean AND (x->>'child_no')::int = _no
     AND _age >= (x->>'age_from')::numeric AND _age < (x->>'age_to')::numeric LIMIT 1;
  IF r IS NULL THEN
    SELECT coalesce(max((x->>'child_no')::int), 0) INTO top FROM jsonb_array_elements(_p->'rules') x
     WHERE (x->>'active')::boolean AND (x->>'child_no')::int > 0;
    IF _no > top THEN
      SELECT x INTO r FROM jsonb_array_elements(_p->'rules') x
       WHERE (x->>'active')::boolean AND (x->>'child_no')::int = 0
         AND _age >= (x->>'age_from')::numeric AND _age < (x->>'age_to')::numeric LIMIT 1;
    END IF;
  END IF;
  IF r IS NULL THEN
    RETURN jsonb_build_object('status', 'no_rule',
      'why', format('مفيش قاعدة في سياسة الأطفال للطفل رقم %s في الغرفة وسنه %s — كلم التعاقد يضيفها', _no, trim_scale(_age)));
  END IF;
  RETURN jsonb_build_object('status', 'ok', 'rule', r, 'label', ops_private.child_rule_label(r));
END $$;

/** One night of a child on a room priced _room (cost or sell side). */
CREATE OR REPLACE FUNCTION ops_private.child_rule_night(_r jsonb, _side text, _room numeric)
RETURNS numeric LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE _r->>'kind' WHEN 'free' THEN 0
                          WHEN 'full' THEN _room
                          WHEN 'pct' THEN round(_room * (_r->>'pct')::numeric / 100, 2)
                          ELSE (_r->>_side)::numeric END
$$;

CREATE OR REPLACE FUNCTION ops_private.child_policy_of(_hotel uuid)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT nullif(child_policy, '{}'::jsonb) FROM public.accommodations WHERE id = _hotel
$$;

/** A child's price for the whole stay by the hotel's policy, from the room's own night prices. */
CREATE OR REPLACE FUNCTION ops_private.child_policy_price(_kind text, _hotel uuid, _room_type uuid, _supplier uuid, _customer uuid,
  _meal text, _currency text, _in date, _out date, _no int, _age numeric)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p jsonb := ops_private.child_policy_of(_hotel); m jsonb; res jsonb; n int := _out - _in;
BEGIN
  m := ops_private.child_rule_match(p, _no, _age);
  IF m->>'status' <> 'ok' THEN RETURN m || jsonb_build_object('complete', false); END IF;
  WITH s AS (
    SELECT DISTINCT ON (f.night) f.night, f.price, f.min_price
    FROM ops_private.price_nights_full(_kind, _hotel, _supplier, _customer, _meal, _currency, _in, _out) f
    WHERE f.room_type_id = _room_type
    ORDER BY f.night),
  v AS (SELECT ops_private.child_rule_night(m->'rule', _kind, s.price) AS price,
               ops_private.child_rule_night(m->'rule', _kind, coalesce(s.min_price, s.price)) AS minp FROM s)
  SELECT jsonb_build_object(
    'complete', count(v.price) = n,
    'total', CASE WHEN count(v.price) = n THEN round(sum(v.price), 2) END,
    'min_total', CASE WHEN count(v.price) = n THEN round(sum(least(coalesce(v.minp, v.price), v.price)), 2) END,
    'nightly', CASE WHEN count(v.price) = n THEN round(sum(v.price) / n, 2) END)
  INTO res FROM v;
  RETURN res || m;
END $$;

/** Dispatcher: the hotel's policy when it has one, else the season child prices (as before). */
CREATE OR REPLACE FUNCTION ops_private.child_price(_kind text, _hotel uuid, _room_type uuid, _supplier uuid, _customer uuid,
  _meal text, _currency text, _in date, _out date, _no int, _age numeric)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN ops_private.child_policy_of(_hotel) IS NOT NULL
              THEN ops_private.child_policy_price(_kind, _hotel, _room_type, _supplier, _customer, _meal, _currency, _in, _out, _no, _age)
              ELSE ops_private.child_stay_price(_kind, _hotel, _supplier, _customer, _meal, _currency, _in, _out, _no, _age)
                   || jsonb_build_object('status', 'ok') END
$$;

-- sorting children follows the policy's hotel order (unchanged: accommodations.child_order)

-- contracted stays: price children through the dispatcher, keep the rule and a policy snapshot
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_children_price(uuid)'::regprocedure);
  patched := replace(src, $q$SELECT x.room_type_code, x.child_ages, t.name_ar$q$, $q$SELECT x.room_type_code, x.room_type_id, x.child_ages, t.name_ar$q$);
  patched := replace(patched,
    $q$sp := ops_private.child_stay_price('sell', st.accommodation_id, NULL, r.customer_party_id, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);$q$,
    $q$sp := ops_private.child_price('sell', st.accommodation_id, rm.room_type_id, NULL, r.customer_party_id, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);
        IF sp->>'status' IN ('not_child', 'no_rule') THEN RAISE EXCEPTION '% (غرفة %)', sp->>'why', rm.name_ar USING ERRCODE = '23514'; END IF;$q$);
  patched := replace(patched,
    $q$cp := ops_private.child_stay_price('cost', st.accommodation_id, st.supplier_party_id, NULL, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);$q$,
    $q$cp := ops_private.child_price('cost', st.accommodation_id, rm.room_type_id, st.supplier_party_id, NULL, st.meal_plan, st.currency, st.check_in, st.check_out, k, age);$q$);
  patched := replace(patched,
    $q$'room_code', rm.room_type_code, 'room_name', rm.name_ar, 'room_no', i, 'age', age, 'child_no', k,$q$,
    $q$'room_code', rm.room_type_code, 'room_name', rm.name_ar, 'room_no', i, 'age', age, 'child_no', k,
          'rule', sp->>'label', 'nightly', sp->'nightly',$q$);
  patched := replace(patched, $q$    children = kids, child_sell_total = sell, child_details = lines,$q$,
    $q$    children = kids, child_sell_total = sell, child_details = lines,
    child_policy = CASE WHEN kids > 0 THEN ops_private.child_policy_of(st.accommodation_id) END,$q$);
  IF patched = src OR patched NOT LIKE '%child_price(''cost''%' OR patched NOT LIKE '%child_policy = CASE%'
     OR patched NOT LIKE '%x.room_type_id%' OR patched NOT LIKE '%''rule'', sp->>''label''%' THEN
    RAISE EXCEPTION 'patch failed: hb_children_price';
  END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.hb_child_quote(uuid,date,date,text,text,uuid,jsonb)'::regprocedure);
  patched := replace(src,
    $q$sp := ops_private.child_stay_price('sell', _hotel, NULL, _customer, _meal, _currency, _check_in, _check_out, k, age);$q$,
    $q$sp := ops_private.child_price('sell', _hotel, tid, NULL, _customer, _meal, _currency, _check_in, _check_out, k, age);$q$);
  patched := replace(patched,
    $q$lines := lines || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'room_no', i, 'age', age, 'child_no', k,$q$,
    $q$lines := lines || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'room_no', i, 'age', age, 'child_no', k,
          'status', coalesce(sp->>'status', 'ok'), 'why', sp->>'why', 'rule', sp->>'label', 'nightly', sp->'nightly',$q$);
  IF patched = src OR patched NOT LIKE '%child_price(''sell'', _hotel, tid%' OR patched NOT LIKE '%''status'', coalesce%' THEN
    RAISE EXCEPTION 'patch failed: hb_child_quote';
  END IF;
  EXECUTE patched;
END $$;

-- saving / reading the hotel's policy
CREATE OR REPLACE FUNCTION ops_private.hotel_child_policy_save(_hotel uuid, _policy jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE p jsonb;
BEGIN
  IF NOT (public.access_can('hotels.manage') OR public.access_can('rates.manage') OR public.access_can('sell_prices.manage')) THEN
    RAISE EXCEPTION 'سياسة الأطفال للتعاقدات' USING ERRCODE = '42501';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accommodations WHERE id = _hotel) THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = 'P0002'; END IF;
  p := ops_private.child_policy_clean(_policy);
  UPDATE public.accommodations SET child_policy = p - 'order' WHERE id = _hotel;
  RETURN p - 'order';
END $$;

/** The policy for the hotel page / the booking form; fixed costs only for cost viewers. */
CREATE OR REPLACE FUNCTION ops_private.hotel_child_policy(_hotel uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE p jsonb;
BEGIN
  IF NOT (public.access_can('hotels.manage') OR public.access_can('rates.view') OR public.access_can('hotel_bookings.manage')
          OR public.access_can('sell_prices.manage')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية' USING ERRCODE = '42501';
  END IF;
  SELECT child_policy || jsonb_build_object('order', child_order) INTO p FROM public.accommodations WHERE id = _hotel;
  IF p IS NULL OR NOT p ? 'rules' THEN RETURN jsonb_build_object('order', coalesce(p->>'order', 'oldest_first')); END IF;
  IF NOT public.access_can('supplier_costs.view') THEN
    p := p || jsonb_build_object('rules', (SELECT jsonb_agg(x - 'cost') FROM jsonb_array_elements(p->'rules') x));
  END IF;
  RETURN p;
END $$;

CREATE OR REPLACE FUNCTION public.hotel_child_policy_save(_hotel uuid, _policy jsonb)
RETURNS jsonb LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hotel_child_policy_save(_hotel, _policy) $$;
CREATE OR REPLACE FUNCTION public.hotel_child_policy(_hotel uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.hotel_child_policy(_hotel) $$;

-- outside hotels: children per room unit on the room lines + the policy typed on the line
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ext_hotel_rooms_dates(jsonb,date,date,integer[])'::regprocedure);
  patched := replace(src,
    $q$    clean := clean || jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s)$q$,
    $q$    clean := clean || jsonb_build_object('room', nm, 'qty', q, 'cost_night', c, 'sell_night', s)
                   || CASE WHEN jsonb_typeof(x->'children') = 'array' AND jsonb_array_length(x->'children') > 0
                           THEN jsonb_build_object('children', x->'children') ELSE '{}' END$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ext_hotel_rooms_dates'; END IF;
  EXECUTE patched;
END $$;

/** Children of an outside hotel line priced by the typed policy:
    {count, cost, sell, lines:[{room, room_no, age, child_no, rule, sell}], policy}. Room lines carry
    children = one ages list per room unit (≤ qty). Weekend nights read the weekend room price. */
CREATE OR REPLACE FUNCTION ops_private.ext_hotel_children(_lines jsonb, _in date, _out date, _weekend int[], _policy jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE p jsonb; x jsonb; unit jsonb; ages numeric[]; age numeric; k int; u int; m jsonb; n int; wk int; wd int[];
        c numeric; s numeric; cw numeric; sw numeric; cost numeric := 0; sell numeric := 0; cnt int := 0;
        lc numeric; ls numeric; lines jsonb := '[]'; nm text;
BEGIN
  n := _out - _in;
  wd := ARRAY(SELECT DISTINCT d FROM unnest(coalesce(_weekend, '{}')) d WHERE d BETWEEN 1 AND 7);
  SELECT count(*) INTO wk FROM generate_series(_in, _out - 1, interval '1 day') g WHERE extract(isodow FROM g)::int = ANY (wd);
  p := ops_private.child_policy_clean(_policy);
  FOR x IN SELECT value FROM jsonb_array_elements(coalesce(_lines, '[]')) LOOP
    CONTINUE WHEN jsonb_typeof(x->'children') IS DISTINCT FROM 'array';
    nm := left(btrim(coalesce(x->>'room', '')), 60);
    IF jsonb_array_length(x->'children') > coalesce((x->>'qty')::int, 0) THEN
      RAISE EXCEPTION 'أطفال غرفة «%» في غرف أكتر من عددها', nm USING ERRCODE = '22023';
    END IF;
    c := (x->>'cost_night')::numeric; s := (x->>'sell_night')::numeric;
    cw := coalesce(nullif(x->>'cost_weekend', '')::numeric, c); sw := coalesce(nullif(x->>'sell_weekend', '')::numeric, s);
    u := 0;
    FOR unit IN SELECT value FROM jsonb_array_elements(x->'children') LOOP
      u := u + 1;
      CONTINUE WHEN jsonb_typeof(unit) <> 'array' OR jsonb_array_length(unit) = 0;
      IF jsonb_array_length(unit) > 6 THEN RAISE EXCEPTION 'أطفال كتير في غرفة «%» رقم %', nm, u USING ERRCODE = '22023'; END IF;
      IF p = '{}'::jsonb THEN
        RAISE EXCEPTION 'اكتب سياسة الأطفال اللي الشركة قالتها (فيه أطفال في غرفة «%»)', nm USING ERRCODE = '22023';
      END IF;
      SELECT array_agg(v ORDER BY CASE WHEN p->>'order' = 'youngest_first' THEN v ELSE -v END) INTO ages
        FROM (SELECT (a #>> '{}')::numeric v FROM jsonb_array_elements(unit) a) q;
      k := 0;
      FOREACH age IN ARRAY ages LOOP
        k := k + 1;
        IF age IS NULL OR age < 0 OR age > 17 THEN RAISE EXCEPTION 'سن الطفل من 0 لـ 17 سنة' USING ERRCODE = '22023'; END IF;
        m := ops_private.child_rule_match(p, k, age);
        IF m->>'status' <> 'ok' THEN RAISE EXCEPTION '% (غرفة «%» رقم %)', m->>'why', nm, u USING ERRCODE = '23514'; END IF;
        lc := ops_private.child_rule_night(m->'rule', 'cost', c) * (n - wk) + ops_private.child_rule_night(m->'rule', 'cost', cw) * wk;
        ls := ops_private.child_rule_night(m->'rule', 'sell', s) * (n - wk) + ops_private.child_rule_night(m->'rule', 'sell', sw) * wk;
        cost := cost + lc; sell := sell + ls; cnt := cnt + 1;
        lines := lines || jsonb_build_array(jsonb_build_object('room', nm, 'room_no', u, 'age', age, 'child_no', k,
                   'rule', m->>'label', 'sell', round(ls, 2)));
      END LOOP;
    END LOOP;
  END LOOP;
  RETURN jsonb_build_object('count', cnt, 'cost', round(cost, 2), 'sell', round(sell, 2), 'lines', lines, 'policy', p);
END $$;

REVOKE ALL ON FUNCTION ops_private.child_policy_clean(jsonb), ops_private.child_rule_label(jsonb), ops_private.child_rule_match(jsonb, int, numeric),
  ops_private.child_rule_night(jsonb, text, numeric), ops_private.child_policy_of(uuid),
  ops_private.child_policy_price(text, uuid, uuid, uuid, uuid, text, text, date, date, int, numeric),
  ops_private.child_price(text, uuid, uuid, uuid, uuid, text, text, date, date, int, numeric),
  ops_private.hotel_child_policy_save(uuid, jsonb), ops_private.hotel_child_policy(uuid),
  ops_private.ext_hotel_children(jsonb, date, date, int[], jsonb),
  public.hotel_child_policy_save(uuid, jsonb), public.hotel_child_policy(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.child_policy_clean(jsonb), ops_private.child_rule_label(jsonb), ops_private.child_rule_match(jsonb, int, numeric),
  ops_private.child_rule_night(jsonb, text, numeric), ops_private.child_policy_of(uuid),
  ops_private.child_policy_price(text, uuid, uuid, uuid, uuid, text, text, date, date, int, numeric),
  ops_private.child_price(text, uuid, uuid, uuid, uuid, text, text, date, date, int, numeric),
  ops_private.hotel_child_policy_save(uuid, jsonb), ops_private.hotel_child_policy(uuid),
  ops_private.ext_hotel_children(jsonb, date, date, int[], jsonb),
  public.hotel_child_policy_save(uuid, jsonb), public.hotel_child_policy(uuid) TO authenticated, service_role;

-- booking / amending an outside hotel adds its children; the customer never sees costs or the policy
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  patched := replace(src,
    $q$                                            'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights');
        END IF;$q$,
    $q$                                            'weekend_days', xr->'weekend_days', 'weekend_nights', xr->'weekend_nights');
          IF jsonb_typeof(ln->'child_policy') = 'object' OR EXISTS (SELECT 1 FROM jsonb_array_elements(ln->'room_lines') q WHERE q ? 'children') THEN
            xa := ops_private.ext_hotel_children(ln->'room_lines', sdate, (ln->>'check_out')::date,
                                                 ops_private.ub_ints(ln->'weekend_days'), ln->'child_policy');
            IF (xa->>'count')::int > 0 THEN
              cost := cost + (xa->>'cost')::numeric;
              sell := sell + (xa->>'sell')::numeric;
              ln := ln || jsonb_build_object('rooms_text', (xr->>'text') || ' + ' || (xa->>'count') || ' طفل');
            END IF;
            det := det || jsonb_build_object('child_policy', xa->'policy', 'child_lines', xa->'lines',
                                             'children', (xa->>'count')::int, 'children_cost', xa->'cost', 'children_sell', xa->'sell');
          END IF;
        END IF;$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ub_create'; END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure);
  patched := replace(src,
    $q$           'rooms', xr->>'text');
  IF jsonb_typeof(_ln->'addons') = 'object' THEN$q$,
    $q$           'rooms', xr->>'text');
  det := det - 'child_policy' - 'child_lines' - 'children' - 'children_cost' - 'children_sell';
  xc := ops_private.ext_hotel_children(_ln->'room_lines', ci, co, wk,
          CASE WHEN _ln ? 'child_policy' THEN _ln->'child_policy' ELSE e.details->'child_policy' END);
  IF (xc->>'count')::int > 0 THEN
    cost := cost + (xc->>'cost')::numeric; sell := sell + (xc->>'sell')::numeric;
    det := det || jsonb_build_object('child_policy', xc->'policy', 'child_lines', xc->'lines', 'children', (xc->>'count')::int,
                                     'children_cost', xc->'cost', 'children_sell', xc->'sell',
                                     'rooms', (xr->>'text') || ' + ' || (xc->>'count') || ' طفل');
  END IF;
  IF jsonb_typeof(_ln->'addons') = 'object' THEN$q$);
  patched := replace(patched,
    $q$    room_s := (ox->>'sell')::numeric; room_k := (ox->>'cost')::numeric;$q$,
    $q$    room_s := (ox->>'sell')::numeric + coalesce((e.details->>'children_sell')::numeric, 0);
    room_k := (ox->>'cost')::numeric + coalesce((e.details->>'children_cost')::numeric, 0);$q$);
  patched := replace(patched, $q$        room_s numeric; room_k numeric; wk int[]; ox jsonb;$q$,
                              $q$        room_s numeric; room_k numeric; wk int[]; ox jsonb; xc jsonb;$q$);
  IF patched = src OR patched NOT LIKE '%xc jsonb;%' OR patched NOT LIKE '%children_sell'')::numeric, 0)%' OR patched NOT LIKE '%xc := ops_private.ext_hotel_children%' THEN
    RAISE EXCEPTION 'patch failed: hb_amend_external';
  END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.party_statement_detail(uuid,text,text,date,date)'::regprocedure);
  patched := replace(src, $q$- 'cost' - 'cost_total' - 'addons_cost')$q$,
                          $q$- 'cost' - 'cost_total' - 'addons_cost' - 'children_cost' - 'child_policy')$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: party_statement_detail'; END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.voucher_clean_details(jsonb)'::regprocedure);
  patched := replace(src, $q$|hotel_id|external)'$q$, $q$|hotel_id|external|child_policy|child_lines)'$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: voucher_clean_details'; END IF;
  EXECUTE patched;
END $$;
