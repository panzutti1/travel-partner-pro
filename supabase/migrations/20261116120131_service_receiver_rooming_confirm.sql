-- «إنشاء حجز»: مستلم الخدمة + أفراد بدون أسماء، تسكين اختياري لكل غرفة، تأكيد المورد من الأول، سبب الخصم.
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 80); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS party_size jsonb;
COMMENT ON COLUMN public.reservations.party_size IS 'Head count typed at booking when some people have no name: {adults, children, ages}';

DO $do$
DECLARE src text; out text;
BEGIN
  -- 1) ub_addons: a reason under each discount
  src := pg_get_functiondef('ops_private.ub_addons'::regproc);
  out := pg_temp.rep(src, $a$  IF cd < 0 OR sd < 0 THEN RAISE EXCEPTION 'الخصم مينفعش يبقى بالسالب' USING ERRCODE = '22023'; END IF;$a$,
    $a$  IF cd < 0 OR sd < 0 THEN RAISE EXCEPTION 'الخصم مينفعش يبقى بالسالب' USING ERRCODE = '22023'; END IF;
  cr := CASE WHEN cd > 0 THEN left(btrim(coalesce(_a->>'customer_discount_reason', '')), 300) ELSE '' END;
  sr := CASE WHEN sd > 0 THEN left(btrim(coalesce(_a->>'supplier_discount_reason', '')), 300) ELSE '' END;$a$);
  out := pg_temp.rep(out, $a$        cd numeric; sd numeric;$a$, $a$        cd numeric; sd numeric; cr text; sr text;$a$);
  out := pg_temp.rep(out, $a$'customer_discount', cd, 'supplier_discount', sd, 'sell_delta'$a$,
                      $a$'customer_discount', cd, 'supplier_discount', sd, 'customer_discount_reason', cr, 'supplier_discount_reason', sr, 'sell_delta'$a$);
  out := pg_temp.rep(out, $a$FROM jsonb_array_elements(ex) e), 'customer_discount', cd),$a$,
                      $a$FROM jsonb_array_elements(ex) e), 'customer_discount', cd, 'customer_discount_reason', cr),$a$);
  out := pg_temp.rep(out, $a$FROM jsonb_array_elements(ex) e), 'supplier_discount', sd));$a$,
                      $a$FROM jsonb_array_elements(ex) e), 'supplier_discount', sd, 'supplier_discount_reason', sr));$a$);
  EXECUTE out;

  -- 2) ub_create
  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := src;
  out := pg_temp.rep(out, $a$rids uuid[] := '{}';$a$, $a$rids uuid[] := '{}'; rnotes text[]; ri jsonb; rcv text;$a$);
  -- unnamed people (the receiver's companions) count but get no traveller record
  out := pg_temp.rep(out, $a$    pids := array_append(pids, ops_private.ub_traveler(pax->i->>'name', pax->i->>'phone', cust));
    pnames := array_append(pnames, left(btrim(pax->i->>'name'), 120));$a$,
    $a$    pids := array_append(pids, CASE WHEN btrim(coalesce(pax->i->>'name', '')) = '' THEN NULL
                                    ELSE ops_private.ub_traveler(pax->i->>'name', pax->i->>'phone', cust) END);
    pnames := array_append(pnames, left(btrim(coalesce(pax->i->>'name', '')), 120));$a$);
  out := pg_temp.rep(out, $a$        names := '{}'; phones := '{}'; kids := '[]';$a$,
                      $a$        names := '{}'; phones := '{}'; kids := '[]'; rnotes := '{}';$a$);
  out := pg_temp.rep(out, $a$            ELSE
              nm := CASE WHEN nm = '' THEN pnames[idx + 1] ELSE nm || ' + ' || pnames[idx + 1] END;$a$,
                      $a$            ELSIF pnames[idx + 1] <> '' THEN
              nm := CASE WHEN nm = '' THEN pnames[idx + 1] ELSE nm || ' + ' || pnames[idx + 1] END;$a$);
  -- the optional rooming typed per room: name / phone / note for the hotel
  out := pg_temp.rep(out, $a$          kids := kids || jsonb_build_array(room_kids);
        END LOOP;$a$,
    $a$          kids := kids || jsonb_build_array(room_kids);
          ri := CASE WHEN jsonb_typeof(rm->'info') = 'array' THEN rm->'info'->(r - 1) END;
          IF jsonb_typeof(ri) <> 'object' THEN ri := '{}'; END IF;
          IF btrim(coalesce(ri->>'name', '')) <> '' THEN names[r] := left(btrim(ri->>'name'), 120); END IF;
          IF btrim(coalesce(ri->>'phone', '')) <> '' THEN
            IF length(regexp_replace(ri->>'phone', '\D', '', 'g')) < 7 THEN
              RAISE EXCEPTION 'رقم تليفون الغرفة % مش مظبوط (أو سيبه فاضي)', r USING ERRCODE = '23514';
            END IF;
            phones[r] := left(btrim(ri->>'phone'), 40);
          END IF;
          rnotes := array_append(rnotes, left(btrim(coalesce(ri->>'notes', '')), 300));
        END LOOP;$a$);
  out := pg_temp.rep(out, $a$'_phones', to_jsonb(phones), '_guests', rm->'guests'));$a$,
                      $a$'_phones', to_jsonb(phones), '_notes', to_jsonb(rnotes), '_guests', rm->'guests'));$a$);
  out := pg_temp.rep(out, $a$        UPDATE public.reservation_stay_rooms SET guest_phones = ARRAY(SELECT jsonb_array_elements_text(rm->'_phones'))$a$,
                      $a$        UPDATE public.reservation_stay_rooms SET guest_phones = ARRAY(SELECT jsonb_array_elements_text(rm->'_phones')),
                                                 guest_notes = ARRAY(SELECT jsonb_array_elements_text(rm->'_notes'))$a$);
  -- a service lists only the names typed (the head count still counts everybody)
  out := pg_temp.rep(out, $a$      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m);$a$,
                      $a$      names := ARRAY(SELECT pnames[m + 1] FROM unnest(members) m WHERE pnames[m + 1] <> '');$a$);
  -- the service receiver is the booking's lead guest; a line confirmed by the supplier is confirmed now
  out := pg_temp.rep(out, $a$  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;$a$,
    $a$  PERFORM ops_private.hb_direct_send(x, '') FROM unnest(rids) x;
  rcv := left(btrim(coalesce(_p->'receiver'->>'name', '')), 120);
  IF rcv <> '' THEN UPDATE public.reservations SET lead_guest = rcv WHERE id = ANY(rids); END IF;
  FOR i IN 1 .. cardinality(rids) LOOP
    ln := _p->'lines'->(i - 1);
    CONTINUE WHEN NOT (coalesce((ln->>'supplier_confirmed')::boolean, false)
                       OR btrim(coalesce(ln->>'confirmation_no', '')) <> '');
    IF EXISTS (SELECT 1 FROM public.hotel_bookings WHERE reservation_id = rids[i] AND stage = 'hotel_confirmation') THEN
      PERFORM ops_private.hb_hotel_confirm(rids[i], coalesce(ln->>'confirmation_no', ''));
    END IF;
  END LOOP;$a$);

  -- unnamed people have no guest row (a guest needs a name); the line keeps its real head count
  out := pg_temp.rep(out, $a$rcv text;$a$, $a$rcv text; lm int[];$a$);
  out := pg_temp.rep(out, $a$          FOREACH idx IN ARRAY ops_private.ub_ints(rm->'_guests'->(r - 1)) LOOP
            j := j + 1;$a$, $a$          FOREACH idx IN ARRAY ops_private.ub_ints(rm->'_guests'->(r - 1)) LOOP
            CONTINUE WHEN pnames[idx + 1] = '';
            j := j + 1;$a$);
  out := pg_temp.rep(out, $a$        CONTINUE WHEN idx = ANY(used);$a$, $a$        CONTINUE WHEN idx = ANY(used) OR pnames[idx + 1] = '';$a$);
  out := pg_temp.rep(out, $a$      FOREACH idx IN ARRAY members LOOP
        j := j + 1;$a$, $a$      FOREACH idx IN ARRAY members LOOP
        CONTINUE WHEN pnames[idx + 1] = '';
        j := j + 1;$a$);
  out := pg_temp.rep(out, $a$      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', 'hotel',$a$,
                          $a$      lm := used;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', 'hotel',$a$);
  out := pg_temp.rep(out, $a$      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', t, 'kind', kd,$a$,
                          $a$      lm := members;
      outj := outj || jsonb_build_array(jsonb_build_object('id', rid, 'ref', res->>'ref', 'type', t, 'kind', kd,$a$);
  out := pg_temp.rep(out, $a$    UPDATE public.reservations SET group_id = gid WHERE id = rid;$a$,
    $a$    IF EXISTS (SELECT 1 FROM unnest(lm) m WHERE pnames[m + 1] = '') THEN
      UPDATE public.reservations SET party_size = jsonb_build_object(
        'adults', (SELECT count(*) FROM unnest(lm) m WHERE ptypes[m + 1] = 'adult'),
        'children', (SELECT count(*) FROM unnest(lm) m WHERE ptypes[m + 1] = 'child'),
        'ages', (SELECT coalesce(jsonb_agg(pages[m + 1] ORDER BY pages[m + 1]), '[]') FROM unnest(lm) m WHERE ptypes[m + 1] = 'child'))
       WHERE id = rid;
    END IF;
    UPDATE public.reservations SET group_id = gid WHERE id = rid;$a$);
  EXECUTE out;

  -- 3) the voucher counts the party typed at booking (named or not)
  src := pg_get_functiondef('ops_private.voucher_data'::regproc);
  out := pg_temp.rep(src, $a$

  lead := coalesce(nullif(btrim(r.lead_guest), ''),$a$, $a$

  IF jsonb_typeof(r.party_size) = 'object' THEN
    ad := (r.party_size->>'adults')::int;
    ch := (r.party_size->>'children')::int;
    IF s.id IS NULL THEN ages := coalesce(r.party_size->'ages', '[]'); END IF;
  END IF;

  lead := coalesce(nullif(btrim(r.lead_guest), ''),$a$);
  EXECUTE out;
END $do$;
