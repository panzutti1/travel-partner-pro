-- «إنشاء حجز» customer (owner's decision 2026-11-12): the agent first picks «شركة / هيئة» or «فرد»,
-- searches that kind, and when it isn't there registers it on the spot with a name and a phone only;
-- the rest of a company's data is completed later on «العملاء والموردون».
--   booking_customer_find(_kind company|individual, _q) — name, code or phone (digits), that kind only
--   booking_customer_add(_kind, _name, _phone) — company → «الجهات والمؤسسات» (CRP); individual → the
--     same rules as before (ub_customer: same name + phone = the same customer, a phone that belongs to
--     another name is refused). A company name already registered returns that company (a supplier with
--     that name becomes a customer too).
CREATE OR REPLACE FUNCTION ops_private.booking_customer_find(_kind text, _q text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE q text := btrim(coalesce(_q, '')); d text := regexp_replace(coalesce(_q, ''), '\D', '', 'g');
        k text := public.md_name_key(btrim(coalesce(_q, '')));
BEGIN
  IF NOT public.access_can('hotel_bookings.manage') THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز' USING ERRCODE = '42501';
  END IF;
  IF _kind NOT IN ('company', 'individual') THEN RAISE EXCEPTION 'نوع عميل غير صالح' USING ERRCODE = '22023'; END IF;
  IF length(q) < 2 THEN RETURN '[]'; END IF;
  RETURN coalesce((
    SELECT jsonb_agg(x ORDER BY x->>'rank', x->>'name') FROM (
      SELECT jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_individual', p.is_individual,
               'phone', coalesce((SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active
                                   AND coalesce(c.phone, '') <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1), ''),
               'rank', CASE WHEN p.name_key = k THEN '0' WHEN p.name_key LIKE k || '%' THEN '1' ELSE '2' END) x
      FROM public.parties p
      WHERE p.is_customer AND p.status = 'active' AND NOT coalesce(p.is_demo, false)
        AND p.is_individual = (_kind = 'individual')
        AND (p.name_key LIKE '%' || k || '%' OR p.code ILIKE q || '%'
             OR (length(d) >= 5 AND EXISTS (SELECT 1 FROM public.party_contacts c WHERE c.party_id = p.id
                                              AND regexp_replace(c.phone, '\D', '', 'g') LIKE '%' || d || '%')))
      LIMIT 12) z), '[]');
END $$;

CREATE OR REPLACE FUNCTION ops_private.booking_customer_add(_kind text, _name text, _phone text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE nm text := btrim(coalesce(_name, '')); ph text := btrim(coalesce(_phone, ''));
        digits text := regexp_replace(coalesce(_phone, ''), '\D', '', 'g'); pid uuid; cat uuid;
        p public.parties; existed boolean := false;
BEGIN
  IF NOT public.access_can('hotel_bookings.manage') THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز' USING ERRCODE = '42501';
  END IF;
  IF _kind NOT IN ('company', 'individual') THEN RAISE EXCEPTION 'نوع عميل غير صالح' USING ERRCODE = '22023'; END IF;
  IF length(nm) < 2 THEN RAISE EXCEPTION 'اكتب الاسم' USING ERRCODE = '23514'; END IF;
  IF length(digits) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون صحيح' USING ERRCODE = '23514'; END IF;

  IF _kind = 'individual' THEN
    pid := ops_private.ub_customer(NULL, jsonb_build_object('kind', 'individual', 'name', nm, 'phone', ph), 'EGP');
  ELSE
    SELECT * INTO p FROM public.parties
     WHERE NOT is_individual AND name_key = public.md_name_key(nm) AND status = 'active'
     ORDER BY is_customer DESC, created_at LIMIT 1;
    IF p.id IS NOT NULL THEN
      existed := true;
      pid := p.id;
      IF NOT p.is_customer THEN UPDATE public.parties SET is_customer = true WHERE id = pid; END IF;
    ELSE
      SELECT id INTO cat FROM public.party_categories WHERE is_active AND code_prefix = 'CRP' ORDER BY sort_order LIMIT 1;
      IF cat IS NULL THEN RAISE EXCEPTION 'لا يوجد تصنيف «الجهات والمؤسسات» للعملاء' USING ERRCODE = '23514'; END IF;
      INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes)
      VALUES ('', left(nm, 200), cat, true, 'EGP', 'أُضيف من «إنشاء حجز» بالاسم والتليفون — باقي البيانات تتكمل بعدين')
      RETURNING id INTO pid;
      INSERT INTO public.party_contacts(party_id, department, name, phone, is_primary)
      VALUES (pid, 'reservations', '', left(ph, 40), true);
    END IF;
  END IF;

  SELECT * INTO p FROM public.parties WHERE id = pid;
  RETURN jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_individual', p.is_individual,
    'existed', existed,
    'phone', coalesce((SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id AND c.is_active
                        AND coalesce(c.phone, '') <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1), ph));
END $$;

REVOKE ALL ON FUNCTION ops_private.booking_customer_find(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.booking_customer_add(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_customer_find(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION ops_private.booking_customer_add(text, text, text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.booking_customer_find(_kind text, _q text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public' AS $$ SELECT ops_private.booking_customer_find(_kind, _q) $$;
CREATE OR REPLACE FUNCTION public.booking_customer_add(_kind text, _name text, _phone text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.booking_customer_add(_kind, _name, _phone) $$;
REVOKE ALL ON FUNCTION public.booking_customer_find(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_customer_add(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_customer_find(text, text) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.booking_customer_add(text, text, text) TO authenticated, service_role;
