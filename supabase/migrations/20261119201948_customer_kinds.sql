-- Customers are «شركة» / «هيئة» / «فرد» (owner 2026-11-19). Individuals stay `is_individual`; the others carry
-- `org_kind` company | authority (null = company, so every existing customer reads as a company until changed).
ALTER TABLE public.parties ADD COLUMN IF NOT EXISTS org_kind text;
DO $c$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'parties_org_kind_check') THEN
    ALTER TABLE public.parties ADD CONSTRAINT parties_org_kind_check
      CHECK (org_kind IS NULL OR (org_kind IN ('company', 'authority') AND NOT is_individual));
  END IF;
END $c$;
COMMENT ON COLUMN public.parties.org_kind IS 'شركة / هيئة for a non-individual customer (null = شركة)';

CREATE OR REPLACE FUNCTION ops_private.customer_kind(p public.parties) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE WHEN p.is_individual THEN 'individual' ELSE coalesce(p.org_kind, 'company') END
$$;

-- finding / adding a customer in «إنشاء حجز»: three kinds
DO $do$
DECLARE s text; n text;
BEGIN
  s := pg_get_functiondef('ops_private.booking_customer_find'::regproc);
  n := replace(s, $$IF _kind NOT IN ('company', 'individual') THEN$$, $$IF _kind NOT IN ('company', 'authority', 'individual') THEN$$);
  n := replace(n, $$AND p.is_individual = (_kind = 'individual')$$,
    $$AND ops_private.customer_kind(p) = _kind$$);
  n := replace(n, $$'is_individual', p.is_individual,$$, $$'is_individual', p.is_individual, 'kind', ops_private.customer_kind(p),$$);
  IF n = s OR position('customer_kind(p) = _kind' in n) = 0 THEN RAISE EXCEPTION 'booking_customer_find not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.booking_customer_add'::regproc);
  n := replace(s, $$IF _kind NOT IN ('company', 'individual') THEN$$, $$IF _kind NOT IN ('company', 'authority', 'individual') THEN$$);
  n := replace(n, $$INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes)
      VALUES ('', left(nm, 200), cat, true, 'EGP', 'أُضيف من «إنشاء حجز» بالاسم والتليفون — باقي البيانات تتكمل بعدين')$$,
    $$INSERT INTO public.parties(code, name, category_id, is_customer, default_currency, notes, org_kind)
      VALUES ('', left(nm, 200), cat, true, 'EGP', 'أُضيف من «إنشاء حجز» بالاسم والتليفون — باقي البيانات تتكمل بعدين',
              CASE WHEN _kind = 'authority' THEN 'authority' END)$$);
  n := replace(n, $$RETURN jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_individual', p.is_individual,$$,
    $$RETURN jsonb_build_object('id', p.id, 'name', p.name, 'code', p.code, 'is_individual', p.is_individual,
    'kind', ops_private.customer_kind(p),$$);
  IF position('org_kind)' in n) = 0 OR position('customer_kind(p)' in n) = 0 THEN RAISE EXCEPTION 'booking_customer_add not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.customer_directory'::regproc);
  n := replace(s, $$'is_individual', c.is_individual,$$, $$'is_individual', c.is_individual, 'kind', ops_private.customer_kind(c),$$);
  IF n = s THEN RAISE EXCEPTION 'customer_directory not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.customer_profile'::regproc);
  n := replace(s, $$'is_individual', p.is_individual,$$, $$'is_individual', p.is_individual, 'kind', ops_private.customer_kind(p),$$);
  IF n = s THEN RAISE EXCEPTION 'customer_profile not patched'; END IF;
  EXECUTE n;

  s := pg_get_functiondef('ops_private.booking_manifest'::regproc);
  n := replace(s, $$'customer_individual', pa.is_individual,$$, $$'customer_individual', pa.is_individual, 'customer_kind', ops_private.customer_kind(pa),$$);
  IF n = s THEN RAISE EXCEPTION 'booking_manifest not patched'; END IF;
  EXECUTE n;
END $do$;

-- «شركة» ⇄ «هيئة» from the customer page (an individual stays an individual)
CREATE OR REPLACE FUNCTION ops_private.customer_set_kind(_party uuid, _kind text) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE p public.parties;
BEGIN
  IF NOT (public.access_can('customers.edit') OR public.access_can('hotel_bookings.manage')) THEN
    RAISE EXCEPTION 'مش مسموحلك تغيّر نوع العميل' USING ERRCODE = '42501';
  END IF;
  IF _kind NOT IN ('company', 'authority') THEN RAISE EXCEPTION 'نوع عميل غير صالح' USING ERRCODE = '22023'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL OR NOT p.is_customer THEN RAISE EXCEPTION 'العميل غير موجود' USING ERRCODE = 'P0002'; END IF;
  IF p.is_individual THEN RAISE EXCEPTION 'الفرد بيفضل فرد — النوع ده للشركات والهيئات' USING ERRCODE = '23514'; END IF;
  UPDATE public.parties SET org_kind = _kind WHERE id = _party RETURNING * INTO p;
  RETURN jsonb_build_object('id', p.id, 'kind', ops_private.customer_kind(p));
END $$;
CREATE OR REPLACE FUNCTION public.customer_set_kind(_party uuid, _kind text) RETURNS jsonb
LANGUAGE sql SET search_path TO 'public' AS $$ SELECT ops_private.customer_set_kind(_party, _kind) $$;
REVOKE ALL ON FUNCTION ops_private.customer_set_kind(uuid, text), public.customer_set_kind(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_set_kind(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.customer_set_kind(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.customer_kind(public.parties) TO authenticated;
