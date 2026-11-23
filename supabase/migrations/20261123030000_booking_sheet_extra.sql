-- «كل الحجوزات» as a dense sheet: what the board does not carry, per reservation — the customer's own name
-- (lead_guest, «اسم العميل»), people, the owner, when the customer pays, how, and the booking note.
-- Additive: a new read-only function; booking_board is untouched.
CREATE OR REPLACE FUNCTION ops_private.booking_sheet_extra(_ids uuid[])
RETURNS TABLE(reservation_id uuid, lead_guest text, adults integer, children integer, owner_name text,
              customer_due_date date, customer_pay_way text, notes text, source text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  RETURN QUERY
  SELECT r.id, coalesce(r.lead_guest, ''), coalesce(r.adults, 0)::int, coalesce(r.children, 0)::int,
         pr.full_name, r.customer_due_date, coalesce(r.customer_pay_way, ''),
         left(coalesce(r.notes, ''), 200), coalesce(r.source, '')
    FROM public.reservations r
    LEFT JOIN public.profiles pr ON pr.id = coalesce(r.owner_id, r.created_by)
   WHERE r.id = ANY(coalesce(_ids, '{}'::uuid[])) AND ops_private.res_visible(r.id);
END $$;

CREATE OR REPLACE FUNCTION public.booking_sheet_extra(_ids uuid[])
RETURNS TABLE(reservation_id uuid, lead_guest text, adults integer, children integer, owner_name text,
              customer_due_date date, customer_pay_way text, notes text, source text)
LANGUAGE sql SET search_path TO 'public'
AS $$ SELECT * FROM ops_private.booking_sheet_extra(_ids) $$;

REVOKE ALL ON FUNCTION ops_private.booking_sheet_extra(uuid[]) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_sheet_extra(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_sheet_extra(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION ops_private.booking_sheet_extra(uuid[]) TO authenticated;
