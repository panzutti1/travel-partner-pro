-- «المركز المالي»: customers' money paid on bookings that have NOT started yet is a LIABILITY (owner 2026-12-14):
-- «لو عميل دفع على حجز لسه ما بدأش يتسجل علينا له، والباقي من سعر الحجز مش دين عليه لحد ما التنفيذ يبدأ».
-- Same spirit as the suppliers rule of 2026-12-13. Only «المركز المالي» and its tabs change: the customer page, the
-- bookings, the payments, the ledger and every balance stay exactly as they are. READ-ONLY and additive.
--
-- A booking (reservation, EGP, not draft) has STARTED when
--   * its earliest non-cancelled service date (stay check-in / extra service date) is today or earlier, or
--   * it was checked in (hotel_bookings.stage = 'checked_in', or a room arrival with status 'in'), or
--   * it has no service date at all (kept as before — nothing is assumed).
-- Per booking:
--   started (not cancelled)  -> debt = max(price − paid − planned at supplier, 0), prepaid = 0           (as before)
--   NOT started (not cancelled) -> debt = 0, prepaid = paid by the customer                              (new)
--   cancelled (every line)   -> debt = max(price(= cancel fee) − paid − planned, 0), prepaid = max(paid − price, 0)
--                               i.e. money still with us stays «علينا للعميل» until refunded or turned into credit
-- Customer's «credit» in the tab = free credit (unallocated receipts − refunds, unchanged) + prepaid.
-- The boxes use the same rows: assets.customers = Σ debt of bookings, liabilities.customers_prepaid = Σ prepaid;
-- customers_opening and customers_credit (free credit) are untouched. The past days of the chart keep the old formula.
CREATE OR REPLACE FUNCTION ops_private.cp_cust_live() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  te timestamptz := ((today + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
BEGIN
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', q.cp, 'bk', round(q.bk, 2), 'prepaid', round(q.prepaid, 2)) ORDER BY q.cp)
      FROM (
        SELECT z.cp,
               sum(CASE WHEN z.all_canc OR z.started THEN greatest(z.due - z.paid - z.planned, 0) ELSE 0 END) AS bk,
               sum(CASE WHEN z.all_canc THEN greatest(z.paid - z.due, 0) WHEN z.started THEN 0 ELSE z.paid END) AS prepaid
          FROM (
            SELECT r.customer_party_id AS cp, t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
                   (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
                     WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
                       AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
                   coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned,
                   bool_and(t.status = 'cancelled') AS all_canc,
                   (coalesce(min(ops_private.line_start(t.line_kind, t.line_id)) FILTER (WHERE t.status <> 'cancelled'), today) <= today
                    OR EXISTS (SELECT 1 FROM public.hotel_bookings h WHERE h.reservation_id = t.reservation_id AND h.stage = 'checked_in')
                    OR EXISTS (SELECT 1 FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = t.reservation_id AND ra.status = 'in')) AS started
              FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
             WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te
             GROUP BY r.customer_party_id, t.reservation_id, t.currency) z
         GROUP BY z.cp) q), '[]'::jsonb);
END $f$;
REVOKE ALL ON FUNCTION ops_private.cp_cust_live() FROM PUBLIC, anon, authenticated;

-- the tabs: customers = bookings (cp_cust_live) + opening + free credit; suppliers as before (cp_sup_live)
CREATE OR REPLACE FUNCTION ops_private.company_position_parties() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE today date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  te timestamptz := ((today + 1)::timestamp AT TIME ZONE 'Africa/Cairo');
  cust jsonb; sup jsonb;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.access_assignments WHERE user_id = auth.uid() AND role_code = 'general_manager')
     OR NOT public.access_can('company_position.view') THEN
    RAISE EXCEPTION 'المركز المالي للمدير العام فقط' USING ERRCODE = '42501';
  END IF;

  WITH bk AS (
    SELECT (x->>'id')::uuid AS party_id, (x->>'bk')::numeric AS v, (x->>'prepaid')::numeric AS pre
      FROM jsonb_array_elements(ops_private.cp_cust_live()) x),
  op AS (
    SELECT a.party_id, greatest(sum(a.amount), 0) AS v FROM public.party_adjustments a
     WHERE a.side = 'customer' AND a.currency = 'EGP' AND a.entry_date <= today AND a.cancelled_at IS NULL GROUP BY a.party_id),
  cr AS (
    SELECT x.party_id, greatest(x.c, 0) AS v FROM (
      SELECT d.party_id, sum(CASE d.kind WHEN 'receipt' THEN d.amount - coalesce(al.s, 0) ELSE -d.amount END) AS c
        FROM public.fin_documents d
        LEFT JOIN LATERAL (SELECT sum(a.amount) AS s FROM public.fin_allocations a
                            WHERE a.document_id = d.id AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) al ON true
       WHERE d.currency = 'EGP' AND d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed') AND d.posted_at < te
         AND NOT EXISTS (SELECT 1 FROM public.fin_documents r WHERE r.reversal_of = d.id AND r.posted_at < te)
         AND coalesce(fin_private.transfer_state(d.id), '') NOT IN ('pending', 'rejected')
       GROUP BY d.party_id) x),
  ids AS (SELECT party_id FROM bk UNION SELECT party_id FROM op UNION SELECT party_id FROM cr),
  rows AS (
    SELECT i.party_id, p.name, round(coalesce(bk.v, 0) + coalesce(op.v, 0), 2) AS debt,
           round(coalesce(cr.v, 0), 2) AS free, round(coalesce(bk.pre, 0), 2) AS prepaid
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN bk ON bk.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id LEFT JOIN cr ON cr.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'debt', debt, 'credit', round(free + prepaid, 2),
                                               'prepaid', prepaid, 'net', round(debt - free - prepaid, 2))
                            ORDER BY debt - free - prepaid DESC, name), '[]'::jsonb)
    INTO cust FROM rows WHERE debt <> 0 OR free <> 0 OR prepaid <> 0;

  SELECT coalesce(jsonb_agg(jsonb_build_object('id', x->>'id', 'name', x->>'name', 'owed', (x->>'owed')::numeric,
           'held', round((x->>'free')::numeric + (x->>'insurance')::numeric + (x->>'advance')::numeric, 2),
           'insurance', (x->>'insurance')::numeric, 'balance', round((x->>'free')::numeric + (x->>'advance')::numeric, 2),
           'advance', (x->>'advance')::numeric,
           'net', round((x->>'free')::numeric + (x->>'insurance')::numeric + (x->>'advance')::numeric - (x->>'owed')::numeric, 2))
         ORDER BY (x->>'owed')::numeric DESC, x->>'name'), '[]'::jsonb)
    INTO sup FROM jsonb_array_elements(ops_private.cp_sup_live()) x;

  RETURN jsonb_build_object('today', today, 'customers', cust, 'suppliers', sup);
