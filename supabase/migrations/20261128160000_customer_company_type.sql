-- «الشركة نوعين: شركة سياحة ولا شركة بتسفّر موظفيها … من بره تفضل شركة» (owner 2026-11-28, decisions P4 in
-- docs/strategy/decisions.md). The three customer kinds stay as people know them — فرد / شركة / هيئة — and a company
-- now carries its type underneath:
--   travel_agency = «شركة سياحة» (buys from us to resell — B2B)
--   staff_travel  = «شركة لموظفيها» (a company sending its own staff)
-- The business segment used by the strategy work (`ops_private.customer_segment`):
--   individual · travel_agency · staff_travel · authority (its own segment) · unclassified (a company with no type yet).
-- A NEW company must get its type (booking add and the customers page); an existing company found by name gets it
-- once if it had none. Changing a customer's kind or type afterwards is for the General Manager only
-- (`customers.classify`). Companies without a type are listed for the GM (`customers_to_classify`).
-- Nothing financial is touched.

ALTER TABLE public.parties ADD COLUMN IF NOT EXISTS company_type text;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'parties_company_type_check') THEN
    ALTER TABLE public.parties ADD CONSTRAINT parties_company_type_check
      CHECK (company_type IS NULL OR (company_type IN ('travel_agency', 'staff_travel')
                                      AND NOT is_individual AND coalesce(org_kind, 'company') = 'company'));
  END IF;
END $c$;
COMMENT ON COLUMN public.parties.company_type IS 'نوع الشركة: travel_agency = شركة سياحة (B2B) / staff_travel = شركة لموظفيها; null = لسه ماتصنّفتش';

INSERT INTO public.access_permissions (role_code, permission)
SELECT 'general_manager', 'customers.classify'
 WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = 'general_manager')
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION ops_private.customer_segment(p public.parties) RETURNS text
LANGUAGE sql STABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN p.is_individual THEN 'individual'
              WHEN p.org_kind = 'authority' THEN 'authority'
              ELSE coalesce(p.company_type, 'unclassified') END
$$;
GRANT EXECUTE ON FUNCTION ops_private.customer_segment(public.parties) TO authenticated;

-- adding a customer: «شركة سياحة» / «شركة لموظفيها» come as the kind, stored as company + its type
DO $do$
DECLARE s text; n text; f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['ops_private.booking_customer_add(text,text,text)',
                           'ops_private.customer_create(text,text,text,jsonb)'] LOOP
    s := pg_get_functiondef(f::regprocedure);
    n := replace(s, $a$p public.parties; existed boolean := false;$a$,
                    $a$p public.parties; existed boolean := false; ctype text;$a$);
    IF position($a$  IF _kind IS NULL OR _kind NOT IN ('company', 'authority', 'individual') THEN$a$ in n) > 0 THEN
      n := replace(n, $a$  IF _kind IS NULL OR _kind NOT IN ('company', 'authority', 'individual') THEN$a$,
        $a$  ctype := CASE WHEN _kind IN ('travel_agency', 'staff_travel') THEN _kind END;
  IF ctype IS NOT NULL THEN _kind := 'company'; END IF;
  IF _kind IS NULL OR _kind NOT IN ('company', 'authority', 'individual') THEN$a$);
    ELSE
      n := replace(n, $a$  IF _kind NOT IN ('company', 'authority', 'individual') THEN$a$,
        $a$  ctype := CASE WHEN _kind IN ('travel_agency', 'staff_travel') THEN _kind END;
  IF ctype IS NOT NULL THEN _kind := 'company'; END IF;
  IF _kind NOT IN ('company', 'authority', 'individual') THEN$a$);
    END IF;
    n := replace(n, $a$IF NOT p.is_customer THEN UPDATE public.parties SET is_customer = true WHERE id = pid; END IF;$a$,
      $a$IF NOT p.is_customer THEN UPDATE public.parties SET is_customer = true WHERE id = pid; END IF;
      IF ctype IS NOT NULL AND p.company_type IS NULL AND coalesce(p.org_kind, 'company') = 'company' THEN
        UPDATE public.parties SET company_type = ctype WHERE id = pid;  -- first classification, not a change
      END IF;$a$);
    n := replace(n, $a$      SELECT id INTO cat FROM public.party_categories$a$,
      $a$      IF _kind = 'company' AND ctype IS NULL THEN
        RAISE EXCEPTION 'اختار نوع الشركة: شركة سياحة ولا شركة لموظفيها' USING ERRCODE = '22023';
      END IF;
      SELECT id INTO cat FROM public.party_categories$a$);
    n := replace(n, $a$notes, org_kind)$a$, $a$notes, org_kind, company_type)$a$);
    n := replace(n, $a$CASE WHEN _kind = 'authority' THEN 'authority' END)$a$,
                    $a$CASE WHEN _kind = 'authority' THEN 'authority' END, ctype)$a$);
    n := replace(n, $a$'kind', ops_private.customer_kind(p),$a$,
      $a$'kind', ops_private.customer_kind(p), 'company_type', p.company_type, 'segment', ops_private.customer_segment(p),$a$);
    IF position('ctype text;' in n) = 0 OR position('ctype := CASE' in n) = 0 OR position('first classification' in n) = 0
       OR position('اختار نوع الشركة' in n) = 0 OR position('org_kind, company_type)' in n) = 0
       OR position($a$'authority' END, ctype)$a$ in n) = 0 OR position($a$'segment', ops_private.customer_segment(p)$a$ in n) = 0 THEN
      RAISE EXCEPTION '% not patched', f;
    END IF;
    EXECUTE n;
  END LOOP;

  -- the type and segment go out wherever the kind does
  s := pg_get_functiondef('ops_private.booking_customer_find(text,text)'::regprocedure);
  n := replace(s, $a$'kind', ops_private.customer_kind(p),$a$,
    $a$'kind', ops_private.customer_kind(p), 'company_type', p.company_type, 'segment', ops_private.customer_segment(p),$a$);
  IF n = s THEN RAISE EXCEPTION 'booking_customer_find not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.customer_directory()'::regprocedure);
  n := replace(s, $a$'kind', ops_private.customer_kind(c), 'is_supplier'$a$,
    $a$'kind', ops_private.customer_kind(c), 'company_type', c.company_type, 'segment', ops_private.customer_segment(c), 'is_supplier'$a$);
  IF n = s THEN RAISE EXCEPTION 'customer_directory not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.customer_profile_base(uuid)'::regprocedure);
  n := replace(s, $a$'kind', ops_private.customer_kind(p), 'is_supplier'$a$,
    $a$'kind', ops_private.customer_kind(p), 'company_type', p.company_type, 'segment', ops_private.customer_segment(p), 'is_supplier'$a$);
  IF n = s THEN RAISE EXCEPTION 'customer_profile_base not patched'; END IF;
  EXECUTE n;
