-- Owner 2026-11-28 (after «التعديل وهو قيد التنفيذ»): every change while booked / checked in must carry its money:
-- more = when / how he pays (at the supplier too), less = back to him with a request to finance, fees as before.
-- The audit found three gaps, closed here:
--  1) an extension of a room already checked in was a new period «مستني المورد» to check in again → it is
--     checked in at once (the guest is already there), its room(s) marked «مسكنة»; money shows as on any booking;
--  2) once the hotel / supplier collection was recorded (usually at check-in), a later increase could not be
--     recorded as paid there («اتسجل خلاص») → another part can be recorded (the parts add up);
--  3) lowering a service's price (transport, flight, visa…) below what the customer paid left the excess on the
--     booking → it goes back like a hotel amendment: released to his balance and, with the account + pledge, a
--     refund request (customer_withdrawal) to the GM and finance (`hb_amend_refund`).

-- 1) the extension of a checked-in room is checked in with it
CREATE OR REPLACE FUNCTION ops_private.hb_extension_in(_new uuid, _note text)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; rm record; i int; e public.reservation_extras; u jsonb;
BEGIN
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _new FOR UPDATE;
  IF b.reservation_id IS NULL OR b.stage NOT IN ('awaiting', 'hotel_confirmation', 'confirmed') THEN RETURN; END IF;
  UPDATE public.hotel_bookings
     SET stage = 'checked_in', hotel_confirmed_at = coalesce(hotel_confirmed_at, now()),
         hotel_confirmed_by = coalesce(hotel_confirmed_by, auth.uid()), checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _new;
  IF b.stay_id IS NOT NULL THEN
    FOR rm IN SELECT room_type_id, qty FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id LOOP
      FOR i IN 0 .. rm.qty - 1 LOOP
        INSERT INTO public.hotel_room_arrivals(reservation_id, room_type_id, unit_idx, status, note)
        VALUES (_new, rm.room_type_id, i, 'in', 'تمديد لغرفة متسكنة') ON CONFLICT DO NOTHING;
      END LOOP;
    END LOOP;
  ELSIF b.extra_id IS NOT NULL THEN
    SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
    FOR u IN SELECT value FROM jsonb_array_elements(coalesce(ops_private.ext_units(e), '[]')) LOOP
      INSERT INTO public.hotel_room_arrivals(reservation_id, room_type_id, unit_idx, status, note)
      VALUES (_new, (u->>'room_type_id')::uuid, (u->>'unit_idx')::int, 'in', 'تمديد لغرفة متسكنة') ON CONFLICT DO NOTHING;
    END LOOP;
  END IF;
  PERFORM ops_private.res_event(_new, 'checked_in', CASE WHEN b.stay_id IS NOT NULL THEN 'stay' ELSE 'extra' END,
    coalesce(b.stay_id, b.extra_id), 'تمديد لغرفة متسكنة — اتسكن لوحده' || CASE WHEN btrim(coalesce(_note, '')) <> '' THEN ': ' || btrim(_note) ELSE '' END,
    jsonb_build_object('extension', true));
END $function$;

