-- «كشف الوصول» (manifest): every booking that isn't cancelled, by hotel / transport company and date,
-- to send to the hotel or the supplier (names, rooms, pickups, what is paid at the hotel), with
-- «تأكيد التسكين» (existing check-in) and «لم يسكن»: a no-show flag only — the money stays as it is
-- until finance decides.
ALTER TABLE public.hotel_bookings
  ADD COLUMN IF NOT EXISTS no_show_at timestamptz,
  ADD COLUMN IF NOT EXISTS no_show_by uuid REFERENCES public.profiles(id),
  ADD COLUMN IF NOT EXISTS no_show_note text NOT NULL DEFAULT '';
COMMENT ON COLUMN public.hotel_bookings.no_show_at IS 'لم يسكن: the hotel / supplier reported the guest did not arrive. A flag only; finance decides refund or charge.';

/** «لم يسكن» on or off (booking team). Only a booking that was sent and whose day has come. */
CREATE OR REPLACE FUNCTION ops_private.hb_no_show(_reservation uuid, _on boolean, _note text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE b public.hotel_bookings;
BEGIN
  PERFORM ops_private.hb_require();
  SELECT * INTO b FROM public.hotel_bookings WHERE reservation_id = _reservation FOR UPDATE;
  IF b.reservation_id IS NULL THEN RAISE EXCEPTION 'الحجز غير موجود' USING ERRCODE = '23503'; END IF;
  IF coalesce(_on, true) THEN
    IF b.stage NOT IN ('hotel_confirmation', 'confirmed') THEN
      RAISE EXCEPTION '«لم يسكن» لحجز اتبعت للفندق أو المورد ولسه ما اتسكنش' USING ERRCODE = '23514';
    END IF;
    IF ops_private.hb_start(_reservation) > ops_private.hb_today() THEN
      RAISE EXCEPTION 'يوم الوصول لسه ما جاش (%)', ops_private.hb_start(_reservation) USING ERRCODE = '23514';
    END IF;
    IF btrim(coalesce(_note, '')) = '' THEN
      RAISE EXCEPTION 'اكتب الفندق / المورد بلّغ بإيه' USING ERRCODE = '23514';
    END IF;
    UPDATE public.hotel_bookings SET no_show_at = now(), no_show_by = auth.uid(), no_show_note = btrim(_note)
     WHERE reservation_id = _reservation;
    PERFORM ops_private.res_event(_reservation, 'no_show', NULL, NULL, btrim(_note), '{}');
  ELSE
    IF b.no_show_at IS NULL THEN RETURN; END IF;
    UPDATE public.hotel_bookings SET no_show_at = NULL, no_show_by = NULL, no_show_note = ''
     WHERE reservation_id = _reservation;
    PERFORM ops_private.res_event(_reservation, 'no_show_cleared', NULL, NULL, coalesce(btrim(_note), ''), '{}');
  END IF;
END $$;

-- checking in clears a no-show flag
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_check_in(uuid,text)'::regprocedure);
  nw := replace(src, $a$  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid()
   WHERE reservation_id = _reservation;$a$, $a$  UPDATE public.hotel_bookings SET stage = 'checked_in', checked_in_at = now(), checked_in_by = auth.uid(),
         no_show_at = NULL, no_show_by = NULL, no_show_note = ''
   WHERE reservation_id = _reservation;$a$);
  IF nw = src THEN RAISE EXCEPTION 'check_in patch failed'; END IF;
  EXECUTE nw;
END $patch$;

CREATE OR REPLACE FUNCTION ops_private.as_date(_t text) RETURNS date LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN _t ~ '^\d{4}-\d{2}-\d{2}$' THEN _t::date END
$$;

-- the booking file shows the no-show flag
DO $patch$
DECLARE src text; nw text;
BEGIN
  src := pg_get_functiondef('ops_private.hb_detail(uuid)'::regprocedure);
  nw := replace(src, $a$    'refunded_at', b.refunded_at,$a$, $a$    'refunded_at', b.refunded_at,
    'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,$a$);
  IF nw = src THEN RAISE EXCEPTION 'detail no_show patch failed'; END IF;
  EXECUTE nw;
END $patch$;

/** Bookings staying / served between _from and _to (not cancelled), one row per booking. */
CREATE OR REPLACE FUNCTION ops_private.booking_manifest(_from date, _to date)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE f date := coalesce(_from, ops_private.hb_today()); t date := coalesce(_to, coalesce(_from, ops_private.hb_today()) + 7);
BEGIN
  IF NOT ops_private.hb_can_view() THEN RAISE EXCEPTION 'ليس لديك صلاحية على الحجوزات' USING ERRCODE = '42501'; END IF;
  IF t < f THEN RAISE EXCEPTION 'تاريخ النهاية قبل البداية' USING ERRCODE = '22023'; END IF;
  IF t - f > 120 THEN RAISE EXCEPTION 'الفترة أطول من 120 يوم' USING ERRCODE = '22023'; END IF;
  RETURN (SELECT coalesce(jsonb_agg(row ORDER BY row->>'start', row->>'provider', row->>'ref'), '[]') FROM (
    SELECT jsonb_build_object(
      'reservation_id', r.id, 'ref', r.ref, 'group_id', r.group_id, 'kind', b.kind, 'stage', b.stage,
      'service_kind', CASE WHEN b.kind = 'hotel' THEN 'hotel' ELSE e.service_kind END,
      'external', b.kind = 'service' AND e.service_kind = 'hotel',
      'provider_id', coalesce(s.accommodation_id, e.supplier_party_id),
      'provider', CASE WHEN b.kind = 'hotel' THEN h.name
                       WHEN e.service_kind = 'hotel' THEN coalesce(nullif(e.details->>'hotel_name', ''), e.description)
                       ELSE sp.name END,
      'provider_phone', CASE WHEN b.kind = 'hotel' THEN h.phone
                             ELSE (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = e.supplier_party_id AND c.is_active AND c.phone <> ''
                                    ORDER BY c.is_primary DESC, c.created_at LIMIT 1) END,
      'supplier', sp.name,
      'city', coalesce(dd.name, e.details->>'city', e.details->>'to', ''),
      'title', coalesce(h.name, e.description),
      'start', x.sd, 'end', x.ed, 'nights', CASE WHEN x.ed > x.sd THEN x.ed - x.sd ELSE 0 END,
      'meal_plan', coalesce(s.meal_plan, e.details->>'meal_plan', ''),
      'details', CASE WHEN b.kind = 'service' THEN e.details ELSE '{}'::jsonb END,
      'persons', CASE WHEN b.kind = 'service' THEN e.persons END,
      'names', CASE WHEN b.kind = 'service' THEN to_jsonb(coalesce(e.guest_names, '{}')) END,
      'rooms', CASE WHEN b.kind = 'hotel' THEN
                 (SELECT coalesce(jsonb_agg(jsonb_build_object('code', rm.room_type_code, 'name', rt.name_ar, 'qty', rm.qty,
                    'guest_names', to_jsonb(rm.guest_names), 'guest_phones', to_jsonb(rm.guest_phones), 'guest_notes', to_jsonb(rm.guest_notes),
                    'child_ages', rm.child_ages) ORDER BY rt.sort_order), '[]')
                    FROM public.reservation_stay_rooms rm JOIN public.room_types rt ON rt.id = rm.room_type_id WHERE rm.stay_id = s.id)
               ELSE coalesce(e.details->'rooms', '[]'::jsonb) END,
      'confirmation_no', coalesce(nullif(s.hotel_confirmation_no, ''), e.confirmation_no, ''),
      'notes', coalesce(nullif(s.notes, ''), e.notes, r.notes, ''),
      'customer', pa.name, 'customer_phone',
        (SELECT c.phone FROM public.party_contacts c WHERE c.party_id = pa.id AND c.is_active AND c.phone <> '' ORDER BY c.is_primary DESC, c.created_at LIMIT 1),
      'customer_mode', pa.payment_mode,
      'currency', m.currency, 'due', m.due, 'paid', m.paid, 'outstanding', m.due - m.paid,
      'at_hotel', coalesce(pl.hotel_amount, 0), 'at_hotel_recorded', pl.hotel_document_id IS NOT NULL,
      'on_arrival', coalesce(pl.arrival_amount, 0), 'arrival_account', aa.name,
      'checked_in_at', b.checked_in_at, 'no_show_at', b.no_show_at, 'no_show_note', b.no_show_note,
      'created_by_name', pr.full_name) AS row
    FROM public.hotel_bookings b
    JOIN public.reservations r ON r.id = b.reservation_id
    JOIN public.parties pa ON pa.id = r.customer_party_id
    LEFT JOIN public.reservation_stays s ON s.id = b.stay_id
    LEFT JOIN public.accommodations h ON h.id = s.accommodation_id
    LEFT JOIN public.destinations dd ON dd.id = h.destination_id
    LEFT JOIN public.reservation_extras e ON e.id = b.extra_id
    LEFT JOIN public.parties sp ON sp.id = coalesce(e.supplier_party_id, s.supplier_party_id)
    LEFT JOIN public.reservation_payment_plans pl ON pl.reservation_id = r.id
    LEFT JOIN public.cash_accounts aa ON aa.id = pl.arrival_account_id
    LEFT JOIN public.profiles pr ON pr.id = r.created_by
    CROSS JOIN LATERAL (SELECT coalesce(s.check_in, ops_private.as_date(e.details->>'check_in'), e.service_date) AS sd,
                               coalesce(s.check_out, ops_private.as_date(e.details->>'check_out'), ops_private.as_date(e.details->>'return_date'), e.service_date) AS ed) x
    CROSS JOIN LATERAL ops_private.hb_money(b.reservation_id) m
    WHERE b.stage <> 'cancelled' AND x.sd <= t AND greatest(x.ed, x.sd) >= f
    LIMIT 2000) q);
END $$;

CREATE OR REPLACE FUNCTION public.booking_manifest(_from date DEFAULT NULL, _to date DEFAULT NULL) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public AS $$ SELECT ops_private.booking_manifest(_from, _to) $$;
CREATE OR REPLACE FUNCTION public.booking_no_show(_reservation uuid, _on boolean DEFAULT true, _note text DEFAULT '') RETURNS void
LANGUAGE sql SET search_path = public AS $$ SELECT ops_private.hb_no_show(_reservation, _on, _note) $$;

REVOKE ALL ON FUNCTION ops_private.booking_manifest(date, date), ops_private.hb_no_show(uuid, boolean, text),
  public.booking_manifest(date, date), public.booking_no_show(uuid, boolean, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.booking_manifest(date, date), ops_private.hb_no_show(uuid, boolean, text),
  public.booking_manifest(date, date), public.booking_no_show(uuid, boolean, text) TO authenticated;
