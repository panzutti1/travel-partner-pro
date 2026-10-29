-- Supplier payables (مستحقات الدفع): what we owe each hotel / service supplier, booking by booking,
-- and by when. Due date = arrival − the supplier's payment days (default 3), unless finance fixed a
-- date for that booking.

ALTER TABLE public.parties ADD COLUMN IF NOT EXISTS payment_due_days smallint NOT NULL DEFAULT 3;
ALTER TABLE public.parties ADD CONSTRAINT parties_payment_due_days_range CHECK (payment_due_days BETWEEN 0 AND 120);
ALTER TABLE public.hotel_bookings ADD COLUMN IF NOT EXISTS supplier_due_date date;

-- Contracting (suppliers.edit / hotels.manage) or finance sets how many days before arrival we pay.
CREATE OR REPLACE FUNCTION ops_private.supplier_set_payment_days(_party uuid, _days int)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NOT (public.access_can('suppliers.edit') OR public.access_can('hotels.manage') OR public.access_can('transfer_requests.execute')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية تعديل مدة الدفع للمورد' USING ERRCODE = '42501';
  END IF;
  IF _days IS NULL OR _days < 0 OR _days > 120 THEN
    RAISE EXCEPTION 'مدة الدفع بين 0 و120 يوم قبل الوصول' USING ERRCODE = '22023';
  END IF;
  UPDATE public.parties SET payment_due_days = _days WHERE id = _party AND is_supplier;
  IF NOT FOUND THEN RAISE EXCEPTION 'المورد غير موجود' USING ERRCODE = '23503'; END IF;
END $function$;
REVOKE ALL ON FUNCTION ops_private.supplier_set_payment_days(uuid, int) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_set_payment_days(uuid, int) TO authenticated, service_role;

-- Finance fixes (or clears with NULL) the payment date of one booking.
CREATE OR REPLACE FUNCTION ops_private.booking_set_supplier_due(_reservation uuid, _date date, _reason text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings;
BEGIN
  IF NOT public.access_can('transfer_requests.execute') THEN
    RAISE EXCEPTION 'تعديل ميعاد الدفع للمورد للحسابات فقط' USING ERRCODE = '42501';
  END IF;
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF b.stage = 'cancelled' THEN RAISE EXCEPTION 'الحجز ملغي' USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET supplier_due_date = _date WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, 'supplier_due_set', CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END,
    coalesce(b.stay_id, b.extra_id), coalesce(_reason, ''), jsonb_build_object('date', _date));
END $function$;
REVOKE ALL ON FUNCTION ops_private.booking_set_supplier_due(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_set_supplier_due(uuid, date, text) TO authenticated, service_role;

-- Every booking sent to the hotel/supplier whose cost is not fully paid yet.
CREATE OR REPLACE FUNCTION ops_private.supplier_payables()
 RETURNS TABLE(reservation_id uuid, ref text, kind text, stage text, title text, customer_name text,
               start_date date, supplier_id uuid, supplier_name text, supplier_phone text, terms_days int,
               currency text, cost numeric, paid numeric, requested numeric, remaining numeric,
               due_date date, due_fixed boolean, is_demo boolean)
 LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
#variable_conflict use_column
BEGIN
  IF NOT (public.access_can('finance.view') OR public.access_can('transfer_requests.execute') OR public.access_can('transfer_requests.approve')) THEN
    RAISE EXCEPTION 'ليس لديك صلاحية على مستحقات الموردين' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  WITH x AS (
    SELECT b.reservation_id AS rid, r.ref AS rref, b.kind AS bkind, b.stage AS bstage,
           CASE WHEN b.kind = 'hotel' THEN a.name ELSE e.description END AS btitle,
           cp.name AS cname, coalesce(s.check_in, e.service_date) AS sdate,
           t.supplier_party_id AS sup, t.currency::text AS cur, t.cost_total AS ctot,
           b.supplier_due_date AS fixed, coalesce(cp.is_demo, false) OR coalesce(a.is_demo, false) AS demo
    FROM public.hotel_bookings b
    JOIN public.reservations r ON r.id = b.reservation_id
    JOIN public.reservation_line_totals t ON t.reservation_id = b.reservation_id AND t.line_id = coalesce(b.stay_id, b.extra_id)
    LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
    LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
    LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
    LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
    WHERE b.stage IN ('hotel_confirmation', 'confirmed', 'checked_in')
      AND t.supplier_party_id IS NOT NULL AND t.cost_total IS NOT NULL
  ), y AS (
    SELECT x.*, sp.name AS sname, sp.payment_due_days AS days,
           (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = sp.id AND c.is_active AND c.phone <> ''
             ORDER BY c.is_primary DESC, c.created_at LIMIT 1) AS sphone,
           fin_private.sup_paid(x.rid, x.sup, x.cur) AS spaid,
           coalesce((SELECT sum(q.amount) FROM public.transfer_requests q
                      WHERE q.reservation_id = x.rid AND q.purpose = 'supplier_deposit' AND q.status IN ('pending', 'approved')), 0) AS sreq
    FROM x JOIN public.parties sp ON sp.id = x.sup
  )
  SELECT y.rid, y.rref, y.bkind, y.bstage, y.btitle, y.cname, y.sdate, y.sup, y.sname, y.sphone, y.days::int,
         y.cur, y.ctot, y.spaid, y.sreq, y.ctot - y.spaid,
         coalesce(y.fixed, y.sdate - y.days), y.fixed IS NOT NULL, y.demo
  FROM y
  WHERE y.ctot - y.spaid > 0.005
  ORDER BY coalesce(y.fixed, y.sdate - y.days), y.rref;
END $function$;
REVOKE ALL ON FUNCTION ops_private.supplier_payables() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.supplier_payables() TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.supplier_payables()
 RETURNS TABLE(reservation_id uuid, ref text, kind text, stage text, title text, customer_name text,
               start_date date, supplier_id uuid, supplier_name text, supplier_phone text, terms_days int,
               currency text, cost numeric, paid numeric, requested numeric, remaining numeric,
               due_date date, due_fixed boolean, is_demo boolean)
 LANGUAGE sql STABLE SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT * FROM ops_private.supplier_payables() $$;
CREATE OR REPLACE FUNCTION public.supplier_set_payment_days(_party uuid, _days int) RETURNS void
 LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.supplier_set_payment_days(_party, _days) $$;
CREATE OR REPLACE FUNCTION public.booking_set_supplier_due(_reservation uuid, _date date, _reason text DEFAULT '') RETURNS void
 LANGUAGE sql SECURITY INVOKER SET search_path TO 'public' AS $$ SELECT ops_private.booking_set_supplier_due(_reservation, _date, _reason) $$;
REVOKE ALL ON FUNCTION public.supplier_payables() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.supplier_set_payment_days(uuid, int) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.booking_set_supplier_due(uuid, date, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.supplier_payables() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.supplier_set_payment_days(uuid, int) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.booking_set_supplier_due(uuid, date, text) TO authenticated, service_role;
