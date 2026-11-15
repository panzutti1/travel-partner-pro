-- The «إنشاء حجز» card on a booked hotel also keeps each room's receiver phone and notes
-- (owner, 2026-11-15). Sent per room as guest_phones / guest_notes (one entry per room unit).
CREATE OR REPLACE FUNCTION ops_private.hb_room_contacts(_reservation uuid, _rooms jsonb) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings; item jsonb;
BEGIN
  PERFORM ops_private.hb_require();
  b := ops_private.hb_lock(_reservation, ARRAY['awaiting','hotel_confirmation','confirmed']);
  IF b.stay_id IS NULL OR jsonb_typeof(_rooms) <> 'array' THEN RETURN; END IF;
  FOR item IN SELECT value FROM jsonb_array_elements(_rooms) LOOP
    CONTINUE WHEN coalesce((item->>'qty')::int, 0) <= 0;
    UPDATE public.reservation_stay_rooms x SET
      guest_phones = CASE WHEN jsonb_typeof(item->'guest_phones') = 'array'
                          THEN ARRAY(SELECT left(btrim(v), 40) FROM jsonb_array_elements_text(item->'guest_phones') v LIMIT x.qty)
                          ELSE x.guest_phones END,
      guest_notes = CASE WHEN jsonb_typeof(item->'guest_notes') = 'array'
                         THEN ARRAY(SELECT left(btrim(v), 300) FROM jsonb_array_elements_text(item->'guest_notes') v LIMIT x.qty)
                         ELSE x.guest_notes END
     WHERE x.stay_id = b.stay_id AND x.room_type_id = (item->>'room_type_id')::uuid;
  END LOOP;
END $$;
REVOKE ALL ON FUNCTION ops_private.hb_room_contacts(uuid, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hb_room_contacts(uuid, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_booking_amend(_reservation uuid, _p jsonb, _reason text DEFAULT '') RETURNS jsonb
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE r jsonb;
BEGIN
  r := ops_private.hb_amend(_reservation, _p, _reason);
  PERFORM ops_private.hb_room_contacts(_reservation, _p->'rooms');
  RETURN r;
END $$;
