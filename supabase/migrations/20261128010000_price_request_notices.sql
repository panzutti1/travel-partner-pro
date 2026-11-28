-- Selling under the minimum, the rest of the owner's points (2026-11-28: «في كل الحجوزات وإنشاء الحجز لما يكون أقل من
-- الحد الأدنى مش بتسمع للمدير ولما المدير يوافق مفيش أكشن بيتاخد للحجز نفسه»):
--  * every price request rings the general managers (workspace inbox), new bookings and amendments alike;
--  * a decision on a new booking's request rings the employee who asked (amendments already do);
--  * a NEW contracted-hotel booking whose discount / agreed price is under the minimum is booked at the full price
--    and the discount waits for the GM as an amendment request (owner: «يتسجل بالسعر الكامل لحد ما المدير يوافق»):
--    `hotel_booking_price_request` asks it on the booked hotel through `hb_amend_or_hold` (nothing changes until
--    he approves; refused → «عدّل الخصم» / «إلغي الخصم»).

CREATE OR REPLACE FUNCTION ops_private.price_approvals_notify()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE ref text; link text := '/booking-stages?open=' || NEW.reservation_id;
BEGIN
  SELECT r.ref INTO ref FROM public.reservations r WHERE r.id = NEW.reservation_id;
  IF TG_OP = 'INSERT' AND NEW.status = 'pending' THEN
    PERFORM ops_private.notify(ops_private.gm_users(), NEW.requested_by, 'booking_update',
      CASE WHEN NEW.kind = 'amend' THEN 'تعديل سعر مستني موافقتك — ' ELSE 'سعر تحت الحد مستني موافقتك — ' END || ref,
      coalesce(nullif(NEW.reason, ''), NEW.issues), '/gm-desk?tab=bookings', NEW.reservation_id);
  ELSIF TG_OP = 'UPDATE' AND NEW.kind = 'booking' AND OLD.status = 'pending' AND NEW.status IN ('approved', 'rejected') THEN
    PERFORM ops_private.notify(ARRAY[NEW.requested_by], NEW.decided_by, 'booking_update',
      CASE WHEN NEW.status = 'approved' THEN 'المدير العام وافق على سعر ' || ref || ' — اتبعت للمورد'
           ELSE 'المدير العام رفض سعر ' || ref END,
      CASE WHEN NEW.status = 'approved' THEN 'الحجز اتبعت للفندق / المورد'
           ELSE 'السبب: ' || coalesce(NEW.note, '') || ' — عدّل السعر أو اطلب تاني' END,
      link, NEW.reservation_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER price_approvals_notify AFTER INSERT OR UPDATE OF status ON public.price_approvals
  FOR EACH ROW EXECUTE FUNCTION ops_private.price_approvals_notify();

-- the discount / agreed price of a hotel just booked at full price, asked of the GM as an amendment
CREATE OR REPLACE FUNCTION ops_private.hb_price_request(_reservation uuid, _addons jsonb, _sell_total numeric, _units jsonb, _reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE s public.reservation_stays; p jsonb; why text := btrim(coalesce(_reason, ''));
BEGIN
  PERFORM ops_private.hb_require();
  IF length(why) < 3 THEN RAISE EXCEPTION 'اكتب السبب للمدير العام' USING ERRCODE = '23514'; END IF;
  SELECT st.* INTO s FROM public.reservation_stays st JOIN public.hotel_bookings hb ON hb.stay_id = st.id
   WHERE hb.reservation_id = _reservation;
  IF s.id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش فندق متعاقد' USING ERRCODE = '22023'; END IF;
  p := jsonb_build_object('check_in', s.check_in, 'check_out', s.check_out, 'meal_plan', s.meal_plan, 'below_reason', why,
    'rooms', (SELECT jsonb_agg(jsonb_build_object('room_type_id', rm.room_type_id, 'qty', rm.qty, 'guest_names', to_jsonb(rm.guest_names))
                               || CASE WHEN jsonb_typeof(_units) = 'object' AND _units ? rm.room_type_id::text
                                       THEN jsonb_build_object('sell_unit', _units->rm.room_type_id::text) ELSE '{}'::jsonb END)
                FROM public.reservation_stay_rooms rm WHERE rm.stay_id = s.id));
  IF _addons IS NOT NULL AND jsonb_typeof(_addons) = 'object' THEN p := p || jsonb_build_object('addons', _addons); END IF;
  IF _sell_total IS NOT NULL THEN p := p || jsonb_build_object('sell_total', _sell_total); END IF;
  RETURN ops_private.hb_amend_or_hold('hotel', _reservation, p, 'السعر المتفق عليه مع العميل: ' || why);
END $$;

CREATE OR REPLACE FUNCTION public.hotel_booking_price_request(_reservation uuid, _addons jsonb, _sell_total numeric, _units jsonb, _reason text)
RETURNS jsonb LANGUAGE sql SET search_path TO 'public' AS $$
  SELECT ops_private.hb_price_request(_reservation, _addons, _sell_total, _units, _reason) $$;

REVOKE ALL ON FUNCTION ops_private.hb_price_request(uuid, jsonb, numeric, jsonb, text), ops_private.price_approvals_notify() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.hotel_booking_price_request(uuid, jsonb, numeric, jsonb, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_price_request(uuid, jsonb, numeric, jsonb, text) TO authenticated;
