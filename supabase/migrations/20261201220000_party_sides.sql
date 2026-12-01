-- «غيّر النوع» beside «عدّل بياناته» on the customer and supplier pages (owner 2026-12-01): change the customer kind
-- (GM only, as before: `customer_set_kind`), make a supplier a customer too (with his kind), make a customer a supplier
-- too (the «إضافة مورد» form on the same party: `supplier_company_save`, contracting / GM, as before), and take one
-- side away — GM only (`customers.classify`), and only when that side has nothing open (owner: «لو مفيش حسابات
-- مفتوحة»). Nothing is deleted: the side's flag goes off, supplier services are deactivated, history stays.

-- what keeps a side open (empty = it may go); Arabic lines for the screen
CREATE OR REPLACE FUNCTION ops_private.party_side_blockers(_party uuid, _side text)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.parties;
  out text[] := '{}';
  n int;
  b jsonb;
  r jsonb;
  live constant text[] := ARRAY['awaiting', 'hotel_confirmation', 'confirmed'];
BEGIN
  SELECT * INTO p FROM public.parties WHERE id = _party;
  IF p.id IS NULL THEN RETURN ARRAY['الجهة مش موجودة']; END IF;
  IF _side = 'customer' THEN
    IF NOT p.is_customer THEN RETURN ARRAY['هو مش عميل أصلاً']; END IF;
    IF NOT p.is_supplier THEN out := out || 'دي صفته الوحيدة — أوقفه من «الحالة» بدل ما تشيلها'::text; END IF;
    SELECT count(*) INTO n FROM public.reservations r JOIN public.hotel_bookings h ON h.reservation_id = r.id
     WHERE r.customer_party_id = _party AND h.stage::text = ANY(live);
    IF n > 0 THEN out := out || format('عنده %s حجز لسه شغال', n); END IF;
  ELSIF _side = 'supplier' THEN
    IF NOT p.is_supplier THEN RETURN ARRAY['هو مش مورد أصلاً']; END IF;
    IF NOT p.is_customer THEN out := out || 'دي صفته الوحيدة — أوقفه من «الحالة» بدل ما تشيلها'::text; END IF;
    SELECT count(DISTINCT x.rid) INTO n FROM (
      SELECT s.reservation_id rid FROM public.reservation_stays s WHERE s.supplier_party_id = _party AND s.status::text <> 'cancelled'
      UNION ALL SELECT e.reservation_id FROM public.reservation_extras e WHERE e.supplier_party_id = _party AND e.status::text <> 'cancelled'
      UNION ALL SELECT t.reservation_id FROM public.reservation_transfers t WHERE t.supplier_party_id = _party AND t.status::text <> 'cancelled'
    ) x JOIN public.hotel_bookings h ON h.reservation_id = x.rid
    WHERE h.stage::text = ANY(live);
    IF n > 0 THEN out := out || format('عليه %s حجز لسه شغال', n); END IF;
    SELECT count(*) INTO n FROM public.accommodations a
     WHERE (a.supplier_party_id = _party OR a.intermediary_party_id = _party) AND a.status::text = 'active';
    IF n > 0 THEN out := out || format('مربوط بـ %s فندق (حساب الفندق أو وسيط له)', n); END IF;
  ELSE
    RETURN ARRAY['اختار عميل أو مورد'];
  END IF;

  -- money on that side, from the same balances the statement uses
  b := fin_private.party_balances_base(_party);
  FOR r IN SELECT * FROM jsonb_array_elements(coalesce(b->_side, '[]'::jsonb)) LOOP
    IF coalesce((r->>'net_balance')::numeric, 0) <> 0 OR coalesce((r->>'remaining')::numeric, 0) <> 0
       OR coalesce((r->>'unallocated_credit')::numeric, 0) <> 0 OR coalesce((r->>'unallocated_advance')::numeric, 0) <> 0
       OR coalesce((r->>'additions_open')::numeric, 0) <> 0 OR coalesce((r->>'pending_cost_lines')::numeric, 0) <> 0
       OR coalesce((r->>'pending_transfers')::numeric, 0) <> 0 OR coalesce((r->>'at_supplier')::numeric, 0) <> 0 THEN
      out := out || format('حسابه %s مش مقفول (الرصيد %s)', r->>'currency',
                           to_char(coalesce((r->>'net_balance')::numeric, 0), 'FM999,999,999,990.00'));
    END IF;
  END LOOP;
  SELECT count(*) INTO n FROM public.transfer_requests t WHERE t.party_id = _party AND t.status::text IN ('pending', 'approved');
  IF n > 0 THEN out := out || format('عليه %s طلب تحويل مفتوح', n); END IF;
  SELECT count(*) INTO n FROM public.fin_transfer_checks c WHERE c.party_id = _party AND c.status::text = 'pending';
  IF n > 0 THEN out := out || format('فيه %s تحويل مستني تأكيد الحسابات', n); END IF;
  RETURN out;
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_side_check(_party uuid, _side text)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT public.access_can('customers.classify') THEN
    RAISE EXCEPTION 'شيل صفة العميل أو المورد للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('blockers', to_jsonb(ops_private.party_side_blockers(_party, _side)));
