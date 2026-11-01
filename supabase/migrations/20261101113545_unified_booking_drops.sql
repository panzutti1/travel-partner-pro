-- Second half of the unified booking change (schema only, no data removed):
--   * individuals may share a name (they are told apart by phone): the old all-parties unique name
--     index goes; parties_name_key_org_uq (companies, agencies, suppliers) replaces it.
--   * an external hotel is a service line with service_kind 'hotel'.
DROP INDEX IF EXISTS public.parties_name_key_uq;

ALTER TABLE public.reservation_extras DROP CONSTRAINT reservation_extras_service_kind_check;
ALTER TABLE public.reservation_extras ADD CONSTRAINT reservation_extras_service_kind_check
  CHECK (service_kind IS NULL OR service_kind IN ('flight','hajj','umrah','visa','transport','hotel','other'));
