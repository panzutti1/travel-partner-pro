-- Hiding and deleting hotels (owner 2026-11-18): contracting (hotels.manage) hides / shows a hotel
-- (status inactive / active); only the general manager (new permission hotels.delete) deletes one —
-- a delete is status 'archived' (gone from every list, booking and the website; bookings already made keep
-- it), never a row delete, and the general manager can bring it back.
INSERT INTO public.access_permissions(role_code, permission)
SELECT r, 'hotels.delete' FROM unnest(ARRAY['general_manager']) r
WHERE EXISTS (SELECT 1 FROM public.access_roles WHERE code = r)
ON CONFLICT DO NOTHING;

CREATE OR REPLACE FUNCTION md_private.accommodation_archive_guard() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF auth.uid() IS NOT NULL
     AND ((TG_OP = 'INSERT' AND NEW.status = 'archived')
       OR (TG_OP = 'UPDATE' AND (OLD.status = 'archived') <> (NEW.status = 'archived')))
     AND NOT public.access_can('hotels.delete') THEN
    RAISE EXCEPTION 'حذف الفندق أو استرجاعه للمدير العام بس' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_trigger WHERE tgname = 'accommodation_archive_guard'
                 AND tgrelid = 'public.accommodations'::regclass) THEN
    CREATE TRIGGER accommodation_archive_guard BEFORE INSERT OR UPDATE OF status ON public.accommodations
      FOR EACH ROW EXECUTE FUNCTION md_private.accommodation_archive_guard();
  END IF;
END $$;

-- _status: active (ظاهر) | inactive (مخفي) | archived (محذوف). _dry = only report what it touches.
CREATE OR REPLACE FUNCTION ops_private.hotel_set_status(_hotel uuid, _status text, _dry boolean DEFAULT false)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE h public.accommodations; live int; pub boolean;
BEGIN
  IF _status IS NULL OR _status NOT IN ('active', 'inactive', 'archived') THEN
    RAISE EXCEPTION 'حالة غير معروفة' USING ERRCODE = '22023';
  END IF;
  SELECT * INTO h FROM public.accommodations WHERE id = _hotel FOR UPDATE;
  IF h.id IS NULL THEN RAISE EXCEPTION 'الفندق غير موجود' USING ERRCODE = '23503'; END IF;
  IF (_status = 'archived' OR h.status = 'archived') THEN
    IF NOT public.access_can('hotels.delete') THEN
      RAISE EXCEPTION 'حذف الفندق أو استرجاعه للمدير العام بس' USING ERRCODE = '42501';
    END IF;
  ELSIF NOT (public.access_can('hotels.manage') OR public.access_can('hotels.delete')) THEN
    RAISE EXCEPTION 'إخفاء الفنادق للتعاقدات والمدير العام بس' USING ERRCODE = '42501';
  END IF;
  SELECT count(DISTINCT r.id) INTO live
    FROM public.reservation_stays s JOIN public.reservations r ON r.id = s.reservation_id
   WHERE s.accommodation_id = _hotel AND r.status <> 'cancelled' AND s.check_out >= current_date;
  SELECT EXISTS (SELECT 1 FROM public.web_listings w WHERE w.accommodation_id = _hotel AND w.published) INTO pub;
  IF NOT _dry AND h.status <> _status THEN
    UPDATE public.accommodations SET status = _status WHERE id = _hotel;
  END IF;
  RETURN jsonb_build_object('status', CASE WHEN _dry THEN h.status ELSE _status END,
                            'live_bookings', live, 'published', pub);
END $$;
REVOKE ALL ON FUNCTION ops_private.hotel_set_status(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION ops_private.hotel_set_status(uuid, text, boolean) TO authenticated;

CREATE OR REPLACE FUNCTION public.hotel_set_status(_hotel uuid, _status text, _dry boolean DEFAULT false)
RETURNS jsonb LANGUAGE sql AS $$ SELECT ops_private.hotel_set_status(_hotel, _status, _dry) $$;
REVOKE ALL ON FUNCTION public.hotel_set_status(uuid, text, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.hotel_set_status(uuid, text, boolean) TO authenticated;
