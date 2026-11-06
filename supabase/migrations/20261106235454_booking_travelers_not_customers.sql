-- «حجز جديد»: travellers are not customers. Until now every traveller typed in a booking became an
-- individual customer (party + contact) and needed a phone. Now:
--   * a traveller with the booking customer's name is linked to that customer;
--   * otherwise only an existing customer with the same name AND phone is linked; nobody new is created;
--   * the phone is optional (if typed it must look like a phone);
--   * seats / tickets may stay without names: with no name at all the first traveller's goes on seat 1.
-- The booking customer is unchanged (a new individual customer still needs a name and a phone).

/** The customer a traveller is (or NULL): never creates one. */
CREATE OR REPLACE FUNCTION ops_private.ub_traveler(_name text, _phone text, _customer uuid)
RETURNS uuid LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE nm text := btrim(coalesce(_name, '')); digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g');
        pid uuid;
BEGIN
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب اسم كل مسافر' USING ERRCODE = '23514'; END IF;
  IF digits <> '' AND length(digits) < 7 THEN
    RAISE EXCEPTION 'رقم تليفون المسافر «%» مش مظبوط (أو سيبه فاضي)', nm USING ERRCODE = '23514';
  END IF;
  IF _customer IS NOT NULL AND EXISTS (SELECT 1 FROM public.parties WHERE id = _customer AND name_key = public.md_name_key(nm)) THEN
    RETURN _customer;
  END IF;
  IF digits = '' THEN RETURN NULL; END IF;
  SELECT p.id INTO pid FROM public.parties p JOIN public.party_contacts c ON c.party_id = p.id
   WHERE p.is_customer AND p.status = 'active' AND regexp_replace(c.phone, '\D', '', 'g') = digits
     AND p.name_key = public.md_name_key(nm)
   ORDER BY p.created_at LIMIT 1;
  RETURN pid;
END $$;
REVOKE ALL ON FUNCTION ops_private.ub_traveler(text, text, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ub_traveler(text, text, uuid) TO authenticated, service_role;

DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  nw := replace(src, $a$pids := array_append(pids, ops_private.ub_person(pax->i->>'name', pax->i->>'phone', cur));$a$,
                     $a$pids := array_append(pids, ops_private.ub_traveler(pax->i->>'name', pax->i->>'phone', cust));$a$);
  nw := replace(nw, $a$pphones := array_append(pphones, left(btrim(pax->i->>'phone'), 40));$a$,
                    $a$pphones := array_append(pphones, left(btrim(coalesce(pax->i->>'phone', '')), 40));$a$);
  nw := replace(nw, $a$'اكتب المسافرين (الاسم والتليفون)'$a$, $a$'اكتب اسم مسافر واحد على الأقل'$a$);
  -- seats with no names at all: the first traveller's name on seat 1 (like a hotel room under one name)
  nw := replace(nw, $a$        persons := cardinality(names);
      END IF;$a$, $a$        persons := cardinality(names);
        IF persons > 0 AND NOT EXISTS (SELECT 1 FROM unnest(names) x WHERE x <> '') THEN
          names[1] := pnames[coalesce(members[1], 0) + 1];
        END IF;
      END IF;$a$);
  IF nw = src OR position('ub_traveler' in nw) = 0 OR position('coalesce(members[1], 0)' in nw) = 0
     OR position($a$coalesce(pax->i->>'phone', '')$a$ in nw) = 0 THEN
    RAISE EXCEPTION 'ub_create patch failed';
  END IF;
  EXECUTE nw;
END $patch$;
