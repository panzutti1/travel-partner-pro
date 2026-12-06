-- «اعمل مقاصة» on everything owed both ways (owner 2026-12-06). Rollback-only: the final RAISE undoes everything.
-- Takes the first party that is customer AND supplier with something to offset.
DO $t$
DECLARE p uuid; cur text; room jsonb; r jsonb; k uuid := gen_random_uuid(); net0 numeric; net1 numeric; e text;
BEGIN
  PERFORM set_config('request.jwt.claims',
    json_build_object('sub', 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2', 'role', 'authenticated')::text, true);
  SELECT x.id, y->>'currency', y INTO p, cur, room
    FROM public.parties x CROSS JOIN LATERAL jsonb_array_elements(ops_private.party_offset_rooms(x.id)) y
   WHERE x.is_customer AND x.is_supplier AND (y->>'room')::numeric > 0 LIMIT 1;
  IF p IS NULL THEN RAISE EXCEPTION 'SKIP: nothing to offset'; END IF;
  SELECT fin_private.account_balance(id) INTO net0 FROM public.cash_accounts WHERE code = 'NET-' || cur;
  BEGIN PERFORM ops_private.party_offset(gen_random_uuid(), p, cur, (room->>'room')::numeric + 1, 'زيادة'); EXCEPTION WHEN others THEN e := SQLERRM; END;
  IF e IS NULL THEN RAISE EXCEPTION 'more than the room was allowed'; END IF;
  r := ops_private.party_offset(k, p, cur, (room->>'room')::numeric, 'اختبار المقاصة');
  IF (ops_private.party_offset(k, p, cur, (room->>'room')::numeric, 'اختبار المقاصة')->>'replayed')::boolean IS NOT TRUE THEN
    RAISE EXCEPTION 'retry booked twice';
  END IF;
  SELECT fin_private.account_balance(id) INTO net1 FROM public.cash_accounts WHERE code = 'NET-' || cur;
  IF net1 IS DISTINCT FROM net0 THEN RAISE EXCEPTION 'NET moved % → %', net0, net1; END IF;
  IF (ops_private.party_offset_room(p, cur)->>'room')::numeric > 0.005 THEN RAISE EXCEPTION 'room left after a full offset'; END IF;
  RAISE EXCEPTION 'OK: % % offset by % (rolled back)', room->>'room', cur, r->>'ref';
END $t$;
