-- Gap 1 (owner test 2026-11-22, dual customer + supplier): the net and the combined statement said one thing and the
-- supplier page another. The supplier statement counts what the supplier WILL collect from the customer (planned,
-- recorded at check-in) as paid at him; `party_net` only counted what is recorded. Now `party_net` also returns, per
-- currency, `sup_planned` (planned collection that covers what we owe him), `sup_planned_extra` (planned above his
-- cost = ours with him) and `net_expected = net + both`. `net`, `sup_owed` and `nettable` are unchanged (netting only
-- touches recorded money). The original becomes `party_net_base` (rename, no DROP).
ALTER FUNCTION ops_private.party_net(uuid) RENAME TO party_net_base;

CREATE OR REPLACE FUNCTION ops_private.party_net(_party uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE b jsonb; cur jsonb; out jsonb := '[]'::jsonb; cov numeric; ext numeric;
BEGIN
  b := ops_private.party_net_base(_party);
  FOR cur IN SELECT * FROM jsonb_array_elements(coalesce(b->'currencies', '[]'::jsonb)) LOOP
    SELECT coalesce(sum(least(x.pl, x.owed)), 0), coalesce(sum(greatest(x.pl - x.owed, 0)), 0)
      INTO cov, ext
      FROM (SELECT ops_private.sup_collect_planned(t.rid) AS pl,
                   greatest(fin_private.sup_due(t.rid, _party, cur->>'currency')
                            - fin_private.sup_paid(t.rid, _party, cur->>'currency'), 0) AS owed
              FROM (SELECT DISTINCT l.reservation_id AS rid
                      FROM public.reservation_line_totals l JOIN public.reservations r ON r.id = l.reservation_id
                     WHERE l.supplier_party_id = _party AND l.currency::text = cur->>'currency' AND r.status <> 'draft'
                       AND coalesce(ops_private.cancel_state(r.id), 'approved') = 'approved') t) x
     WHERE x.pl > 0;
    out := out || jsonb_build_array(cur || jsonb_build_object(
      'sup_planned', round(cov, 2), 'sup_planned_extra', round(ext, 2),
      'net_expected', round((cur->>'net')::numeric + cov + ext, 2)));
  END LOOP;
  RETURN jsonb_set(b, '{currencies}', out);
END $$;
