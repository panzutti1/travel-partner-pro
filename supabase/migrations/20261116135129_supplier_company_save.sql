-- One company, many services (owner 2026-11-16): «إضافة مورد» = فندق or شركة; a company says what it
-- gives us (hotel intermediary and / or services), whether we deal with it on contract (prices with
-- us) or «خارجي» (we ask for the price each time), its contact person, currency and how it confirms.
CREATE FUNCTION pg_temp.rep(_s text, _a text, _b text) RETURNS text LANGUAGE plpgsql AS $f$
BEGIN
  IF position(_a in _s) = 0 THEN RAISE EXCEPTION 'patch text not found: %', left(_a, 90); END IF;
  RETURN replace(_s, _a, _b);
END $f$;

ALTER TABLE public.parties
  ADD COLUMN IF NOT EXISTS deal_mode text CHECK (deal_mode IN ('contracted', 'external')),
  ADD COLUMN IF NOT EXISTS confirm_via text NOT NULL DEFAULT '' CHECK (confirm_via IN ('', 'whatsapp', 'email', 'phone', 'portal', 'other')),
  ADD COLUMN IF NOT EXISTS confirm_hours integer CHECK (confirm_hours BETWEEN 0 AND 720);
COMMENT ON COLUMN public.parties.deal_mode IS 'Supplier: contracted (prices / offers with us) or external (asked for the price each time); null = not said';

CREATE OR REPLACE FUNCTION ops_private.supplier_company_save(_party uuid, _p jsonb)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pid uuid := _party; nm text := btrim(coalesce(_p->>'name', '')); ph text := btrim(coalesce(_p->>'phone', ''));
        em text := btrim(coalesce(_p->>'email', '')); svc jsonb := coalesce(_p->'services', '[]');
        agent boolean := coalesce((_p->>'agent')::boolean, false); cust boolean := coalesce((_p->>'is_customer')::boolean, false);
        nts text := left(coalesce(_p->>'notes', ''), 2000); cname text := left(btrim(coalesce(_p->>'contact_name', '')), 120);
        cphone text := left(btrim(coalesce(_p->>'contact_phone', '')), 40); cur text := upper(btrim(coalesce(_p->>'currency', '')));
        deal text := nullif(btrim(coalesce(_p->>'deal_mode', '')), ''); via text := btrim(coalesce(_p->>'confirm_via', ''));
        hrs int := nullif(_p->>'confirm_hours', '')::int; hotel text;
