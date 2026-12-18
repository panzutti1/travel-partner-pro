-- The customer paid the hotel / supplier LESS than agreed (owner 2026-12-18: «لما العميل يدفع في الفندق أقل من المتفق،
-- الناقص يبقى دين لينا على العميل، وإحنا ندفع للفندق حقه كامل»).
-- Before:
--   * «تسجيل اللي اتحصّل» on the whole booking (`supplier_collect_record`: check-in with another amount, «العميل دفع
--     خلاص», create-booking pay-now) booked the shortfall as a non-cash `direct_payment` «اتفاق: العميل يسدده للفندق
--     مباشرة» (`hotel_assign`): it left the customer's account AND what we owe the hotel, so the customer's statement
--     read «متسدد» and nobody could claim it from him;
--   * room by room (`hotel_room_mark_collect`) the rest stayed «planned at the supplier» for ever.
--     Now: once every room is in after an ANSWERED amount (0 = «لأ، مادفعش»), what was not collected is owed to us.
-- Now the shortfall is the customer's debt to us (no document — it simply stays owed on the booking) and the
-- supplier is owed his full cost (the planned part is closed, so payables count it). The plan is marked
-- `collection_explicit` so the «عند المورد» sync (`pay_way_hotel_sync`) never plans it at the supplier again.
-- Event `supplier_collect_short`. The manifest's check-in dialog already asked to collect the rest from the customer.
-- Guarded text replace of the shortfall block of `supplier_collect_record`; a new helper for the room path.

CREATE OR REPLACE FUNCTION ops_private.hotel_short_close(_res uuid, _why text)
 RETURNS numeric
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE pl public.reservation_payment_plans; rec numeric; short numeric;
BEGIN
  SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res FOR UPDATE;
  IF pl.reservation_id IS NULL OR pl.hotel_document_id IS NOT NULL OR coalesce(pl.hotel_amount, 0) <= 0 THEN RETURN 0; END IF;
  rec := ops_private.sup_collect_recorded(_res);
  short := round(least(pl.hotel_amount - rec,
                       greatest(fin_private.cust_due(_res, pl.currency) - fin_private.cust_paid(_res, pl.currency), 0)), 2);
  IF short <= 0.005 THEN RETURN 0; END IF;
  UPDATE public.reservation_payment_plans
     SET hotel_agreed = coalesce(hotel_agreed, hotel_amount), hotel_amount = rec, collection_explicit = true
   WHERE reservation_id = _res;
  PERFORM ops_private.res_event(_res, 'supplier_collect_short', NULL, NULL,
    'العميل دفع عند المورد ' || rec || ' من ' || pl.hotel_amount || ' — الباقي ' || short || ' ' || pl.currency
      || ' بقى عليه لينا' || CASE WHEN btrim(coalesce(_why, '')) <> '' THEN ' (' || btrim(_why) || ')' ELSE '' END,
    jsonb_build_object('agreed', pl.hotel_amount, 'collected', rec, 'short', short, 'currency', pl.currency));
  RETURN short;
END $function$;

REVOKE ALL ON FUNCTION ops_private.hotel_short_close(uuid, text) FROM PUBLIC, anon, authenticated;

-- whole booking: the shortfall stays owed by the customer (no «اتفاق: العميل يسدده للفندق مباشرة» any more)
DO $do$
DECLARE def text := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
        s1 text := $a$  short := round(agreed - amt, 2);$a$;
        s2 text := $a$  UPDATE public.reservation_payment_plans
     SET hotel_assigned$a$;
        nb text := $a$  short := round(agreed - amt, 2);
  IF short > 0.005 THEN
    -- less than agreed (owner 2026-12-18): the rest is the customer's debt to us, the supplier is owed his full cost
    UPDATE public.reservation_payment_plans SET collection_explicit = true WHERE reservation_id = _res;
    PERFORM ops_private.res_event(_res, 'supplier_collect_short', NULL, NULL,
      'العميل دفع عند المورد ' || amt || ' من ' || agreed || ' — الباقي ' || short || ' ' || mon.currency || ' بقى عليه لينا',
      jsonb_build_object('agreed', agreed, 'collected', amt, 'short', short, 'currency', mon.currency));
  END IF;
$a$;
        a integer; b integer;
BEGIN
  IF position('supplier_collect_short' IN def) > 0 THEN RAISE EXCEPTION 'supplier_collect_record already patched'; END IF;
  IF (length(def) - length(replace(def, s1, ''))) / length(s1) <> 1
     OR (length(def) - length(replace(def, s2, ''))) / length(s2) <> 1
     OR position('hotel_assign' IN def) = 0 THEN
    RAISE EXCEPTION 'supplier_collect_record changed — not patched';
  END IF;
  a := position(s1 IN def); b := position(s2 IN def);
  IF b <= a THEN RAISE EXCEPTION 'supplier_collect_record changed — not patched'; END IF;
  EXECUTE substr(def, 1, a - 1) || nb || substr(def, b);
END $do$;

-- room by room: once every room / person of the booking is in, what the supplier did not collect is owed to us
CREATE OR REPLACE FUNCTION public.hotel_room_mark_collect(_reservation uuid, _marks jsonb, _collected numeric, _note text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE st text; units jsonb; res jsonb;
BEGIN
  IF coalesce(_collected, 0) > 0 THEN
    IF NOT public.access_can('checkin.supplier_cash_confirm') THEN
      RAISE EXCEPTION 'تسجيل اللي اتدفع عند الفندق / المورد محتاج صلاحية «تأكيد تحصيل الكاش عند المورد»' USING ERRCODE = '42501';
    END IF;
    SELECT stage INTO st FROM public.hotel_bookings WHERE reservation_id = _reservation;
    IF st IS NULL OR st NOT IN ('hotel_confirmation', 'confirmed', 'checked_in') THEN
      RAISE EXCEPTION 'سجّل اللي اتدفع عند المورد بعد ما الحجز يتبعت للمورد' USING ERRCODE = '23514';
    END IF;
    SELECT coalesce(jsonb_agg(jsonb_build_object('room_type_id', m->>'room_type_id', 'unit_idx', (m->>'unit_idx')::int)), '[]')
      INTO units FROM jsonb_array_elements(coalesce(_marks, '[]')) m WHERE m->>'status' = 'in';
    PERFORM ops_private.pay_hotel_amount(_reservation, _collected, units, coalesce(_note, ''));
  END IF;
  res := ops_private.hb_room_mark(_reservation, _marks);
  -- every room / person is in now (owner 2026-12-18): the part the supplier did not collect is owed to us
  -- (an amount was answered — 0 included = «لأ، مادفعش»; a plain «سكن» with no question means he paid what was agreed)
  IF _collected IS NOT NULL AND jsonb_typeof(res) = 'array' AND jsonb_array_length(res) > 0
     AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(res) x WHERE coalesce(x->>'status', '') <> 'in') THEN
    PERFORM ops_private.hotel_short_close(_reservation, 'آخر غرف اتسكنت');
  END IF;
  RETURN res;
END $function$;