END $function$;

CREATE OR REPLACE FUNCTION ops_private.party_side_remove(_party uuid, _side text, _reason text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.parties;
  why text[];
  rs text := left(btrim(coalesce(_reason, '')), 500);
BEGIN
  IF NOT public.access_can('customers.classify') THEN
    RAISE EXCEPTION 'شيل صفة العميل أو المورد للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  IF length(rs) < 3 THEN RAISE EXCEPTION 'اكتب السبب' USING ERRCODE = '23514'; END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  why := ops_private.party_side_blockers(_party, _side);
  IF cardinality(why) > 0 THEN
    RAISE EXCEPTION 'مينفعش: %', array_to_string(why, '، ') USING ERRCODE = '23514';
  END IF;
  IF _side = 'customer' THEN
    UPDATE public.parties SET is_customer = false WHERE id = _party;
  ELSE
    UPDATE public.supplier_services SET is_active = false WHERE party_id = _party AND is_active;
    UPDATE public.parties SET is_supplier = false WHERE id = _party;
  END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_side_remove', 'parties', _party, jsonb_build_object('side', _side, 'reason', rs));
  RETURN jsonb_build_object('id', _party, 'side', _side);
END $function$;

-- a supplier becomes a customer too, with his kind (a first classification needs no GM; changing one does)
CREATE OR REPLACE FUNCTION ops_private.party_make_customer(_party uuid, _kind text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  p public.parties;
  ctype text := CASE WHEN _kind IN ('travel_agency', 'staff_travel') THEN _kind END;
BEGIN
  IF NOT (public.access_can('customers.create') OR public.access_can('customers.edit')
          OR public.access_can('suppliers.edit') OR public.access_can('customers.classify')) THEN
    RAISE EXCEPTION 'مش مسموحلك تضيف عملاء' USING ERRCODE = '42501';
  END IF;
  IF coalesce(_kind, '') NOT IN ('travel_agency', 'staff_travel', 'authority') THEN
    RAISE EXCEPTION 'اختار نوع العميل: شركة سياحة / شركة لموظفيها / هيئة' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO p FROM public.parties WHERE id = _party FOR UPDATE;
  IF p.id IS NULL THEN RAISE EXCEPTION 'الجهة مش موجودة' USING ERRCODE = 'P0002'; END IF;
  IF p.is_customer THEN RAISE EXCEPTION 'هو عميل أصلاً — غيّر نوعه من «غيّر النوع»' USING ERRCODE = '23514'; END IF;
  IF p.status::text <> 'active' THEN RAISE EXCEPTION 'الجهة موقوفة' USING ERRCODE = '23514'; END IF;
  IF (p.org_kind IS NOT NULL OR p.company_type IS NOT NULL)
     AND (CASE WHEN p.org_kind = 'authority' THEN 'authority' ELSE coalesce(p.company_type, 'company') END) <> _kind THEN
    -- he was classified before (as a customer) and the kind changes: the GM's rule
    UPDATE public.parties SET is_customer = true WHERE id = _party;
    PERFORM ops_private.customer_set_kind(_party, _kind);
  ELSE
    UPDATE public.parties SET is_customer = true,
           org_kind = CASE WHEN _kind = 'authority' THEN 'authority' ELSE 'company' END,
           company_type = ctype
     WHERE id = _party;
  END IF;
  INSERT INTO public.audit_log(actor_id, action, entity, entity_id, details)
  VALUES (auth.uid(), 'party_make_customer', 'parties', _party, jsonb_build_object('kind', _kind));
  SELECT * INTO p FROM public.parties WHERE id = _party;
  RETURN jsonb_build_object('id', p.id, 'kind', ops_private.customer_kind(p), 'company_type', p.company_type);
END $function$;

CREATE OR REPLACE FUNCTION public.party_side_check(_party uuid, _side text)
 RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $function$ SELECT ops_private.party_side_check(_party, _side) $function$;
CREATE OR REPLACE FUNCTION public.party_side_remove(_party uuid, _side text, _reason text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.party_side_remove(_party, _side, _reason) $function$;
CREATE OR REPLACE FUNCTION public.party_make_customer(_party uuid, _kind text)
 RETURNS jsonb LANGUAGE sql SET search_path TO 'public'
AS $function$ SELECT ops_private.party_make_customer(_party, _kind) $function$;

REVOKE ALL ON FUNCTION ops_private.party_side_blockers(uuid, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION ops_private.party_side_check(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.party_side_remove(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION ops_private.party_make_customer(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_side_check(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_side_remove(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.party_make_customer(uuid, text) TO authenticated;
REVOKE ALL ON FUNCTION public.party_side_check(uuid, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.party_side_remove(uuid, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.party_make_customer(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_side_check(uuid, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.party_side_remove(uuid, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.party_make_customer(uuid, text) TO authenticated;