BEGIN
  IF pid IS NULL AND NOT public.access_can('suppliers.create') THEN RAISE EXCEPTION 'إضافة الموردين للتعاقدات' USING ERRCODE = '42501'; END IF;
  IF pid IS NOT NULL AND NOT public.access_can('suppliers.edit') THEN RAISE EXCEPTION 'تعديل الموردين للتعاقدات' USING ERRCODE = '42501'; END IF;
  IF jsonb_typeof(svc) <> 'array' THEN RAISE EXCEPTION 'قائمة الخدمات غير صالحة' USING ERRCODE = '22023'; END IF;
  IF NOT agent AND jsonb_array_length(svc) = 0 THEN
    RAISE EXCEPTION 'اختار الشركة بتقدم إيه (وسيط فنادق أو خدمة واحدة على الأقل)' USING ERRCODE = '23514';
  END IF;
  IF cphone <> '' AND length(regexp_replace(cphone, '\D', '', 'g')) < 7 THEN
    RAISE EXCEPTION 'رقم الشخص المسؤول مش مظبوط' USING ERRCODE = '23514';
  END IF;

  IF jsonb_array_length(svc) > 0 THEN
    pid := ops_private.svc_supplier_save(_party, nm, ph, em, cust, svc, nts);
  ELSIF pid IS NULL THEN
    pid := ops_private.hotel_agent_save(nm, ph, em, nts);
    UPDATE public.parties SET is_customer = is_customer OR cust WHERE id = pid;
  ELSE
    IF length(regexp_replace(ph, '\D', '', 'g')) < 7 THEN RAISE EXCEPTION 'اكتب رقم تليفون الشركة' USING ERRCODE = '23514'; END IF;
    UPDATE public.parties SET name = CASE WHEN nm <> '' THEN nm ELSE name END, is_supplier = true,
           is_customer = is_customer OR cust
     WHERE id = pid;
    UPDATE public.supplier_services SET is_active = false WHERE party_id = pid AND is_active;
  END IF;

  IF agent THEN
    UPDATE public.parties SET supplier_types = CASE WHEN 'agency' = ANY(supplier_types) THEN supplier_types ELSE supplier_types || ARRAY['agency'] END
     WHERE id = pid;
  ELSE
    SELECT name INTO hotel FROM public.accommodations WHERE intermediary_party_id = pid AND status = 'active' LIMIT 1;
    IF hotel IS NOT NULL THEN
      RAISE EXCEPTION 'الشركة دي وسيط لفندق «%» — غيّر الفندق الأول قبل ما تشيل «وسيط فنادق»', hotel USING ERRCODE = '23514';
    END IF;
    UPDATE public.parties SET supplier_types = array_remove(supplier_types, 'agency') WHERE id = pid;
  END IF;

  IF cur <> '' AND NOT EXISTS (SELECT 1 FROM public.currencies WHERE code = cur) THEN
    RAISE EXCEPTION 'العملة مش معروفة' USING ERRCODE = '23514';
  END IF;
  UPDATE public.parties SET
    default_currency = CASE WHEN cur <> '' THEN cur ELSE default_currency END,
    deal_mode = deal, confirm_via = via, confirm_hours = hrs,
    notes = CASE WHEN _p ? 'notes' THEN nts ELSE notes END
   WHERE id = pid;

  IF cname <> '' OR cphone <> '' THEN
    IF cphone <> '' AND EXISTS (SELECT 1 FROM public.party_contacts WHERE party_id = pid
                                 AND regexp_replace(phone, '\D', '', 'g') = regexp_replace(cphone, '\D', '', 'g')) THEN
      UPDATE public.party_contacts SET name = CASE WHEN cname <> '' THEN cname ELSE name END, is_active = true
       WHERE party_id = pid AND regexp_replace(phone, '\D', '', 'g') = regexp_replace(cphone, '\D', '', 'g');
    ELSIF cphone <> '' THEN
      INSERT INTO public.party_contacts(party_id, department, name, phone, email, is_primary)
      VALUES (pid, 'reservations', coalesce(nullif(cname, ''), nm), cphone, '', false);
    ELSE
      UPDATE public.party_contacts SET name = cname
       WHERE id = (SELECT id FROM public.party_contacts WHERE party_id = pid AND is_active ORDER BY is_primary DESC, created_at LIMIT 1);
    END IF;
  END IF;
  RETURN pid;
END $$;
REVOKE ALL ON FUNCTION ops_private.supplier_company_save(uuid, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION ops_private.supplier_company_save(uuid, jsonb) TO authenticated;
CREATE OR REPLACE FUNCTION public.supplier_company_save(_party uuid, _p jsonb)
RETURNS uuid LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.supplier_company_save(_party, _p) $$;
REVOKE ALL ON FUNCTION public.supplier_company_save(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_company_save(uuid, jsonb) TO authenticated;

-- directory and profile: the deal the company is on, and how it confirms
DO $do$
DECLARE src text; out text;
BEGIN
  src := pg_get_functiondef('ops_private.supplier_directory'::regproc);
  out := pg_temp.rep(src, $a$      'contracted', EXISTS ($a$, $a$      'deal_mode', p.deal_mode,
      'contracted', CASE WHEN p.deal_mode IS NOT NULL THEN p.deal_mode = 'contracted' ELSE EXISTS ($a$);
  out := pg_temp.rep(out, $a$                    OR EXISTS (SELECT 1 FROM public.service_offers o WHERE o.supplier_party_id = p.id AND o.is_active),$a$,
                          $a$                    OR EXISTS (SELECT 1 FROM public.service_offers o WHERE o.supplier_party_id = p.id AND o.is_active) END,$a$);
  EXECUTE out;
  src := pg_get_functiondef('ops_private.supplier_profile(uuid)'::regprocedure);
  out := pg_temp.rep(src, $a$'payment_mode', p.payment_mode,$a$,
    $a$'payment_mode', p.payment_mode, 'deal_mode', p.deal_mode, 'confirm_via', p.confirm_via, 'confirm_hours', p.confirm_hours,$a$);
  out := pg_temp.rep(out, $a$    'services', (SELECT coalesce(jsonb_agg(jsonb_build_object('kind', s.kind,$a$,
                          $a$    'services', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', s.id, 'kind', s.kind,$a$);
  EXECUTE out;
END $do$;
