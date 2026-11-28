-- «الإقامة الحالية»: a booking never leaves the lists once it started — finished, not checked in or in —
-- only cancelling removes it (owner 2026-11-27: «حتى لو غادر خلاص واكتملت … الحالة الوحيدة إنه يتلغي عشان
-- تتخفي»). The period still hides bookings that start after it. «لم يسكن» (status no_show) unchanged.
-- Read-only: no money, no stage, no table changes.
CREATE OR REPLACE FUNCTION ops_private.inhouse_bookings(_from date, _to date, _hotel uuid, _status text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE f date := coalesce(_from, ops_private.hb_today()); t date := coalesce(_to, coalesce(_from, ops_private.hb_today()));
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  IF t < f OR t - f > 400 THEN RAISE EXCEPTION 'الفترة غير صحيحة' USING ERRCODE = '22023'; END IF;
  PERFORM ops_private.inhouse_close();
  RETURN (SELECT coalesce(jsonb_agg(to_jsonb(x) ORDER BY x.check_in, x.hotel_name, x.ref), '[]') FROM (
    SELECT reservation_id, ref, group_id, hotel_id, hotel_name, supplier_name, customer_name, lead_guest, check_in, check_out, op_status,
           supplier_status, rooms, guests, room_types, confirmation_no, in_date, out_date, no_show_at, no_show_note, auto_no_show,
           checked_in_at, checked_out_at, (check_out - check_in) AS nights
      FROM ops_private.inhouse_base()
     WHERE op_status <> 'cancelled'
       AND (_hotel IS NULL OR hotel_id = _hotel)
       AND (_status IS NULL OR _status = '' OR op_status = _status)
       AND CASE WHEN op_status = 'no_show' AND _status = 'no_show' THEN check_in BETWEEN f AND t
                -- everything that started by the end of the period stays, whatever happened since
                ELSE check_in <= t OR (in_date IS NOT NULL AND in_date <= t) END
  ) x);
END $function$;
