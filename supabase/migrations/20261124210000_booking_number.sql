-- One booking number for every service of a booking (owner 2026-11-24, after R26-00771/72/73 — three periods of
-- the same booking showed as three numbers):
--   * the booking number = the first service's number; a booking with more than one service shows
--     «R26-00771-1», «R26-00771-2», «R26-00771-3» (a booking with one service keeps «R26-00771»);
--   * a service added later takes the next part (-4); parts never move, even when one is cancelled;
--   * the number every service was born with is kept in `reservations.legacy_ref` and still finds the booking.
-- `reservations.ref` carries the shown number, so every screen, paper and search follows by itself.
-- Nothing posted is changed: documents, entries and vouchers keep the text they were written with, and every
-- money link is by id, never by number. KPIs count a booking once (company dashboard, employee KPIs).

ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS legacy_ref text;
ALTER TABLE public.reservations ADD COLUMN IF NOT EXISTS part_no int;
COMMENT ON COLUMN public.reservations.legacy_ref IS 'Number the service was born with (before the booking number); still searchable.';
COMMENT ON COLUMN public.reservations.part_no IS 'Order of the service inside its booking (1, 2, 3…); ref ends in -part_no when the booking has more than one service.';

CREATE OR REPLACE FUNCTION ops_private.res_legacy_ref_set()
RETURNS trigger LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  NEW.legacy_ref := coalesce(NEW.legacy_ref, NEW.ref);
  RETURN NEW;
END $$;
CREATE TRIGGER reservation_legacy_ref BEFORE INSERT ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION ops_private.res_legacy_ref_set();

