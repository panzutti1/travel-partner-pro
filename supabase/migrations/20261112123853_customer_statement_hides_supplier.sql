-- Customer statement («كشف حساب العميل») shows the hotel, never who we bought it from or what it cost us.
-- 1. party_statement_detail (customer side): an outside hotel's details lose the channel, the company and the
--    cost per night of each room line (they were in the data sent to the page, though not on screen).
-- 2. statement_entries: the running ledger names outside hotels too (it named contracted hotels only).
-- 3. ub_create: an outside hotel typed as «فندق …» is no longer titled «فندق فندق …».
DO $mig$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.party_statement_detail'::regproc);
  out := replace(src,
    $o$'confirmation', e.confirmation_no, 'details', e.details)$o$,
    $n$'confirmation', e.confirmation_no,
                   'details', CASE WHEN _side = 'customer' THEN
                       (coalesce(e.details, '{}') - 'channel' - 'supplier_id' - 'supplier_name' - 'cost' - 'cost_total')
                       || CASE WHEN jsonb_typeof(e.details->'room_lines') = 'array' THEN jsonb_build_object('room_lines',
                            (SELECT coalesce(jsonb_agg(rl - 'cost_night' - 'cost'), '[]') FROM jsonb_array_elements(e.details->'room_lines') rl))
                          ELSE '{}' END
                     ELSE e.details END)$n$);
  IF out = src THEN RAISE EXCEPTION 'party_statement_detail: pattern not found'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('fin_private.statement_entries'::regproc);
  out := replace(src,
    $o$(SELECT string_agg(DISTINCT a.name, '، ') FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
        WHERE s.reservation_id = r.id AND s.status <> 'cancelled') hotels$o$,
    $n$(SELECT string_agg(DISTINCT h.n, '، ') FROM (
          SELECT a.name n FROM public.reservation_stays s JOIN public.accommodations a ON a.id = s.accommodation_id
           WHERE s.reservation_id = r.id AND s.status <> 'cancelled'
          UNION ALL
          SELECT nullif(btrim(e.details->>'hotel_name'), '') FROM public.reservation_extras e
           WHERE e.reservation_id = r.id AND e.status <> 'cancelled' AND e.details->>'external' = 'true') h) hotels$n$);
  IF out = src THEN RAISE EXCEPTION 'statement_entries: pattern not found'; END IF;
  EXECUTE out;

  src := pg_get_functiondef('ops_private.ub_create'::regproc);
  out := replace(src,
    $o$ttl := 'فندق ' || btrim(ln->>'hotel_name')$o$,
    $n$ttl := CASE WHEN btrim(ln->>'hotel_name') LIKE 'فندق%' THEN '' ELSE 'فندق ' END || btrim(ln->>'hotel_name')$n$);
  IF out = src THEN RAISE EXCEPTION 'ub_create: pattern not found'; END IF;
  EXECUTE out;
END $mig$;
