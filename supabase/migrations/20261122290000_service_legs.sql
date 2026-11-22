-- الذهاب والعودة في المواصلات والطيران (owner 2026-11-22): الحجز يفضل حجز واحد، لكن كل رحلة ليها تنفيذها: الذهاب بيتقفل
-- (المكتملة) والعودة تفضل مستنية في كشف الوصول لحد يوم العودة. حالة العودة بتتسجل على الحجز نفسه.
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS return_in_at timestamptz,
  ADD COLUMN IF NOT EXISTS return_in_by uuid,
  ADD COLUMN IF NOT EXISTS return_in_note text NOT NULL DEFAULT '';

CREATE OR REPLACE FUNCTION ops_private.hb_return_leg(_reservation uuid) RETURNS jsonb
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT jsonb_build_object('return_date', ops_private.as_date(e.details->>'return_date'), 'service_date', e.service_date,
                            'return_in_at', b.return_in_at, 'return_in_note', b.return_in_note, 'stage', b.stage)
    FROM public.hotel_bookings b JOIN public.reservation_extras e ON e.id = b.extra_id
   WHERE b.reservation_id = _reservation AND ops_private.hb_can_view() AND ops_private.res_visible(_reservation)
$$;

CREATE OR REPLACE FUNCTION ops_private.hb_return_in(_reservation uuid, _note text) RETURNS void
 LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE b public.hotel_bookings; e public.reservation_extras; rd date;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL OR b.extra_id IS NULL THEN RAISE EXCEPTION 'الحجز ده مش خدمة' USING ERRCODE = '22023'; END IF;
  SELECT * INTO e FROM public.reservation_extras WHERE id = b.extra_id;
  rd := ops_private.as_date(e.details->>'return_date');
  IF rd IS NULL OR rd <= e.service_date THEN RAISE EXCEPTION 'الخدمة دي ملهاش رحلة عودة' USING ERRCODE = '22023'; END IF;
  IF b.stage <> 'checked_in' THEN RAISE EXCEPTION 'نفّذ رحلة الذهاب الأول' USING ERRCODE = '23514'; END IF;
  IF b.return_in_at IS NOT NULL THEN RAISE EXCEPTION 'رحلة العودة اتنفذت قبل كده' USING ERRCODE = '23514'; END IF;
  IF rd > ops_private.hb_today() THEN RAISE EXCEPTION 'تنفيذ العودة يبدأ يوم العودة (%)', rd USING ERRCODE = '23514'; END IF;
  IF btrim(coalesce(_note, '')) = '' THEN RAISE EXCEPTION 'اكتب ملاحظة التنفيذ' USING ERRCODE = '23514'; END IF;
  UPDATE public.hotel_bookings SET return_in_at = now(), return_in_by = auth.uid(), return_in_note = btrim(_note) WHERE reservation_id = b.reservation_id;
  PERFORM ops_private.res_event(_reservation, 'service_return_done', 'extra', b.extra_id, btrim(_note), '{}');
END $$;

CREATE OR REPLACE FUNCTION public.hotel_booking_return_leg(_reservation uuid) RETURNS jsonb LANGUAGE sql STABLE SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_return_leg(_reservation) $f$;
CREATE OR REPLACE FUNCTION public.hotel_booking_return_in(_reservation uuid, _note text) RETURNS void LANGUAGE sql SET search_path TO 'public'
AS $f$ SELECT ops_private.hb_return_in(_reservation, _note) $f$;
REVOKE ALL ON FUNCTION public.hotel_booking_return_leg(uuid), public.hotel_booking_return_in(uuid, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_booking_return_leg(uuid), public.hotel_booking_return_in(uuid, text) TO authenticated;

-- كشف الوصول: تاريخ العودة وحالتها عشان الواجهة تفصل الرحلتين
DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.booking_manifest(date,date)'::regprocedure);
  d2 := replace(d, '''rooms_in'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id AND ra.status = ''in'') END) AS row',
    '''rooms_in'', CASE WHEN b.kind = ''hotel'' THEN (SELECT count(*) FROM public.hotel_room_arrivals ra WHERE ra.reservation_id = r.id AND ra.status = ''in'') END,
      ''return_date'', CASE WHEN b.kind = ''service'' AND e.service_kind <> ''hotel'' THEN ops_private.as_date(e.details->>''return_date'') END,
      ''return_in_at'', b.return_in_at) AS row');
  IF d2 = d THEN RAISE EXCEPTION 'manifest patch did not match'; END IF;
  EXECUTE d2;
END $m$;
