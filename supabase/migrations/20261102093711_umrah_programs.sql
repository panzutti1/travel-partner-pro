-- Umrah / Hajj programs in the offers catalog, shaped like the flyers companies send:
-- days/nights, route and airline, what's included, papers, notes, and one or more hotel options
-- (stays per city with nights and hotel) each priced per person by room (double/triple/quad),
-- plus child and infant prices. Costs mirror the prices in service_offer_costs.program_cost
-- (hidden from the booking team). «حجز جديد» books an option with people per room type.
ALTER TABLE public.service_offers ADD COLUMN IF NOT EXISTS program jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(program) = 'object');
ALTER TABLE public.service_offer_costs ADD COLUMN IF NOT EXISTS program_cost jsonb NOT NULL DEFAULT '{}'
  CHECK (jsonb_typeof(program_cost) = 'object');

CREATE OR REPLACE FUNCTION ops_private.program_num(_v jsonb, _what text)
RETURNS numeric LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE n numeric;
BEGIN
  IF _v IS NULL OR _v = 'null'::jsonb OR btrim(_v #>> '{}') = '' THEN RETURN NULL; END IF;
  BEGIN n := (_v #>> '{}')::numeric; EXCEPTION WHEN others THEN
    RAISE EXCEPTION '% غير صحيح', _what USING ERRCODE = '22023';
  END;
  IF n < 0 THEN RAISE EXCEPTION '% غير صحيح', _what USING ERRCODE = '22023'; END IF;
  RETURN round(n, 2);
END $$;

/** Cleans a program: {days, nights, route, airline, includes[], papers[], notes, child_age, child_price,
    infant_price, options:[{name, stays:[{city, nights, hotel, note}], prices:{double, triple, quad}}]}. */
CREATE OR REPLACE FUNCTION ops_private.program_clean(_p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE o jsonb; st jsonb; opts jsonb := '[]'; stays jsonb; prices jsonb; k text; n numeric; i int := 0;
        strs jsonb;
BEGIN
  IF _p IS NULL OR jsonb_typeof(_p) <> 'object' THEN RETURN '{}'; END IF;
  IF jsonb_typeof(_p->'options') <> 'array' OR jsonb_array_length(_p->'options') = 0 THEN
    RAISE EXCEPTION 'أضف اختيار فنادق واحد على الأقل للبرنامج' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_p->'options') > 10 THEN RAISE EXCEPTION 'اختيارات الفنادق كتير (10 بالكتير)' USING ERRCODE = '22023'; END IF;
  FOR o IN SELECT value FROM jsonb_array_elements(_p->'options') LOOP
    i := i + 1;
    stays := '[]';
    FOR st IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(o->'stays') = 'array' THEN o->'stays' ELSE '[]' END) LOOP
      CONTINUE WHEN btrim(coalesce(st->>'city', '')) = '' AND btrim(coalesce(st->>'hotel', '')) = '';
      stays := stays || jsonb_build_array(jsonb_build_object(
        'city', left(btrim(coalesce(st->>'city', '')), 60),
        'nights', least(greatest(coalesce(ops_private.program_num(st->'nights', 'عدد الليالي'), 0), 0), 60)::int,
        'hotel', left(btrim(coalesce(st->>'hotel', '')), 150),
        'note', left(btrim(coalesce(st->>'note', '')), 150)));
    END LOOP;
    prices := '{}';
    FOREACH k IN ARRAY ARRAY['double', 'triple', 'quad'] LOOP
      n := ops_private.program_num(o->'prices'->k, 'السعر');
      IF n IS NOT NULL AND n > 0 THEN prices := prices || jsonb_build_object(k, n); END IF;
    END LOOP;
    IF prices = '{}' THEN RAISE EXCEPTION 'اختيار %: اكتب سعر غرفة واحدة على الأقل', i USING ERRCODE = '22023'; END IF;
    opts := opts || jsonb_build_array(jsonb_build_object(
      'name', left(btrim(coalesce(o->>'name', '')), 120), 'stays', stays, 'prices', prices));
  END LOOP;
  strs := jsonb_build_object(
    'includes', coalesce((SELECT jsonb_agg(left(btrim(x), 80)) FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(_p->'includes') = 'array' THEN _p->'includes' ELSE '[]' END) x WHERE btrim(x) <> ''), '[]'),
    'papers', coalesce((SELECT jsonb_agg(left(btrim(x), 200)) FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(_p->'papers') = 'array' THEN _p->'papers' ELSE '[]' END) x WHERE btrim(x) <> ''), '[]'));
  RETURN jsonb_build_object(
    'days', coalesce(ops_private.program_num(_p->'days', 'عدد الأيام'), 0)::int,
    'nights', coalesce(ops_private.program_num(_p->'nights', 'عدد الليالي'), 0)::int,
    'route', left(btrim(coalesce(_p->>'route', '')), 200),
    'airline', left(btrim(coalesce(_p->>'airline', '')), 80),
    'notes', left(coalesce(_p->>'notes', ''), 2000),
    'child_age', left(btrim(coalesce(_p->>'child_age', '')), 60),
    'child_price', ops_private.program_num(_p->'child_price', 'سعر الطفل'),
    'infant_price', ops_private.program_num(_p->'infant_price', 'سعر الرضيع'),
    'options', opts) || strs;
