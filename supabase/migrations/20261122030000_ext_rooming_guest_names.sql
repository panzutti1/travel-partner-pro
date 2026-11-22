-- An outside hotel's rooming sheet (names typed per room, details.rooming) also fills the service's flat
-- `guest_names` (owner 2026-11-22: «التسكين يكون متوصل بكل حاجة»): the customer's account statement and the booking
-- search read `reservation_extras.guest_names`, so they now see the names typed in the sheet, in room order.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.ext_rooming_import'::regproc); n text;
BEGIN
  n := replace(s,
    $x$UPDATE public.reservation_extras SET details = details || jsonb_build_object('rooming', rooming) WHERE id = e.id$x$,
    $x$UPDATE public.reservation_extras SET details = details || jsonb_build_object('rooming', rooming),
         guest_names = coalesce((SELECT array_agg(btrim(z.g) ORDER BY t.i, z.k)
              FROM jsonb_array_elements(e.details->'room_lines') WITH ORDINALITY AS t(l, i),
                   LATERAL jsonb_array_elements_text(CASE WHEN jsonb_typeof(rooming->((t.i - 1)::text || ':' || coalesce(t.l->>'room', ''))->'names') = 'array'
                                                          THEN rooming->((t.i - 1)::text || ':' || coalesce(t.l->>'room', ''))->'names' ELSE '[]'::jsonb END)
                   WITH ORDINALITY AS z(g, k)
             WHERE btrim(z.g) <> '' AND z.k <= greatest(coalesce((t.l->>'qty')::int, 1), 1)), '{}')
       WHERE id = e.id$x$);
  IF n = s THEN RAISE EXCEPTION 'ext_rooming_import not patched'; END IF;
  EXECUTE n;
END $do$;
