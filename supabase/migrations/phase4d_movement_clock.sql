-- Movements created in one transaction (e.g. both legs of a transfer, reversal legs) keep their real order.
CREATE OR REPLACE FUNCTION fin_private.stamp_movement() RETURNS trigger
LANGUAGE plpgsql SET search_path = public AS $$
BEGIN NEW.created_at := clock_timestamp(); NEW.created_by := auth.uid(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION fin_private.stamp_movement() FROM PUBLIC, anon, authenticated;
