-- Rollback-only, run with 20261207170000 in the same transaction before it is applied. R26-00029 (2026-12-07): 18,600 all
-- agreed at the hotel, nothing paid; the employee types 20,600 «دفع كام هناك» → closed, 2,000 his balance, NET-EGP stays 0.
BEGIN;
CREATE FUNCTION pg_temp.bal(_party uuid, _side text) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce((SELECT (j->>'net_balance')::numeric FROM fin_private.party_balances(_party) b,
                   jsonb_array_elements(to_jsonb(b)->_side) j WHERE j->>'currency' = 'EGP'), 0) $f$;
CREATE FUNCTION pg_temp.acc(_a uuid) RETURNS numeric LANGUAGE sql AS $f$
  SELECT coalesce(sum(direction * amount), 0) FROM public.fin_cash_movements WHERE cash_account_id = _a $f$;
DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; net uuid := '3b28693d-f594-4d45-a20c-38f6b27d0bf4';
  rr uuid; c uuid; s uuid; b0 numeric; s0 numeric; n0 numeric; pv jsonb; res jsonb; out text := '';
BEGIN
  SELECT id INTO rr FROM reservations WHERE ref = 'R26-00029';
  PERFORM set_config('request.jwt.claim.sub', gm::text, true);
  c := (SELECT customer_party_id FROM reservations WHERE id = rr); s := ops_private.pay_supplier(rr);
  b0 := pg_temp.bal(c, 'customer'); s0 := pg_temp.bal(s, 'supplier'); n0 := pg_temp.acc(net);
  pv := public.checkin_marks_preview(rr, '[]');
  IF (pv->>'owed')::numeric <> 18600 THEN out := out || ' P owed=' || coalesce(pv->>'owed', '-'); END IF;
  res := ops_private.pay_hotel_amount(rr, 20600, '[]', 'اختبار');
  IF (res->>'to_balance')::numeric <> 2000 THEN out := out || ' 1 ' || res::text; END IF;
  IF fin_private.cust_due(rr, 'EGP') - fin_private.cust_paid(rr, 'EGP') <> 0 THEN out := out || ' 2 left'; END IF;
  IF pg_temp.bal(c, 'customer') - b0 <> -20600 THEN out := out || ' 3 customer ' || (pg_temp.bal(c, 'customer') - b0); END IF;
  IF (SELECT hotel_document_id FROM reservation_payment_plans WHERE reservation_id = rr) IS NULL THEN out := out || ' 4 part open'; END IF;
  IF pg_temp.acc(net) <> n0 THEN out := out || ' 5 NET'; END IF;
  RAISE EXCEPTION 'R:% | supplier % → %', CASE WHEN out = '' THEN 'ok' ELSE 'FAIL' || out END, s0, pg_temp.bal(s, 'supplier');
END $$;
ROLLBACK;
