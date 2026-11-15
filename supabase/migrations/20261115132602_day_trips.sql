-- Day trips («رحلات اليوم») as a new service kind, booked the way Umrah programs are:
--  • our own trips: contracting saves a ready program in the offers catalog (kind 'daytrip'):
--    category, destination, times, meeting point, run days, seats per day, includes / excludes,
--    pickup points and one or more options (e.g. «بدون نقل» / «شامل النقل»), each priced per adult /
--    child / infant, or one price for the whole booking (private boat or car). Costs mirror the
--    prices in service_offer_costs.program_cost (hidden from the booking team).
--  • another company's trip: the booking team picks a trip company (a service supplier with
--    'daytrip' services = the trip types it runs) and types the price — an outside service.
-- A full day is refused unless the user may approve reservations (reservations.approve).
-- No vehicles / drivers / guides here — just the program, its price and what it includes.

-- 1) the new kind everywhere kinds are listed
ALTER TABLE public.service_offers DROP CONSTRAINT service_offers_kind_check;
ALTER TABLE public.service_offers ADD CONSTRAINT service_offers_kind_check
  CHECK (kind = ANY (ARRAY['flight','hajj','umrah','visa','transport','daytrip','other']));
ALTER TABLE public.supplier_services DROP CONSTRAINT supplier_services_kind_check;
ALTER TABLE public.supplier_services ADD CONSTRAINT supplier_services_kind_check
  CHECK (kind = ANY (ARRAY['flight','hajj','umrah','visa','transport','daytrip','other']));
ALTER TABLE public.reservation_extras DROP CONSTRAINT reservation_extras_service_kind_check;
ALTER TABLE public.reservation_extras ADD CONSTRAINT reservation_extras_service_kind_check
  CHECK (service_kind IS NULL OR service_kind = ANY (ARRAY['flight','hajj','umrah','visa','transport','hotel','daytrip','other']));
ALTER TABLE public.service_requirements DROP CONSTRAINT service_requirements_kind_check;
ALTER TABLE public.service_requirements ADD CONSTRAINT service_requirements_kind_check
  CHECK (kind = ANY (ARRAY['hotel','flight','visa','transport','umrah','hajj','daytrip','other']));
ALTER TABLE public.parties DROP CONSTRAINT parties_supplier_types_valid;
ALTER TABLE public.parties ADD CONSTRAINT parties_supplier_types_valid
  CHECK (supplier_types <@ ARRAY['hotel','transport','agency','flight','hajj','umrah','visa','daytrip','other']);

DO $$
DECLARE f text; src text; patched text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.svc_validate(text,jsonb,numeric,numeric)',
                           'ops_private.req_save(jsonb,jsonb)',
                           'ops_private.res_requirements(uuid)',
                           'ops_private.staff_pay_save(uuid,numeric,numeric,numeric,jsonb,boolean,text)'] LOOP
    src := pg_get_functiondef(f::regprocedure);
    patched := replace(replace(replace(src,
      $q$('flight','hajj','umrah','visa','transport','hotel','other')$q$, $q$('flight','hajj','umrah','visa','transport','hotel','daytrip','other')$q$),
      $q$('hotel','flight','visa','transport','umrah','hajj','other')$q$, $q$('hotel','flight','visa','transport','umrah','hajj','daytrip','other')$q$),
      $q$('hotel', 'flight', 'visa', 'umrah', 'hajj', 'transport', 'transfer', 'other')$q$,
      $q$('hotel', 'flight', 'visa', 'umrah', 'hajj', 'transport', 'transfer', 'daytrip', 'other')$q$);
    IF patched = src THEN RAISE EXCEPTION 'patch failed: %', f; END IF;
    EXECUTE patched;
  END LOOP;
END $$;

-- a day trip's voucher is a tour voucher
CREATE OR REPLACE FUNCTION ops_private.voucher_kind_for(_reservation uuid)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $function$
  SELECT CASE WHEN b.kind = 'hotel' OR e.service_kind = 'hotel' THEN 'hotel'
              WHEN e.service_kind = 'transport' THEN 'transport'
              WHEN e.service_kind = 'transfer' THEN 'transfer'
              WHEN e.service_kind = 'daytrip' THEN 'tour'
              ELSE 'service' END
  FROM public.hotel_bookings b LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  WHERE b.reservation_id = _reservation
