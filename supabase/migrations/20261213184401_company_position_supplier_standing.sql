-- «المركز المالي»: suppliers are counted exactly the way the supplier's own page counts them (owner 2026-12-13:
-- «زي الصفحة»). Before, the boxes/tables used a simpler formula (started cost − paid) and missed what the page shows:
--   * money we paid on bookings that have NOT started yet («دفعنا مقدم») vanished from the table and from the assets
--     (e.g. Stella Sea Club: 99,999.10 ahead, not shown at all);
--   * the supplier's opening balance was added without the page's offsets (e.g. Bantu: −14,400 here, 0 on its page).
-- Per supplier, in EGP, from the same server pieces the page uses (`supplier_group_settlements` + `supplier_profile`):
--   net    = Σ groups (payable − our credit) + opening owed        (a currency with an incomplete cost is left out)
--   future = Σ bookings not cancelled and not checked in (cost − paid at the supplier)
--   owed = max(net − future, 0)   advance = max(future − net, 0)   free / insurance = the supplier pools
--   held with him = free + insurance + advance;   net shown = held − owed
-- READ-ONLY: no table, balance, ledger or permission changes. Only today's figure uses it; the past days of the chart
-- keep the old formula (the page's figures are live only).
CREATE OR REPLACE FUNCTION ops_private.cp_sup_live() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $f$
DECLARE r record; prof jsonb; grp jsonb; g jsonb; b jsonb; o jsonb; pl jsonb;
  net numeric; has_net boolean; incomplete boolean; fut numeric; v numeric; ow numeric; ah numeric; fr numeric; ins numeric;
  out jsonb := '[]'::jsonb;
BEGIN
  FOR r IN SELECT p.id, p.name FROM public.parties p
            WHERE EXISTS (SELECT 1 FROM public.fin_documents d WHERE d.party_id = p.id AND d.kind IN ('supplier_payment', 'supplier_refund'))
               OR EXISTS (SELECT 1 FROM public.reservation_line_totals t WHERE t.supplier_party_id = p.id)
               OR EXISTS (SELECT 1 FROM public.party_adjustments a WHERE a.party_id = p.id AND a.side = 'supplier' AND a.cancelled_at IS NULL)
            ORDER BY p.name
  LOOP
    prof := coalesce(public.supplier_profile(r.id), '{}'::jsonb);
    grp := coalesce(to_jsonb(public.supplier_group_settlements(r.id)), '[]'::jsonb);
    net := 0; has_net := false; incomplete := false; fut := 0; fr := 0; ins := 0;
    FOR g IN SELECT x FROM jsonb_array_elements(CASE WHEN jsonb_typeof(grp) = 'array' THEN grp ELSE '[]'::jsonb END) x LOOP
      IF g->>'currency' IS DISTINCT FROM 'EGP' THEN CONTINUE; END IF;
      IF g->>'status' IS DISTINCT FROM 'ok' OR coalesce(g->>'supplier_payable', g->>'supplier_remaining_expected') IS NULL THEN
        incomplete := true; CONTINUE;
      END IF;
      net := net + coalesce(g->>'supplier_payable', g->>'supplier_remaining_expected')::numeric
                 - coalesce((g->>'our_credit')::numeric, (g->>'our_credit_confirmed')::numeric, 0);
      has_net := true;
    END LOOP;
    IF incomplete THEN
      has_net := false; net := 0;
    ELSE
      FOR o IN SELECT x FROM jsonb_array_elements(coalesce(prof->'opening', '[]'::jsonb)) x LOOP
        IF o->>'currency' = 'EGP' THEN net := net + coalesce((o->>'owed')::numeric, 0); has_net := true; END IF;
      END LOOP;
    END IF;
    FOR b IN SELECT x FROM jsonb_array_elements(coalesce(prof->'bookings', '[]'::jsonb)) x LOOP
      IF b->>'currency' = 'EGP' AND (b->>'cancelled')::boolean IS NOT TRUE AND (b->>'checked_in')::boolean IS FALSE THEN
        fut := fut + greatest(0, coalesce((b->>'cost')::numeric, 0) - coalesce((b->>'at_supplier')::numeric, 0));
      END IF;
    END LOOP;
    FOR pl IN SELECT x FROM jsonb_array_elements(coalesce(prof->'pools', '[]'::jsonb)) x LOOP
      IF pl->>'currency' = 'EGP' THEN
        fr := fr + coalesce((pl->>'balance')::numeric, 0); ins := ins + coalesce((pl->>'insurance')::numeric, 0);
      END IF;
    END LOOP;
    ow := 0; ah := 0;
    IF has_net THEN v := net - fut; ow := greatest(v, 0); ah := greatest(-v, 0); END IF;
    ow := round(ow, 2); ah := round(ah, 2); fr := round(fr, 2); ins := round(ins, 2);
    IF ow <> 0 OR ah <> 0 OR fr <> 0 OR ins <> 0 THEN
      out := out || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'owed', ow, 'advance', ah, 'free', fr, 'insurance', ins));
    END IF;
  END LOOP;
  RETURN out;
