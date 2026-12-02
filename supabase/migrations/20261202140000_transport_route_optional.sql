-- A transport company's route («خط السير») is optional (owner 2026-12-02): «ما تخليهاش إجباري، خليها اختياري».
-- An empty side means any place, so a company with no route shows on every route in «إنشاء حجز» (owner's choice:
-- always, beside the companies on that route). Every active transport supplier with no transport service gets one
-- with no route, so it shows at all (owner's choice; e.g. «ايوتا اسلام»). Owner approved dropping the CHECK below.

ALTER TABLE public.supplier_services DROP CONSTRAINT IF EXISTS supplier_services_route;

-- ops_private.svc_search: an empty route side of a transport service matches anything (guarded text replace)
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.svc_search(text,text,text,text,text)'::regprocedure);
        a text := $q$(nf = '' OR ops_private.ar_fold(s.route_from) LIKE$q$;
        b text := $q$(nt = '' OR ops_private.ar_fold(s.route_to) LIKE$q$;
        c text := $q$(nf = '' OR ops_private.ar_fold(s.route_to) LIKE$q$;
        d text := $q$(nt = '' OR ops_private.ar_fold(s.route_from) LIKE$q$;
BEGIN
  IF position(a IN def) = 0 OR position(b IN def) = 0 OR position(c IN def) = 0 OR position(d IN def) = 0
     OR position('route_open' IN def) > 0 THEN
    RAISE EXCEPTION 'svc_search changed — not patched';
  END IF;
  def := replace(def, a, $q$(nf = '' OR (s.kind = 'transport' AND btrim(s.route_from) = '') /* route_open */ OR ops_private.ar_fold(s.route_from) LIKE$q$);
  def := replace(def, b, $q$(nt = '' OR (s.kind = 'transport' AND btrim(s.route_to) = '') OR ops_private.ar_fold(s.route_to) LIKE$q$);
  def := replace(def, c, $q$(nf = '' OR (s.kind = 'transport' AND btrim(s.route_to) = '') OR ops_private.ar_fold(s.route_to) LIKE$q$);
  def := replace(def, d, $q$(nt = '' OR (s.kind = 'transport' AND btrim(s.route_from) = '') OR ops_private.ar_fold(s.route_from) LIKE$q$);
  EXECUTE def;
END $do$;

-- transport suppliers with no transport service: one with no route («كل الخطوط»)
INSERT INTO public.supplier_services(party_id, kind, title, countries, route_from, route_to, notes, is_active)
SELECT p.id, 'transport', '', '{}', '', '', '', true
  FROM public.parties p
 WHERE p.is_supplier AND p.status = 'active' AND 'transport' = ANY (p.supplier_types)
   AND NOT EXISTS (SELECT 1 FROM public.supplier_services s WHERE s.party_id = p.id AND s.kind = 'transport' AND s.is_active);
