-- The deposit reason shows dates as «5 نوفمبر 2026»: ISO dates flip around inside Arabic text.

-- "5 نوفمبر 2026" — reads right inside Arabic text (ISO dates flip around in RTL).
CREATE OR REPLACE FUNCTION ops_private.ar_date(_d date) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE WHEN _d IS NULL THEN '' ELSE extract(day FROM _d)::int || ' ' ||
    (ARRAY['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'])[extract(month FROM _d)::int]
    || ' ' || extract(year FROM _d)::int END
$$;
REVOKE ALL ON FUNCTION ops_private.ar_date(date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.ar_date(date) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION ops_private.tr_deposit_reason(_reservation uuid, _amount numeric)
 RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT concat_ws(' · ',
    'جدية حجز ' || r.ref || ' — ' || coalesce(a.name, e.description, ''),
    nullif((SELECT string_agg(rm.qty || ' ' || t.name_ar, ' + ' ORDER BY t.sort_order)
              FROM public.reservation_stay_rooms rm JOIN public.room_types t ON t.id = rm.room_type_id
             WHERE rm.stay_id = b.stay_id), ''),
    CASE WHEN s.id IS NOT NULL THEN 'وصول ' || ops_private.ar_date(s.check_in) || ' (' || (s.check_out - s.check_in) || ' ليالي)'
         ELSE 'الخدمة ' || ops_private.ar_date(e.service_date) END,
    'العميل ' || cp.name,
    'المطلوب ' || round(_amount, 2) || ' من ' || coalesce(lt.cost_total, 0) || ' ' || lt.currency || ' تكلفة الحجز',
    'آخر ميعاد للدفع ' || ops_private.ar_date(coalesce(b.supplier_due_date, coalesce(s.check_in, e.service_date) - sp.payment_due_days)))
  FROM public.hotel_bookings b
  JOIN public.reservations r ON r.id = b.reservation_id
  JOIN public.reservation_line_totals lt ON lt.reservation_id = b.reservation_id AND lt.line_id = coalesce(b.stay_id, b.extra_id)
  LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
  LEFT JOIN public.accommodations a ON a.id = s.accommodation_id
  LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
  LEFT JOIN public.parties cp ON cp.id = r.customer_party_id
  LEFT JOIN public.parties sp ON sp.id = lt.supplier_party_id
  WHERE b.reservation_id = _reservation
$$;
REVOKE ALL ON FUNCTION ops_private.tr_deposit_reason(uuid, numeric) FROM PUBLIC, anon, authenticated;