END $f$;
REVOKE ALL ON FUNCTION ops_private.cp_sup_live() FROM PUBLIC, anon, authenticated;

-- the tabs: customers as before; suppliers from cp_sup_live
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
    SELECT z.cp AS party_id, sum(greatest(z.due - z.paid - z.planned, 0)) AS v FROM (
      SELECT r.customer_party_id AS cp, t.reservation_id, sum(coalesce(t.sell_total, 0)) AS due,
             (SELECT coalesce(sum(a.amount), 0) FROM public.fin_allocations a
               WHERE a.reservation_id = t.reservation_id AND a.currency = t.currency AND a.side IN ('customer', 'direct')
                 AND a.created_at < te AND (a.released_at IS NULL OR a.released_at >= te)) AS paid,
             coalesce(ops_private.sup_collect_planned_cur(t.reservation_id, t.currency::text), 0) AS planned
        FROM public.reservation_line_totals t JOIN public.reservations r ON r.id = t.reservation_id
       WHERE t.currency = 'EGP' AND r.status <> 'draft' AND r.created_at < te
       GROUP BY r.customer_party_id, t.reservation_id, t.currency) z
    GROUP BY z.cp),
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
    SELECT i.party_id, p.name, round(coalesce(bk.v, 0) + coalesce(op.v, 0), 2) AS debt, round(coalesce(cr.v, 0), 2) AS credit
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN bk ON bk.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id LEFT JOIN cr ON cr.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'debt', debt, 'credit', credit,
                                               'net', round(debt - credit, 2)) ORDER BY debt - credit DESC, name), '[]'::jsonb)
    INTO cust FROM rows WHERE debt <> 0 OR credit <> 0;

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

-- the boxes: today's supplier figures come from the same rows (the past days of the chart stay as they were)
DO $m$
DECLARE src text; res text;
BEGIN
  src := pg_get_functiondef('ops_private.company_position(integer)'::regprocedure);
  res := replace(src, E'  ins numeric;\nBEGIN', E'  ins numeric; sup jsonb;\nBEGIN');
  IF res = src THEN RAISE EXCEPTION 'company_position: declare block changed'; END IF;
  src := res;
  res := replace(src, E'  cur := ops_private.cp_at(today);\n', E'  cur := ops_private.cp_at(today);\n' || $r$
  sup := ops_private.cp_sup_live();
  cur := jsonb_set(cur, '{assets,suppliers_held}', to_jsonb(round((SELECT coalesce(sum((x->>'free')::numeric + (x->>'insurance')::numeric + (x->>'advance')::numeric), 0) FROM jsonb_array_elements(sup) x), 2)));
  cur := jsonb_set(cur, '{liabilities,suppliers_owed}', to_jsonb(round((SELECT coalesce(sum((x->>'owed')::numeric), 0) FROM jsonb_array_elements(sup) x), 2)));
  cur := jsonb_set(cur, '{liabilities,suppliers_opening}', to_jsonb(0::numeric));
$r$);
  IF res = src THEN RAISE EXCEPTION 'company_position: cp_at call changed'; END IF;
  src := res;
  res := replace(src, E'  prof := ops_private.cp_profit(floor_d, today);\n', $r$
  ser := coalesce((SELECT jsonb_agg(CASE WHEN x->>'day' = today::text THEN x || jsonb_build_object(
            'assets', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'assets') e(k, v)),
            'liabilities', (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'liabilities') e(k, v)),
            'net', round((SELECT sum(v::numeric) FROM jsonb_each_text(cur->'assets') e(k, v))
                       - (SELECT sum(v::numeric) FROM jsonb_each_text(cur->'liabilities') e(k, v)), 2)) ELSE x END ORDER BY x->>'day')
          FROM jsonb_array_elements(ser) x), '[]'::jsonb);
$r$ || E'  prof := ops_private.cp_profit(floor_d, today);\n');
  IF res = src THEN RAISE EXCEPTION 'company_position: profit line changed'; END IF;
  EXECUTE res;
END $m$;
