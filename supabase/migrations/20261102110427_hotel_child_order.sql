-- Which child in a room is «the first child» is the hotel's policy, set by contracting:
-- oldest_first (default, as before) or youngest_first.
ALTER TABLE public.accommodations ADD COLUMN child_order text NOT NULL DEFAULT 'oldest_first'
  CHECK (child_order IN ('oldest_first','youngest_first'));
COMMENT ON COLUMN public.accommodations.child_order IS 'Child order in a room for child bands: oldest_first or youngest_first (hotel policy).';

CREATE OR REPLACE FUNCTION ops_private.child_sort(_hotel uuid, _ages jsonb)
RETURNS numeric[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(v::numeric ORDER BY
           CASE WHEN (SELECT child_order FROM public.accommodations WHERE id = _hotel) = 'youngest_first' THEN v::numeric ELSE -v::numeric END), '{}')
  FROM jsonb_array_elements_text(coalesce(_ages, '[]'::jsonb)) v
$$;

DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_child_quote(uuid,date,date,text,text,uuid,jsonb)'::regprocedure);
  nw := replace(src, $a$SELECT array_agg(v::numeric ORDER BY v::numeric DESC) INTO sorted FROM jsonb_array_elements_text(room) v;$a$,
                     $a$sorted := ops_private.child_sort(_hotel, room);$a$);
  IF nw = src THEN RAISE EXCEPTION 'quote patch failed'; END IF;
  EXECUTE nw;

  src := pg_get_functiondef('ops_private.hb_children_price(uuid)'::regprocedure);
  nw := replace(src, $a$SELECT array_agg(v::numeric ORDER BY v::numeric DESC) INTO ages FROM jsonb_array_elements_text(room) v;$a$,
                     $a$ages := ops_private.child_sort(st.accommodation_id, room);$a$);
  IF nw = src THEN RAISE EXCEPTION 'price patch failed'; END IF;
  EXECUTE nw;
END $patch$;
REVOKE ALL ON FUNCTION ops_private.child_sort(uuid, jsonb) FROM PUBLIC, anon;
