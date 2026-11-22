-- rollback-only: party_net counts a planned collection at the supplier (net_expected = net + sup_planned + sup_planned_extra),
-- leaves net / sup_owed / nettable untouched, and hb_detail reads an outside hotel's dates from details. Raises R:ok.
DO $$
DECLARE n jsonb; c jsonb; pid uuid; rid uuid; d jsonb;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  FOR pid IN SELECT id FROM parties WHERE is_customer AND is_supplier LOOP
    n := ops_private.party_net(pid);
    FOR c IN SELECT * FROM jsonb_array_elements(n->'currencies') LOOP
      IF (c->>'net_expected')::numeric <> (c->>'net')::numeric + (c->>'sup_planned')::numeric + (c->>'sup_planned_extra')::numeric
        THEN RAISE EXCEPTION 'R:net_expected %', c; END IF;
      IF (c->>'sup_planned')::numeric > (c->>'sup_owed')::numeric + 0.005 THEN RAISE EXCEPTION 'R:planned above owed %', c; END IF;
    END LOOP;
  END LOOP;
  -- outside hotel: entry / exit / nights come from details
  FOR rid IN SELECT b.reservation_id FROM hotel_bookings b JOIN reservation_extras e ON e.id = b.extra_id
              WHERE e.service_kind = 'hotel' AND e.details ? 'check_out' LOOP
    d := ops_private.hb_detail(rid);
    IF (d->>'check_out')::date <> (SELECT (e.details->>'check_out')::date FROM hotel_bookings b JOIN reservation_extras e ON e.id = b.extra_id WHERE b.reservation_id = rid)
      THEN RAISE EXCEPTION 'R:dates %', rid; END IF;
  END LOOP;
  RAISE EXCEPTION 'R:ok';
END $$;
