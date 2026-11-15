-- Owner 2026-11-15: the reservations manager may also book a full trip day. A permission of its own
-- (daytrips.overbook) so this does not widen hotel overbooking (reservations.approve stays as it is).
INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'daytrips.overbook' FROM unnest(ARRAY['general_manager', 'system_administrator', 'reservations_manager']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

DO $$
DECLARE src text; patched text;
BEGIN
  src := pg_get_functiondef('ops_private.trip_price(uuid,jsonb,date)'::regprocedure);
  patched := replace(src, $q$IF taken + persons > cap AND NOT public.access_can('reservations.approve') THEN$q$,
    $q$IF taken + persons > cap AND NOT (public.access_can('daytrips.overbook') OR public.access_can('reservations.approve')) THEN$q$);
  IF patched = src THEN RAISE EXCEPTION 'patch failed: trip_price'; END IF;
  EXECUTE patched;
END $$;
