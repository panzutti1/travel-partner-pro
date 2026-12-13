-- «المركز المالي» → التفاصيل: every customer and supplier that has ANY relation with us is listed, even when his figures are
-- zero today (owner 2026-12-14: «مش كل العملاء والموردين بيظهروا … لو مفيش علينا فلوس ولينا عنده فلوس أو تأمين أو حجوزات شغالة لسه مبيظهرش»).
-- Customers: any non-draft booking, any receipt / customer refund, any live opening / addition. Suppliers: any booking line,
-- any supplier payment / refund, any live opening / addition (the same set `cp_sup_live` already walked; it only dropped the all-zero ones).
-- A party with nothing at all (no booking, no money) stays out. Figures and boxes are unchanged — zero rows add nothing.
-- READ-ONLY.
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
    out := out || jsonb_build_array(jsonb_build_object('id', r.id, 'name', r.name, 'owed', ow, 'advance', ah, 'free', fr, 'insurance', ins));
  END LOOP;
  RETURN out;
END $f$;
REVOKE ALL ON FUNCTION ops_private.cp_sup_live() FROM PUBLIC, anon, authenticated;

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
           round(coalesce(cr.v, 0), 2) AS free, round(coalesce(bk.pre, 0), 2) AS prepaid
      FROM ids i JOIN public.parties p ON p.id = i.party_id
      LEFT JOIN bk ON bk.party_id = i.party_id LEFT JOIN op ON op.party_id = i.party_id LEFT JOIN cr ON cr.party_id = i.party_id)
  SELECT coalesce(jsonb_agg(jsonb_build_object('id', party_id, 'name', name, 'debt', debt, 'credit', round(free + prepaid, 2),
                                               'prepaid', prepaid, 'net', round(debt - free - prepaid, 2))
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

