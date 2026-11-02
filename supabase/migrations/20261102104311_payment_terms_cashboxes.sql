-- The terms editor (contracting) picks the arrival cashbox: the lookup also lists active cashboxes (name + currency only).
CREATE OR REPLACE FUNCTION ops_private.pay_terms_lookup(_hotels uuid[], _parties uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT public.access_can('workspace.view') THEN RAISE EXCEPTION 'غير مصرح' USING ERRCODE = '42501'; END IF;
  RETURN jsonb_build_object(
    'hotels', (SELECT coalesce(jsonb_object_agg(h.id, ops_private.pay_terms_json(t)), '{}')
                 FROM public.accommodations h
                 JOIN public.payment_terms t ON t.accommodation_id = h.id
                   OR (t.party_id = h.supplier_party_id AND NOT EXISTS (SELECT 1 FROM public.payment_terms x WHERE x.accommodation_id = h.id))
                WHERE h.id = ANY(coalesce(_hotels, '{}'))),
    'parties', (SELECT coalesce(jsonb_object_agg(t.party_id, ops_private.pay_terms_json(t)), '{}')
                  FROM public.payment_terms t WHERE t.party_id = ANY(coalesce(_parties, '{}'))),
    'cashboxes', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', c.id, 'name', c.name, 'currency', c.currency) ORDER BY c.name), '[]')
                    FROM public.cash_accounts c WHERE c.kind = 'cashbox' AND c.is_active AND c.code NOT LIKE 'NET-%'));
END $$;
