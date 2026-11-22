-- «مقارنة أسعاره» (owner 2026-11-22): for every hotel / service we bought from a supplier in the last year, his
-- average cost per unit (hotel: room-night; services: person, or booking) next to the other suppliers of the same
-- hotel / service in the same currency. Read-only; supplier_costs.view only.
CREATE OR REPLACE FUNCTION ops_private.price_lines(_since date)
RETURNS TABLE (supplier uuid, key text, name text, kind text, currency text, units numeric, cost numeric)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT t.supplier_party_id,
         'h:' || s.accommodation_id::text, a.name, 'hotel', t.currency,
         (s.check_out - s.check_in) * coalesce((SELECT sum(x.qty) FROM public.reservation_stay_rooms x WHERE x.stay_id = s.id), 0),
         t.cost_total
    FROM public.reservation_line_totals t
    JOIN public.reservations r ON r.id = t.reservation_id AND r.status <> 'draft'
    JOIN public.reservation_stays s ON s.id = t.line_id
    JOIN public.accommodations a ON a.id = s.accommodation_id
   WHERE t.line_kind = 'stay' AND t.status <> 'cancelled' AND t.supplier_party_id IS NOT NULL
     AND s.check_in >= _since
  UNION ALL
  SELECT t.supplier_party_id,
         CASE WHEN e.service_kind = 'hotel'
              THEN coalesce('h:' || nullif(e.details->>'hotel_id', ''), 'hn:' || lower(btrim(coalesce(e.details->>'hotel_name', e.description))))
              ELSE e.service_kind || ':' || lower(btrim(e.description)) END,
         CASE WHEN e.service_kind = 'hotel' THEN coalesce(nullif(e.details->>'hotel_name', ''), e.description) ELSE e.description END,
         e.service_kind, t.currency,
         CASE WHEN e.service_kind = 'hotel'
              THEN coalesce(nullif(e.details->>'nights', '')::numeric, 0)
                   * coalesce((SELECT sum(coalesce(nullif(l->>'qty', '')::numeric, 0)) FROM jsonb_array_elements(
                       CASE WHEN jsonb_typeof(e.details->'room_lines') = 'array' THEN e.details->'room_lines' ELSE '[]' END) l), 0)
              WHEN e.service_kind = 'other' THEN 1
              ELSE greatest(coalesce(e.persons, 0), 1) END,
         t.cost_total
    FROM public.reservation_line_totals t
    JOIN public.reservations r ON r.id = t.reservation_id AND r.status <> 'draft'
    JOIN public.reservation_extras e ON e.id = t.line_id
   WHERE t.line_kind = 'extra' AND t.status <> 'cancelled' AND t.supplier_party_id IS NOT NULL
     AND coalesce(e.service_date, (e.details->>'check_in')::date, r.created_at::date) >= _since;
$$;
REVOKE ALL ON FUNCTION ops_private.price_lines(date) FROM PUBLIC;

CREATE OR REPLACE FUNCTION ops_private.party_price_compare(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE since date := ops_private.hb_today() - 365; res jsonb;
BEGIN
  IF NOT public.access_can('supplier_costs.view') THEN
    RAISE EXCEPTION 'مقارنة الأسعار محتاجة صلاحية رؤية التكلفة' USING ERRCODE = '42501';
  END IF;
  WITH l AS (SELECT * FROM ops_private.price_lines(since) WHERE units > 0),
  per AS (SELECT supplier, key, currency, max(name) name, max(kind) kind, sum(units) units, sum(cost) cost, count(*) n
            FROM l GROUP BY 1, 2, 3),
  mine AS (SELECT * FROM per WHERE supplier = _party)
  SELECT coalesce(jsonb_agg(jsonb_build_object(
           'key', m.key, 'name', m.name, 'kind', m.kind, 'currency', m.currency,
           'unit', CASE WHEN m.kind = 'hotel' THEN 'room_night' WHEN m.kind = 'other' THEN 'booking' ELSE 'person' END,
           'his', jsonb_build_object('bookings', m.n, 'units', m.units, 'avg', round(m.cost / m.units, 2)),
           'others', (SELECT coalesce(jsonb_agg(jsonb_build_object(
                         'name', (SELECT name FROM public.parties WHERE id = o.supplier),
                         'id', o.supplier, 'bookings', o.n, 'units', o.units, 'avg', round(o.cost / o.units, 2))
                         ORDER BY o.cost / o.units), '[]')
                        FROM per o WHERE o.key = m.key AND o.currency = m.currency AND o.supplier <> _party),
           'others_avg', (SELECT round(sum(o.cost) / nullif(sum(o.units), 0), 2)
                            FROM per o WHERE o.key = m.key AND o.currency = m.currency AND o.supplier <> _party))
         ORDER BY m.cost DESC), '[]')
    INTO res FROM mine m;
  RETURN jsonb_build_object('since', since, 'items', res);
END $$;
REVOKE ALL ON FUNCTION ops_private.party_price_compare(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.party_price_compare(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.party_price_compare(_party uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.party_price_compare(_party) $$;
REVOKE ALL ON FUNCTION public.party_price_compare(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_price_compare(uuid) TO authenticated;
