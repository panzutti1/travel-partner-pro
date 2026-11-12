-- «إنشاء حجز»: every hotel in hotel_booking_sources() says how we buy it (direct / through an intermediary)
-- and, for an intermediary, the company's name, contact person and phone (sales can't read parties).
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_sources'::regproc);
  out := replace(src,
    $o$'address', coalesce(a.address, ''), 'contracted', a.contract_mode = 'contracted')$o$,
    $n$'address', coalesce(a.address, ''), 'contracted', a.contract_mode = 'contracted',
                                          'channel', CASE WHEN a.intermediary_party_id IS NULL THEN 'direct' ELSE 'intermediary' END,
                                          'agent', CASE WHEN ag.id IS NULL THEN NULL ELSE jsonb_build_object(
                                             'id', ag.id, 'name', ag.name,
                                             'contact', coalesce(agc.name, ''), 'phone', coalesce(agc.phone, '')) END)$n$);
  out := replace(out,
    $o$FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id$o$,
    $n$FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
        LEFT JOIN public.parties ag ON ag.id = a.intermediary_party_id
        LEFT JOIN LATERAL (SELECT c.name, c.phone FROM public.party_contacts c
                            WHERE c.party_id = ag.id AND c.is_active AND coalesce(c.phone, '') <> ''
                            ORDER BY c.is_primary DESC, c.created_at LIMIT 1) agc ON true$n$);
  IF out = src OR position('agc' in out) = 0 OR position('''channel''' in out) = 0 THEN
    RAISE EXCEPTION 'hb_sources: pattern not found';
  END IF;
  EXECUTE out;
END $mig$;