REVOKE ALL ON FUNCTION ops_private.hb_extension_in(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_extension_in(uuid, text) TO authenticated;

DO $mig$
DECLARE d text; n text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_room_move_stay(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d, $a$    PERFORM ops_private.res_event(_reservation, 'room_extended', 'stay', st.id, why,$a$,
                  $a$    IF new_id IS NOT NULL THEN PERFORM ops_private.hb_extension_in(new_id, why); END IF;
    PERFORM ops_private.res_event(_reservation, 'room_extended', 'stay', st.id, why,$a$);
  IF n = d THEN RAISE EXCEPTION 'hb_room_move_stay: anchor not found'; END IF;
  EXECUTE n;

  d := pg_get_functiondef('ops_private.hb_room_move(uuid,uuid,integer,date,date,numeric,numeric,numeric,text,text,date)'::regprocedure);
  n := replace(d, $a$  PERFORM ops_private.res_event(_reservation, CASE WHEN is_in THEN 'room_extended' ELSE 'room_moved' END, 'extra', e.id, why,$a$,
                  $a$  IF is_in AND new_id IS NOT NULL THEN PERFORM ops_private.hb_extension_in(new_id, why); END IF;
  PERFORM ops_private.res_event(_reservation, CASE WHEN is_in THEN 'room_extended' ELSE 'room_moved' END, 'extra', e.id, why,$a$);
  IF n = d THEN RAISE EXCEPTION 'hb_room_move: anchor not found'; END IF;
  EXECUTE n;

  -- 2) another part paid at the supplier after the first was recorded
  d := pg_get_functiondef('ops_private.supplier_collect_record(uuid,numeric,text)'::regprocedure);
  n := replace(d, $a$  IF pl.hotel_document_id IS NOT NULL THEN
    RAISE EXCEPTION 'التحصيل عند المورد في الحجز % اتسجل خلاص', r.ref USING ERRCODE = '23514';
  END IF;$a$, $a$  IF pl.hotel_document_id IS NOT NULL THEN
    -- another part (e.g. after an increase): the parts add up (owner 2026-11-28)
    IF amt <= 0 THEN RAISE EXCEPTION 'اكتب المبلغ اللي العميل دفعه عند المورد' USING ERRCODE = '23514'; END IF;
    UPDATE public.reservation_payment_plans
       SET hotel_document_id = NULL, hotel_agreed = NULL, hotel_amount = ops_private.sup_collect_recorded(_res)
     WHERE reservation_id = _res;
    SELECT * INTO pl FROM public.reservation_payment_plans WHERE reservation_id = _res;
  END IF;$a$);
  IF n = d THEN RAISE EXCEPTION 'supplier_collect_record: anchor not found'; END IF;
  EXECUTE n;

  -- 3) a service repriced below what was paid: back to the customer (+ refund request) like a hotel
  d := pg_get_functiondef('ops_private.svc_update(uuid,date,jsonb,integer,jsonb,numeric,numeric,text)'::regprocedure);
  n := replace(d, $a$ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons integer, _guest_names jsonb, _cost numeric, _sell numeric, _reason text)$a$,
                  $a$ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons integer, _guest_names jsonb, _cost numeric, _sell numeric, _reason text, _refund jsonb)$a$);
  n := replace(n, $a$money boolean;$a$, $a$money boolean; rel jsonb; rf jsonb;$a$);
  n := replace(n, $a$  RETURN jsonb_build_object('due', (ops_private.hb_money(_reservation)).due);$a$,
$a$  IF money THEN
    rel := ops_private.hb_release_over(_reservation, coalesce(_reason, ''));
    IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005 AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on' THEN
      rf := ops_private.hb_amend_refund(_reservation, (rel->>'back_to_customer')::numeric, rel->>'currency', _refund, coalesce(_reason, ''));
    END IF;
  END IF;
  RETURN jsonb_build_object('due', (ops_private.hb_money(_reservation)).due, 'back_to_customer', rel->'back_to_customer',
                            'currency', rel->'currency', 'refund_request', rf->>'ref', 'refund_amount', rf->'amount');$a$);
  IF position('_refund jsonb)' in n) = 0 OR position('hb_amend_refund' in n) = 0 OR position('rel jsonb; rf jsonb;' in n) = 0 THEN
    RAISE EXCEPTION 'svc_update: anchors not found';
  END IF;
  EXECUTE n;
END $mig$;

GRANT EXECUTE ON FUNCTION ops_private.svc_update(uuid, date, jsonb, integer, jsonb, numeric, numeric, text, jsonb) TO authenticated;

-- the old 8-argument form (internal callers, e.g. moving a person's date) = no refund details
CREATE OR REPLACE FUNCTION ops_private.svc_update(_reservation uuid, _service_date date, _details jsonb, _persons integer,
  _guest_names jsonb, _cost numeric, _sell numeric, _reason text)
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$ SELECT ops_private.svc_update(_reservation, _service_date, _details, _persons, _guest_names, _cost, _sell, _reason, NULL::jsonb) $function$;

CREATE OR REPLACE FUNCTION public.service_booking_update(_reservation uuid, _service_date date, _details jsonb, _persons integer,
  _guest_names jsonb, _cost numeric, _sell numeric, _reason text, _refund jsonb)
RETURNS jsonb
LANGUAGE sql
SET search_path TO 'public'
AS $function$ SELECT ops_private.svc_update(_reservation, _service_date, _details, _persons, _guest_names, _cost, _sell, _reason, _refund) $function$;

REVOKE ALL ON FUNCTION public.service_booking_update(uuid, date, jsonb, integer, jsonb, numeric, numeric, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.service_booking_update(uuid, date, jsonb, integer, jsonb, numeric, numeric, text, jsonb) TO authenticated;