$function$;

-- 2) the trip program
/** Cleans a trip: {category, destination, start_time, end_time, meeting_point, days[] (ISO 1..7, empty =
    every day), capacity (seats per day, null = open), child_age, includes[], excludes[], notes,
    pickups:[{name, time}], options:[{name, per: person|booking, transport, prices:{adult, child, infant, group}}]}. */
CREATE OR REPLACE FUNCTION ops_private.trip_clean(_p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE o jsonb; opts jsonb := '[]'; prices jsonb; k text; n numeric; i int := 0; per text; pk jsonb := '[]'; x jsonb;
        cap numeric; days jsonb;
BEGIN
  IF _p IS NULL OR jsonb_typeof(_p) <> 'object' THEN RETURN '{}'; END IF;
  IF jsonb_typeof(_p->'options') <> 'array' OR jsonb_array_length(_p->'options') = 0 THEN
    RAISE EXCEPTION 'أضف اختيار واحد على الأقل للرحلة (بسعره)' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(_p->'options') > 10 THEN RAISE EXCEPTION 'اختيارات الرحلة كتير (10 بالكتير)' USING ERRCODE = '22023'; END IF;
  FOR o IN SELECT value FROM jsonb_array_elements(_p->'options') LOOP
    i := i + 1;
    per := CASE WHEN o->>'per' = 'booking' THEN 'booking' ELSE 'person' END;
    prices := '{}';
    FOREACH k IN ARRAY CASE WHEN per = 'booking' THEN ARRAY['group'] ELSE ARRAY['adult', 'child', 'infant'] END LOOP
      n := ops_private.program_num(o->'prices'->k, 'السعر');
      IF n IS NOT NULL AND (n > 0 OR k = 'infant') THEN prices := prices || jsonb_build_object(k, n); END IF;
    END LOOP;
    IF per = 'person' AND NOT prices ? 'adult' THEN
      RAISE EXCEPTION 'اختيار %: اكتب سعر الفرد الكبير', i USING ERRCODE = '22023';
    END IF;
    IF per = 'booking' AND NOT prices ? 'group' THEN
      RAISE EXCEPTION 'اختيار %: اكتب سعر الحجز كله', i USING ERRCODE = '22023';
    END IF;
    opts := opts || jsonb_build_array(jsonb_build_object(
      'name', left(btrim(coalesce(o->>'name', '')), 120), 'per', per,
      'transport', coalesce((o->>'transport')::boolean, false), 'prices', prices));
  END LOOP;
  FOR x IN SELECT value FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_p->'pickups') = 'array' THEN _p->'pickups' ELSE '[]' END) LOOP
    CONTINUE WHEN btrim(coalesce(x->>'name', '')) = '';
    pk := pk || jsonb_build_array(jsonb_build_object('name', left(btrim(x->>'name'), 120),
                                                     'time', left(btrim(coalesce(x->>'time', '')), 20)));
  END LOOP;
  IF jsonb_array_length(pk) > 30 THEN RAISE EXCEPTION 'نقط التجمع كتير (30 بالكتير)' USING ERRCODE = '22023'; END IF;
  cap := ops_private.program_num(_p->'capacity', 'عدد الأماكن');
  IF cap IS NOT NULL AND (cap < 1 OR cap > 5000 OR cap <> trunc(cap)) THEN
    RAISE EXCEPTION 'عدد الأماكن في اليوم غير صحيح' USING ERRCODE = '22023';
  END IF;
  SELECT coalesce(jsonb_agg(DISTINCT d ORDER BY d), '[]') INTO days
    FROM (SELECT (x2 #>> '{}')::int d FROM jsonb_array_elements(CASE WHEN jsonb_typeof(_p->'days') = 'array' THEN _p->'days' ELSE '[]' END) x2
           WHERE (x2 #>> '{}') ~ '^[1-7]$') q;
  RETURN jsonb_build_object(
    'category', left(btrim(coalesce(_p->>'category', '')), 60),
    'destination', left(btrim(coalesce(_p->>'destination', '')), 120),
    'start_time', left(btrim(coalesce(_p->>'start_time', '')), 20),
    'end_time', left(btrim(coalesce(_p->>'end_time', '')), 20),
    'meeting_point', left(btrim(coalesce(_p->>'meeting_point', '')), 200),
    'days', days,
    'capacity', cap::int,
    'child_age', left(btrim(coalesce(_p->>'child_age', '')), 60),
    'notes', left(coalesce(_p->>'notes', ''), 2000),
    'includes', coalesce((SELECT jsonb_agg(left(btrim(y), 80)) FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(_p->'includes') = 'array' THEN _p->'includes' ELSE '[]' END) y WHERE btrim(y) <> ''), '[]'),
    'excludes', coalesce((SELECT jsonb_agg(left(btrim(y), 80)) FROM jsonb_array_elements_text(
                  CASE WHEN jsonb_typeof(_p->'excludes') = 'array' THEN _p->'excludes' ELSE '[]' END) y WHERE btrim(y) <> ''), '[]'),
    'pickups', pk,
    'options', opts);
END $$;

/** Costs of a cleaned trip: {options:[{adult, child, infant, group}]}; each ≤ its price. */
CREATE OR REPLACE FUNCTION ops_private.trip_cost_clean(_c jsonb, _p jsonb)
RETURNS jsonb LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
DECLARE opts jsonb := '[]'; i int; k text; n numeric; sp numeric; rw jsonb; c jsonb;
BEGIN
  IF _p IS NULL OR _p = '{}' THEN RETURN '{}'; END IF;
  FOR i IN 0 .. jsonb_array_length(_p->'options') - 1 LOOP
    rw := '{}';
    c := CASE WHEN jsonb_typeof(_c->'options') = 'array' THEN _c->'options'->i ELSE NULL END;
    FOR k IN SELECT jsonb_object_keys(_p->'options'->i->'prices') LOOP
      sp := (_p->'options'->i->'prices'->>k)::numeric;
      n := ops_private.program_num(c->k, 'التكلفة');
      IF n IS NULL AND sp > 0 THEN
        RAISE EXCEPTION 'اختيار %: اكتب التكلفة لكل سعر', i + 1 USING ERRCODE = '22023';
      END IF;
      n := coalesce(n, 0);
      IF n > sp THEN RAISE EXCEPTION 'اختيار %: التكلفة أعلى من سعر البيع', i + 1 USING ERRCODE = '23514'; END IF;
      rw := rw || jsonb_build_object(k, n);
    END LOOP;
    opts := opts || jsonb_build_array(rw);
  END LOOP;
  RETURN jsonb_build_object('options', opts);
END $$;

/** Seats already taken on a trip day (live bookings of that offer on that date). */
CREATE OR REPLACE FUNCTION ops_private.trip_taken(_offer uuid, _date date)
RETURNS int LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(sum(e.persons), 0)::int
  FROM public.reservation_extras e
  JOIN public.reservations r ON r.id = e.reservation_id
  WHERE e.service_kind = 'daytrip' AND e.details->>'offer_id' = _offer::text AND e.service_date = _date
    AND e.status NOT IN ('cancelled', 'no_show') AND r.status NOT IN ('cancelled', 'no_show')
$$;

/** Price of booking a trip on a day: _sel = {option (0-based), adults, children, infants, pickup}.
    Checks the run days and the seats of that day (a full day needs reservations.approve). */
CREATE OR REPLACE FUNCTION ops_private.trip_price(_offer uuid, _sel jsonb, _date date)
RETURNS jsonb LANGUAGE plpgsql VOLATILE SECURITY DEFINER SET search_path = public AS $$
DECLARE o public.service_offers; pc jsonb; opt jsonb; copt jsonb; i int; k text; n int; sell numeric := 0; cost numeric := 0;
        persons int := 0; parts text[] := '{}'; lbl text; cap int; taken int; pk text := btrim(coalesce(_sel->>'pickup', ''));
        ptime text := ''; pkey text;
BEGIN
  SELECT * INTO o FROM public.service_offers WHERE id = _offer;
  SELECT program_cost INTO pc FROM public.service_offer_costs WHERE offer_id = _offer;
  IF o.id IS NULL OR o.kind <> 'daytrip' OR o.program = '{}' THEN RAISE EXCEPTION 'الرحلة غير موجودة' USING ERRCODE = 'P0002'; END IF;
  i := coalesce((_sel->>'option')::int, 0);
  opt := o.program->'options'->i;
  copt := pc->'options'->i;
  IF opt IS NULL THEN RAISE EXCEPTION 'اختار نوع الرحلة' USING ERRCODE = '22023'; END IF;
  FOREACH k IN ARRAY ARRAY['adults', 'children', 'infants'] LOOP
    n := coalesce((_sel->>k)::int, 0);
    IF n < 0 OR n > 500 THEN RAISE EXCEPTION 'العدد غير صحيح' USING ERRCODE = '22023'; END IF;
    CONTINUE WHEN n = 0;
    persons := persons + n;
    parts := parts || (n || ' ' || CASE k WHEN 'adults' THEN 'كبار' WHEN 'children' THEN 'طفل' ELSE 'رضيع' END);
    IF opt->>'per' = 'person' THEN
      pkey := CASE k WHEN 'adults' THEN 'adult' WHEN 'children' THEN 'child' ELSE 'infant' END;
      IF opt->'prices'->>pkey IS NULL THEN
        RAISE EXCEPTION 'الاختيار ده مالوش سعر %', CASE k WHEN 'adults' THEN 'كبار' WHEN 'children' THEN 'طفل' ELSE 'رضيع' END
          USING ERRCODE = '23514';
      END IF;
      sell := sell + n * (opt->'prices'->>pkey)::numeric;
      cost := cost + n * coalesce((copt->>pkey)::numeric, 0);
    END IF;
  END LOOP;
  IF persons = 0 THEN RAISE EXCEPTION 'اختار عدد الأفراد في الرحلة' USING ERRCODE = '22023'; END IF;
  IF opt->>'per' = 'booking' THEN
    sell := (opt->'prices'->>'group')::numeric;
    cost := coalesce((copt->>'group')::numeric, 0);
  END IF;
  IF _date IS NULL THEN RAISE EXCEPTION 'حدد يوم الرحلة' USING ERRCODE = '22023'; END IF;
  IF jsonb_array_length(coalesce(o.program->'days', '[]')) > 0
     AND NOT (o.program->'days') @> to_jsonb(extract(isodow FROM _date)::int) THEN
    RAISE EXCEPTION 'الرحلة «%» مش بتطلع يوم %', o.title,
      (ARRAY['الاتنين','التلات','الأربع','الخميس','الجمعة','السبت','الحد'])[extract(isodow FROM _date)::int]
      USING ERRCODE = '23514';
  END IF;
  cap := (o.program->>'capacity')::int;
  IF cap IS NOT NULL THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(_offer::text || _date::text, 11));
    taken := ops_private.trip_taken(_offer, _date);
    IF taken + persons > cap AND NOT public.access_can('reservations.approve') THEN
      RAISE EXCEPTION 'رحلة «%» يوم % كاملة (فاضل % من %) — محتاجة موافقة مدير الحجوزات', o.title, _date,
        greatest(cap - taken, 0), cap USING ERRCODE = '23514';
    END IF;
  END IF;
  IF pk <> '' THEN
    SELECT coalesce(x->>'time', '') INTO ptime FROM jsonb_array_elements(o.program->'pickups') x WHERE x->>'name' = pk LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'نقطة التجمع «%» مش في الرحلة', pk USING ERRCODE = '23514'; END IF;
  END IF;
  lbl := coalesce(nullif(opt->>'name', ''), 'اختيار ' || (i + 1));
  RETURN jsonb_build_object('sell', sell, 'cost', cost, 'persons', persons, 'option', lbl,
                            'pax', array_to_string(parts, ' + '), 'pickup', pk, 'pickup_time', ptime,
                            'per', opt->>'per');
END $$;

/** Seats of a trip day for the booking page: {capacity, taken, left} (capacity null = open). */
CREATE OR REPLACE FUNCTION ops_private.trip_seats(_offer uuid, _date date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE cap int; t int;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT (program->>'capacity')::int INTO cap FROM public.service_offers WHERE id = _offer AND kind = 'daytrip';
  t := ops_private.trip_taken(_offer, _date);
  RETURN jsonb_build_object('capacity', cap, 'taken', t, 'left', CASE WHEN cap IS NULL THEN NULL ELSE greatest(cap - t, 0) END);
END $$;

CREATE OR REPLACE FUNCTION public.daytrip_seats(_offer uuid, _date date)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.trip_seats(_offer, _date) $$;

REVOKE ALL ON FUNCTION ops_private.trip_clean(jsonb), ops_private.trip_cost_clean(jsonb, jsonb),
  ops_private.trip_taken(uuid, date), ops_private.trip_price(uuid, jsonb, date), ops_private.trip_seats(uuid, date),
  public.daytrip_seats(uuid, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.trip_clean(jsonb), ops_private.trip_cost_clean(jsonb, jsonb),
  ops_private.trip_taken(uuid, date), ops_private.trip_price(uuid, jsonb, date), ops_private.trip_seats(uuid, date),
  public.daytrip_seats(uuid, date) TO authenticated, service_role;

-- 3) saving a trip offer, and booking it
DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.offer_save(jsonb)'::regprocedure);
  patched := replace(src, $q$k NOT IN ('flight','hajj','umrah','visa','transport','other')$q$,
                          $q$k NOT IN ('flight','hajj','umrah','visa','transport','daytrip','other')$q$);
  patched := replace(patched,
    $q$    pr := 'person'; mn := NULL;
  END IF;$q$,
    $q$    pr := 'person'; mn := NULL;
  ELSIF k = 'daytrip' AND jsonb_typeof(_o->'program') = 'object' AND _o->'program' <> '{}' THEN
    prog := ops_private.trip_clean(_o->'program');
    pcost := ops_private.trip_cost_clean(coalesce(_o->'program_cost', '{}'), prog);
    -- the card's «from» price: the cheapest adult (or whole booking) price
    SELECT min(coalesce(o->'prices'->>'adult', o->'prices'->>'group')::numeric) INTO sell FROM jsonb_array_elements(prog->'options') o;
    SELECT min(coalesce(o->>'adult', o->>'group')::numeric) INTO cost FROM jsonb_array_elements(pcost->'options') o;
    cost := least(coalesce(cost, 0), sell);
    pr := 'person'; mn := NULL;
  END IF;$q$);
  IF patched = src OR patched NOT LIKE '%trip_clean%' OR patched NOT LIKE '%''daytrip'',''other''%' THEN
    RAISE EXCEPTION 'patch failed: offer_save';
  END IF;
  EXECUTE patched;

  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  patched := replace(src,
    $q$          IF off.program <> '{}' THEN
            pp := ops_private.program_price(off.id, coalesce(ln->'program', '{}'));$q$,
    $q$          IF off.kind = 'daytrip' AND off.program <> '{}' THEN
            pp := ops_private.trip_price(off.id, coalesce(ln->'trip', '{}'), sdate);
            -- names are optional on a day trip: the head count comes from the pick
            persons := (pp->>'persons')::int;
            names := ARRAY(SELECT x FROM unnest(names) x WHERE btrim(x) <> '');
            cost := (pp->>'cost')::numeric;
            sell := coalesce(sell, (pp->>'sell')::numeric);
            IF sell < cost THEN RAISE EXCEPTION 'سعر البيع أقل من تكلفة الرحلة' USING ERRCODE = '23514'; END IF;
            det := det || jsonb_build_object('option', pp->>'option', 'pax', pp->>'pax', 'pickup', pp->>'pickup',
                                             'pickup_time', pp->>'pickup_time', 'trip', off.title,
                                             'destination', coalesce(off.program->>'destination', ''),
                                             'start_time', coalesce(off.program->>'start_time', ''),
                                             'meeting_point', coalesce(off.program->>'meeting_point', ''),
                                             'adults', coalesce(ln->'trip'->>'adults', '0'),
                                             'children', coalesce(ln->'trip'->>'children', '0'),
                                             'infants', coalesce(ln->'trip'->>'infants', '0'));
          ELSIF off.program <> '{}' THEN
            pp := ops_private.program_price(off.id, coalesce(ln->'program', '{}'));$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: ub_create'; END IF;
  EXECUTE patched;
END $$;
