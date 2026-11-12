-- What «إنشاء حجز» needs to book an outside hotel, for the booking team (sales can't read the
-- supplier list itself): registered hotels («مباشر») and intermediary companies («وسيط»), names
-- and places only — no money, no account numbers.
CREATE OR REPLACE FUNCTION ops_private.hb_sources()
RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $function$
BEGIN
  IF NOT (public.access_can('hotel_bookings.manage') OR public.access_can('suppliers.view')) THEN
    RAISE EXCEPTION 'هذا الإجراء لفريق الحجز' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'hotels', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name, 'city', coalesce(d.name, ''),
                                          'address', coalesce(a.address, ''), 'contracted', a.contract_mode = 'contracted')
                       ORDER BY a.name)
        FROM public.accommodations a LEFT JOIN public.destinations d ON d.id = a.destination_id
       WHERE a.status = 'active' AND NOT coalesce(a.is_demo, false)), '[]'),
    'companies', coalesce((
      SELECT jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name,
                                          'phone', coalesce((SELECT c.phone FROM public.party_contacts c WHERE c.party_id = p.id
                                                              ORDER BY c.is_primary DESC LIMIT 1), ''))
                       ORDER BY p.name)
        FROM public.parties p
       WHERE p.is_supplier AND p.status = 'active' AND 'agency' = ANY(p.supplier_types)
         AND NOT coalesce(p.is_demo, false)), '[]'));
END $function$;
GRANT EXECUTE ON FUNCTION ops_private.hb_sources() TO authenticated, service_role;
CREATE OR REPLACE FUNCTION public.hotel_booking_sources()
RETURNS jsonb LANGUAGE sql STABLE SET search_path = public
AS $$ SELECT ops_private.hb_sources() $$;
REVOKE ALL ON FUNCTION public.hotel_booking_sources() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_sources() TO authenticated;