END $$;

/** Costs for a cleaned program: {options:[{double, triple, quad}], child, infant}; each ≤ its price. */
CREATE OR REPLACE FUNCTION ops_private.program_cost_clean(_c jsonb, _p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE opts jsonb := '[]'; extra jsonb := '{}'; i int; k text; n numeric; sp numeric; rw jsonb; c jsonb;
BEGIN
  IF _p IS NULL OR _p = '{}' THEN RETURN '{}'; END IF;
  FOR i IN 0 .. jsonb_array_length(_p->'options') - 1 LOOP
    rw := '{}';
    c := CASE WHEN jsonb_typeof(_c->'options') = 'array' THEN _c->'options'->i ELSE NULL END;
    FOREACH k IN ARRAY ARRAY['double', 'triple', 'quad'] LOOP
      sp := (_p->'options'->i->'prices'->>k)::numeric;
      CONTINUE WHEN sp IS NULL;
      n := ops_private.program_num(c->k, 'التكلفة');
      IF n IS NULL THEN RAISE EXCEPTION 'اختيار %: اكتب التكلفة لكل غرفة ليها سعر', i + 1 USING ERRCODE = '22023'; END IF;
      IF n > sp THEN RAISE EXCEPTION 'اختيار %: التكلفة أعلى من سعر البيع', i + 1 USING ERRCODE = '23514'; END IF;
      rw := rw || jsonb_build_object(k, n);
    END LOOP;
    opts := opts || jsonb_build_array(rw);
  END LOOP;
  FOREACH k IN ARRAY ARRAY['child', 'infant'] LOOP
    sp := (_p->>(k || '_price'))::numeric;
    CONTINUE WHEN sp IS NULL;
    n := coalesce(ops_private.program_num(_c->k, 'التكلفة'), 0);
    IF n > sp THEN
      RAISE EXCEPTION 'تكلفة % أعلى من سعر البيع', CASE k WHEN 'child' THEN 'الطفل' ELSE 'الرضيع' END USING ERRCODE = '23514';
    END IF;
    extra := extra || jsonb_build_object(k, n);
  END LOOP;
  RETURN jsonb_build_object('options', opts) || extra;
END $$;

CREATE OR REPLACE FUNCTION ops_private.offer_save(_o jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE off_id uuid := nullif(_o->>'id', '')::uuid; k text := _o->>'kind'; ttl text := btrim(coalesce(_o->>'title', ''));
        sup uuid := nullif(_o->>'supplier_id', '')::uuid; cur text := _o->>'currency';
        pr text := coalesce(_o->>'pricing', 'person');
        sell numeric := (_o->>'sell')::numeric; mn numeric := nullif(_o->>'min_sell', '')::numeric;
        cost numeric := (_o->>'cost')::numeric;
        vf date := nullif(_o->>'valid_from', '')::date; vt date := nullif(_o->>'valid_to', '')::date;
        det jsonb := coalesce(_o->'details', '{}');
        prog jsonb := '{}'; pcost jsonb := '{}';
BEGIN
  IF NOT ops_private.offer_can_edit() THEN
    RAISE EXCEPTION 'تعديل العروض لفريق التعاقدات والتسعير' USING ERRCODE = '42501';
  END IF;
  IF k IS NULL OR k NOT IN ('flight','hajj','umrah','visa','transport','other') THEN
    RAISE EXCEPTION 'اختر نوع الخدمة' USING ERRCODE = '22023';
  END IF;
  IF k IN ('umrah','hajj') AND jsonb_typeof(_o->'program') = 'object' AND _o->'program' <> '{}' THEN
    prog := ops_private.program_clean(_o->'program');
    pcost := ops_private.program_cost_clean(coalesce(_o->'program_cost', '{}'), prog);
    -- the card's «from» price: the cheapest room of any option
    SELECT min(v::numeric) INTO sell FROM jsonb_array_elements(prog->'options') o, jsonb_each_text(o->'prices') p(kk, v);
    SELECT min(v::numeric) INTO cost FROM jsonb_array_elements(pcost->'options') o, jsonb_each_text(o) p(kk, v);
    pr := 'person'; mn := NULL;
  END IF;
  IF length(ttl) < 2 THEN RAISE EXCEPTION 'اكتب اسم العرض' USING ERRCODE = '22023'; END IF;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = sup AND is_supplier AND status = 'active') THEN
    RAISE EXCEPTION 'اختر الشركة المقدمة للخدمة' USING ERRCODE = '23514';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur AND is_active) THEN
    RAISE EXCEPTION 'اختر العملة' USING ERRCODE = '23514';
  END IF;
  IF pr NOT IN ('person','booking') THEN RAISE EXCEPTION 'طريقة التسعير غير صحيحة' USING ERRCODE = '22023'; END IF;
  IF cost IS NULL OR cost < 0 THEN RAISE EXCEPTION 'اكتب تكلفة العرض' USING ERRCODE = '22023'; END IF;
  IF sell IS NULL OR sell <= 0 THEN RAISE EXCEPTION 'اكتب سعر البيع' USING ERRCODE = '22023'; END IF;
  IF sell < cost THEN RAISE EXCEPTION 'سعر البيع لا يمكن أن يكون أقل من التكلفة' USING ERRCODE = '23514'; END IF;
  IF mn IS NOT NULL AND (mn < cost OR mn > sell) THEN
    RAISE EXCEPTION 'الحد الأدنى لازم يكون بين التكلفة وسعر البيع' USING ERRCODE = '23514';
  END IF;
  IF vf IS NOT NULL AND vt IS NOT NULL AND vt < vf THEN
    RAISE EXCEPTION 'تاريخ نهاية العرض قبل بدايته' USING ERRCODE = '22023';
  END IF;
  IF jsonb_typeof(det) <> 'object' THEN RAISE EXCEPTION 'تفاصيل غير صالحة' USING ERRCODE = '22023'; END IF;

  IF off_id IS NULL THEN
    INSERT INTO public.service_offers(kind, title, supplier_party_id, currency, pricing, sell_price, min_sell_price,
                                      valid_from, valid_to, details, notes, is_active, program)
    VALUES (k, left(ttl, 200), sup, cur, pr, round(sell, 2), round(mn, 2), vf, vt, det,
            left(coalesce(_o->>'notes', ''), 1000), coalesce((_o->>'is_active')::boolean, true), prog)
    RETURNING id INTO off_id;
    INSERT INTO public.service_offer_costs(offer_id, cost, program_cost) VALUES (off_id, round(cost, 2), pcost);
  ELSE
    UPDATE public.service_offers SET kind = k, title = left(ttl, 200), supplier_party_id = sup, currency = cur,
           pricing = pr, sell_price = round(sell, 2), min_sell_price = round(mn, 2), valid_from = vf, valid_to = vt,
           details = det, notes = left(coalesce(_o->>'notes', ''), 1000),
           is_active = coalesce((_o->>'is_active')::boolean, true), program = prog
     WHERE id = off_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'العرض غير موجود' USING ERRCODE = 'P0002'; END IF;
    INSERT INTO public.service_offer_costs(offer_id, cost, program_cost) VALUES (off_id, round(cost, 2), pcost)
    ON CONFLICT (offer_id) DO UPDATE SET cost = excluded.cost, program_cost = excluded.program_cost;
  END IF;
  RETURN off_id;
