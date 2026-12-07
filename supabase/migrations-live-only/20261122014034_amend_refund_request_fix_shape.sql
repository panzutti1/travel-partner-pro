DO $m$
DECLARE d text; d2 text;
BEGIN
  d := pg_get_functiondef('ops_private.hb_amend_refund(uuid,numeric,text,jsonb,text)'::regprocedure);
  d2 := replace(d, 'SET reservation_id = _reservation, payout_account_id = pa_id', 'SET payout_account_id = pa_id');
  IF d2 = d THEN RAISE EXCEPTION 'patch did not match'; END IF;
  EXECUTE d2;
END $m$;