END $f$;
REVOKE ALL ON FUNCTION ops_private.company_position_parties() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.company_position_parties() TO authenticated;

-- the boxes: today's customer bookings and the new prepaid line come from the same rows
DO $m$
DECLARE src text; res text;
BEGIN
  src := pg_get_functiondef('ops_private.company_position(integer)'::regprocedure);
  res := replace(src, E'  cur := jsonb_set(cur, ''{liabilities,suppliers_opening}'', to_jsonb(0::numeric));\n',
    E'  cur := jsonb_set(cur, ''{liabilities,suppliers_opening}'', to_jsonb(0::numeric));\n' || $r$
  cur := jsonb_set(cur, '{assets,customers}', to_jsonb(round((SELECT coalesce(sum((x->>'bk')::numeric), 0) FROM jsonb_array_elements(ops_private.cp_cust_live()) x), 2)));
  cur := jsonb_set(cur, '{liabilities,customers_prepaid}', to_jsonb(round((SELECT coalesce(sum((x->>'prepaid')::numeric), 0) FROM jsonb_array_elements(ops_private.cp_cust_live()) x), 2)), true);
$r$);
  IF res = src THEN RAISE EXCEPTION 'company_position: suppliers_opening line changed'; END IF;
  EXECUTE res;
END $m$;
