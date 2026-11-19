-- supplier discount: book the internal «in» (other income) before the «out» (supplier payment) so the internal
-- NET account never goes below 0. Applied live as a patch; the file above already has the final order, so on a
-- replay there is nothing left to change.
DO $do$
DECLARE s text := pg_get_functiondef('ops_private.party_discount_add'::regproc);
BEGIN
  IF position('money «in» first' in s) = 0 AND position('pair := ops_private.other_income_insert(pkey, acc, ops_private.ledger_key(''disc_received''), NULL, amt, ops_private.hb_today()' in s) = 0 THEN
    RAISE NOTICE 'party_discount_add has the old order — re-run 20261119124214';
  END IF;
END $do$;