-- Gives every service of a booking its part (kept once given) and its shown number.
CREATE OR REPLACE FUNCTION ops_private.booking_renumber(_group uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE n int; nxt int; base text; m record;
BEGIN
  IF _group IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vx-booking-no:' || _group::text));
  SELECT count(*), coalesce(max(part_no), 0) INTO n, nxt FROM public.reservations WHERE group_id = _group;
  IF n = 0 THEN RETURN; END IF;
  FOR m IN SELECT id FROM public.reservations WHERE group_id = _group AND part_no IS NULL
            ORDER BY created_at, legacy_ref LOOP
    nxt := nxt + 1;
    UPDATE public.reservations SET part_no = nxt WHERE id = m.id;
  END LOOP;
  SELECT legacy_ref INTO base FROM public.reservations WHERE group_id = _group ORDER BY part_no LIMIT 1;
  UPDATE public.reservations r
     SET ref = CASE WHEN n = 1 THEN base ELSE base || '-' || r.part_no END
   WHERE r.group_id = _group
     AND r.ref IS DISTINCT FROM CASE WHEN n = 1 THEN base ELSE base || '-' || r.part_no END;
END $$;
REVOKE ALL ON FUNCTION ops_private.booking_renumber(uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION ops_private.res_group_renumber()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.group_id IS NOT DISTINCT FROM OLD.group_id THEN RETURN NULL; END IF;
    -- a service that changes booking takes the next part of its new booking and its own number back
    UPDATE public.reservations SET part_no = NULL, ref = legacy_ref WHERE id = NEW.id;
    PERFORM ops_private.booking_renumber(OLD.group_id);
  END IF;
  PERFORM ops_private.booking_renumber(NEW.group_id);
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ops_private.res_group_renumber() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER reservation_group_renumber AFTER UPDATE OF group_id ON public.reservations
  FOR EACH ROW EXECUTE FUNCTION ops_private.res_group_renumber();
CREATE TRIGGER reservation_group_renumber_ins AFTER INSERT ON public.reservations
  FOR EACH ROW WHEN (NEW.group_id IS NOT NULL) EXECUTE FUNCTION ops_private.res_group_renumber();

-- the bookings that exist: their numbers as they were, then the booking numbers
UPDATE public.reservations SET legacy_ref = ref WHERE legacy_ref IS NULL;
DO $$
DECLARE g uuid;
BEGIN
  FOR g IN SELECT DISTINCT group_id FROM public.reservations WHERE group_id IS NOT NULL LOOP
    PERFORM ops_private.booking_renumber(g);
  END LOOP;
END $$;
CREATE INDEX IF NOT EXISTS reservations_legacy_ref_idx ON public.reservations (legacy_ref);

-- a number the service was born with still finds it
CREATE OR REPLACE FUNCTION ops_private.res_legacy_of(_ref text)
RETURNS text LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT coalesce(legacy_ref, '') FROM public.reservations WHERE ref = _ref
$$;
REVOKE ALL ON FUNCTION ops_private.res_legacy_of(text) FROM PUBLIC, anon, authenticated;

DO $mig$
DECLARE def text; f text; old_ text; new_ text;
BEGIN
  -- search on the booking sheets also by the old number
  old_ := $o$lower(x.rref) LIKE '%' || nq || '%'$o$;
  new_ := $n$(lower(x.rref) LIKE '%' || nq || '%' OR lower(ops_private.res_legacy_of(x.rref)) LIKE '%' || nq || '%')$n$;
  FOREACH f IN ARRAY ARRAY['ops_private.booking_board(text,text)', 'ops_private.hb_board(text)'] LOOP
    def := pg_get_functiondef(f::regprocedure);
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION '% changed: search not found', f; END IF;
    EXECUTE replace(def, old_, new_);
  END LOOP;

  -- «تم الحجز» shows the numbers the services ended with
  def := pg_get_functiondef('ops_private.ub_create(jsonb)'::regprocedure);
  old_ := $o$'bookings', outj, 'payment', paid$o$;
  new_ := $n$'bookings', (SELECT coalesce(jsonb_agg(q.x || jsonb_build_object('ref', (SELECT rr.ref FROM public.reservations rr WHERE rr.id = (q.x->>'id')::uuid)) ORDER BY q.o), '[]') FROM jsonb_array_elements(outj) WITH ORDINALITY q(x, o)), 'payment', paid$n$;
  IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'ub_create changed: result not found'; END IF;
  EXECUTE replace(def, old_, new_);

  -- the company dashboard counts a booking once (sales and profit are the sum of its services, unchanged)
  def := pg_get_functiondef('ops_private.company_dashboard(date,boolean)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$SELECT r.id, r.created_by, r.customer_party_id,$o$, $n$SELECT r.id, coalesce(r.group_id, r.id) AS bk, r.created_by, r.customer_party_id,$n$),
    ($o$'bookings', (SELECT count(*) FROM cur),$o$, $n$'bookings', (SELECT count(DISTINCT bk) FROM cur),$n$),
    ($o$'bookings_prev', (SELECT count(*) FROM prev),$o$, $n$'bookings_prev', (SELECT count(DISTINCT bk) FROM prev),$n$),
    ($o$'cancelled', (SELECT count(*) FROM res WHERE stage = 'cancelled' AND day >= d0 AND day < (d0 + interval '1 month')::date),$o$,
     $n$'cancelled', (SELECT count(DISTINCT bk) FROM res WHERE stage = 'cancelled' AND day >= d0 AND day < (d0 + interval '1 month')::date AND bk NOT IN (SELECT bk FROM live)),$n$),
    ($o$'bookings', (SELECT count(*) FROM live WHERE day >= m.mo$o$, $n$'bookings', (SELECT count(DISTINCT bk) FROM live WHERE day >= m.mo$n$),
    ($o$sum(cur.sell_total) AS sales, count(*) AS bookings FROM cur JOIN public.parties$o$, $n$sum(cur.sell_total) AS sales, count(DISTINCT cur.bk) AS bookings FROM cur JOIN public.parties$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'company_dashboard changed: % not found', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;

  -- the employee's KPIs count a booking once too
  def := pg_get_functiondef('ops_private.kpi_actuals(uuid,date)'::regprocedure);
  FOR old_, new_ IN VALUES
    ($o$SELECT r.id FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id$o$,
     $n$SELECT r.id, coalesce(r.group_id, r.id) AS bk FROM public.reservations r JOIN public.hotel_bookings b ON b.reservation_id = r.id$n$),
    ($o$'bookings', (SELECT count(*) FROM mine),$o$, $n$'bookings', (SELECT count(DISTINCT bk) FROM mine),$n$)
  LOOP
    IF position(old_ in def) = 0 THEN RAISE EXCEPTION 'kpi_actuals changed: % not found', old_; END IF;
    def := replace(def, old_, new_);
  END LOOP;
  EXECUTE def;
END $mig$;
