-- «المركز المالي» → the drill-down drawers (owner 2026-12-15, «Valley X Financial Center — Exact UI/UX Redesign»):
-- every customer line of `company_position_parties` also carries its parts — `bk` (left on bookings that started),
-- `opening` (opening balance / additions) and `free` (free credit with us) — so the drawer of each breakdown item lists
-- the customers behind exactly that figure. Same rows, same totals, same order; only three keys added. READ-ONLY.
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
  act AS (
    SELECT r.customer_party_id AS party_id FROM public.reservations r WHERE r.status <> 'draft'
    UNION SELECT d.party_id FROM public.fin_documents d WHERE d.kind IN ('receipt', 'customer_refund') AND d.status IN ('posted', 'reversed')
    UNION SELECT a.party_id FROM public.party_adjustments a WHERE a.side = 'customer' AND a.cancelled_at IS NULL),
  ids AS (SELECT party_id FROM bk UNION SELECT party_id FROM op UNION SELECT party_id FROM cr UNION SELECT party_id FROM act),
  rows AS (
    SELECT i.party_id, p.name, round(coalesce(bk.v, 0) + coalesce(op.v, 0), 2) AS debt,
           round(coalesce(bk.v, 0), 2) AS bk_v, round(coalesce(op.v, 0), 2) AS op_v,
           round(coalesce(cr.v, 0), 2) AS free, round(coalesce(bk.pre, 0), 2) AS prepaid
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN bk ON bk.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id LEFT JOIN cr ON cr.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'debt', debt, 'credit', round(free + prepaid, 2),
                                               'prepaid', prepaid, 'net', round(debt - free - prepaid, 2),
                                               'bk', bk_v, 'opening', op_v, 'free', free)
                            ORDER BY debt - free - prepaid DESC, name), '[]'::jsonb)
    INTO cust FROM rows;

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

