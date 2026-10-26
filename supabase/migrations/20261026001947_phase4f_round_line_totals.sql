-- Rounding rule: every line total (sell and cost) is rounded to 2 decimals (half away from zero)
-- before any summing, so money documents (2 decimals) can settle a line exactly.
CREATE OR REPLACE VIEW public.reservation_line_totals WITH (security_invoker = true) AS
SELECT 'stay'::text AS line_kind, s.id AS line_id, s.reservation_id, s.currency, s.status,
  round(CASE WHEN s.status = 'cancelled' THEN s.cancel_fee ELSE
    (coalesce((SELECT sum(rm.qty * rm.sell_unit) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * s.child_sell_unit - s.free_rooms * s.free_sell_unit) * s.nights + s.sell_adjustment END, 2) AS sell_total,
  round(CASE WHEN c.stay_id IS NULL THEN NULL WHEN s.status = 'cancelled' THEN c.cancel_fee_cost ELSE
    (coalesce((SELECT sum(rm.qty * coalesce((c.room_costs->>rm.room_type_code)::numeric, 0)) FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id), 0)
      + s.children * c.child_cost_unit - s.free_rooms * c.free_cost_unit) * s.nights + c.cost_adjustment END, 2) AS cost_total,
  s.supplier_party_id
FROM public.reservation_stays s LEFT JOIN public.reservation_stay_costs c ON c.stay_id = s.id
UNION ALL
SELECT 'transfer', t.id, t.reservation_id, t.currency, t.status,
  round(CASE WHEN t.status = 'cancelled' THEN t.cancel_fee ELSE t.seats * t.sell_per_seat + t.sell_adjustment END, 2),
  round(CASE WHEN c.transfer_id IS NULL THEN NULL WHEN t.status = 'cancelled' THEN c.cancel_fee_cost ELSE t.seats * c.cost_per_seat + c.cost_adjustment END, 2),
  t.supplier_party_id
FROM public.reservation_transfers t LEFT JOIN public.reservation_transfer_costs c ON c.transfer_id = t.id
UNION ALL
SELECT 'extra', e.id, e.reservation_id, e.currency, e.status,
  CASE WHEN e.status = 'cancelled' THEN e.cancel_fee ELSE round(e.qty * e.sell_unit, 2) END,
  CASE WHEN c.extra_id IS NULL THEN NULL WHEN e.status = 'cancelled' THEN c.cancel_fee_cost ELSE round(e.qty * c.cost_unit, 2) END,
  e.supplier_party_id
FROM public.reservation_extras e LEFT JOIN public.reservation_extra_costs c ON c.extra_id = e.id;

