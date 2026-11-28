-- «منزلتش في متابعة التحصيل ليه؟» (owner 2026-11-29): a customer's opening balance / manual addition still owed is part
-- of what he owes in «متابعة التحصيل» too — one more line under him (no booking), aged from its date, in the WhatsApp
-- reminder and the totals.
CREATE OR REPLACE FUNCTION ops_private.receivables()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
BEGIN
  IF NOT ops_private.rcv_can() THEN RAISE EXCEPTION 'ليس لديك صلاحية على التحصيل' USING ERRCODE = '42501'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(row_to_json(z) ORDER BY z.start_date, z.ref) FROM (
      SELECT o.reservation_id, o.ref, o.customer_id, cp.name AS customer_name, cp.payment_mode, coalesce(cp.is_demo, false) AS is_demo,
             (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = cp.id AND c.is_active AND c.phone <> ''
               ORDER BY c.is_primary DESC, c.created_at LIMIT 1) AS phone,
             o.currency, o.due, o.paid, o.outstanding, o.start_date, o.end_date, o.status,
             today - o.start_date AS days_late,
             (SELECT string_agg(DISTINCT CASE WHEN t.line_kind = 'stay' THEN coalesce(a.name, 'فندق') ELSE coalesce(e.description, tr.route_from || ' ← ' || tr.route_to) END, ' + ')
                FROM public.reservation_line_totals t
                LEFT JOIN public.reservation_stays s ON t.line_kind = 'stay' AND s.id = t.line_id
                LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
                LEFT JOIN public.reservation_transfers tr ON t.line_kind = 'transfer' AND tr.id = t.line_id
                LEFT JOIN public.reservation_extras e ON t.line_kind = 'extra' AND e.id = t.line_id
                WHERE t.reservation_id = o.reservation_id AND t.status <> 'cancelled') AS title,
             pr.full_name AS created_by_name
      FROM ops_private.rcv_open() o
      JOIN public.reservations r ON r.id = o.reservation_id
      LEFT JOIN public.parties cp ON cp.id = o.customer_id
      LEFT JOIN public.profiles pr ON pr.id = r.created_by
      UNION ALL
      -- the opening balance / additions still owed (no booking)
      SELECT NULL::uuid, 'رصيد افتتاحي', cp.id, cp.name, cp.payment_mode, coalesce(cp.is_demo, false),
             (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = cp.id AND c.is_active AND c.phone <> ''
               ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
             x.cur, x.total, x.total - x.owed, x.owed, x.since, x.since, 'opening',
             today - x.since, x.reasons, NULL::text
      FROM (SELECT a.party_id, a.currency::text AS cur, sum(a.amount) AS total, min(a.entry_date) AS since,
                   string_agg(DISTINCT a.reason, ' · ') AS reasons,
                   ops_private.customer_adj_owed(a.party_id, a.currency::text) AS owed
              FROM public.party_adjustments a
             WHERE a.side = 'customer' AND a.cancelled_at IS NULL
             GROUP BY a.party_id, a.currency) x
      JOIN public.parties cp ON cp.id = x.party_id
     WHERE x.owed > 0.005
    ) z), '[]'::jsonb);
END $function$;
