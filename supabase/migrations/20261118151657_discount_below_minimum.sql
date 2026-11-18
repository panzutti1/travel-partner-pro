-- Owner 2026-11-18: a customer discount that takes a contracted hotel under its minimum selling price needs the
-- general manager's approval (same path as selling under the minimum: reason → held → GM desk). The floor =
-- the rooms' minimum (a room with no minimum = its own price, like hb_apply_total) + the children's minimum
-- + the extras sold to the customer.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.hb_set_addons'::regproc); n text;
BEGIN
  n := replace(s, $x$DECLARE x jsonb := ops_private.ub_addons(_a); t record;$x$,
                  $x$DECLARE x jsonb := ops_private.ub_addons(_a); t record; minv numeric;$x$);
  n := replace(n, $x$    PERFORM ops_private.below_gate(format('بعد الإضافات والخصومات سعر البيع (%s %s) أقل من التكلفة (%s)', t.sell_total, t.currency, t.cost_total));
  END IF;$x$, $x$    PERFORM ops_private.below_gate(format('بعد الإضافات والخصومات سعر البيع (%s %s) أقل من التكلفة (%s)', t.sell_total, t.currency, t.cost_total));
  END IF;
  IF coalesce((x->>'customer_discount')::numeric, 0) > 0 THEN
    SELECT coalesce(sum(coalesce(r.min_total, r.sell_total)), 0) INTO minv
      FROM public.reservation_stay_rooms r WHERE r.stay_id = _stay;
    SELECT minv + coalesce(s.child_min_total, s.child_sell_total, 0) INTO minv
      FROM public.reservation_stays s WHERE s.id = _stay;
    minv := minv + coalesce((x->>'extras_sell')::numeric, 0);
    IF t.sell_total < minv THEN
      PERFORM ops_private.below_gate(format('بعد خصم العميل سعر البيع (%s %s) أقل من الحد الأدنى للبيع (%s)', t.sell_total, t.currency, minv));
    END IF;
  END IF;$x$);
  IF n = s OR position('minv numeric' in n) = 0 OR position('أقل من الحد الأدنى للبيع' in n) = 0 THEN
    RAISE EXCEPTION 'hb_set_addons not patched';
  END IF;
  EXECUTE n;
END $do$;
