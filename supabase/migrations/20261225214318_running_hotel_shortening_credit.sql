-- Keep both sides' normal settlement, including released allocations and withholding.
-- A shorter checked-in stay can leave the excess on account without a payout request.
DO $migration$
DECLARE
  target regprocedure;
  original text;
  updated text;
  payload text;
  guard text;
  condition text;
BEGIN
  FOREACH target IN ARRAY ARRAY[
    'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure,
    'ops_private.hb_amend_external(uuid,jsonb,text)'::regprocedure
  ] LOOP
    original := pg_get_functiondef(target);
    payload := CASE WHEN target = 'ops_private.hb_amend(uuid,jsonb,text)'::regprocedure
                    THEN '_p' ELSE '_ln' END;
    guard := $guard$  IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005 AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on' THEN$guard$;
    condition := format($condition$  IF coalesce((rel->>'back_to_customer')::numeric, 0) > 0.005
     AND coalesce(current_setting('vx.skip_refund', true), '') <> 'on'
     AND NOT (
       b.stage = 'checked_in'
       AND co - ci < (before->>'check_out')::date - (before->>'check_in')::date
       AND %s->'refund' IS NULL
     ) THEN$condition$, payload);
    updated := replace(original, guard, condition);
    IF updated = original OR position('hb_release_over(_reservation, why)' IN updated) = 0
       OR position('hb_amend_refund(' IN updated) = 0 THEN
      RAISE EXCEPTION 'Unexpected hotel amendment settlement in %', target;
    END IF;
    EXECUTE updated;
  END LOOP;
END $migration$;