END $$;

CREATE OR REPLACE FUNCTION ops_private.offer_list(_kind text, _q text, _on date, _all boolean)
RETURNS jsonb LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'id', o.id, 'kind', o.kind, 'title', o.title, 'supplier_id', o.supplier_party_id, 'supplier_name', p.name,
           'supplier_phone', (SELECT c2.phone FROM public.party_contacts c2 WHERE c2.party_id = p.id AND c2.is_active AND c2.phone <> ''
                              ORDER BY c2.is_primary DESC, c2.created_at LIMIT 1),
           'currency', o.currency, 'pricing', o.pricing, 'sell', o.sell_price, 'min_sell', o.min_sell_price,
           'cost', CASE WHEN public.access_can('supplier_costs.view') THEN c.cost END,
           'program_cost', CASE WHEN public.access_can('supplier_costs.view') THEN c.program_cost END,
           'valid_from', o.valid_from, 'valid_to', o.valid_to, 'details', o.details, 'program', o.program,
           'notes', o.notes, 'is_active', o.is_active) ORDER BY o.kind, o.valid_from NULLS LAST, o.title), '[]')
  FROM public.service_offers o
  JOIN public.parties p ON p.id = o.supplier_party_id
  LEFT JOIN public.service_offer_costs c ON c.offer_id = o.id
  WHERE (_kind IS NULL OR _kind = '' OR o.kind = _kind)
    AND (coalesce(_all, false) OR o.is_active)
    AND (_on IS NULL OR o.program <> '{}' OR ((o.valid_from IS NULL OR o.valid_from <= _on) AND (o.valid_to IS NULL OR o.valid_to >= _on)))
    AND (coalesce(_q, '') = '' OR o.title ILIKE '%' || _q || '%' OR p.name ILIKE '%' || _q || '%'
         OR o.details::text ILIKE '%' || _q || '%' OR o.program::text ILIKE '%' || _q || '%')
