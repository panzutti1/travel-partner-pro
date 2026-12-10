-- «إضافات وخصومات» on every service booking, not only hotels (owner 2026-12-11): flights, transport, hajj, umrah,
-- visas, day trips and other services take extras (cost + sell), a customer discount and a supplier discount,
-- folded into the line like an outside hotel (sell = price + extras sell − customer discount, cost = price +
-- extras cost − supplier discount; `details.addons` sell side, `details.addons_cost` cost side).
-- Changes two functions only, no table / column / grant change:
--   * ops_private.ub_create (patched in place from its live text, so nothing else in it moves): a service line reads `addons` (create), then margin_gate / svc_validate see the net
--     prices, so the minimum profit and below-cost gates (GM approval) follow the discounts.
--   * ops_private.svc_update: `_details.addons_input` = extras / discounts typed on edit (then _cost / _sell are the
--     price before them); without it the booked extras are kept.
DO $x$
DECLARE s text := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
        a text := $q$        END IF;
      END IF;
      IF nullif(ln->>'offer_id', '') IS NULL THEN
        mg := ops_private.margin_gate($q$;
        n text := $q$        END IF;
        -- «إضافات وخصومات» on every other service (owner 2026-12-11): same sums, rules and gates as a hotel
        IF jsonb_typeof(ln->'addons') = 'object' THEN
          xa := ops_private.ub_addons(ln->'addons');
          IF (xa->>'any')::boolean THEN
            cost := coalesce(cost, 0) + (xa->>'cost_delta')::numeric;
            sell := coalesce(sell, 0) + (xa->>'sell_delta')::numeric;
            IF sell < 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الخدمة' USING ERRCODE = '23514'; END IF;
            IF cost < 0 THEN RAISE EXCEPTION 'خصم المورّد أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
            det := det || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
            -- an offer's own minimum price: the customer's discount may not take the sell under it
            IF nullif(ln->>'offer_id', '') IS NOT NULL THEN
              IF off.program = '{}' AND off.min_sell_price IS NOT NULL AND (xa->>'customer_discount')::numeric > 0
                 AND sell < off.min_sell_price * mult + (xa->>'extras_sell')::numeric - (xa->>'supplier_discount')::numeric THEN
                PERFORM ops_private.below_gate(format('السعر أقل من الحد الأدنى للعرض «%s»', off.title));
              END IF;
            END IF;
          END IF;
        END IF;
      END IF;
      IF nullif(ln->>'offer_id', '') IS NULL THEN
        mg := ops_private.margin_gate($q$;
BEGIN
  IF position('on every other service' in s) > 0 THEN RETURN; END IF;
  IF position(a in s) = 0 THEN RAISE EXCEPTION 'ub_create: anchor not found'; END IF;
  EXECUTE replace(s, a, n);
END $x$;

CREATE OR REPLACE FUNCTION ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons integer, _guest_names jsonb, _cost numeric, _sell numeric, _reason text, _refund jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; e public.reservation_extras; c public.reservation_extra_costs; money boolean; rel jsonb; rf jsonb;
        xa jsonb; nd jsonb := _details; nc numeric; ns numeric;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock_live(_reservation);
  IF b.kind <> 'service' THEN RAISE EXCEPTION 'هذا ليس حجز خدمة' USING ERRCODE = '23514'; END IF;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id FOR UPDATE;
  SELECT * INTO c FROM public.reservation_extra_costs WHERE extra_id = e.id FOR UPDATE;
  nc := coalesce(_cost, c.cost_unit); ns := coalesce(_sell, e.sell_unit);
  IF jsonb_typeof(_details->'addons_input') = 'object' THEN
    -- the typed cost / sell are the booking's own price; the extras and both discounts go on top (owner 2026-12-11)
    xa := ops_private.ub_addons(_details->'addons_input');
    nd := (_details - 'addons_input') - 'addons' - 'addons_cost';
    IF (xa->>'any')::boolean THEN
      nc := nc + (xa->>'cost_delta')::numeric; ns := ns + (xa->>'sell_delta')::numeric;
      IF ns < 0 THEN RAISE EXCEPTION 'خصم العميل أكبر من سعر الخدمة' USING ERRCODE = '23514'; END IF;
      IF nc < 0 THEN RAISE EXCEPTION 'خصم المورّد أكبر من التكلفة' USING ERRCODE = '23514'; END IF;
      nd := nd || jsonb_build_object('addons', xa->'sell_side', 'addons_cost', xa->'cost_side');
    END IF;
  ELSIF _details IS NOT NULL THEN
    -- details sent without extras keep the ones booked
    IF e.details ? 'addons' AND NOT _details ? 'addons' THEN nd := nd || jsonb_build_object('addons', e.details->'addons'); END IF;
    IF e.details ? 'addons_cost' AND NOT _details ? 'addons_cost' THEN nd := nd || jsonb_build_object('addons_cost', e.details->'addons_cost'); END IF;
  END IF;
  PERFORM ops_private.svc_validate(e.service_kind, nd, nc, ns);
  IF coalesce(_persons, e.persons) < 1 OR coalesce(_persons, e.persons) > 999 THEN RAISE EXCEPTION 'عدد الأفراد غير صالح' USING ERRCODE = '22023'; END IF;
  money := nc <> c.cost_unit OR ns <> e.sell_unit;
  IF money AND b.stage <> 'awaiting' AND btrim(coalesce(_reason, '')) = '' THEN
    RAISE EXCEPTION 'اكتب سبب تعديل السعر' USING ERRCODE = '23514';
  END IF;
  UPDATE public.reservation_extras SET
    service_date = coalesce(_service_date, service_date),
    details = coalesce(nd, details),
    persons = coalesce(_persons, persons),
    guest_names = CASE WHEN _guest_names IS NULL THEN guest_names[1:coalesce(_persons, persons)]
                       ELSE ops_private.hb_names(_guest_names, coalesce(_persons, persons)) END,
    sell_unit = ns
  WHERE id = e.id;
  UPDATE public.reservation_extra_costs SET cost_unit = nc WHERE extra_id = e.id;
  PERFORM ops_private.res_event(_reservation, CASE WHEN money THEN 'service_repriced' ELSE 'service_updated' END, 'extra', e.id,
    coalesce(_reason, ''),
    jsonb_build_object('sell_before', e.sell_unit, 'sell_after', ns,
                       'cost_before', c.cost_unit, 'cost_after', nc));
  IF money THEN
    rel := ops_private.hb_release_over(_reservation, coalesce(_reason, ''));
    IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005 AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on' THEN
      rf := ops_private.hb_amend_refund(_reservation, (rel->>'back_to_customer')::numeric, rel->>'currency', _refund, coalesce(_reason, ''));
    END IF;
  END IF;
  RETURN jsonb_build_object('due', (ops_private.hb_money(_reservation)).due, 'back_to_customer', rel->'back_to_customer',
                            'currency', rel->'currency', 'refund_request', rf->>'ref', 'refund_amount', rf->'amount', 'refund_netted', rf->'netted');
END $function$;
