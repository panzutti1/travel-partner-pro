-- Rollback-only: run after 20261125040000_route_search_both_ways.sql.
DO $$
DECLARE gm text := 'bb05656c-e8fd-46cb-ad56-10e4164d2dc2'; got text; t record;
BEGIN
  PERFORM set_config('request.jwt.claims', json_build_object('sub', gm, 'role', 'authenticated')::text, true);
  PERFORM set_config('request.jwt.claim.sub', gm, true);
  FOR t IN SELECT * FROM (VALUES
    ('القاهرة', 'الغردقة', 'Blue Bus Demo, El Gouna Transport Demo, Go Bus Demo, Super Jet Demo, ايوتا'),
    ('الغردقة', 'القاهرة', 'Blue Bus Demo, El Gouna Transport Demo, Go Bus Demo, Super Jet Demo, ايوتا'),
    ('القاهره', 'الغردقه', 'Blue Bus Demo, El Gouna Transport Demo, Go Bus Demo, Super Jet Demo, ايوتا'),
    ('الاسكندرية', 'الغردقة', 'Super Jet Demo'),
    ('الغردقة', 'الإسكندرية', 'Super Jet Demo'),
    ('القاهرة', 'شرم الشيخ', 'East Delta Demo, Go Bus Demo'),
    ('القاهرة', 'اسوان', NULL),
    ('', 'دهب', 'East Delta Demo')) v(f, tt, want) LOOP
    SELECT string_agg(x.name, ', ' ORDER BY x.name) INTO got FROM public.service_suppliers('transport', '', '', t.f, t.tt) x;
    IF got IS DISTINCT FROM t.want THEN RAISE EXCEPTION '% → %: got %, want %', t.f, t.tt, got, t.want; END IF;
  END LOOP;
  RAISE EXCEPTION 'R:ok';
END $$;