$$;

/** Price of booking a program: _sel = {option (0-based), rooms:{double, triple, quad} (people), children, infants}. */
CREATE OR REPLACE FUNCTION ops_private.program_price(_offer uuid, _sel jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.service_offers; pc jsonb; opt jsonb; copt jsonb; i int; k text; n int; sell numeric := 0; cost numeric := 0;
        persons int := 0; parts text[] := '{}'; lbl text;
BEGIN
  SELECT * INTO o FROM public.service_offers WHERE id = _offer;
  SELECT program_cost INTO pc FROM public.service_offer_costs WHERE offer_id = _offer;
  IF o.id IS NULL OR o.program = '{}' THEN RAISE EXCEPTION 'البرنامج غير موجود' USING ERRCODE = 'P0002'; END IF;
  i := coalesce((_sel->>'option')::int, 0);
  opt := o.program->'options'->i;
  copt := pc->'options'->i;
  IF opt IS NULL THEN RAISE EXCEPTION 'اختار فنادق البرنامج' USING ERRCODE = '22023'; END IF;
  FOREACH k IN ARRAY ARRAY['double', 'triple', 'quad'] LOOP
    n := coalesce((_sel->'rooms'->>k)::int, 0);
    CONTINUE WHEN n = 0;
    IF n < 0 OR n > 500 THEN RAISE EXCEPTION 'العدد غير صحيح' USING ERRCODE = '22023'; END IF;
    IF opt->'prices'->>k IS NULL THEN
      RAISE EXCEPTION 'الغرفة «%» مش متاحة في الاختيار ده', CASE k WHEN 'double' THEN 'ثنائي' WHEN 'triple' THEN 'ثلاثي' ELSE 'رباعي' END
        USING ERRCODE = '23514';
    END IF;
    sell := sell + n * (opt->'prices'->>k)::numeric;
    cost := cost + n * coalesce((copt->>k)::numeric, 0);
    persons := persons + n;
    parts := parts || (n || ' ' || CASE k WHEN 'double' THEN 'ثنائي' WHEN 'triple' THEN 'ثلاثي' ELSE 'رباعي' END);
  END LOOP;
  n := coalesce((_sel->>'children')::int, 0);
  IF n > 0 THEN
    IF o.program->>'child_price' IS NULL THEN RAISE EXCEPTION 'البرنامج مالوش سعر طفل' USING ERRCODE = '23514'; END IF;
    sell := sell + n * (o.program->>'child_price')::numeric; cost := cost + n * coalesce((pc->>'child')::numeric, 0);
    persons := persons + n; parts := parts || (n || ' طفل');
  END IF;
  n := coalesce((_sel->>'infants')::int, 0);
  IF n > 0 THEN
    IF o.program->>'infant_price' IS NULL THEN RAISE EXCEPTION 'البرنامج مالوش سعر رضيع' USING ERRCODE = '23514'; END IF;
    sell := sell + n * (o.program->>'infant_price')::numeric; cost := cost + n * coalesce((pc->>'infant')::numeric, 0);
    persons := persons + n; parts := parts || (n || ' رضيع');
  END IF;
  IF persons = 0 THEN RAISE EXCEPTION 'اختار عدد الأفراد في كل غرفة' USING ERRCODE = '22023'; END IF;
  lbl := coalesce(nullif(opt->>'name', ''), 'اختيار ' || (i + 1));
  RETURN jsonb_build_object('sell', sell, 'cost', cost, 'persons', persons, 'option', lbl,
                            'rooms', array_to_string(parts, ' + '),
                            'stays', (SELECT string_agg(s->>'city' || ' ' || (s->>'nights') || ' ليالي — ' || (s->>'hotel'), ' · ')
                                        FROM jsonb_array_elements(opt->'stays') s));
END $$;

REVOKE ALL ON FUNCTION ops_private.program_num(jsonb, text), ops_private.program_clean(jsonb),
  ops_private.program_cost_clean(jsonb, jsonb), ops_private.program_price(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.program_num(jsonb, text), ops_private.program_clean(jsonb),
  ops_private.program_cost_clean(jsonb, jsonb), ops_private.program_price(uuid, jsonb) TO authenticated, service_role;

-- booking a program: price from the chosen option and people per room
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  patched := replace(src,
    $q$          mult := CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END;
          cost := coalesce(off.offer_cost, 0) * mult;
          IF sell IS NULL THEN$q$,
    $q$          mult := CASE WHEN off.pricing = 'person' THEN persons ELSE 1 END;
          cost := coalesce(off.offer_cost, 0) * mult;
          IF off.program <> '{}' THEN
            pp := ops_private.program_price(off.id, coalesce(ln->'program', '{}'));
            IF (pp->>'persons')::int <> persons THEN
              RAISE EXCEPTION 'عدد الأسماء (%) لازم يساوي عدد الأفراد في الغرف (%)', persons, pp->>'persons' USING ERRCODE = '22023';
            END IF;
            cost := (pp->>'cost')::numeric;
            sell := coalesce(sell, (pp->>'sell')::numeric);
            det := det || jsonb_build_object('option', pp->>'option', 'rooms', pp->>'rooms', 'stays', coalesce(pp->>'stays', ''),
                                             'program', off.title);
          ELSIF sell IS NULL THEN$q$);
  patched := replace(patched, 'det jsonb; ttl text;', 'det jsonb; pp jsonb; ttl text;');
  IF patched = src OR patched NOT LIKE '%pp jsonb%' THEN RAISE EXCEPTION 'patch failed: ub_create'; END IF;
  EXECUTE patched;
END $$;
