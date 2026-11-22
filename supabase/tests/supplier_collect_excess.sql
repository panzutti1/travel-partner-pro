-- The part a customer pays the supplier above his cost shows on the supplier statement / profile before check-in,
-- and at check-in it comes off what we owe him on his other bookings (netting). Rollback-only on R26-00759; ends with R:.
DO $$
DECLARE rid uuid; sup uuid; s jsonb; b jsonb; p jsonb; out text := ''; od0 numeric; od1 numeric;
BEGIN
  PERFORM set_config('request.jwt.claims','{"sub":"bb05656c-e8fd-46cb-ad56-10e4164d2dc2","role":"authenticated"}',true);
  PERFORM set_config('request.jwt.claim.sub','bb05656c-e8fd-46cb-ad56-10e4164d2dc2',true);
  SELECT id INTO rid FROM reservations WHERE ref = 'R26-00759';
  sup := ops_private.pay_supplier(rid);
  s := ops_private.party_statement_detail(sup, 'supplier', 'EGP', NULL, NULL);
  SELECT x INTO b FROM jsonb_array_elements(s->'bookings') x WHERE x->>'ref' = 'R26-00759';
  out := out || E'\nBEFORE CHECK-IN supplier statement: cost ' || (b->>'amount') || ' collected ' || (b->>'at_supplier') || ' extra ' || (b->>'at_supplier_extra');
  out := out || E'\n  note: ' || (SELECT x->>'notes' FROM jsonb_array_elements(s->'moves') x WHERE x->>'id' = 'plan-' || rid);
  out := out || E'\n  ledger line for it: ' || (SELECT payment::text FROM fin_private.statement_entries(sup, 'supplier', 'EGP') e WHERE e.ref = 'R26-00759' AND e.typ = 'direct_payment');
  p := ops_private.supplier_profile(sup);
  SELECT x INTO b FROM jsonb_array_elements(p->'bookings') x WHERE x->>'ref' = 'R26-00759';
  out := out || E'\n  profile booking: at_supplier ' || (b->>'at_supplier') || ' extra ' || (b->>'at_supplier_extra');
  out := out || E'\n  profile summary: ' || (p->'collect_direct')::text;
  -- check-in day: what is recorded
  SELECT coalesce(sum(o.owed),0) INTO od0 FROM ops_private.supplier_open_dues(sup, 'EGP') o WHERE o.reservation_id <> rid;
  PERFORM ops_private.pay_hotel_part(rid);
  SELECT coalesce(sum(o.owed),0) INTO od1 FROM ops_private.supplier_open_dues(sup, 'EGP') o WHERE o.reservation_id <> rid;
  out := out || E'\nAFTER CHECK-IN: supplier paid on it ' || fin_private.sup_paid(rid, sup, 'EGP') || ', what we owe him on other bookings −' || (od0 - od1);
  out := out || E'\n  event: ' || (SELECT details::text FROM reservation_events WHERE reservation_id = rid AND event = 'supplier_collected' ORDER BY created_at DESC LIMIT 1);
  p := ops_private.supplier_profile(sup);
  SELECT x INTO b FROM jsonb_array_elements(p->'bookings') x WHERE x->>'ref' = 'R26-00759';
  out := out || E'\n  profile booking: collected_extra ' || (b->>'collected_extra') || ' | summary ' || (p->'collect_direct')::text;
  RAISE EXCEPTION 'R:%', out;
END $$;
