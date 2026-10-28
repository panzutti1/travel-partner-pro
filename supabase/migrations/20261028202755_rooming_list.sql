-- Rooming list (شيت المستلمين) for group hotel bookings.
-- * Each room keeps a receiver name, phone and notes (arrays aligned by room index).
-- * A group (more than 10 rooms) may go to the hotel before the names are complete;
--   check-in still needs a receiver for every room.
-- * The booking team imports the sheet the customer filled: names/phones/notes land on
--   their rooms, and extra rows of a booked room type add rooms at the agreed price.

ALTER TABLE public.reservation_stay_rooms ADD COLUMN IF NOT EXISTS guest_phones text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.reservation_stay_rooms ADD COLUMN IF NOT EXISTS guest_notes text[] NOT NULL DEFAULT '{}';

-- Keep phones/notes no longer than the room count (rooms removed → their details go too).
CREATE OR REPLACE FUNCTION ops_private.hb_rooms_trim() RETURNS trigger
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF cardinality(NEW.guest_phones) > NEW.qty THEN NEW.guest_phones := NEW.guest_phones[1:NEW.qty]; END IF;
  IF cardinality(NEW.guest_notes) > NEW.qty THEN NEW.guest_notes := NEW.guest_notes[1:NEW.qty]; END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_rooms_trim() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER hb_rooms_trim BEFORE INSERT OR UPDATE ON public.reservation_stay_rooms
  FOR EACH ROW EXECUTE FUNCTION ops_private.hb_rooms_trim();

-- A group booking: more than 10 rooms in the stay.
CREATE OR REPLACE FUNCTION ops_private.hb_is_group(_stay uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT _stay IS NOT NULL AND coalesce((SELECT sum(qty) FROM public.reservation_stay_rooms WHERE stay_id = _stay), 0) > 10
$$;
REVOKE ALL ON FUNCTION ops_private.hb_is_group(uuid) FROM PUBLIC, anon, authenticated;

-- Names are needed to send to the hotel unless it is a group.
CREATE OR REPLACE FUNCTION ops_private.hb_names_ready(_stay uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT ops_private.hb_is_group(_stay) OR ops_private.hb_names_complete(_stay)
$$;
REVOKE ALL ON FUNCTION ops_private.hb_names_ready(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.hb_send_to_hotel(_reservation uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; r public.reservations; why text;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF r.id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting']);
  IF NOT ops_private.hb_names_ready(b.stay_id) THEN
    RAISE EXCEPTION 'اكتب اسم مستلم كل غرفة قبل الإرسال للفندق' USING ERRCODE = '23514';
  END IF;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, (ops_private.hb_money(_reservation)).currency);
  why := ops_private.hb_payment_block(_reservation);
  IF why IS NOT NULL THEN RAISE EXCEPTION '%', replace(why, 'للفندق', CASE WHEN b.kind = 'service' THEN 'للمورد' ELSE 'للفندق' END) USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, CASE WHEN b.kind = 'service' THEN 'sent_to_supplier' ELSE 'sent_to_hotel' END,
    CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END, coalesce(b.stay_id, b.extra_id),
    CASE WHEN NOT ops_private.hb_names_complete(b.stay_id) THEN 'مجموعة: أسماء المستلمين تُستكمل بشيت المستلمين قبل التسكين' ELSE '' END, '{}');
END $function$;

CREATE OR REPLACE FUNCTION ops_private.hb_try_auto_send(_reservation uuid)
 RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; r public.reservations;
BEGIN
  SELECT * INTO r FROM public.reservations WHERE id = _reservation;
  IF NOT EXISTS (SELECT 1 FROM public.parties WHERE id = r.customer_party_id AND payment_mode = 'credit') THEN RETURN false; END IF;
  PERFORM fin_private.lock_party(r.customer_party_id, NULL);
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation;
  PERFORM ops_private.apply_customer_balance(r.customer_party_id, (ops_private.hb_money(_reservation)).currency);
  IF b.stage <> 'awaiting' OR NOT ops_private.hb_names_ready(b.stay_id) OR ops_private.hb_payment_block(_reservation) IS NOT NULL THEN
    RETURN false;
  END IF;
  UPDATE public.hotel_bookings SET stage = 'hotel_confirmation', sent_to_hotel_at = now(), sent_to_hotel_by = auth.uid()
   WHERE reservation_id = _reservation;
  PERFORM ops_private.res_event(_reservation, CASE WHEN b.kind = 'service' THEN 'sent_to_supplier' ELSE 'sent_to_hotel' END,
    CASE WHEN b.kind = 'service' THEN 'extra' ELSE 'stay' END, coalesce(b.stay_id, b.extra_id),
    'عميل كريديت: خصم تلقائي من الرصيد/الحد الائتماني', '{}');
  RETURN true;
END $function$;

-- Booking detail: rooms carry phones/notes; the booking says whether it is a group.
DO $do$
DECLARE src text; out text;
BEGIN
  SELECT pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure) INTO src;
  out := replace(src,
    $a$'guest_names', to_jsonb(rm.guest_names)) ORDER BY t.sort_order$a$,
    $a$'guest_names', to_jsonb(rm.guest_names), 'guest_phones', to_jsonb(rm.guest_phones), 'guest_notes', to_jsonb(rm.guest_notes)) ORDER BY t.sort_order$a$);
  out := replace(out,
    $a$'names_complete', ops_private.hb_names_complete(b.stay_id),$a$,
    $a$'names_complete', ops_private.hb_names_complete(b.stay_id), 'is_group', ops_private.hb_is_group(b.stay_id),$a$);
  IF out = src OR position('guest_phones' IN out) = 0 OR position('is_group' IN out) = 0 THEN
    RAISE EXCEPTION 'hb_detail did not match the expected text';
  END IF;
  EXECUTE out;
