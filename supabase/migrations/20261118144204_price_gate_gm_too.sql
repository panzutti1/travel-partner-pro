-- Owner 2026-11-18: the general manager's own under-price bookings wait for approval too (he approves
-- them from his desk like everyone's) — no silent pass for discounts.approve inside the booking path.
CREATE OR REPLACE FUNCTION ops_private.below_gate(_msg text) RETURNS void
LANGUAGE plpgsql SET search_path TO 'public' AS $$
BEGIN
  IF coalesce(current_setting('vx.below_reason', true), '') <> '' THEN
    PERFORM set_config('vx.below_hit', coalesce(current_setting('vx.below_hit', true), '') || _msg || E'\n', true);
    RETURN;
  END IF;
  RAISE EXCEPTION '% — محتاج موافقة المدير العام: اكتب السبب وابعته يوافق', _msg USING ERRCODE = '23514';
END $$;
