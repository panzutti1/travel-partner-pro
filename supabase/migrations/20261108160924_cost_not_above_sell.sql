-- Owner's decision (2026-11-08): a hotel's cost may never be above its selling price for the same
-- room and night. Contracting cannot save such a cost (season room price or special date), and a
-- selling price cannot be lowered under the cost either. Checked on the night price both sides
-- really use: special date → weekend (hotel's weekend_days) → weekday. Equal is allowed.
-- A selling season is paired with its cost season through stay_rates.cost_rate_id (every sell has one).
-- Archived seasons are ignored. Existing rows are not re-checked until they are saved again.

-- Night price of one season for one room on one day (null = the season has no price for it).
CREATE OR REPLACE FUNCTION ops_private.rate_night(_rate uuid, _room uuid, _d date)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(d.price,
                  CASE WHEN extract(isodow FROM _d)::smallint = ANY (coalesce(a.weekend_days, '{}'::smallint[]))
                            AND rr.weekend_price IS NOT NULL
                       THEN rr.weekend_price ELSE rr.weekday_price END)
    FROM public.stay_rates r
    JOIN public.accommodations a ON a.id = r.accommodation_id
    LEFT JOIN public.stay_rate_rooms rr ON rr.rate_id = r.id AND rr.room_type_id = _room
    LEFT JOIN public.stay_rate_dates d ON d.rate_id = r.id AND d.room_type_id = _room AND d.rate_date = _d
   WHERE r.id = _rate AND _d BETWEEN r.valid_from AND r.valid_to
$$;
REVOKE ALL ON FUNCTION ops_private.rate_night(uuid, uuid, date) FROM PUBLIC, anon, authenticated;

-- Refuses when, for the season _rate (cost or sell), some room (or only _room) on some night in
-- [_from, _to] costs more than it sells. The message speaks to whoever is saving.
CREATE OR REPLACE FUNCTION ops_private.rate_check_cost_sell(_rate uuid, _room uuid, _from date, _to date)
RETURNS void
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public
AS $$
DECLARE r public.stay_rates; hit record;
BEGIN
  SELECT * INTO r FROM public.stay_rates WHERE id = _rate;
  IF r.id IS NULL OR r.status = 'archived' THEN RETURN; END IF;
  SELECT g::date AS night, rt.name_ar AS room, c.id AS cost_id, s.id AS sell_id,
         ops_private.rate_night(c.id, rt.id, g::date) AS cost,
         ops_private.rate_night(s.id, rt.id, g::date) AS sell
    INTO hit
    FROM public.stay_rates s
    JOIN public.stay_rates c ON c.id = s.cost_rate_id
    CROSS JOIN public.room_types rt
    CROSS JOIN LATERAL generate_series(greatest(s.valid_from, c.valid_from, _from),
                                       least(s.valid_to, c.valid_to, _to), interval '1 day') g
   WHERE s.kind = 'sell' AND s.status <> 'archived' AND c.status <> 'archived'
     AND (CASE WHEN r.kind = 'cost' THEN c.id = r.id ELSE s.id = r.id END)
     AND (_room IS NULL OR rt.id = _room)
     AND ops_private.rate_night(c.id, rt.id, g::date) > ops_private.rate_night(s.id, rt.id, g::date)
   ORDER BY g, rt.sort_order
   LIMIT 1;
  IF hit.night IS NULL THEN RETURN; END IF;
  IF r.kind = 'cost' THEN
    RAISE EXCEPTION 'التكلفة (%) أعلى من سعر البيع (%) لغرفة % ليلة % — التكلفة ماينفعش تبقى أعلى من سعر البيع؛ راجع التسعير الأول',
      hit.cost, hit.sell, hit.room, to_char(hit.night, 'DD/MM/YYYY') USING ERRCODE = '23514';
  ELSE
    RAISE EXCEPTION 'سعر البيع (%) أقل من التكلفة (%) لغرفة % ليلة % — سعر البيع ماينفعش يبقى أقل من التكلفة',
      hit.sell, hit.cost, hit.room, to_char(hit.night, 'DD/MM/YYYY') USING ERRCODE = '23514';
  END IF;
END $$;
REVOKE ALL ON FUNCTION ops_private.rate_check_cost_sell(uuid, uuid, date, date) FROM PUBLIC, anon, authenticated;

-- Triggers: checked at the end of the save (deferred), so a season saved in several steps is
-- judged once it is complete.
CREATE OR REPLACE FUNCTION ops_private.rate_cost_sell_guard()
RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- a selling special date removed: that night falls back to the season price
    PERFORM ops_private.rate_check_cost_sell(OLD.rate_id, OLD.room_type_id, OLD.rate_date, OLD.rate_date);
  ELSIF TG_TABLE_NAME = 'stay_rate_dates' THEN
    PERFORM ops_private.rate_check_cost_sell(NEW.rate_id, NEW.room_type_id, NEW.rate_date, NEW.rate_date);
  ELSIF TG_TABLE_NAME = 'stay_rate_rooms' THEN
    PERFORM ops_private.rate_check_cost_sell(NEW.rate_id, NEW.room_type_id, '-infinity', 'infinity');
  ELSE
    PERFORM ops_private.rate_check_cost_sell(NEW.id, NULL, '-infinity', 'infinity');
  END IF;
  RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION ops_private.rate_cost_sell_guard() FROM PUBLIC, anon, authenticated;

CREATE CONSTRAINT TRIGGER rate_cost_not_above_sell
  AFTER INSERT OR UPDATE OF price OR DELETE ON public.stay_rate_dates
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.rate_cost_sell_guard();
CREATE CONSTRAINT TRIGGER rate_cost_not_above_sell
  AFTER INSERT OR UPDATE OF weekday_price, weekend_price ON public.stay_rate_rooms
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.rate_cost_sell_guard();
CREATE CONSTRAINT TRIGGER rate_cost_not_above_sell
  AFTER UPDATE OF valid_from, valid_to, cost_rate_id, status ON public.stay_rates
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ops_private.rate_cost_sell_guard();