END $do$;

-- Import the rooming list. _rooms = [{room_type_id, names[], phones[], notes[]}], one entry per
-- booked room type, arrays in room order. More rows than rooms → rooms are added at the agreed price.
CREATE OR REPLACE FUNCTION ops_private.hb_rooming_import(_reservation uuid, _rooms jsonb)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE b public.hotel_bookings; item jsonb; rm public.reservation_stay_rooms; n int;
        grow jsonb := '[]'; added jsonb := '{}'; seen uuid[] := '{}'; tid uuid;
        filled int; total int;
BEGIN
  PERFORM ops_private.hb_require();
  IF _rooms IS NULL OR jsonb_typeof(_rooms) <> 'array' OR jsonb_array_length(_rooms) = 0 THEN
    RAISE EXCEPTION 'الشيت لا يحتوي غرفًا' USING ERRCODE = '22023';
  END IF;
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  IF b.kind <> 'hotel' THEN RAISE EXCEPTION 'شيت المستلمين لحجوزات الفنادق فقط' USING ERRCODE = '22023'; END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    tid := (item->>'room_type_id')::uuid;
    IF tid = ANY (seen) THEN RAISE EXCEPTION 'نوع غرفة مكرر في الشيت' USING ERRCODE = '23505'; END IF;
    seen := seen || tid;
    SELECT * INTO rm FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id AND room_type_id = tid FOR UPDATE;
    IF rm.id IS NULL THEN
      RAISE EXCEPTION 'نوع غرفة في الشيت غير موجود في الحجز؛ أضفه من ملف الحجز أولًا' USING ERRCODE = '23514';
    END IF;
    n := jsonb_array_length(CASE WHEN jsonb_typeof(item->'names') = 'array' THEN item->'names' ELSE '[]' END);
    IF n > 500 THEN RAISE EXCEPTION 'عدد الغرف غير صالح' USING ERRCODE = '22023'; END IF;
    IF n > rm.qty THEN
      grow := grow || jsonb_build_array(jsonb_build_object('room_type_id', tid, 'qty', n));
      added := added || jsonb_build_object(rm.room_type_code, n - rm.qty);
    END IF;
  END LOOP;

  IF jsonb_array_length(grow) > 0 THEN
    PERFORM ops_private.hb_set_rooms(_reservation, grow, 'زيادة غرف من شيت المستلمين');
  END IF;

  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    SELECT * INTO rm FROM public.reservation_stay_rooms
     WHERE stay_id = b.stay_id AND room_type_id = (item->>'room_type_id')::uuid FOR UPDATE;
    UPDATE public.reservation_stay_rooms
       SET guest_names = ops_private.hb_names(item->'names', rm.qty),
           guest_phones = (SELECT coalesce(array_agg(left(x, 40)), '{}') FROM unnest(ops_private.hb_names(item->'phones', rm.qty)) x),
           guest_notes = (SELECT coalesce(array_agg(left(x, 200)), '{}') FROM unnest(ops_private.hb_names(item->'notes', rm.qty)) x)
     WHERE id = rm.id;
  END LOOP;

  SELECT coalesce(sum(qty), 0),
         coalesce(sum((SELECT count(*) FROM unnest(guest_names[1:qty]) g WHERE btrim(g) <> '')), 0)
    INTO total, filled
    FROM public.reservation_stay_rooms WHERE stay_id = b.stay_id;
  PERFORM ops_private.res_event(_reservation, 'rooming_list_imported', 'stay', b.stay_id, '',
    jsonb_build_object('filled', filled, 'rooms', total, 'added', added));
  RETURN jsonb_build_object('filled', filled, 'rooms', total, 'added', added,
                            'names_complete', ops_private.hb_names_complete(b.stay_id),
                            'due', (ops_private.hb_money(_reservation)).due);
END $function$;
REVOKE ALL ON FUNCTION ops_private.hb_rooming_import(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_rooming_import(uuid, jsonb) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.hotel_booking_rooming_import(_reservation uuid, _rooms jsonb)
 RETURNS jsonb LANGUAGE sql SECURITY INVOKER SET search_path TO 'public'
AS $$ SELECT ops_private.hb_rooming_import(_reservation, _rooms) $$;
REVOKE ALL ON FUNCTION public.hotel_booking_rooming_import(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_rooming_import(uuid, jsonb) TO authenticated, service_role;
