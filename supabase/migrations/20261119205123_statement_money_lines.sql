-- The statement of account as a document (owner 2026-11-19, the owner's design «Statement of Account»): every
-- booking line carries its money so the paper can show price lines — selling side for a customer, cost side for
-- a supplier (never the other). Lines also say when they are cancelled (a fee only).
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.party_statement_detail'::regproc); n text;
BEGIN
  n := replace(s,
$a$'meal_plan', s.meal_plan, 'status', s.status, 'confirmation', s.hotel_confirmation_no,$a$,
$a$'meal_plan', s.meal_plan, 'status', s.status, 'confirmation', s.hotel_confirmation_no,
                   'cancelled', s.status = 'cancelled',
                   'total', (SELECT CASE WHEN _side = 'customer' THEN lt.sell_total ELSE lt.cost_total END
                               FROM public.reservation_line_totals lt WHERE lt.line_id = s.id LIMIT 1),
                   'children', CASE WHEN _side = 'customer' THEN s.child_sell_total
                                    ELSE (SELECT sc.child_cost_total FROM public.reservation_stay_costs sc WHERE sc.stay_id = s.id) END,
                   'addons', CASE WHEN _side = 'customer' THEN s.addons
                                  ELSE (SELECT sc.addons FROM public.reservation_stay_costs sc WHERE sc.stay_id = s.id) END,
                   'adjust', CASE WHEN _side = 'customer' THEN s.sell_adjustment
                                  ELSE (SELECT sc.cost_adjustment FROM public.reservation_stay_costs sc WHERE sc.stay_id = s.id) END,$a$);
  n := replace(n,
$a$'names', to_jsonb(rm.guest_names[1:rm.qty])) ORDER BY t.sort_order), '[]')$a$,
$a$'names', to_jsonb(rm.guest_names[1:rm.qty]),
                                      'total', CASE WHEN _side = 'customer' THEN rm.sell_total
                                                    ELSE (SELECT (sc.room_cost_totals->>rm.room_type_code)::numeric
                                                            FROM public.reservation_stay_costs sc WHERE sc.stay_id = s.id) END)
                                      ORDER BY t.sort_order), '[]')$a$);
  n := replace(n,
$a$'persons', e.persons, 'names', to_jsonb(e.guest_names), 'status', e.status, 'confirmation', e.confirmation_no,$a$,
$a$'persons', e.persons, 'names', to_jsonb(e.guest_names), 'status', e.status, 'confirmation', e.confirmation_no,
                   'cancelled', e.status = 'cancelled', 'qty', e.qty,
                   'unit', CASE WHEN _side = 'customer' THEN e.sell_unit
                                ELSE (SELECT ec.cost_unit FROM public.reservation_extra_costs ec WHERE ec.extra_id = e.id) END,
                   'total', (SELECT CASE WHEN _side = 'customer' THEN lt.sell_total ELSE lt.cost_total END
                               FROM public.reservation_line_totals lt WHERE lt.line_id = e.id LIMIT 1),$a$);
  n := replace(n,
$a$'date', t.service_date, 'seats', t.seats, 'status', t.status, 'confirmation', t.confirmation_no)$a$,
$a$'date', t.service_date, 'seats', t.seats, 'status', t.status, 'confirmation', t.confirmation_no,
                   'cancelled', t.status = 'cancelled',
                   'total', (SELECT CASE WHEN _side = 'customer' THEN lt.sell_total ELSE lt.cost_total END
                               FROM public.reservation_line_totals lt WHERE lt.line_id = t.id LIMIT 1))$a$);
  -- the customer's paper never shows the booking's stage
  n := replace(n,
$a$'stage', (SELECT hb.stage FROM public.hotel_bookings hb WHERE hb.reservation_id = sel.id),$a$,
$a$'stage', (SELECT hb.stage FROM public.hotel_bookings hb WHERE hb.reservation_id = sel.id),
      'customer_due_date', CASE WHEN _side = 'customer' THEN sel.customer_due_date END,
      'supplier_due_date', CASE WHEN _side = 'supplier' THEN (SELECT hb.supplier_due_date FROM public.hotel_bookings hb WHERE hb.reservation_id = sel.id) END,$a$);
  IF (length(n) - length(s)) < 1500 OR position('rm.room_type_code)::numeric' in n) = 0 OR position('ec.cost_unit' in n) = 0
     OR position('lt.line_id = t.id' in n) = 0 OR position('customer_due_date' in n) = 0 THEN
    RAISE EXCEPTION 'party_statement_detail not patched';
  END IF;
  EXECUTE n;
END $do$;