END $do$;

-- changing the kind / type of an existing customer: General Manager only
CREATE OR REPLACE FUNCTION ops_private.customer_set_kind(_party uuid, _kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties; ctype text := CASE WHEN _kind IN ('travel_agency', 'staff_travel') THEN _kind END;
BEGIN
  IF NOT public.access_can('customers.classify') THEN
    RAISE EXCEPTION 'تغيير نوع العميل للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_kind, '') NOT IN ('company', 'authority', 'travel_agency', 'staff_travel') THEN
    RAISE EXCEPTION 'نوع عميل غير صالح' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL OR NOT p.is_customer THEN RAISE EXCEPTION 'العميل غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF p.is_individual THEN RAISE EXCEPTION 'الفرد بيفضل فرد — النوع ده للشركات والهيئات' USING ERRCODE = '23514'; END IF;
  UPDATE public.parties
     SET org_kind = CASE WHEN _kind = 'authority' THEN 'authority' ELSE 'company' END,
         company_type = CASE WHEN _kind = 'authority' THEN NULL WHEN ctype IS NOT NULL THEN ctype ELSE company_type END
   WHERE id = _party RETURNING * INTO p;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'customer_kind', 'parties', p.id,
          jsonb_build_object('kind', ops_private.customer_kind(p), 'company_type', p.company_type));
  RETURN jsonb_build_object('id', p.id, 'kind', ops_private.customer_kind(p), 'company_type', p.company_type,
                            'segment', ops_private.customer_segment(p));
END $$;

-- «صنّف الشركات»: companies with no type yet (demo ones marked), for the General Manager
CREATE OR REPLACE FUNCTION ops_private.customers_to_classify() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF NOT public.access_can('customers.classify') THEN
    RAISE EXCEPTION 'للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN coalesce((
    SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_demo', p.is_demo,
             'is_supplier', p.is_supplier, 'created_at', p.created_at,
             'bookings', (SELECT count(DISTINCT coalesce(r.group_id, r.id)) FROM public.reservations r
                           WHERE r.customer_party_id = p.id AND r.status <> 'draft'))
           ORDER BY p.is_demo, p.created_at)
      FROM public.parties p
     WHERE p.is_customer AND p.status = 'active' AND NOT p.is_individual
       AND coalesce(p.org_kind, 'company') = 'company' AND p.company_type IS NULL), '[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.customers_to_classify() RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.customers_to_classify() $$;

REVOKE ALL ON FUNCTION ops_private.customers_to_classify(), public.customers_to_classify() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.customers_to_classify(), public.customers_to_classify() TO authenticated;
