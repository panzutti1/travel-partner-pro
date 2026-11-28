-- «أي صفحة فيها اسم العميل أو المورد لو دست عليه يفتح صفحته» (owner 2026-11-28). Lists that carry only the
-- booking (or a party without saying customer / supplier) link the name to /customer?res= or ?party=; this tells
-- the page whose page to open. Only the id and the side come back — the page itself checks its own rights.
-- Same rights as the «العملاء» / «الموردين» pages, so someone who can open those pages (finance included) is not
-- stopped by reservations / parties table policies on the way.
CREATE OR REPLACE FUNCTION ops_private.party_page_of(_reservation uuid, _party uuid)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  cust_rights boolean := public.access_can('customers.view') OR public.access_can('hotel_bookings.manage')
                         OR public.access_can('receipts.create') OR public.access_can('finance.view');
  supp_rights boolean := public.access_can('suppliers.view') OR public.access_can('hotel_bookings.manage')
                         OR public.access_can('finance.view') OR public.access_can('hotels.manage');
  p public.parties%ROWTYPE;
  pid uuid := _party;
BEGIN
  IF auth.uid() IS NULL OR NOT (cust_rights OR supp_rights) THEN RETURN NULL; END IF;
  IF pid IS NULL AND _reservation IS NOT NULL THEN
    SELECT r.customer_party_id INTO pid FROM public.reservations r WHERE r.id = _reservation;
  END IF;
  IF pid IS NULL THEN RETURN NULL; END IF;
  SELECT * INTO p FROM public.parties WHERE id = pid;
  IF NOT FOUND THEN RETURN NULL; END IF;
  -- a booking's customer, or a party that is a customer (or neither) → the customer page; supplier-only → «الموردين»
  IF _party IS NULL OR p.is_customer OR NOT p.is_supplier THEN
    RETURN CASE WHEN cust_rights THEN jsonb_build_object('id', p.id, 'side', 'customer') END;
  END IF;
  RETURN CASE WHEN supp_rights THEN jsonb_build_object('id', p.id, 'side', 'supplier') END;
END $function$;

CREATE OR REPLACE FUNCTION public.party_page_of(_reservation uuid DEFAULT NULL, _party uuid DEFAULT NULL)
RETURNS jsonb
LANGUAGE sql
STABLE
SET search_path TO 'public'
AS $function$ SELECT ops_private.party_page_of(_reservation, _party) $function$;

REVOKE ALL ON FUNCTION ops_private.party_page_of(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.party_page_of(uuid, uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.party_page_of(uuid, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.party_page_of(uuid, uuid) TO authenticated;
