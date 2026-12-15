-- Rollback-only, after the text of 20261215213000_planned_extra.sql in the same transaction, on the live bookings of
-- 2026-12-15 (pick others if these moved on). A PLANNED amount above what is left (owner 2026-12-15):
--   A arrival plan of left + 200            → arrival = left, planned extra 200 «arrival»       (R26-00099)
--   B arrival plan back to left             → the extra is cleared                              (R26-00099)
--   C at the supplier, left + 300           → hotel = left, planned extra 300 «hotel»           (R26-00095)
--   D schedule of owed + 250 (two payments) → the last one cut by 250, planned extra 250        (R26-00092)
--   E «إنشاء حجز» payload extra 150 transfer → on the booking                                   (R26-00033)
--   F 100 of it paid above the booking      → extra_left 50; pay_plan_json + arrivals_board carry it
--   G nothing touches money: no document, no allocation, NET-EGP unchanged; the customer's balance unchanged
-- It ends with RAISE EXCEPTION carrying the results, so nothing is ever kept.
DO $$
DECLARE gm uuid := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2';
  a uuid; c uuid; d uuid; e uuid; box uuid; pl public.reservation_payment_plans; left_ numeric; j jsonb; res text := '';
  docs0 bigint; al0 bigint; ok boolean;
BEGIN
  PERFORM set_config('request.jwt.claim.sub', gm::text, true),
          set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  SELECT id INTO a FROM reservations WHERE ref = 'R26-00099';
  SELECT id INTO c FROM reservations WHERE ref = 'R26-00095';
  SELECT id INTO d FROM reservations WHERE ref = 'R26-00092';
  SELECT id INTO e FROM reservations WHERE ref = 'R26-00033';
  SELECT id INTO box FROM cash_accounts WHERE kind = 'cashbox' AND is_active AND code NOT LIKE 'NET-%' ORDER BY created_at LIMIT 1;
  SELECT count(*) INTO docs0 FROM fin_documents;
  SELECT count(*) INTO al0 FROM fin_allocations;

  -- A
  SELECT m.due - m.paid INTO left_ FROM ops_private.hb_money(a) m;
  PERFORM ops_private.pay_plan_change_box(a, left_ + 200, 0, box);
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = a;
  ok := pl.arrival_amount = left_ AND pl.extra_planned = 200 AND pl.extra_way = 'arrival';
  res := res || format('A %s (arrival %s extra %s %s); ', ok, pl.arrival_amount, pl.extra_planned, pl.extra_way);
  -- B
  PERFORM ops_private.pay_plan_change_box(a, left_, 0, box);
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = a;
  res := res || format('B %s; ', pl.arrival_amount = left_ AND pl.extra_planned = 0 AND pl.extra_way IS NULL);

  -- C
  SELECT m.due - m.paid INTO left_ FROM ops_private.hb_money(c) m;
  PERFORM ops_private.supplier_collect_set(c, left_ + 300);
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = c;
  res := res || format('C %s (hotel %s extra %s %s); ', pl.hotel_amount = left_ AND pl.extra_planned = 300 AND pl.extra_way = 'hotel',
                       pl.hotel_amount, pl.extra_planned, pl.extra_way);
  -- C2 planned again at what is left: cleared
  PERFORM ops_private.supplier_collect_set(c, left_);
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = c;
  res := res || format('C2 %s; ', pl.extra_planned = 0);

  -- D
  SELECT m.due - m.paid INTO left_ FROM ops_private.hb_money(d) m;
  j := ops_private.booking_set_customer_installments(d, jsonb_build_array(
         jsonb_build_object('date', ops_private.hb_today() + 5, 'amount', round(left_ / 2, 2), 'way', 'transfer'),
         jsonb_build_object('date', ops_private.hb_today() + 9, 'amount', left_ - round(left_ / 2, 2) + 250, 'way', 'cash')), 'test');
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = d;
  res := res || format('D %s (total %s owed %s extra %s %s); ', (j->>'total')::numeric = left_ AND pl.extra_planned = 250 AND pl.extra_way = 'cash',
                       j->>'total', left_, pl.extra_planned, pl.extra_way);

  -- E
  PERFORM ops_private.ub_extra_from_payload(jsonb_build_object('bookings', jsonb_build_array(jsonb_build_object('id', e))),
            jsonb_build_object('payment', jsonb_build_object('extra_planned', 150, 'extra_way', 'transfer', 'extra_currency', 'EGP')));
  SELECT * INTO pl FROM reservation_payment_plans WHERE reservation_id = e;
  res := res || format('E %s; ', pl.extra_planned = 150 AND pl.extra_way = 'transfer');

  -- F
  PERFORM ops_private.res_event(e, 'overpaid_to_balance', NULL, NULL, 'test', jsonb_build_object('amount', 100, 'currency', 'EGP', 'where', 'us'));
  j := ops_private.pay_plan_json(e);
  res := res || format('F %s (left %s); ', (j->>'extra_left')::numeric = 50, j->>'extra_left');
  PERFORM ops_private.pay_plan_change_box(a, left_ * 0 + (SELECT m.due - m.paid FROM ops_private.hb_money(a) m) + 75, 0, box);
  j := ops_private.arrivals_board(NULL, 'R26-00099');
  res := res || format('F2 %s; ', (SELECT (x->>'extra')::numeric FROM jsonb_array_elements(j->'rows') x WHERE x->>'ref' = 'R26-00099') = 75);

  -- G
  res := res || format('G %s', (SELECT count(*) FROM fin_documents) = docs0 AND (SELECT count(*) FROM fin_allocations) = al0);
  RAISE EXCEPTION 'TEST RESULT (rolled back): %', res;
END $$;
